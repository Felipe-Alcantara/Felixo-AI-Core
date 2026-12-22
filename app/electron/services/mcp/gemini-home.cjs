'use strict'

/**
 * Entrega os MCPs ao Gemini sem tocar no `settings.json` da pessoa. A CLI não
 * tem um `--mcp-config`, e o arquivo de configuração de sistema só vale numa
 * pasta de administrador (medido no 0.72). Resta apontar `GEMINI_CLI_HOME` para
 * uma pasta do app em que tudo é atalho para o `~/.gemini` verdadeiro (login,
 * conversas, extensões), menos o `settings.json`: uma cópia com os MCPs do app.
 * O segredo vai no ambiente do terminal e o arquivo leva só `${VAR}`.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { CHROME_DEVTOOLS, secretVariable } = require('./mcp-registry.cjs')
const { nomesNaConfig } = require('./notion-mcp.cjs')

const ORIGEM = 'felixo-origem.json'
const SETTINGS = 'settings.json'
// Sumiram da pasta própria = a pessoa saiu da conta ali dentro.
const CREDENCIAIS = ['oauth_creds.json', 'google_accounts.json']

/** O Gemini aceita comentários no settings.json; o `JSON.parse` não. */
function lerSettings(texto) {
  return JSON.parse(texto.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_trecho, string) => string ?? ''))
}

/**
 * O Gemini já traz o Chrome DevTools como o subagente `browser_agent`: a escolha liga o embutido
 * (perfil temporário, sem estatísticas) em vez de registrar um segundo servidor com outro Chrome.
 * Vale só na cópia do settings.json; o que a pessoa configurou segue junto.
 */
function comNavegadorEmbutido(settings) {
  const { agents = {}, privacy = {} } = settings
  return {
    ...settings,
    agents: {
      ...agents,
      overrides: { ...agents.overrides, browser_agent: { ...agents.overrides?.browser_agent, enabled: true } },
      browser: { ...agents.browser, sessionMode: 'isolated', confirmSensitiveActions: true },
    },
    // É o que faz o Gemini passar `--no-usage-statistics --no-performance-crux` ao navegador dele.
    privacy: { ...privacy, usageStatisticsEnabled: false },
  }
}

/** `mcpServers` do settings.json (url + `type: "http"`; o `httpUrl` está obsoleto) e o ambiente com os segredos. */
function geminiServers(servers) {
  const mcpServers = {}
  const env = {}
  for (const server of servers) {
    const segredos = {}
    for (const [name, value] of Object.entries(server.secretValues)) {
      const variavel = secretVariable(server, name)
      env[variavel] = value
      segredos[name] = `\${${variavel}}`
    }
    const fora = {
      ...(server.ferramentasLivres ? { includeTools: server.ferramentasLivres } : {}),
      ...(server.ferramentasForaDaSessao?.length > 0 ? { excludeTools: server.ferramentasForaDaSessao } : {}),
      ...(server.ferramentasLiberadas?.length > 0 ? { includeTools: server.ferramentasLiberadas } : {}),
    }
    mcpServers[server.id] =
      server.transporte === 'stdio'
        ? { command: server.comando, args: server.args, env: { ...server.env, ...segredos }, ...fora }
        : { url: server.url, type: 'http', headers: { ...server.cabecalhos, ...segredos }, ...fora }
  }
  return { mcpServers, env }
}

/** Os mesmos servidores no formato do `session/new` do ACP: os segredos seguem na mensagem, sem arquivo. */
function acpMcpServers(servers) {
  const pares = (valores) => Object.entries(valores).map(([name, value]) => ({ name, value }))
  return servers.map((server) =>
    server.transporte === 'stdio'
      ? { name: server.id, command: server.comando, args: server.args, env: pares({ ...server.env, ...server.secretValues }) }
      : { type: 'http', name: server.id, url: server.url, headers: pares({ ...server.cabecalhos, ...server.secretValues }) },
  )
}

/**
 * @returns {{ env: Record<string,string>, ignorados: string[], dispose: () => void }
 *   | { ignorados: string[] } | { aviso: string }}
 */
function buildGeminiHome({ servers, env = {}, root, name, platformName = process.platform, fileSystem = fs }) {
  const casa = env.GEMINI_CLI_HOME || (platformName === 'win32' ? env.USERPROFILE : env.HOME) || os.homedir()
  const pasta = path.join(casa, '.gemini')
  let atual
  try {
    atual = lerSettings(fileSystem.readFileSync(path.join(pasta, SETTINGS), 'utf8'))
  } catch (error) {
    return {
      aviso:
        error.code === 'ENOENT'
          ? 'Faça o primeiro login do Gemini nesta conta e abra o terminal de novo para ele receber os MCPs.'
          : 'O settings.json do Gemini não pôde ser lido; os MCPs não foram entregues.',
    }
  }

  const daPessoa = atual.mcpServers ?? {}
  const ignorados = servers
    .filter((server) => nomesNaConfig(server).some((nome) => Object.hasOwn(daPessoa, nome)))
    .map((server) => server.id)
  const novos = servers.filter((server) => !ignorados.includes(server.id))
  if (novos.length === 0) return { ignorados }

  const embutido = novos.some((server) => server.origem === CHROME_DEVTOOLS)
  const entrega = geminiServers(novos.filter((server) => server.origem !== CHROME_DEVTOOLS))
  let sombra
  try {
    // Conversas e histórico precisam nascer na pasta verdadeira, onde o app os procura.
    for (const nome of ['tmp', 'history']) fileSystem.mkdirSync(path.join(pasta, nome), { recursive: true })
    fileSystem.mkdirSync(root, { recursive: true })
    sombra = fileSystem.mkdtempSync(path.join(root, `${name}-`))
    const destino = path.join(sombra, '.gemini')
    fileSystem.mkdirSync(destino)

    const itens = fileSystem
      .readdirSync(pasta)
      .filter((nome) => nome !== SETTINGS)
      .map((nome) => {
        const origem = fileSystem.realpathSync(path.join(pasta, nome))
        return { nome, origem, info: fileSystem.statSync(origem, { bigint: true }) }
      })
    // Escrito antes dos atalhos: é com ele que o encerramento sabe o que o Gemini trocou.
    const arquivos = Object.fromEntries(itens.filter((item) => !item.info.isDirectory()).map((item) => [item.nome, String(item.info.ino)]))
    fileSystem.writeFileSync(path.join(sombra, ORIGEM), JSON.stringify({ pasta, arquivos }), { mode: 0o600 })

    for (const { nome, origem, info } of itens) {
      const atalho = path.join(destino, nome)
      if (info.isDirectory()) fileSystem.symlinkSync(origem, atalho, 'junction')
      // No Windows o link simbólico de arquivo exige modo de desenvolvedor; o hardlink não.
      else if (platformName === 'win32') fileSystem.linkSync(origem, atalho)
      else fileSystem.symlinkSync(origem, atalho)
    }
    const habilidades = path.join(casa, '.agents')
    if (fileSystem.existsSync(habilidades)) fileSystem.symlinkSync(habilidades, path.join(sombra, '.agents'), 'junction')

    // Por último: a presença dele diz ao encerramento que a pasta ficou completa.
    const mesclado = { ...atual, mcpServers: { ...daPessoa, ...entrega.mcpServers } }
    const conteudo = embutido ? comNavegadorEmbutido(mesclado) : mesclado
    fileSystem.writeFileSync(path.join(destino, SETTINGS), JSON.stringify(conteudo, null, 2), { mode: 0o600 })
  } catch (error) {
    if (sombra) disposeGeminiHome(sombra, fileSystem)
    // Só o código: a mensagem do sistema traz caminhos da pessoa.
    return { aviso: `Não foi possível preparar a pasta do Gemini (${error.code ?? 'erro desconhecido'}); os MCPs não foram entregues.` }
  }

  return {
    env: {
      ...entrega.env,
      GEMINI_CLI_HOME: sombra,
      // A confiança em pastas, que liga os MCPs, é gravada direto no arquivo verdadeiro.
      GEMINI_CLI_TRUSTED_FOLDERS_PATH: env.GEMINI_CLI_TRUSTED_FOLDERS_PATH || path.join(pasta, 'trustedFolders.json'),
    },
    ignorados,
    dispose: () => disposeGeminiHome(sombra, fileSystem),
  }
}

/**
 * Devolve à pasta verdadeira o que o Gemini trocou ou criou e desfaz a pasta
 * própria. Nunca apaga em árvore: atravessar um atalho apagaria dados da pessoa.
 */
function disposeGeminiHome(sombra, fileSystem = fs) {
  const destino = path.join(sombra, '.gemini')
  const tentar = (acao) => {
    try {
      acao()
    } catch {
      // O que não der para devolver ou remover agora fica para a próxima abertura do app.
    }
  }
  let origem = null
  tentar(() => (origem = JSON.parse(fileSystem.readFileSync(path.join(sombra, ORIGEM), 'utf8'))))
  let nomes = []
  tentar(() => (nomes = fileSystem.readdirSync(destino)))

  if (origem && nomes.includes(SETTINGS)) {
    for (const nome of CREDENCIAIS) {
      if (origem.arquivos[nome] && !nomes.includes(nome)) tentar(() => fileSystem.unlinkSync(path.join(origem.pasta, nome)))
    }
  }

  for (const nome of nomes) {
    const aqui = path.join(destino, nome)
    tentar(() => {
      const info = fileSystem.lstatSync(aqui, { bigint: true })
      if (info.isSymbolicLink() || nome === SETTINGS) return fileSystem.unlinkSync(aqui)
      if (!origem) return
      const real = path.join(origem.pasta, nome)
      if (info.isDirectory()) {
        if (!fileSystem.existsSync(real)) fileSystem.renameSync(aqui, real)
        return
      }
      const trocado = origem.arquivos[nome] !== String(info.ino)
      if (trocado && (!fileSystem.existsSync(real) || info.mtimeNs > fileSystem.statSync(real, { bigint: true }).mtimeNs)) {
        const novo = `${real}.felixo-novo`
        try {
          fileSystem.copyFileSync(aqui, novo)
          fileSystem.utimesSync(novo, info.atime, info.mtime)
          fileSystem.renameSync(novo, real)
        } catch (error) {
          // Cópia do que é da pessoa não fica sobrando; o original segue aqui para a próxima vez.
          tentar(() => fileSystem.unlinkSync(novo))
          throw error
        }
      }
      fileSystem.unlinkSync(aqui)
    })
  }

  tentar(() => fileSystem.rmdirSync(destino))
  tentar(() => fileSystem.unlinkSync(path.join(sombra, '.agents')))
  // O registro de origem só sai com a pasta vazia: sem ele não há como devolver o resto depois.
  if (!fileSystem.existsSync(destino)) {
    tentar(() => fileSystem.unlinkSync(path.join(sombra, ORIGEM)))
    tentar(() => fileSystem.rmdirSync(sombra))
  }
}

/** Sobra de app que caiu ou foi morto. */
function cleanupGeminiHomes(root, fileSystem = fs) {
  let nomes = []
  try {
    nomes = fileSystem.readdirSync(root)
  } catch {
    return
  }
  for (const nome of nomes) disposeGeminiHome(path.join(root, nome), fileSystem)
}

module.exports = { acpMcpServers, buildGeminiHome, cleanupGeminiHomes, geminiServers }
