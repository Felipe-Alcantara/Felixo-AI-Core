'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { criarServidorFalso, ehPerfilDoDiaADia } = require('./validar-renovacao-codex.cjs')

test('o servidor falso aceita cada refresh token uma vez e só o access token atual no backend', async () => {
  const { server, tokens } = criarServidorFalso()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`
  const renovar = () => fetch(`${url}/oauth/token`, { method: 'POST', body: JSON.stringify({ refresh_token: 'rt-0' }) })
  const usar = async (token) => (await fetch(`${url}/backend-api/wham/usage`, { headers: { authorization: `Bearer ${token}` } })).status

  try {
    assert.equal((await renovar()).status, 200)
    const reuso = await renovar()
    assert.equal(reuso.status, 401)
    assert.equal((await reuso.json()).error.code, 'refresh_token_reused')
    assert.equal(await usar(tokens[0]), 401)
    assert.equal(await usar(tokens[1]), 200)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('a medição real recusa o perfil do login do sistema', () => {
  const casa = path.resolve('casa')
  assert.equal(ehPerfilDoDiaADia(path.join(casa, '.codex'), {}, casa), true)
  assert.equal(ehPerfilDoDiaADia(path.join(casa, 'outro'), { CODEX_HOME: path.join(casa, 'outro') }, casa), true)
  assert.equal(ehPerfilDoDiaADia(path.join(casa, 'conta-de-teste'), {}, casa), false)
})
