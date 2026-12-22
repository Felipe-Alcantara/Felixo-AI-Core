const assert = require('node:assert/strict')
const test = require('node:test')

const { GMAIL_SEM_CONFIRMACAO, gmailPermissions, readGmailComEnvio, registerGmailIpc } = require('./claude-gmail-rules.cjs')

// `tools/list` gravados: o conector Gmail do claude.ai (30, lido numa sessão do Claude Code em
// 22/12/2026) e o servidor oficial na página do Google (10, lida em 15/10/2026).
const DO_CONECTOR = `apply_sensitive_message_label apply_sensitive_thread_label create_draft create_label delete_draft delete_label
  download_gmail_attachment forward get_draft get_message get_thread label_message label_thread list_drafts list_labels
  mark_message_spam mark_thread_spam reply search_threads send_message trash_message trash_thread unlabel_message
  unlabel_thread unmark_message_spam unmark_thread_spam untrash_message untrash_thread update_draft update_label`.split(/\s+/)
const DO_GOOGLE = 'create_draft get_message get_thread label_message label_thread list_drafts list_labels search_threads unlabel_message unlabel_thread'.split(' ')

const ENVIAM = ['forward', 'reply', 'send_message']
const SO_LEEM = ['download_gmail_attachment', 'get_draft', 'get_message', 'get_thread', 'list_drafts', 'list_labels', 'search_threads']

/** O curinga como o Claude Code o lê (conferido com a CLI 2.1.355 contra uma API de mentira). */
const casa = (regras = [], nome) =>
  regras.some((regra) => new RegExp(`^${regra.replaceAll('*', '.*')}$`).test(`mcp__claude_ai_Gmail__${nome}`))
const quais = (regras, nomes = DO_CONECTOR) => nomes.filter((nome) => casa(regras, nome)).sort()

test('só leitura e rascunho (padrão): enviar não é entregue, escrever pergunta e ler passa direto', () => {
  const { deny, ask } = gmailPermissions(false)
  assert.equal(DO_CONECTOR.length, 30)
  assert.deepEqual(quais(deny), ENVIAM)
  assert.deepEqual(quais([...deny, ...ask]), DO_CONECTOR.filter((nome) => !SO_LEEM.includes(nome)).sort())
  assert.deepEqual(quais([...deny, ...ask], DO_GOOGLE), DO_GOOGLE.filter((nome) => !SO_LEEM.includes(nome)).sort())
  // O que o Gmail chama de outro jeito continua barrado pelo verbo.
  assert.ok(casa(deny, 'send_draft'))
})

test('com envio: nada é negado, e enviar, apagar e rascunhar perguntam', () => {
  const { deny, ask } = gmailPermissions(true)
  assert.equal(deny, undefined)
  assert.deepEqual(quais(ask), DO_CONECTOR.filter((nome) => !SO_LEEM.includes(nome)).sort())
})

test('sem tela: nada que envie ou mude a caixa é entregue', () => {
  const negadas = GMAIL_SEM_CONFIRMACAO.replace('--disallowedTools=', '').split(',')
  assert.deepEqual(quais(negadas), DO_CONECTOR.filter((nome) => !SO_LEEM.includes(nome)).sort())
})

test('a escolha nasce desligada, só liga com true e o IPC recusa o que não é booleano', () => {
  const guardado = new Map()
  const settingsRepository = { get: (chave) => guardado.get(chave), set: (chave, valor) => guardado.set(chave, valor) }
  const canais = new Map()
  registerGmailIpc({ ipcMain: { handle: (canal, acao) => canais.set(canal, acao) }, settingsRepository })
  assert.equal(canais.get('gmail:get-com-envio')().comEnvio, false)
  assert.equal(canais.get('gmail:set-com-envio')({}, 'sim').ok, false)
  assert.equal(readGmailComEnvio(settingsRepository), false)
  canais.get('gmail:set-com-envio')({}, true)
  assert.equal(readGmailComEnvio(settingsRepository), true)
  assert.equal(readGmailComEnvio({ get: () => { throw new Error('banco fechado') } }), false)
})
