'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const { replyFor, startFakeAnthropic } = require('./fake-anthropic-backend.cjs')

const tools = [{ name: 'Write' }, { name: 'AskUserQuestion' }]
const asking = (text) => ({ tools, messages: [{ role: 'user', content: [{ type: 'text', text: '<system-reminder/>' }, { type: 'text', text }] }] })

test('escolhe a resposta pelo último texto da pessoa', () => {
  assert.equal(replyFor(asking('Crie o arquivo nota.txt.'), '/w').input.file_path, '/w/nota.txt')
  assert.equal(replyFor(asking('Pergunte qual cor eu prefiro.'), '/w').tool, 'AskUserQuestion')
  assert.ok(replyFor(asking('Responda com um erro de propósito.'), '/w').error)
  assert.ok(replyFor(asking('Diga oi.'), '/w').text)
})

test('pedido de apoio (sem ferramentas) e resultado de ferramenta só recebem texto', () => {
  assert.ok(replyFor({ messages: [{ role: 'user', content: 'Crie o arquivo nota.txt.' }] }, '/w').text)
  const after = { tools, messages: [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] }] }
  assert.equal(replyFor(after, '/w').text, 'Pronto.')
})

test('as cenas da Leitura: Markdown, resposta longa devagar e modelo que não existe', () => {
  assert.match(replyFor(asking('um título de nível 2 "Resumo"'), '/w').text, /^## Resumo/)
  assert.equal(replyFor(asking('escreva 40 curiosidades'), '/w').slow, true)
  const comAviso = asking('um título de nível 2 "Resumo"')
  comAviso.messages.push({ role: 'system', content: [{ type: 'text', text: 'modo automático' }] })
  assert.match(replyFor(comAviso, '/w').text, /^## Resumo/)
  assert.equal(replyFor({ ...asking('Diga oi.'), model: 'modelo-que-nao-existe' }, '/w').status, 404)
})

test('o servidor responde em SSE e devolve 400 no erro', async () => {
  const fake = await startFakeAnthropic({ cwd: '/w' })
  const post = (body) => fetch(`${fake.url}/v1/messages?beta=true`, { method: 'POST', body: JSON.stringify(body) })
  const ok = await post({ ...asking('Diga oi.'), stream: true })
  assert.match(await ok.text(), /event: message_start[\s\S]*event: message_stop/)
  assert.equal((await post(asking('erro de propósito'))).status, 400)
  await fake.close()
})
