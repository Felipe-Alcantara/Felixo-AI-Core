require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { removeTreeSync } = require('../../scripts/build-output.cjs')
const { GOOGLE_SEM_CONFIRMACAO, googlePermissions, readGmailComEnvio, registerGoogleIpc } = require('./claude-google-connectors.cjs')

// `tools/list` gravados: o conector Gmail do claude.ai (30, lido numa sessão do Claude Code em
// 22/12/2026) e o servidor oficial na página do Google (10, lida em 15/10/2026).
const DO_CONECTOR = `apply_sensitive_message_label apply_sensitive_thread_label create_draft create_label delete_draft delete_label
  download_gmail_attachment forward get_draft get_message get_thread label_message label_thread list_drafts list_labels
  mark_message_spam mark_thread_spam reply search_threads send_message trash_message trash_thread unlabel_message
  unlabel_thread unmark_message_spam unmark_thread_spam untrash_message untrash_thread update_draft update_label`.split(/\s+/)
const DO_GOOGLE = 'create_draft get_message get_thread label_message label_thread list_drafts list_labels search_threads unlabel_message unlabel_thread'.split(' ')

// Idem para o Drive (15, do conector na mesma sessão, iguais aos da página do Google) e a Agenda
// (9, da página do Google atualizada em 24/11/2026).
const DO_DRIVE = `copy_file create_file download_file_content get_file_metadata get_file_permissions get_shared_drive_metadata
  list_file_revisions list_recent_files list_shared_drives read_file_content request_access search_files share_file
  trash_file update_file`.split(/\s+/)
const DA_AGENDA = 'create_event delete_event get_event list_calendars list_events respond_to_event search_events suggest_time update_event'.split(' ')

const ENVIAM = ['forward', 'reply', 'send_message']
const SO_LEEM = ['download_gmail_attachment', 'get_draft', 'get_message', 'get_thread', 'list_drafts', 'list_labels', 'search_threads']

/** O curinga como o Claude Code o lê (conferido com a CLI 2.1.355 contra uma API de mentira). */
const casa = (regras = [], nome, conector = 'Gmail') =>
  regras.some((regra) => new RegExp(`^${regra.replaceAll('*', '.*')}$`).test(`mcp__claude_ai_${conector}__${nome}`))
const quais = (regras, nomes = DO_CONECTOR, conector) => nomes.filter((nome) => casa(regras, nome, conector)).sort()

test('só leitura e rascunho (padrão): enviar não é entregue, escrever pergunta e ler passa direto', () => {
  const { deny, ask } = googlePermissions(false)
  assert.equal(DO_CONECTOR.length, 30)
  assert.deepEqual(quais(deny), ENVIAM)
  assert.deepEqual(quais([...deny, ...ask]), DO_CONECTOR.filter((nome) => !SO_LEEM.includes(nome)).sort())
  assert.deepEqual(quais([...deny, ...ask], DO_GOOGLE), DO_GOOGLE.filter((nome) => !SO_LEEM.includes(nome)).sort())
  // O que o Gmail chama de outro jeito continua barrado pelo verbo.
  assert.ok(casa(deny, 'send_draft'))
})

test('com envio: nada é negado, e enviar, apagar e rascunhar perguntam', () => {
  const { deny, ask } = googlePermissions(true)
  assert.equal(deny, undefined)
  assert.deepEqual(quais(ask), DO_CONECTOR.filter((nome) => !SO_LEEM.includes(nome)).sort())
})

test('sem tela: nada que envie ou mude a caixa é entregue', () => {
  const negadas = GOOGLE_SEM_CONFIRMACAO.replace('--disallowedTools=', '').split(',')
  assert.deepEqual(quais(negadas), DO_CONECTOR.filter((nome) => !SO_LEEM.includes(nome)).sort())
})

test('Drive e Agenda: o que escreve ou age fora pergunta no terminal e não é entregue sem tela', () => {
  const semTela = GOOGLE_SEM_CONFIRMACAO.replace('--disallowedTools=', '').split(',')
  const escritas = {
    Google_Drive: [DO_DRIVE, ['copy_file', 'create_file', 'request_access', 'share_file', 'trash_file', 'update_file']],
    Google_Calendar: [DA_AGENDA, ['create_event', 'delete_event', 'respond_to_event', 'update_event']],
  }
  for (const [conector, [todas, esperadas]] of Object.entries(escritas)) {
    for (const comEnvio of [false, true]) {
      const { deny, ask } = googlePermissions(comEnvio)
      assert.deepEqual(quais(ask, todas, conector), esperadas, conector)
      assert.deepEqual(quais(deny, todas, conector), [], conector)
    }
    assert.deepEqual(quais(semTela, todas, conector), esperadas, conector)
  }
})

test('contas com Drive ou Agenda ligados: só o que a CLI registrou, com login claude.ai e sem pedir login de novo', () => {
  const casaFalsa = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-conectores-'))
  const gravar = (pasta, nome, dado) => {
    fs.mkdirSync(pasta, { recursive: true })
    fs.writeFileSync(path.join(pasta, nome), typeof dado === 'string' ? dado : JSON.stringify(dado))
  }
  const conta = (ligados) => ({ oauthAccount: { accountUuid: 'falsa' }, claudeAiMcpEverConnected: ligados })
  const AMBOS = ['claude.ai Google Drive', 'claude.ai Google Calendar']
  try {
    // Login do sistema: `.claude.json` na home, cache em `.claude`. A Agenda está pedindo login.
    gravar(casaFalsa, '.claude.json', conta(AMBOS))
    gravar(path.join(casaFalsa, '.claude'), 'mcp-needs-auth-cache.json', { 'claude.ai Google Calendar': { timestamp: 1 } })
    const pastas = { trabalho: conta(AMBOS), chave: conta(AMBOS), sair: { claudeAiMcpEverConnected: AMBOS }, quebrada: '{' }
    for (const [nome, dado] of Object.entries(pastas)) gravar(path.join(casaFalsa, nome), '.claude.json', dado)

    const envs = {
      null: {},
      trabalho: { CLAUDE_CONFIG_DIR: path.join(casaFalsa, 'trabalho') },
      chave: { CLAUDE_CONFIG_DIR: path.join(casaFalsa, 'chave'), ANTHROPIC_API_KEY: 'x' },
      sair: { CLAUDE_CONFIG_DIR: path.join(casaFalsa, 'sair') },
      quebrada: { CLAUDE_CONFIG_DIR: path.join(casaFalsa, 'quebrada') },
    }
    const canais = new Map()
    registerGoogleIpc({
      ipcMain: { handle: (canal, acao) => canais.set(canal, acao) },
      listClaudeAccounts: () => ['trabalho', 'chave', 'sair', 'quebrada', 'sumida'].map((id) => ({ id, label: id })),
      claudeEnv: (id) => {
        if (id === 'sumida') throw new Error('conta removida')
        return envs[id]
      },
      homeDir: casaFalsa,
    })

    assert.deepEqual(canais.get('google:contas-conectadas')(), {
      ok: true,
      contas: { drive: ['Login do sistema', 'trabalho'], agenda: ['trabalho'] },
    })
  } finally {
    removeTreeSync(casaFalsa)
  }
})

test('a escolha nasce desligada, só liga com true e o IPC recusa o que não é booleano', () => {
  const guardado = new Map()
  const settingsRepository = { get: (chave) => guardado.get(chave), set: (chave, valor) => guardado.set(chave, valor) }
  const canais = new Map()
  registerGoogleIpc({ ipcMain: { handle: (canal, acao) => canais.set(canal, acao) }, settingsRepository })
  assert.equal(canais.get('gmail:get-com-envio')().comEnvio, false)
  assert.equal(canais.get('gmail:set-com-envio')({}, 'sim').ok, false)
  assert.equal(readGmailComEnvio(settingsRepository), false)
  canais.get('gmail:set-com-envio')({}, true)
  assert.equal(readGmailComEnvio(settingsRepository), true)
  assert.equal(readGmailComEnvio({ get: () => { throw new Error('banco fechado') } }), false)
})
