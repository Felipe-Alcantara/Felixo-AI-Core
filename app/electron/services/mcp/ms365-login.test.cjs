require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const crossSpawn = require('cross-spawn')

const { runCommand } = require('../managed-cli-installer.cjs')
const { entrarComCodigo } = require('./ms365-login.cjs')

const MENSAGEM = 'To sign in, use a web browser to open the page https://www.microsoft.com/link and enter the code ABCD1234 to authenticate.'

/** Servidor falso: escreve a mensagem do código como o de verdade e depois faz o que o teste pedir. */
function entrar(depois, opcoes = {}) {
  const roteiro = `if (!process.argv.includes('--login')) process.exit(9); console.log('\\n' + ${JSON.stringify(opcoes.mensagem ?? MENSAGEM)} + '\\n'); ${depois}`
  const codigos = []
  const controller = new AbortController()
  const resultado = entrarComCodigo({
    server: { comando: process.execPath, args: ['-e', roteiro, '--'], env: {} },
    onCodigo: (codigo) => {
      codigos.push(codigo)
      if (opcoes.cancelar) controller.abort()
    },
    signal: controller.signal,
    runCommand,
    spawn: crossSpawn,
  })
  return resultado.then((final) => ({ final, codigos }))
}

test('sucesso: a tela recebe o endereço e o código, e o resultado diz a conta', async () => {
  const veredito = JSON.stringify({ success: true, message: 'Login successful', userData: { userPrincipalName: 'pessoa@example.com' } })
  const { final, codigos } = await entrar(`setTimeout(() => console.log(${JSON.stringify(veredito)}), 50)`)
  assert.deepEqual(final, { ok: true, conta: 'pessoa@example.com', message: 'Conectado como pessoa@example.com.' })
  assert.deepEqual(codigos, [{ url: 'https://www.microsoft.com/link', codigo: 'ABCD1234', mensagem: MENSAGEM }])
})

test('código vencido, recusa e bloqueio do administrador saem em português', async () => {
  for (const [erro, esperado] of [
    ['device_code_expired: The device code has expired', /código venceu/],
    ['authorization_declined', /recusado/],
    ['AADSTS90094: admin consent required', /administrador/],
  ]) {
    const { final } = await entrar(`console.error(${JSON.stringify(erro)}); process.exitCode = 1`)
    assert.equal(final.ok, false)
    assert.match(final.message, esperado)
  }
})

test('cancelar encerra o processo do login', async () => {
  const { final } = await entrar('setInterval(() => {}, 1000)', { cancelar: true })
  assert.deepEqual(final, { ok: false, cancelled: true, message: 'Login cancelado.' })
})

test('endereço de fora da Microsoft não vira link', async () => {
  const { codigos, final } = await entrar('process.exitCode = 1', { mensagem: 'open https://exemplo.test/x and enter the code ABCD1234' })
  assert.equal(codigos[0].url, null)
  assert.equal(final.ok, false)
})
