'use strict'

/**
 * E2E da retomada de conversa no app EMPACOTADO, com o Claude Code e o Codex reais.
 *
 * Roda no job `.github/workflows/retomada-e2e-empacotado.yml`. Semeia o canvas
 * com um cartão por desfecho, dirige o app por `felixo devtools --packaged` e
 * falha (saída 1) se algum desfecho divergir do esperado.
 * Nenhum desfecho pede conta: sem CLAUDE_CODE_OAUTH_TOKEN o Claude usa uma
 * credencial de mentira (ver `prepararClaude`) e os cartões do Codex rodam num
 * CODEX_HOME próprio do teste e numa conta criada pelo app, os dois com o
 * provedor de `configuracaoCodex`. O `cartoes.json` diz em
 * `credencialClaude` com qual credencial o Claude rodou.
 *
 *   node scripts/retomada-e2e-empacotado.cjs --exe <app> --config-dir <pasta> --out <pasta>
 *
 * O ambiente (CLAUDE_CONFIG_DIR, CLAUDE_CODE_OAUTH_TOKEN) é o do processo: o app
 * e a CLI herdam daqui. O token nunca é escrito em disco nem impresso. O CODEX_HOME
 * do processo é sempre trocado pelo do teste: o perfil real do Codex não é tocado.
 */

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')
const { readState } = require('../electron/cli/felixo-devtools.cjs')
const { getProfileDir } = require('../electron/services/cli-account-profiles.cjs')

const FELIXO_CLI = path.join(__dirname, '..', 'electron', 'cli', 'felixo.cjs')
const DIA_MS = 24 * 60 * 60 * 1000
const TITULO_CLAUDE = 'Conversa antiga do bloco E2E'
const TITULO_CODEX = 'Conversa antiga do Codex E2E'
const TITULO_CONTA = 'Conversa da conta do Codex E2E'

/**
 * Sem o secret (vazio é o que o CI entrega), o Claude ganha o mesmo arranjo do Codex: credencial de
 * mentira e um endereço local sem ninguém ouvindo. A CLI retoma a conversa do disco sem conta, porque o
 * E2E não envia mensagem. Uma chave real que esteja no ambiente sai. Devolve qual credencial vale.
 */
function prepararClaude(env) {
  if (env.CLAUDE_CODE_OAUTH_TOKEN) return 'token do secret'
  delete env.ANTHROPIC_API_KEY
  delete env.CLAUDE_CODE_OAUTH_TOKEN
  Object.assign(env, { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', ANTHROPIC_AUTH_TOKEN: 'e2e-sem-conta', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
  return 'de mentira, sem conta'
}

/** Mesma regra do Claude Code para a pasta de projetos: tudo que não é letra/dígito vira "-". */
function codificarPasta(cwd) {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-')
}

/** `.claude.json` com onboarding feito e pasta confiada: sem isso a CLI abre o onboarding antes do --resume. */
function configuracaoClaude(pastas) {
  return {
    hasCompletedOnboarding: true,
    theme: 'dark',
    // O Claude grava e procura a pasta confiada com "/", também no Windows.
    projects: Object.fromEntries(pastas.map((pasta) => [pasta.replaceAll('\\', '/'), { hasTrustDialogAccepted: true, allowedTools: [] }])),
  }
}

/** Conversa mínima no formato do Claude Code, datada de `diasAtras`. */
function escreverConversa({ configDir, cwd, sessionId, titulo, diasAtras }) {
  const dir = path.join(configDir, 'projects', codificarPasta(cwd))
  fs.mkdirSync(dir, { recursive: true })
  const quando = new Date(Date.now() - diasAtras * DIA_MS)
  const linha = {
    parentUuid: null, isSidechain: false, userType: 'external', cwd, sessionId, version: '2.1.283',
    type: 'user', message: { role: 'user', content: titulo }, uuid: randomUUID(), timestamp: quando.toISOString(),
  }
  const arquivo = path.join(dir, `${sessionId}.jsonl`)
  fs.writeFileSync(arquivo, `${JSON.stringify(linha)}\n`)
  fs.utimesSync(arquivo, quando, quando)
  return arquivo
}

function listarConversas(configDir, cwd) {
  const dir = path.join(configDir, 'projects', codificarPasta(cwd))
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort() : []
}

/**
 * `config.toml` do CODEX_HOME do teste. Sem conta, o Codex mostra a tela de login antes de olhar o ID
 * do `resume`; um provedor de modelo próprio não pede login. O endereço é local e sem ninguém ouvindo:
 * o E2E não envia mensagem. A pasta confiada evita a pergunta de confiança. Sem o daemon nem os plugins
 * o teste não deixa processo rodando (com uma cópia de ~500 MB do Codex) nem baixa nada.
 */
function configuracaoCodex(pastas) {
  return [
    'check_for_update_on_startup = false',
    'model_provider = "e2e-sem-conta"',
    '[model_providers.e2e-sem-conta]',
    'name = "e2e-sem-conta"',
    'base_url = "http://127.0.0.1:9/v1"',
    'wire_api = "responses"',
    '[features]',
    'daemon_auto_start = false',
    'plugins = false',
    ...[...new Set(pastas)].flatMap((pasta) => [`[projects.${JSON.stringify(pasta)}]`, 'trust_level = "trusted"']),
    '',
  ].join('\n')
}

/** Conversa mínima no formato de rollout do Codex, datada de `diasAtras`. */
function escreverConversaCodex({ codexHome, cwd, sessionId, titulo, diasAtras }) {
  const quando = new Date(Date.now() - diasAtras * DIA_MS)
  const timestamp = quando.toISOString()
  const dir = path.join(codexHome, 'sessions', ...timestamp.slice(0, 10).split('-'))
  fs.mkdirSync(dir, { recursive: true })
  const linhas = [
    { timestamp, type: 'session_meta', payload: { id: sessionId, timestamp, cwd, originator: 'codex_cli_rs', cli_version: '0.180.0', source: 'cli' } },
    { timestamp, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: titulo }] } },
    { timestamp, type: 'event_msg', payload: { type: 'user_message', message: titulo, images: [], local_images: [], text_elements: [] } },
  ]
  const arquivo = path.join(dir, `rollout-${timestamp.slice(0, 19).replaceAll(':', '-')}-${sessionId}.jsonl`)
  fs.writeFileSync(arquivo, linhas.map((linha) => `${JSON.stringify(linha)}\n`).join(''))
  fs.utimesSync(arquivo, quando, quando)
  return arquivo
}

function listarConversasCodex(codexHome) {
  const dir = path.join(codexHome, 'sessions')
  return fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.jsonl')).sort() : []
}

function noTerminal(id, indice, { cwd, agentCwd = cwd, sessionId, provider = 'claude', extra = {} }) {
  return {
    id,
    type: 'terminal',
    // Cinco por linha: bloco fora da tela não é montado, e sem montar o terminal não abre.
    position: { x: 40 + (indice % 5) * 420, y: 60 + Math.floor(indice / 5) * 360 },
    width: 400,
    height: 320,
    data: {
      command: provider,
      cwd,
      label: id,
      // A conversa nasceu na conta do bloco: sem isso o app para em "outra conta" e nunca confere se ela existe.
      agentSession: { version: 1, provider, sessionId, cwd: agentCwd, capturedAt: Date.now() - 3 * DIA_MS, accountId: extra.accountId },
      sessionStartedAt: Date.now() - 3 * DIA_MS,
      ...extra,
    },
  }
}

/** `contaCodex` é o id de uma conta criada no app; sem ele, o cartão dela fica de fora. */
function montarCenario({ projeto, movido, ids, contaCodex }) {
  return [
    noTerminal('e2e-ausente', 0, { cwd: projeto, sessionId: ids.ausente }),
    noTerminal('e2e-disco', 1, { cwd: projeto, sessionId: ids.disco }),
    // A conversa nasceu em `projeto`; o bloco aponta para `movido`.
    noTerminal('e2e-movido', 2, { cwd: movido, agentCwd: projeto, sessionId: ids.movido }),
    noTerminal('e2e-conta', 3, { cwd: projeto, sessionId: ids.conta, extra: { accountId: 'conta-removida-e2e', providerId: 'claude', accountMode: 'pinned' } }),
    noTerminal('e2e-gemini', 4, { cwd: projeto, sessionId: ids.gemini, provider: 'gemini' }),
    noTerminal('e2e-codex-ausente', 5, { cwd: projeto, sessionId: ids['codex-ausente'], provider: 'codex' }),
    noTerminal('e2e-codex-disco', 6, { cwd: projeto, sessionId: ids['codex-disco'], provider: 'codex' }),
    ...(contaCodex ? [noTerminal('e2e-codex-conta', 7, { cwd: projeto, sessionId: ids['codex-conta'], provider: 'codex', extra: { accountId: contaCodex, providerId: 'codex', accountMode: 'pinned' } })] : []),
  ]
}

function devtools(args, { tolerar = false } = {}) {
  const r = spawnSync(process.execPath, [FELIXO_CLI, 'devtools', ...args], { encoding: 'utf8', env: process.env, timeout: 120_000 })
  if (r.status !== 0 && !tolerar) throw new Error(`devtools ${args[0]} falhou (${r.status}): ${(r.stderr || r.stdout || '').slice(0, 400)}`)
  return (r.stdout || '').trim()
}

const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function esperar(descricao, leitura, ok, prazoMs) {
  const limite = Date.now() + prazoMs
  let ultimo
  while (Date.now() < limite) {
    try { ultimo = leitura(); if (ok(ultimo)) return ultimo } catch (erro) { ultimo = String(erro.message) }
    await dormir(2000)
  }
  throw new Error(`Desfecho não chegou em ${prazoMs / 1000}s: ${descricao}. Último valor: ${JSON.stringify(ultimo).slice(0, 300)}`)
}

// `eval` imprime a string crua quando a expressão devolve string.
const lerNos = () => JSON.parse(devtools(['eval', 'window.felixo.canvas.list().then((r) => JSON.stringify(r.nodes))']) || '[]')
const dadosDe = (nos, id) => nos.find((n) => n.id === id)?.data
// Texto de um bloco (ou de uma parte dele) como está na tela.
const textoDoBloco = (id, parte = '') => devtools(['eval', `document.querySelector('.react-flow__node[data-id="${id}"] ${parte}')?.textContent ?? ''`]).replace(/\s+/g, ' ')

function conferirRetomadaExata(nos, id, sessionId, novas) {
  const dados = dadosDe(nos, id)
  if (dados.agentSession?.sessionId !== sessionId) throw new Error(`${id}: a conversa no disco trocou de ID`)
  if (dados.resumeFailure) throw new Error(`${id}: a conversa no disco registrou falha: ${JSON.stringify(dados.resumeFailure)}`)
  if (dados.previousAgentSession) throw new Error(`${id}: a conversa no disco ganhou previousAgentSession`)
  if (novas.length) throw new Error(`${id}: a retomada criou conversa nova: ${novas.join(', ')}`)
}

function argumento(nome) {
  const i = process.argv.indexOf(nome)
  return i > 0 ? process.argv[i + 1] : ''
}

async function principal() {
  const exe = argumento('--exe')
  const configDir = argumento('--config-dir')
  const out = argumento('--out')
  if (!exe || !configDir || !out) throw new Error('uso: --exe <app> --config-dir <pasta> --out <pasta>')
  const credencialClaude = prepararClaude(process.env)
  fs.mkdirSync(out, { recursive: true })

  // Caminho real: a CLI procura a confiança e a conversa pela pasta em que se vê. No macOS o temporário é
  // um link (/var → /private/var) e no runner do Windows vem no formato curto (RUNNER~1).
  const raiz = apagarAoSair(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-retomada-'))))
  const projeto = path.join(raiz, 'projeto')
  const movido = path.join(raiz, 'projeto-movido')
  fs.mkdirSync(projeto)
  fs.mkdirSync(movido)
  const ids = { ausente: randomUUID(), disco: randomUUID(), vizinha: randomUUID(), movido: randomUUID(), conta: randomUUID(), gemini: randomUUID(), 'codex-ausente': randomUUID(), 'codex-disco': randomUUID(), 'codex-conta': randomUUID() }

  fs.mkdirSync(configDir, { recursive: true })
  fs.writeFileSync(path.join(configDir, '.claude.json'), JSON.stringify(configuracaoClaude([projeto, movido])))
  escreverConversa({ configDir, cwd: projeto, sessionId: ids.disco, titulo: TITULO_CLAUDE, diasAtras: 3 })
  escreverConversa({ configDir, cwd: projeto, sessionId: ids.vizinha, titulo: 'Conversa vizinha mais nova', diasAtras: 1 })
  const antes = listarConversas(configDir, projeto)

  // Pasta curta: o TUI do Codex abre um socket dentro do CODEX_HOME e falha com SUN_LEN se o caminho
  // for longo (o /tmp evita a pasta temporária do macOS, que passa do limite).
  const codexHome = fs.mkdtempSync(path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', 'cx-'))
  process.env.CODEX_HOME = codexHome
  fs.writeFileSync(path.join(codexHome, 'config.toml'), configuracaoCodex([projeto]))
  escreverConversaCodex({ codexHome, cwd: projeto, sessionId: ids['codex-disco'], titulo: TITULO_CODEX, diasAtras: 3 })
  const antesCodex = listarConversasCodex(codexHome)

  const resultado = { passos: [], credencialClaude, cartoes: {} }
  const registrar = (nome) => resultado.passos.push(nome)
  try {
    devtools(['launch', '--packaged', exe, '--timeout', '60000'])
    // A pasta da conta do app é longa (passa do limite do socket do Codex): o bloco sobe com `--no-daemon`.
    const contaCodex = devtools(['eval', "window.felixo.cliAccounts.create({ providerId: 'codex', label: 'Conta E2E' }).then((r) => r.account?.id ?? r.message)"])
    const pastaDaConta = getProfileDir(readState().userData, 'codex', contaCodex)
    fs.writeFileSync(path.join(pastaDaConta, 'config.toml'), configuracaoCodex([projeto]))
    escreverConversaCodex({ codexHome: pastaDaConta, cwd: projeto, sessionId: ids['codex-conta'], titulo: TITULO_CONTA, diasAtras: 3 })
    const antesConta = listarConversasCodex(pastaDaConta)
    const nos = montarCenario({ projeto, movido, ids, contaCodex })
    devtools(['eval', `(async () => { const b = window.felixo.canvas; await b.clear(); for (const n of ${JSON.stringify(nos)}) { const r = await b.save(n); if (!r?.ok) throw new Error(r?.message || n.id) } setTimeout(() => location.reload(), 100); return 'ok' })()`])
    registrar('canvas semeado')

    // Conversa ausente: a CLI recusa o ID, a faixa aparece e a falha fica persistida.
    // Lê só a falha: se a CLI pedir login antes de conferir o ID, a mensagem de erro mostra reason=auth.
    const falhaDoAusente = () => dadosDe(lerNos(), 'e2e-ausente')?.resumeFailure ?? null
    await esperar('resumeFailure=expired na conversa ausente', falhaDoAusente, (f) => f?.reason === 'expired', 120_000)
    registrar('ausente: resumeFailure=expired persistida')

    // A faixa do Gemini só sai depois que o app confere a versão das CLIs, o que no Windows demora mais.
    const frases = ['A CLI não encontrou a conversa', 'A conversa nasceu em outra pasta', 'Retomada pelo ID indisponível nesta versão do Gemini CLI', 'A conta selecionada não existe mais']
    const faltando = () => {
      const texto = devtools(['text'])
      return frases.filter((frase) => !texto.includes(frase))
    }
    await esperar('as faixas de cada bloco na tela (o último valor é o que faltou)', faltando, (lista) => lista.length === 0, 120_000)
    registrar('faixas: ausente, projeto movido, Gemini e conta removida')

    // Codex, conversa ausente: mesma faixa, no bloco dele.
    const falhaDoCodex = () => dadosDe(lerNos(), 'e2e-codex-ausente')?.resumeFailure ?? null
    await esperar('resumeFailure=expired na conversa ausente do Codex', falhaDoCodex, (f) => f?.reason === 'expired', 120_000)
    await esperar('faixa no bloco do Codex ausente', () => textoDoBloco('e2e-codex-ausente'), (t) => t.includes('A CLI não encontrou a conversa'), 30_000)
    registrar('codex ausente: resumeFailure=expired persistida e faixa no bloco')

    // Conversa no disco: o redesenho no terminal prova que a CLI leu o arquivo e rodou a retomada pelo ID. O último
    // cartão é o da conta própria do Codex, com a pasta longa dela.
    for (const [cli, id, titulo] of [['Claude', 'e2e-disco', TITULO_CLAUDE], ['Codex', 'e2e-codex-disco', TITULO_CODEX], ['Codex da conta', 'e2e-codex-conta', TITULO_CONTA]]) {
      await esperar(`conversa do disco redesenhada pelo ${cli}`, () => textoDoBloco(id, '.felixo-node-preview .font-mono'), (t) => t.includes(titulo), 120_000)
    }

    // Conversa no disco: retomada exata, sem falha, sem conversa nova e sem trocar o ID.
    await dormir(20_000)
    const lidos = lerNos()
    conferirRetomadaExata(lidos, 'e2e-disco', ids.disco, listarConversas(configDir, projeto).filter((f) => !antes.includes(f)))
    registrar('disco: conversa redesenhada, mesmo ID, sem falha, sem conversa nova')
    conferirRetomadaExata(lidos, 'e2e-codex-disco', ids['codex-disco'], listarConversasCodex(codexHome).filter((f) => !antesCodex.includes(f)))
    registrar('codex disco: conversa redesenhada, mesmo ID, sem falha, sem conversa nova')
    conferirRetomadaExata(lidos, 'e2e-codex-conta', ids['codex-conta'], listarConversasCodex(pastaDaConta).filter((f) => !antesConta.includes(f)))
    registrar('codex conta própria: conversa da conta redesenhada, mesmo ID, sem falha, sem conversa nova')

    // Os cartões que a faixa bloqueia não podem ter trocado de conversa.
    for (const chave of ['movido', 'conta', 'gemini', 'codex-ausente']) {
      if (dadosDe(lidos, `e2e-${chave}`).agentSession?.sessionId !== ids[chave]) throw new Error(`e2e-${chave} trocou de ID`)
    }
    registrar('movido, conta removida, Gemini e Codex ausente: ID inalterado')
    resultado.cartoes = Object.fromEntries(lidos.map((n) => [n.id, { ...n.data, accountId: n.data.accountId ? '[conta de teste]' : undefined }]))

    // Recarregar a interface não pode perder o desfecho.
    devtools(['eval', 'setTimeout(() => location.reload(), 100)'], { tolerar: true })
    await dormir(15_000)
    const recarregados = lerNos()
    for (const id of ['e2e-ausente', 'e2e-codex-ausente']) {
      if (dadosDe(recarregados, id)?.resumeFailure?.reason !== 'expired') throw new Error(`${id}: a falha da conversa ausente não sobreviveu ao reload`)
    }
    registrar('reload: desfecho preservado')
  } finally {
    devtools(['screenshot', '--out', path.join(out, 'canvas.png')], { tolerar: true })
    fs.writeFileSync(path.join(out, 'cartoes.json'), JSON.stringify(resultado, null, 2))
    devtools(['quit'], { tolerar: true })
  }
  console.log(`E2E da retomada: ${resultado.passos.length} desfechos conferidos (credencial do Claude: ${credencialClaude})`)
  for (const passo of resultado.passos) console.log(`  ok  ${passo}`)
}

module.exports = { codificarPasta, configuracaoClaude, configuracaoCodex, escreverConversa, escreverConversaCodex, listarConversas, listarConversasCodex, montarCenario, prepararClaude }

if (require.main === module) {
  principal().catch((erro) => { console.error(`FALHOU: ${erro.message}`); process.exit(1) })
}
