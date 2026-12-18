require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { PassThrough } = require('node:stream')

const { consultarClaudeInitialize, CLAUDE_INIT_ARGS } = require('./agent-model-claude-init.cjs')

/** Processo falso: guarda o que o app escreveu e responde como o Claude responderia. */
function claudeFalso({ responder = true, encerrarAntes = false } = {}) {
  const chamadas = []
  const spawnImpl = (comando, args, opcoes) => {
    const filho = new EventEmitter()
    filho.stdin = new PassThrough()
    filho.stdout = new PassThrough()
    filho.stderr = new PassThrough()
    filho.killed = false
    filho.kill = () => {
      filho.killed = true
      setImmediate(() => filho.emit('close', null))
    }
    const escrito = []
    filho.stdin.on('data', (d) => escrito.push(String(d)))
    chamadas.push({ comando, args, env: opcoes.env, escrito, filho })
    filho.stdin.on('data', (d) => {
      const pedido = JSON.parse(String(d))
      if (encerrarAntes) return setImmediate(() => filho.emit('close', 1))
      if (!responder) return
      filho.stdout.write('{"type":"system","subtype":"aviso"}\n')
      filho.stdout.write(`${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: pedido.request_id, response: { models: [{ value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5' }], account: { email: 'x@y.z' } } } })}\n`)
    })
    return filho
  }
  return { spawnImpl, chamadas }
}

const nativo = () => ({ command: 'C:/claude/claude.exe', viaShell: false })

test('manda só o initialize, lê os modelos e encerra o processo; nenhuma mensagem ao modelo', async () => {
  const falso = claudeFalso()
  const r = await consultarClaudeInitialize({ env: { CLAUDE_CONFIG_DIR: '/conta/a' }, spawnImpl: falso.spawnImpl, resolveNativeClaude: nativo, platformName: 'win32' })
  assert.deepEqual(r.models, ['opus'])
  assert.deepEqual(r.resolved, { opus: 'claude-opus-5-5' })
  const [chamada] = falso.chamadas
  assert.equal(chamada.comando, 'C:/claude/claude.exe')
  assert.deepEqual(chamada.args, CLAUDE_INIT_ARGS)
  assert.equal(chamada.env.CLAUDE_CONFIG_DIR, '/conta/a')
  const pedidos = chamada.escrito.join('').trim().split('\n').map((linha) => JSON.parse(linha))
  assert.deepEqual(pedidos.map((p) => [p.type, p.request?.subtype]), [['control_request', 'initialize']])
  assert.equal(chamada.filho.killed, true)
})

test('sem resposta no prazo: recusa e encerra o processo', async () => {
  const falso = claudeFalso({ responder: false })
  await assert.rejects(
    consultarClaudeInitialize({ env: {}, spawnImpl: falso.spawnImpl, resolveNativeClaude: nativo, platformName: 'win32', timeoutMs: 30 }),
    /não respondeu/,
  )
  assert.equal(falso.chamadas[0].filho.killed, true)
})

test('processo que sai antes de responder: recusa; no Windows sem o claude.exe, nem tenta', async () => {
  const falso = claudeFalso({ encerrarAntes: true })
  await assert.rejects(consultarClaudeInitialize({ env: {}, spawnImpl: falso.spawnImpl, resolveNativeClaude: nativo, platformName: 'win32' }), /encerrou/)

  const semExe = claudeFalso()
  await assert.rejects(
    consultarClaudeInitialize({ env: {}, spawnImpl: semExe.spawnImpl, resolveNativeClaude: () => ({ command: 'claude.cmd', viaShell: true }), platformName: 'win32' }),
    /claude\.exe/,
  )
  assert.equal(semExe.chamadas.length, 0)
})

test('fora do Windows chama o claude do PATH', async () => {
  const falso = claudeFalso()
  await consultarClaudeInitialize({ env: {}, spawnImpl: falso.spawnImpl, platformName: 'linux' })
  assert.equal(falso.chamadas[0].comando, 'claude')
  await once(falso.chamadas[0].filho, 'close')
})
