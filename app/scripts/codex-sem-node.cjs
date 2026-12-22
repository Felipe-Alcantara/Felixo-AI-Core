'use strict'

/**
 * Prova, no app INSTALADO, que o Codex abre num Windows sem Node.
 *
 * O `windows-latest` traz Node, então o `codex.cmd` do npm funciona nele e os outros jobs não veem o
 * `Error: stdin is not a terminal` de quem não tem Node. Aqui o app sobe com o PATH sem Node (e com
 * `ProgramFiles` numa pasta vazia, porque o app acrescenta `Program Files\nodejs` sozinho), instala as
 * CLIs como na primeira abertura e abre o Codex pelo mesmo `pty.spawn` do bloco do canvas. Depois
 * apaga o `native-bin\codex.cmd` e abre de novo: esse controle negativo PRECISA falhar, senão a prova
 * não está olhando para o que devia.
 *
 * Uso: node scripts/codex-sem-node.cjs <Felixo AI Core.exe> [pasta-de-evidência]
 * Só no Windows. Usa a rede (registry do npm) e um perfil isolado.
 * Saída: 0 provado; 1 o Codex não abriu, ou o controle não reprovou; 2 não deu para provar.
 */

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: esperar } = require('node:timers/promises')
const { stripVTControlCharacters } = require('node:util')
const { connect, readState } = require('../electron/cli/felixo-devtools.cjs')
const { removeTreeSync } = require('./build-output.cjs')

const APP_DIR = path.resolve(__dirname, '..')
const FELIXO_CLI = path.join(APP_DIR, 'electron', 'cli', 'felixo.cjs')
const PRAZO_DA_INSTALACAO_MS = 15 * 60_000
const PRAZO_DA_TELA_MS = 90_000

/** O ambiente de quem não tem Node, com a pasta pessoal e o Codex isolados em `raiz`. */
function ambienteSemNode(base, raiz) {
  const windows = base.SystemRoot || base.SYSTEMROOT || 'C:\\Windows'
  const system32 = path.win32.join(windows, 'System32')
  const pessoa = path.join(raiz, 'pessoa')
  const semNada = path.join(raiz, 'programas')
  const trocas = {
    PATH: [system32, windows, path.win32.join(system32, 'Wbem'), path.win32.join(system32, 'WindowsPowerShell', 'v1.0')].join(';'),
    ProgramFiles: semNada,
    'ProgramFiles(x86)': semNada,
    ProgramW6432: semNada,
    USERPROFILE: pessoa,
    HOME: pessoa,
    APPDATA: path.join(pessoa, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(pessoa, 'AppData', 'Local'),
    CODEX_HOME: path.join(raiz, 'codex'),
    FELIXO_DISABLE_AUTO_UPDATE: '1',
  }
  // O Windows não diferencia `Path` de `PATH`: sai toda grafia antiga, e sai o que mudaria a instalação.
  const fora = new Set(
    [...Object.keys(trocas), 'FELIXO_AUTO_INSTALL_CLIS', 'FELIXO_CLI_PATHS', 'FELIXO_MANAGED_ROOT'].map((nome) => nome.toLowerCase()),
  )
  const herdadas = Object.entries(base).filter(([nome]) => !fora.has(nome.toLowerCase()))
  return { ...Object.fromEntries(herdadas), ...trocas }
}

/** Um provedor local que não existe: a interface abre sem login e nada sai do computador. */
function configDoCodex(projeto) {
  return [
    'model = "gpt-5"',
    'model_provider = "sem-conta"',
    'check_for_update_on_startup = false',
    '[model_providers.sem-conta]',
    'name = "sem-conta"',
    'base_url = "http://127.0.0.1:9/v1"',
    'wire_api = "responses"',
    `[projects.'${projeto}']`,
    'trust_level = "trusted"',
    '',
  ].join('\n')
}

/**
 * O que a saída do terminal diz. Compara sem escapes e sem espaços porque a TUI e o ConPTY pulam
 * colunas com movimento de cursor em vez de escrever o espaço.
 */
function lerTela(saida) {
  const tela = stripVTControlCharacters(String(saida)).replace(/\s+/g, '')
  if (tela.includes('stdinisnotaterminal')) return 'sem-terminal'
  if (tela.includes('OpenAICodex') || tela.includes('WelcometoCodex')) return 'interface'
  return null
}

/** Só é prova se abriu com o atalho E se falhou sem ele pelo motivo que o atalho evita. */
function julgar(comAtalho, semAtalho) {
  if (comAtalho !== 'interface') return `com o atalho nativo o Codex não abriu a interface (${comAtalho})`
  if (semAtalho !== 'sem-terminal') {
    return `o controle não reprovou: sem o atalho nativo veio "${semAtalho}" em vez de "stdin is not a terminal"`
  }
  return null
}

async function abrirCodex(page, sessionId, cwd) {
  const aberto = await page.evaluate(
    (pedido) => {
      window.__telas ??= {}
      window.__telas[pedido.sessionId] = ''
      window.felixo.pty.onData((evento) => {
        if (evento.sessionId === pedido.sessionId) window.__telas[pedido.sessionId] += evento.data
      })
      return window.felixo.pty.spawn({ ...pedido, command: 'codex', cols: 120, rows: 40 })
    },
    { sessionId, cwd },
  )
  if (!aberto?.ok) throw new Error(`o app recusou abrir o terminal: ${aberto?.message}`)

  const prazo = Date.now() + PRAZO_DA_TELA_MS
  let saida = ''
  let veredito = null
  while (!veredito && Date.now() < prazo) {
    await esperar(1000)
    saida = await page.evaluate((id) => window.__telas[id], sessionId)
    veredito = lerTela(saida)
  }
  await page.evaluate((id) => window.felixo.pty.kill({ sessionId: id }), sessionId)
  const tela = stripVTControlCharacters(saida).replace(/\s{3,}/g, '  ').slice(-1500)
  return { veredito: veredito ?? 'sem resposta', tela }
}

async function esperarInstalacao(page, atalho) {
  const prazo = Date.now() + PRAZO_DA_INSTALACAO_MS
  let status = null
  while (Date.now() < prazo) {
    ;({ status } = await page.evaluate(() => window.felixo.cliSetup.getStatus()))
    // O atalho só é gravado depois que a fila inteira de instalação termina.
    if (fs.existsSync(atalho)) break
    if (status.clis.length > 0 && !['checking', 'installing'].includes(status.state)) break
    await esperar(5000)
  }
  return status
}

async function main([executavel, evidencia] = process.argv.slice(2)) {
  if (process.platform !== 'win32' || !executavel) {
    console.error('Uso (só no Windows): node scripts/codex-sem-node.cjs <Felixo AI Core.exe> [pasta-de-evidência]')
    return 2
  }

  // Nome longo (sem `RUNNER~1`): é o caminho que o Codex compara com o projeto confiável.
  const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-codex-sem-node-')))
  const projeto = path.join(raiz, 'projeto')
  const env = ambienteSemNode(process.env, raiz)
  for (const pasta of [projeto, env.ProgramFiles, env.APPDATA, env.LOCALAPPDATA, env.CODEX_HOME]) {
    fs.mkdirSync(pasta, { recursive: true })
  }
  fs.writeFileSync(path.join(env.CODEX_HOME, 'config.toml'), configDoCodex(projeto))

  const devtools = (...args) =>
    execFileSync(process.execPath, [FELIXO_CLI, 'devtools', ...args], { cwd: APP_DIR, env, encoding: 'utf8' })
  const relatorio = {}
  let browser = null
  try {
    devtools('launch', '--packaged', path.resolve(executavel), '--timeout', '120000')
    const sessao = readState()
    const clis = path.join(sessao.userData, 'clis')
    const atalho = path.join(clis, 'native-bin', 'codex.cmd')
    const conexao = await connect(sessao)
    browser = conexao.browser

    const status = await esperarInstalacao(conexao.page, atalho)
    const codex = status?.clis.find((cli) => cli.id === 'codex')
    if (!fs.existsSync(atalho)) {
      console.error(`[codex-sem-node] sem o atalho nativo. Instalação: ${status?.state}; Codex: ${codex?.state} (${codex?.message})`)
      // Instalado e sem atalho é defeito do app; sem instalar, não há o que provar.
      return codex?.state === 'installed' ? 1 : 2
    }
    relatorio.codex = JSON.parse(fs.readFileSync(path.join(clis, 'node_modules', '@openai', 'codex', 'package.json'), 'utf8')).version

    relatorio.comAtalho = await abrirCodex(conexao.page, 'codex-com-atalho', projeto)
    fs.unlinkSync(atalho)
    relatorio.semAtalho = await abrirCodex(conexao.page, 'codex-sem-atalho', projeto)

    console.log(JSON.stringify(relatorio, null, 2))
    const problema = julgar(relatorio.comAtalho.veredito, relatorio.semAtalho.veredito)
    if (problema) {
      console.error(`[codex-sem-node] REPROVADO: ${problema}`)
      return 1
    }
    console.log(`[codex-sem-node] Codex ${relatorio.codex} abre sem Node; sem o atalho nativo, não abre.`)
    return 0
  } finally {
    if (evidencia) {
      fs.mkdirSync(evidencia, { recursive: true })
      fs.writeFileSync(path.join(evidencia, 'codex-sem-node.json'), JSON.stringify(relatorio, null, 2))
    }
    await browser?.close().catch(() => {})
    try {
      devtools('quit')
      removeTreeSync(raiz)
    } catch (error) {
      // O runner é descartado; arquivo preso por um processo que ainda sai não muda o veredito.
      console.warn(`[codex-sem-node] sobrou limpeza: ${error.code ?? error.message}`)
    }
  }
}

if (require.main === module) {
  main().then(
    (codigo) => {
      process.exitCode = codigo
    },
    (error) => {
      console.error(`[codex-sem-node] ${error.stack ?? error}`)
      process.exitCode = 2
    },
  )
}

module.exports = { ambienteSemNode, configDoCodex, julgar, lerTela }
