const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')

const { comCrachaDoProcesso } = require('./agent-pass-process.cjs')
const { CRACHA_ENV, CRACHA_NO_PROCESSO, montarCracha } = require('./agent-request-credential.cjs')

const CRACHA = montarCracha('segredo', 'canvas:t1', 'codex')
const env = { FELIXO_TERMINAL_ID: 'canvas:t1', [CRACHA_ENV]: CRACHA_NO_PROCESSO }

test('com a marca no lugar do crachá, vale o do processo de cima mais próximo que o tem', () => {
  const processos = {
    30: { pai: 20, ambiente: `PATH=/bin\0${CRACHA_ENV}=${CRACHA_NO_PROCESSO}\0` },
    20: { pai: 10, ambiente: `PATH=/bin\0${CRACHA_ENV}=${CRACHA}\0` },
    10: { pai: 1, ambiente: `${CRACHA_ENV}=${montarCracha('segredo', 'canvas:outro', 'claude')}` },
  }
  assert.equal(comCrachaDoProcesso(env, { pid: 30, ler: (pid) => processos[pid] })[CRACHA_ENV], CRACHA)
  // No macOS o `ps` mostra o comando e o ambiente separados por espaço.
  assert.equal(comCrachaDoProcesso(env, { pid: 9, ler: () => ({ pai: 1, ambiente: `  1 codex -c x ${CRACHA_ENV}=${CRACHA} HOME=/` }) })[CRACHA_ENV], CRACHA)
})

test('sem a marca nenhum processo é lido; sem achar, o pedido segue sem crachá', () => {
  const naoLe = () => assert.fail('leu um processo')
  for (const atual of [{ [CRACHA_ENV]: CRACHA }, {}]) assert.equal(comCrachaDoProcesso(atual, { ler: naoLe }), atual)
  assert.equal(comCrachaDoProcesso(env, { pid: 30, ler: () => ({ pai: 1, ambiente: '' }) }), env)
  // Caixa de areia do Codex: o `ps` e o /proc são negados.
  assert.equal(comCrachaDoProcesso(env, { pid: 30, ler: () => { throw new Error('EPERM') } }), env)
})

test('num processo de verdade, o crachá vem do ambiente de quem abriu o comando', { skip: process.platform === 'win32' && 'só o Codex do macOS e do Linux grava o ambiente' }, () => {
  const filho = `process.stdout.write(require(${JSON.stringify(require.resolve('./agent-pass-process.cjs'))}).comCrachaDoProcesso(process.env).${CRACHA_ENV})`
  const pai = `const r = require('node:child_process').spawnSync('/bin/sh', ['-c', '"$0" -e "$1"; true', process.execPath, ${JSON.stringify(filho)}], { env: { ...process.env, ${CRACHA_ENV}: '${CRACHA_NO_PROCESSO}' }, encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr)`
  const { stdout } = spawnSync(process.execPath, ['-e', pai], { env: { ...process.env, [CRACHA_ENV]: CRACHA }, encoding: 'utf8' })
  assert.equal(stdout, CRACHA)
})
