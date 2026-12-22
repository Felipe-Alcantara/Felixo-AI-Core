'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')

const { CORPO_BRUTO_MAX, CORPO_MAX, redigirCabecalhos, redigirCorpo, redigirEndereco } = require('./network-log-redaction.cjs')

// Todo valor que não pode sair leva "SEGREDO": uma conferência só pega qualquer vazamento.
const SEM_SEGREDO = /SEGREDO/

test('apaga cookie, Authorization, Set-Cookie e cabeçalhos de token; os inofensivos ficam', () => {
  const limpo = redigirCabecalhos({
    Cookie: 'sid=SEGREDO1',
    'set-cookie': 'a=SEGREDO2; HttpOnly\nb=SEGREDO3',
    Authorization: 'Bearer SEGREDO4',
    'Proxy-Authorization': 'Basic SEGREDO5',
    'X-API-Key': 'SEGREDO6',
    'x-csrf-token': 'SEGREDO7',
    'X-Goog-Api-Key': 'SEGREDO8',
    'x-amz-security-token': 'SEGREDO9',
    'x-session-id': 'SEGREDO10',
    Location: '/volta?code=SEGREDO11&aba=2',
    Referer: 'https://exemplo.test/p?sessionToken=SEGREDO12#access_token=SEGREDO13',
    Link: '<https://exemplo.test/p?token=SEGREDO14>; rel=next',
    'content-type': 'application/json',
    'www-authenticate': 'Basic realm="api"',
  })

  assert.doesNotMatch(JSON.stringify(limpo), SEM_SEGREDO)
  assert.equal(limpo['content-type'], 'application/json')
  assert.equal(limpo.Location, '/volta?code=[oculto]&aba=2')
  assert.equal(limpo['www-authenticate'], 'Basic realm="api"')
})

test('corpo JSON: apaga senha e token pelo nome do campo, em qualquer profundidade, e mantém o resto', () => {
  const corpo = redigirCorpo(
    JSON.stringify({
      usuario: 'ana',
      password: 'SEGREDO1',
      novaSenha: 'SEGREDO2',
      dados: { accessToken: 'SEGREDO3', refresh_token: 'SEGREDO4', clientSecret: 'SEGREDO5', itens: [{ apiKey: 'SEGREDO6' }] },
      auth: { qualquer: 'SEGREDO7' },
      campos: [{ name: 'password', value: 'SEGREDO8' }],
      cabecalhos: [{ header: 'Authorization', value: 'abc SEGREDO12' }],
      pares: [['password', 'SEGREDO13']],
      PHPSESSID: 'SEGREDO14',
      sessions: [{ id: 'SEGREDO15' }],
      aninhado: JSON.stringify({ sessionToken: 'SEGREDO9' }),
      volta: 'https://exemplo.test/cb?code=SEGREDO10&ok=1',
      query: 'mutation { login(userPassword: "SEGREDO11") { id } }',
      cvv: 123,
      code: '123456SEGREDO',
      otpCode: 987654,
      total: 3,
      ativo: true,
    }),
    'application/json; charset=utf-8',
  )

  assert.doesNotMatch(corpo, SEM_SEGREDO)
  const lido = JSON.parse(corpo)
  assert.equal(lido.usuario, 'ana')
  assert.equal(lido.total, 3)
  assert.equal(lido.ativo, true)
  assert.equal(lido.cvv, '[oculto]')
  assert.equal(lido.otpCode, '[oculto]')
  assert.match(lido.volta, /ok=1/)
})

test('corpo JSON: código de erro continua legível', () => {
  const lido = JSON.parse(redigirCorpo('{"code":"invalid_grant","statusCode":404,"error":{"code":-32000}}', 'application/json'))

  assert.deepEqual(lido, { code: 'invalid_grant', statusCode: 404, error: { code: -32000 } })
})

test('formulário: apaga senha, token e código; os outros campos ficam', () => {
  const corpo = redigirCorpo(
    'user=ana&password=SEGREDO1&user%5Bsenha%5D=SEGREDO2&csrf_token=SEGREDO3&code=SEGREDO4abc9&pin=SEGREDO5&lembrar=1',
    'application/x-www-form-urlencoded',
  )

  assert.doesNotMatch(corpo, SEM_SEGREDO)
  assert.match(corpo, /user=ana/)
  assert.match(corpo, /lembrar=1/)
})

test('só sai corpo JSON ou de formulário: HTML, texto, multipart e JSON quebrado ficam de fora', () => {
  for (const [texto, mime] of [
    ['<input type="hidden" name="csrf" value="SEGREDO1">', 'text/html'],
    ['SEGREDO2', 'text/plain'],
    ['--x\r\nContent-Disposition: form-data; name="password"\r\n\r\nSEGREDO3\r\n--x--', 'multipart/form-data; boundary=x'],
    ['"SEGREDO4"', 'application/json'],
    ['{"token":"SEGREDO5"', 'application/json'],
    ['SEGREDO6abc=', 'application/x-www-form-urlencoded'],
  ]) {
    const corpo = redigirCorpo(texto, mime)
    assert.doesNotMatch(corpo, SEM_SEGREDO, mime)
    assert.match(corpo, /^\[omitido:/, mime)
  }
})

test('corta o corpo no limite depois de redigir, e nem abre o que passa do teto', () => {
  const grande = redigirCorpo(JSON.stringify({ lista: 'a'.repeat(CORPO_MAX * 2), token: 'SEGREDO' }), 'application/json')
  assert.ok(grande.length < CORPO_MAX + 100)
  assert.match(grande, /\[cortado: 20000 de \d+ caracteres\]$/)
  assert.doesNotMatch(grande, SEM_SEGREDO)

  const enorme = redigirCorpo(`{"a":"${'x'.repeat(CORPO_BRUTO_MAX)}"}`, 'application/json')
  assert.match(enorme, /grande demais/)
})

test('endereço: tira usuário, senha e parâmetros secretos, também em WebSocket', () => {
  assert.doesNotMatch(redigirEndereco('https://u:SEGREDO1@exemplo.test/a?authToken=SEGREDO2&q=1'), SEM_SEGREDO)
  assert.doesNotMatch(redigirEndereco('wss://exemplo.test/ws?ticket=SEGREDO3&sessionKey=SEGREDO4'), SEM_SEGREDO)
  assert.equal(redigirEndereco('https://exemplo.test/busca?q=gatos&pagina=2'), 'https://exemplo.test/busca?q=gatos&pagina=2')
})

test('1 MB hostil não trava a redação', () => {
  const inicio = Date.now()
  for (const trecho of ['a:"\\"', 'a="', 'x&', 'eyJ-', '?a=']) {
    const texto = trecho.repeat(Math.ceil(900_000 / trecho.length))
    redigirCorpo(JSON.stringify({ campo: texto }), 'application/json')
  }
  assert.ok(Date.now() - inicio < 10_000, `demorou ${Date.now() - inicio} ms`)
})
