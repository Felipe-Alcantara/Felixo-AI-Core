'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const smolToml = require('smol-toml')

const { configPath } = require('./cli-configs.cjs')
const { buildGeminiHome, cleanupGeminiHomes } = require('./gemini-home.cjs')
const { comConfirmacao } = require('./github-mcp.cjs')
const { CHROME_DEVTOOLS, secretVariable } = require('./mcp-registry.cjs')
const { detectarStorybook, servidorDoStorybook } = require('./storybook-mcp.cjs')
const { ID: ID_DA_TELA } = require('./tela-mcp.cjs')
const { ehNotion, nomesNaConfig, notionDoClaude } = require('./notion-mcp.cjs')

const BARE_KEY = /^[A-Za-z0-9_-]+$/
// Controle da tela só vai para agente que pergunta antes de agir.
const SEM_YOLO = new Set([`catalogo:${ID_DA_TELA}`])

/**
 * Entradas do catálogo que também chegam à CLI por plugin ou extensão. O nome é o id da entrada,
 * salvo na CLI em que o fornecedor escolheu outro.
 */
const TAMBEM_PLUGIN = new Map([
  ['context7', {}],
  ['vercel', {}],
  ['notion', {}],
  ['notion-oauth', { claude: 'notion', codex: 'notion', gemini: 'notion' }],
  ['felixo-notion', { claude: 'notion', codex: 'notion', gemini: 'notion' }],
  ['atlassian', { codex: 'atlassian-rovo', gemini: 'atlassian-rovo-mcp-server' }],
])

/** Entradas do catálogo que a conta do claude.ai também entrega ao Claude, como conector. */
const CONECTORES = { vercel: 'claude.ai Vercel' }

/**
 * A conta deste Claude já ligou o conector do claude.ai para o mesmo servidor?
 *
 * shortcut: o Claude só guarda que o conector já foi ligado; quem o desligou no claude.ai segue
 * contando. Trocar quando a CLI expuser a lista ligada agora.
 */
function temConector(providerId, nome, { env = {}, cwd, fileSystem = fs } = {}) {
  const conector = CONECTORES[nome]
  return providerId === 'claude' && Boolean(conector) && conectorDoClaude(conector, env, cwd, fileSystem)
}

const JA_TEM_NOTION = {
  conector: 'Notion: já conectado pelo claude.ai nesta conta, e o app não ligou um segundo. Para usar o do app, desligue "claude.ai Notion" em /mcp e abra o agente de novo.',
  proprio: 'Notion: o Claude desta conta já tem um servidor "notion" na configuração, e o app não ligou um segundo.',
}

/** Sem tela ninguém confirma: em yolo, nestes MCPs só sobra a consulta. Devolve o aviso, ou `null`. */
function avisoDeSoLeitura(server) {
  if (ehNotion(server)) return 'Notion só para leitura neste terminal (modo yolo): criar, editar e comentar ficam de fora.'
  if (server.origem === 'catalogo:whatsapp-business') {
    return 'WhatsApp Business só para consulta neste terminal (modo yolo): enviar e mudar a conta ficam de fora.'
  }
  return null
}

/** Sem tela ninguém confirma: tudo o que escreve sai da sessão. */
const soLeitura = (server) => ({
  ...server,
  ferramentasForaDaSessao: [...new Set([...(server.ferramentasForaDaSessao ?? []), ...(server.ferramentasQueAgemFora ?? [])])],
})

/**
 * A CLI com este ambiente já traz o servidor por plugin (Claude, Codex) ou extensão (Gemini)?
 * Ligar o do app junto daria ao agente duas cópias das mesmas ferramentas.
 */
function temPlugin(providerId, id, { env = {}, cwd, fileSystem = fs } = {}) {
  const nome = TAMBEM_PLUGIN.get(id)?.[providerId] ?? id
  const casa = env.USERPROFILE || env.HOME || os.homedir()
  const ler = (arquivo, parse) => {
    try {
      return parse(fileSystem.readFileSync(arquivo, 'utf8'))
    } catch {
      return null
    }
  }
  const doNome = (id) => id.startsWith(`${nome}@`)
  if (providerId === 'gemini') {
    // shortcut: extensão instalada conta mesmo desativada; ler extension-enablement.json se alguém precisar.
    return ler(path.join(env.GEMINI_CLI_HOME || casa, '.gemini', 'extensions', nome, 'gemini-extension.json'), String) !== null
  }
  if (providerId === 'codex') {
    const config = ler(path.join(env.CODEX_HOME || path.join(casa, '.codex'), 'config.toml'), smolToml.parse)
    return Object.entries(config?.plugins ?? {}).some(([id, plugin]) => doNome(id) && plugin?.enabled !== false)
  }
  // Do mais geral ao mais específico: o do projeto vence o da conta, como no Claude.
  const ligados = Object.assign({}, ...settingsDoClaude(env, cwd).map((arquivo) => ler(arquivo, JSON.parse)?.enabledPlugins))
  return Object.entries(ligados).some(([id, ligado]) => doNome(id) && ligado === true)
}

/** Os `settings.json` que valem para um Claude com este ambiente e nesta pasta. */
function settingsDoClaude(env, cwd) {
  const casa = env.USERPROFILE || env.HOME || os.homedir()
  return [
    path.join(env.CLAUDE_CONFIG_DIR || path.join(casa, '.claude'), 'settings.json'),
    ...(cwd ? ['settings.json', 'settings.local.json'].map((name) => path.join(cwd, '.claude', name)) : []),
  ]
}

/** A trava de "só estas ferramentas" do Claude é um hook: com os hooks desligados ela não roda. */
function hooksDesligados(env, cwd, fileSystem) {
  return settingsDoClaude(env, cwd).some((arquivo) => {
    try {
      return JSON.parse(fileSystem.readFileSync(arquivo, 'utf8')).disableAllHooks === true
    } catch {
      return false
    }
  })
}

/**
 * Monta o que um terminal precisa para enxergar os MCPs do registro sem
 * depender da configuracao da CLI: argumentos, ambiente e arquivos de sessao
 * (cobre as contas do app; o login do sistema tambem recebe, pelo cli-sync). O Claude e o Codex recebem
 * argumentos; o Gemini recebe uma pasta propria (ver `gemini-home.cjs`).
 */

/**
 * Claude Code: `--mcp-config <arquivo de sessao>`. Medido na 2.1.326: o Claude
 * expande `${VAR}` no `command`, `args`, `env`, `url` e `headers` do
 * `--mcp-config`, entao o arquivo leva so `${FELIXO_MCP_<ID>_<NOME>}` e o valor
 * vai pelo ambiente do terminal: o segredo nunca chega ao disco nem ao argv.
 * Num terminal de agente, `entregar` ja trocou a chave por um bilhete (`openia-mcp.cjs`).
 */
function claudeInjection(servers, file, travas = path.join(path.dirname(file), '..', 'travas')) {
  const mcpServers = {}
  const env = {}
  // `soTrava`: o servidor já chega por plugin ou conector; a sessão leva só a trava.
  for (const server of servers.filter((item) => !item.soTrava)) {
    const secrets = {}
    for (const [name, value] of Object.entries(server.secretValues)) {
      const variable = secretVariable(server, name)
      env[variable] = value
      secrets[name] = `\${${variable}}`
    }
    mcpServers[server.id] =
      server.transporte === 'stdio'
        ? { type: 'stdio', command: server.comando, args: server.args, env: { ...server.env, ...secrets } }
        : { type: 'http', url: server.url, headers: { ...server.cabecalhos, ...secrets }, ...(server.oauth ? { oauth: server.oauth } : {}) }
  }
  // Um argumento só (`=`): a lista variádica não engole o que vem depois na linha de comando.
  const negadas = servers.flatMap((server) => (server.ferramentasForaDaSessao ?? []).map((tool) => `mcp__${server.id}__${tool}`))
  const limitados = servers.filter((server) => server.ferramentasLiberadas?.length > 0)
  // Regras `ask` do arquivo de sessão: o PTY é quem as grava (ver pty-process-manager).
  const perguntar = servers.filter((server) => server.confirmarSempre).map((server) => `mcp__${server.id}__*`)
  return {
    args: ['--mcp-config', file, ...(negadas.length > 0 ? [`--disallowedTools=${negadas.join(',')}`] : []), ...limitados.map((server) => `--plugin-dir=${path.join(travas, server.id)}`)],
    ...(perguntar.length > 0 ? { perguntar } : {}),
    env,
    files: [{ path: file, content: JSON.stringify({ mcpServers }, null, 2) }, ...limitados.flatMap((server) => travaClaude(server, path.join(travas, server.id)))],
  }
}

/**
 * O Claude não tem "só estas ferramentas" por servidor, e o `--disallowedTools` não alcança a que
 * o servidor criar depois. Um plugin só da sessão, com um hook PreToolUse, nega o resto, também no
 * acesso total, e pergunta antes das que pedem confirmação. `permanente`: o mesmo plugin serve aos
 * outros terminais abertos.
 *
 * shortcut: trava as ferramentas do MCP, não o agente (com terminal ele alcança o login que a CLI
 * guardou) e um comando aberto com `--bare` não roda hooks. Barreira de verdade pede sandbox.
 */
function travaClaude(server, pasta) {
  // No nome que o Claude monta, o ponto vira sublinhado; os demais caracteres aceitos não mudam.
  const noNome = (tool) => tool.replace(/\./g, '_')
  const liberadas = server.ferramentasLiberadas.map(noNome)
  const confirmadas = (server.ferramentasComConfirmacao ?? []).map(noNome)
  // O mesmo servidor por plugin ou conector do claude.ai tem outro nome, e a trava vale igual.
  const nomes = [server.id]
  if (server.origem === `catalogo:${server.id}`) {
    if (TAMBEM_PLUGIN.has(server.id)) {
      const plugin = TAMBEM_PLUGIN.get(server.id).claude ?? server.id
      nomes.push(`plugin_${plugin}_${plugin}`)
    }
    if (CONECTORES[server.id]) nomes.push(CONECTORES[server.id].replace(/[^A-Za-z0-9_-]/g, '_'))
  }
  const prefixo = `^mcp__(?:${nomes.join('|')})__`
  const decidir = (permissionDecision, permissionDecisionReason) => {
    // Só ASCII: o `echo` do hook passa pelo Git Bash ou pelo PowerShell sem estragar acento.
    const saida = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } })
      .replace(/[\u007f-\uffff]/g, (letra) => `\\u${letra.charCodeAt(0).toString(16).padStart(4, '0')}`)
    return [{ type: 'command', command: `echo '${saida}'` }]
  }
  const negar = confirmadas.length > 0
    ? `O Felixo AI Core não entrega esta ferramenta do MCP ${server.id}. Não tente por outro caminho; diga à pessoa como fazer no painel do serviço.`
    : `O Felixo AI Core entrega o MCP ${server.id} só para consulta: esta ferramenta não foi liberada. Não tente por outro caminho; diga à pessoa como fazer no painel do serviço.`
  const hooks = {
    PreToolUse: [
      { matcher: `${prefixo}(?!(?:${[...liberadas, ...confirmadas].join('|')})$)`, hooks: decidir('deny', negar) },
      ...(confirmadas.length > 0
        ? [{ matcher: `${prefixo}(?:${confirmadas.join('|')})$`, hooks: decidir('ask', `O Felixo AI Core pede o seu sim: esta ferramenta do MCP ${server.id} muda algo na sua conta ou mostra dado sensível.`) }]
        : []),
    ],
  }
  const plugin = { name: `felixo-trava-${server.id}`, version: '1.0.0', description: `Limita o que o agente faz pelo MCP ${server.id}.` }
  return [
    { path: path.join(pasta, '.claude-plugin', 'plugin.json'), content: JSON.stringify(plugin, null, 2), permanente: true },
    { path: path.join(pasta, 'hooks', 'hooks.json'), content: JSON.stringify({ hooks }, null, 2), permanente: true },
  ]
}

/**
 * Codex: `-c mcp_servers.<id>.*`. Segredo nunca vai em argv (a linha de
 * comando e legivel por qualquer processo do usuario): o stdio recebe o nome em
 * `env_vars` e o valor pelo ambiente do terminal; o HTTP aponta o cabecalho
 * para uma variavel propria em `env_http_headers`.
 */
function codexInjection(servers, { platformName = process.platform } = {}) {
  const args = []
  const env = {}
  const set = (id, field, value) => args.push('-c', `mcp_servers.${id}.${field}=${value}`)

  for (const server of servers) {
    const secretNames = Object.keys(server.secretValues)
    if (server.transporte === 'stdio') {
      set(server.id, 'command', toml(server.comando))
      if (server.args.length > 0) set(server.id, 'args', toml(server.args))
      if (Object.keys(server.env).length > 0) set(server.id, 'env', toml(server.env))
      // Pedido do projeto do Chrome DevTools para o Codex no Windows: repassar onde o sistema está.
      const doSistema = server.origem === CHROME_DEVTOOLS && platformName === 'win32' ? ['SystemRoot', 'PROGRAMFILES'] : []
      // O Codex não repassa a tela ao MCP: no Linux o Playwright abriria o navegador sem janela.
      if (server.origem === 'catalogo:playwright' && platformName === 'linux') doSistema.push('DISPLAY', 'XAUTHORITY')
      if (secretNames.length + doSistema.length > 0) set(server.id, 'env_vars', toml([...secretNames, ...doSistema]))
      for (const name of secretNames) {
        // Mesmo nome com valores diferentes nao cabe num unico ambiente.
        if (name in env && env[name] !== server.secretValues[name]) {
          throw new Error(`Os MCPs usam o segredo "${name}" com valores diferentes; o Codex só aceita um por terminal.`)
        }
        env[name] = server.secretValues[name]
      }
    } else {
      set(server.id, 'url', toml(server.url))
      if (Object.keys(server.cabecalhos).length > 0) set(server.id, 'http_headers', toml(server.cabecalhos))
      const viaEnv = {}
      for (const name of secretNames) {
        const variable = secretVariable(server, name)
        viaEnv[name] = variable
        env[variable] = server.secretValues[name]
      }
      if (secretNames.length > 0) set(server.id, 'env_http_headers', toml(viaEnv))
    }
    if (server.ferramentasLivres) set(server.id, 'enabled_tools', toml(server.ferramentasLivres))
    if (server.ferramentasForaDaSessao?.length > 0) set(server.id, 'disabled_tools', toml(server.ferramentasForaDaSessao))
    // O padrão do Codex (10 s) é curto para este servidor partir.
    if (server.origem === CHROME_DEVTOOLS) set(server.id, 'startup_timeout_sec', 20)
    // Inteiro no TOML: o padrão do Codex é 60 s, curto para quem espera um clique ou gera um design.
    if (server.prazoFerramentaSeg) {
      set(server.id, 'tool_timeout_sec', server.prazoFerramentaSeg)
      // Servidor pesado também demora a subir, e o padrão do Codex para isso é curto.
      set(server.id, 'startup_timeout_sec', 90)
    }
    if (server.ferramentasLiberadas?.length > 0) set(server.id, 'enabled_tools', toml(server.ferramentasLiberadas))
  }
  return { args, env, files: [] }
}

// JSON basico e TOML valido para string, lista de strings e tabela inline.
function toml(value) {
  if (Array.isArray(value)) return `[${value.map(texto).join(',')}]`
  if (value && typeof value === 'object') {
    const pairs = Object.entries(value).map(([key, item]) => `${BARE_KEY.test(key) ? key : texto(key)}=${texto(item)}`)
    return `{${pairs.join(',')}}`
  }
  return texto(value)
}

// No Windows o Codex abre por `cmd.exe /c`, que le estes caracteres mesmo entre as aspas escapadas
// (medido: `&` quebra o lancamento, `%VAR%` expande, `^` dobra). Como `\uXXXX`, vale em TOML e o
// cmd nao ve nada para interpretar.
function texto(value) {
  return JSON.stringify(value).replace(/[&|<>^%()!]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

/** O id do terminal como nome de arquivo dos temporários dele. */
const sessionFileName = (sessionId) => String(sessionId).replace(/[^A-Za-z0-9_-]/g, '_')

/**
 * @param {(server: object, sessionId: string) => object} [options.entregar] - Tira a chave do MCP do
 *   que vai para o agente: quem a usa a busca no app (`openia-mcp.cjs`).
 * @param {boolean} [options.deferCleanup] - Há agentes que podem ter continuado vivos
 *   (serviço de terminais): a limpeza espera o app saber quais (`limparSobras`).
 */
function createMcpInjection({ registry, userData, owned = () => new Set(), entregar = (server) => server, fileSystem = fs, deferCleanup = false } = {}) {
  const sessionsDir = path.join(userData, 'mcp', 'sessions')
  const travas = path.join(userData, 'mcp', 'travas')
  const geminiHomes = path.join(userData, 'mcp', 'gemini-homes')
  // Sobra de app que caiu ou foi morto: o temporário não vive mais que o terminal dele.
  function limparSobras(vivas = []) {
    const nomes = vivas.map(sessionFileName)
    cleanupGeminiHomes(geminiHomes, fileSystem, (pasta) => nomes.some((nome) => pasta.startsWith(`${nome}-`)))
    try {
      for (const name of fileSystem.readdirSync(sessionsDir)) {
        if (!nomes.some((nome) => name === `${nome}.claude.json`)) fileSystem.unlinkSync(path.join(sessionsDir, name))
      }
    } catch {
      // Pasta ainda nao existe (primeira abertura).
    }
  }
  if (!deferCleanup) limparSobras()

  /** Os temporários de um terminal adotado, que este app não abriu e por isso não tem o `dispose` dele. */
  function liberarSessao(sessionId) {
    const nome = sessionFileName(sessionId)
    try {
      fileSystem.unlinkSync(path.join(sessionsDir, `${nome}.claude.json`))
    } catch {
      // Sem MCP do Claude neste terminal.
    }
    cleanupGeminiHomes(geminiHomes, fileSystem, (pasta) => !pasta.startsWith(`${nome}-`))
  }

  /** @returns {{ args: string[], env: Record<string,string>, ignorados: string[], aviso?: string, confirmar?: object[], ask?: string[], dispose: () => void } | null} */
  return Object.assign(build, { limparSobras, liberarSessao })

  function build({ ids, providerId, sessionId, env: terminalEnv = {}, cwd, args: pedido = [], saidas }) {
    if (!['claude', 'codex', 'gemini'].includes(providerId)) return null
    let pedidos = registry.resolve(ids)
    // O Storybook do projeto não se cadastra: vai só a quem abre na pasta dele. Um "storybook" do cadastro vale mais.
    const storybook = detectarStorybook(cwd, { saidas })
    if (storybook?.addon && !pedidos.some((server) => server.id === 'storybook')) pedidos.push(servidorDoStorybook(storybook))
    // Codex e Gemini não têm confirmação que sobreviva ao acesso total: a ferramenta nem entra na sessão.
    if (providerId !== 'claude') pedidos = pedidos.map(semOQuePedeConfirmacao)
    // Entregue a quem não consegue entrar, o servidor só ficaria quebrado: sai, e o terminal diz por quê.
    const semSuporte = pedidos.filter((server) => server.agentesSemSuporte?.includes(providerId))
    pedidos = pedidos.filter((server) => !semSuporte.includes(server))
    const recusa = semSuporte.map((server) => `Este agente ainda não consegue entrar no conector "${server.nome}", então ele não foi entregue.`)
    // Recusa dita no terminal: sem isso a pessoa só veria a ferramenta faltando.
    const yolo = semConfirmacao(pedido)
    const recusados = yolo ? pedidos.filter((server) => SEM_YOLO.has(server.origem)) : []
    pedidos = pedidos.filter((server) => !recusados.includes(server))
    if (recusados.length) {
      recusa.push(`Não entregue porque este agente está no modo yolo: ${recusados.map((server) => server.nome).join(', ')}. Abra o agente sem yolo.`)
    }
    // Um Notion só por agente: o que a conta do Claude já traz vale mais que o do app.
    if (providerId === 'claude' && pedidos.some(ehNotion)) {
      const jaTem = notionDoClaude({ env: terminalEnv, cwd, fileSystem })
      if (jaTem) {
        pedidos = pedidos.filter((server) => !ehNotion(server))
        recusa.push(JA_TEM_NOTION[jaTem])
      }
    }
    // Codex e Gemini já leem o que o app gravou na configuração; o Claude troca a entrada pela da sessão.
    if (pedidos.length > 0 && providerId !== 'claude') {
      const gravados = owned(providerId, terminalEnv)
      pedidos = pedidos.filter((server) => !gravados.has(server.id))
    }
    // Já chega a esta CLI por outro caminho (plugin, extensão ou conector): o app não liga um segundo.
    const porFora = new Map()
    for (const server of pedidos.filter((item) => item.origem === `catalogo:${item.id}`)) {
      if (temConector(providerId, server.id, { env: terminalEnv, cwd, fileSystem })) porFora.set(server.id, 'conector do claude.ai')
      else if (TAMBEM_PLUGIN.has(server.id) && temPlugin(providerId, server.id, { env: terminalEnv, cwd, fileSystem })) porFora.set(server.id, 'plugin')
    }
    // No Claude, quem tem lista de ferramentas segue com a trava, que alcança a outra cópia.
    const soTrava = (server) => providerId === 'claude' && porFora.has(server.id) && server.ferramentasLiberadas?.length > 0
    const peloPlugin = pedidos.filter((server) => porFora.has(server.id) && !soTrava(server)).map((server) => server.id)
    pedidos = pedidos
      .filter((server) => !peloPlugin.includes(server.id))
      .map((server) => (soTrava(server) ? { ...server, soTrava: porFora.get(server.id) } : server))
    if (yolo) {
      recusa.push(...new Set(pedidos.map(avisoDeSoLeitura).filter(Boolean)))
      pedidos = pedidos.map((server) => (avisoDeSoLeitura(server) ? soLeitura(server) : server))
    }
    // Só aqui, na sessão: o cadastro gravado segue sem as ferramentas que esperam confirmação.
    pedidos = pedidos.map((server) => entregar(comConfirmacao(server, { userData }), sessionId))
    // Sem confirmação a CLI não pergunta nada, e o Codex ainda aceita sozinho a pergunta do próprio
    // servidor: o MCP que a exige entra sem as ferramentas que agem fora.
    const livre = semConfirmacao(pedido) || (providerId === 'codex' && codexNuncaPergunta(terminalEnv, cwd, fileSystem))
    const travados = livre ? pedidos.filter((server) => server.exigeConfirmacao) : []
    pedidos = pedidos.map((server) =>
      travados.includes(server)
        ? { ...server, ferramentasForaDaSessao: [...new Set([...(server.ferramentasForaDaSessao ?? []), ...(server.ferramentasQueAgemFora ?? [])])] }
        : server,
    )
    // O Notion em yolo já disse acima que só lê.
    const semAviso = travados.filter((server) => !(yolo && avisoDeSoLeitura(server)))
    if (semAviso.length) {
      recusa.push(`Sem pedir confirmação, ${semAviso.map((server) => server.nome ?? server.id).join(', ')} entra só para consulta: o que publica, responde, grava ou mexe na live ficou de fora deste agente.`)
    }
    // Sem hook não há trava no Claude: melhor ficar sem o MCP do que entregá-lo inteiro.
    const limitados = providerId === 'claude' ? pedidos.filter((server) => server.ferramentasLiberadas?.length > 0).map((server) => server.id) : []
    const semTrava = limitados.length > 0 && hooksDesligados(terminalEnv, cwd, fileSystem) ? limitados : []
    const porForaNoClaude = pedidos.filter((server) => server.soTrava)
    pedidos = pedidos.filter((server) => !semTrava.includes(server.id))
    const naoEntregues = semTrava.filter((id) => !porForaNoClaude.some((server) => server.id === id))
    if (naoEntregues.length > 0) {
      recusa.push(`Não entregue ao Claude: a configuração dele desliga os hooks (disableAllHooks), e sem eles não dá para deixar só para consulta: ${naoEntregues.join(', ')}.`)
    }
    for (const { id, soTrava: caminho } of porForaNoClaude) {
      recusa.push(
        semTrava.includes(id)
          ? `${id}: o ${caminho} segue ligado sem as travas do app, porque a configuração do Claude desliga os hooks (disableAllHooks).`
          : `${id}: já chega ao Claude pelo ${caminho}. O app não liga um segundo, e as travas dele valem para esse.`,
      )
    }
    const semNada = { args: [], env: {}, ignorados: peloPlugin, dispose: () => {} }
    const comRecusa = (resultado) => {
      const aviso = [...recusa, resultado.aviso].filter(Boolean).join(' ')
      return aviso ? { ...resultado, aviso } : resultado
    }
    if (pedidos.length === 0) return peloPlugin.length > 0 || recusa.length > 0 ? comRecusa(semNada) : null

    const safeName = sessionFileName(sessionId)
    const fechar = () => pedidos.forEach((server) => server.aoFechar?.())
    if (providerId === 'gemini') {
      const pronto = buildGeminiHome({ servers: pedidos, env: terminalEnv, root: geminiHomes, name: safeName, fileSystem })
      const dispose = () => {
        fechar()
        pronto.dispose?.()
      }
      return comRecusa({ ...semNada, ...pronto, env: { ...pronto.env, ...semProxyLocal(pedidos, terminalEnv) }, dispose, ignorados: [...peloPlugin, ...(pronto.ignorados ?? [])] })
    }

    const daPessoa = providerId === 'codex' ? codexConfigNames(terminalEnv, cwd, fileSystem) : new Set()
    const repetido = (server) => nomesNaConfig(server).some((nome) => daPessoa.has(nome))
    const ignorados = [...peloPlugin, ...pedidos.filter(repetido).map((server) => server.id)]
    // Vale também para o conector que fica no lugar da cópia do app.
    const confirmar = providerId === 'claude' ? regrasDeConfirmacao(pedidos) : []
    const peloConector =
      providerId === 'claude'
        ? pedidos.filter((server) => server.conectorClaude && conectorDoClaude(server.conectorClaude, terminalEnv, cwd, fileSystem))
        : []
    const extra = {
      ...(confirmar.length > 0 ? { confirmar } : {}),
      ...(peloConector.length > 0
        ? {
            aviso: `${peloConector.map((server) => server.nome).join(', ')}: este Claude já usa o conector do claude.ai, então o app não entregou outra cópia. Para usar a do app, desligue o conector em /mcp e abra o agente de novo.`,
          }
        : {}),
    }
    const servers = pedidos.filter((server) => !repetido(server) && !peloConector.includes(server))
    if (servers.length === 0) return comRecusa({ args: [], env: {}, ignorados, dispose: () => {}, ...extra })

    const file = path.join(sessionsDir, `${safeName}.claude.json`)
    const { args, env, files, perguntar } = providerId === 'claude' ? claudeInjection(servers, file, travas) : codexInjection(servers)
    // Regra `ask` faz o Claude perguntar em qualquer modo, mostrando o que vai ser enviado, mesmo que
    // a pessoa já tenha liberado a ferramenta. Codex e Gemini perguntam por padrão.
    const ask = providerId === 'claude' && !livre ? regrasAsk(servers) : []

    for (const entry of files) {
      fileSystem.mkdirSync(path.dirname(entry.path), { recursive: true })
      fileSystem.writeFileSync(entry.path, entry.content, { encoding: 'utf8', mode: 0o600 })
    }
    const dispose = () => {
      fechar()
      for (const entry of files.filter((item) => !item.permanente)) {
        try {
          fileSystem.unlinkSync(entry.path)
        } catch {
          // Ja apagado (outro spawn da mesma sessao ou limpeza da pasta).
        }
      }
    }
    return comRecusa({ args, env: { ...env, ...semProxyLocal(servers, terminalEnv) }, ignorados, dispose, ...extra, ...(perguntar ? { perguntar } : {}), ...(ask.length ? { ask } : {}) })
  }
}

/** Com um proxy no ambiente, a CLI mandaria a ele também o endereço do app em 127.0.0.1. */
function semProxyLocal(servers, env) {
  const temProxy = ['HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'].some((nome) => env[nome])
  if (!temProxy || !servers.some((server) => server.peloApp)) return {}
  const lista = [env.NO_PROXY || env.no_proxy, '127.0.0.1'].filter(Boolean).join(',')
  return { NO_PROXY: lista, no_proxy: lista }
}

/**
 * O terminal foi aberto sem pedir aprovação (o yolo de cada CLI e o `never` do Codex)? Vale a linha
 * de comando; a configuração própria da CLI não é lida.
 */
function semConfirmacao(args) {
  return args.some((arg) =>
    /^(--yolo|-y|--full-auto|--dangerously-.+|(--permission-mode=)?bypassPermissions|(--approval-mode=)?yolo|(--ask-for-approval=)?never)$|(approval_policy="?never|sandbox_mode="?danger-full-access)/.test(String(arg)),
  )
}

/** Nomes, no Claude, do que um MCP com `exigeConfirmacao` entrega e age fora. */
function regrasAsk(servers) {
  return servers
    .filter((server) => server.exigeConfirmacao)
    .flatMap((server) =>
      (server.ferramentasQueAgemFora ?? [])
        .filter((tool) => !server.ferramentasForaDaSessao?.includes(tool))
        .map((tool) => `mcp__${server.id}__${tool}`),
    )
}

/** `approval_policy = "never"` no config.toml da conta ou do projeto (em qualquer perfil). */
function codexNuncaPergunta(env, cwd, fileSystem) {
  return arquivosDoCodex(env, cwd).some((arquivo) => {
    try {
      return /^\s*approval_policy\s*=\s*["']never["']/m.test(String(fileSystem.readFileSync(arquivo, 'utf8')))
    } catch {
      return false
    }
  })
}

function arquivosDoCodex(env, cwd) {
  const casa = env.CODEX_HOME || path.join(env.USERPROFILE || env.HOME || os.homedir(), '.codex')
  return [path.join(casa, 'config.toml'), ...(cwd ? [path.join(cwd, '.codex', 'config.toml')] : [])]
}

/** Sem como pedir o sim nesta CLI, o que pede confirmação vira ferramenta fora da sessão. */
function semOQuePedeConfirmacao(server) {
  if (!server.confirmacao) return server
  return { ...server, ferramentasForaDaSessao: [...(server.ferramentasForaDaSessao ?? []), ...server.confirmacao.ferramentas] }
}

/** Nomes completos, no Claude, do que pede o sim: no MCP do app, no conector que o substitui e no plugin de mesmo nome. */
function regrasDeConfirmacao(servers) {
  return servers
    .filter((server) => server.confirmacao)
    .map(({ id, conectorClaude, confirmacao, ferramentasLivres }) => {
      // O plugin oficial (ex.: figma@claude-plugins-official) traz o mesmo servidor com o próprio prefixo.
      const prefixos = [id, ...(conectorClaude ? [conectorClaude.replace(/[^A-Za-z0-9_-]/g, '_')] : []), `plugin_${id}_${id}`]
      return {
        ferramentas: prefixos.flatMap((prefixo) => confirmacao.ferramentas.map((tool) => `mcp__${prefixo}__${tool}`)),
        padroes: confirmacao.padroes ?? {},
        aviso: confirmacao.aviso,
        // Lista fechada: o hook recusa, em cada um destes servidores, o que não é livre nem pede o sim.
        ...(ferramentasLivres ? { fechada: { servidores: prefixos.map((prefixo) => `mcp__${prefixo}`), livres: ferramentasLivres } } : {}),
      }
    })
}

/** O Claude deste ambiente já tem o conector do claude.ai, ligado nesta pasta? */
function conectorDoClaude(nome, env, cwd, fileSystem) {
  if (env.ENABLE_CLAUDEAI_MCP_SERVERS === 'false') return false
  let config
  try {
    config = JSON.parse(fileSystem.readFileSync(configPath('claude', { env }), 'utf8'))
  } catch {
    return false
  }
  // shortcut: o registro da CLI é "já conectou alguma vez"; conector tirado no site continua contando.
  // Trocar quando a CLI disser num arquivo quais estão ativos.
  if (!config?.claudeAiMcpEverConnected?.includes?.(nome)) return false
  // Desligado no `/mcp` desta pasta (ou de uma acima, que o Claude guarda pela raiz do projeto).
  for (let pasta = String(cwd ?? '').replace(/\\/g, '/'); pasta; pasta = pasta.slice(0, Math.max(pasta.lastIndexOf('/'), 0))) {
    if (config.projects?.[pasta]?.disabledMcpServers?.includes(nome)) return false
  }
  return true
}

/**
 * Nomes de servidor MCP que a configuracao do Codex ja declara (a da conta e a do projeto). O `-c`
 * mescla campo a campo com eles: medido que transporte diferente impede o Codex de abrir, e no mesmo
 * transporte o token da pessoa seguiria para a url do app. Nome repetido, entao, nao e injetado.
 */
function codexConfigNames(env, cwd, fileSystem) {
  const nomes = new Set()
  for (const arquivo of arquivosDoCodex(env, cwd)) {
    let conteudo
    try {
      conteudo = fileSystem.readFileSync(arquivo, 'utf8')
    } catch {
      continue
    }
    // shortcut: le cabecalhos e chaves por linha, sem parser TOML; uma tabela inline
    // `mcp_servers = { ... }` escapa. Trocar por um parser se isso aparecer.
    let tabela = ''
    for (const linha of String(conteudo).split(/\r?\n/)) {
      const cabecalho = linha.match(/^\s*\[+\s*([^\]]+?)\s*\]+/)
      if (cabecalho) tabela = cabecalho[1]
      const chave = cabecalho ? null : linha.match(/^\s*([^#=\s][^=]*?)\s*=/)
      const caminho = cabecalho ? tabela : chave ? [tabela, chave[1]].filter(Boolean).join('.') : ''
      const nome = caminho.match(/^mcp_servers\s*\.\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/)
      if (nome) nomes.add(nome[1] ?? nome[2] ?? nome[3])
    }
  }
  return nomes
}

module.exports = { createMcpInjection, claudeInjection, codexConfigNames, codexInjection, temConector, temPlugin, TAMBEM_PLUGIN }
