'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const { replyFor, startFakeOpenAI } = require('./fake-openai-backend.cjs')

const asking = (text) => ({
  model: 'gpt',
  input: [
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context/>' }] },
    { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
  ],
})

test('escolhe a resposta pelo último texto da pessoa', () => {
  assert.match(replyFor(asking('um título de nível 2 "Resumo"')).text, /^## Resumo/)
  assert.equal(replyFor(asking('escreva 40 curiosidades')).slow, true)
  assert.ok(replyFor(asking('Diga oi.')).text)
  assert.ok(replyFor({ ...asking('Diga oi.'), model: 'modelo-que-nao-existe' }).error)
})

test('o servidor responde a Responses em SSE, devolve 400 no modelo que não existe e 404 no resto', async () => {
  const fake = await startFakeOpenAI()
  const post = (route, body) => fetch(`${fake.url}${route}`, { method: 'POST', body: JSON.stringify(body) })
  const ok = await post('/v1/responses', asking('Diga oi.'))
  assert.match(await ok.text(), /event: response\.created[\s\S]*event: response\.output_text\.delta[\s\S]*event: response\.completed/)
  assert.equal((await post('/v1/responses', { ...asking('Diga oi.'), model: 'modelo-que-nao-existe' })).status, 400)
  assert.equal((await post('/v1/models', {})).status, 404)
  await fake.close()
})
