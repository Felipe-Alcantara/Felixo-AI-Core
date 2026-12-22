require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')

const { derivar } = require('./ferramentas-microsoft-365.cjs')
const entrada = require('../resources/mcp-catalogo/microsoft-365.json')

const ferramenta = (toolName, method, extra = {}) => ({ toolName, method, presets: ['mail'], scopes: ['Mail.ReadWrite'], ...extra })

test('do endpoints.json saem as ferramentas que agem (sem rascunho) e as permissões de leitura', () => {
  const resultado = derivar(
    [
      ferramenta('list-mail-messages', 'get', { scopes: ['Mail.Read'] }),
      ferramenta('get-schedule', 'post', { readOnly: true, scopes: [['Calendars.Read'], ['Calendars.Read.Shared']] }),
      ferramenta('send-mail', 'post'),
      ferramenta('delete-mail-message', 'post'),
      ferramenta('create-mail-rule', 'post'),
      ferramenta('create-reply-draft', 'post'),
      ferramenta('move-mail-message', 'post'),
      ferramenta('send-chat-message', 'post', { presets: ['teams'] }),
    ],
    ['mail'],
  )
  assert.deepEqual(resultado, { ferramentas: ['create-mail-rule', 'delete-mail-message', 'send-mail'], escopos: ['Calendars.Read', 'Mail.Read'] })
})

test('a entrada microsoft-365 nasce só de leitura, com o que age também fora da sessão', () => {
  const { felixo, version } = entrada
  assert.ok(felixo.instalacao.args.includes('--read-only'))
  assert.equal(felixo.instalacao.versao, version)
  assert.deepEqual(felixo.ferramentasBloqueadas, felixo.ferramentasQueAgemFora)
  for (const tool of ['send-mail', 'reply-mail-message', 'delete-mail-message', 'delete-calendar-event', 'delete-onedrive-file']) {
    assert.ok(felixo.ferramentasBloqueadas.includes(tool), tool)
  }
  assert.ok(felixo.autorizacao.escopos.every((escopo) => !/write|send/i.test(escopo)))
})
