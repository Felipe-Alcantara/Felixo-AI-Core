'use strict'

require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { acertarConversasNaAbertura, podeSeguir } = require('./agent-session-follow.cjs')
const { PtyProcessManager } = require('./pty-process-manager.cjs')

const INICIAL = 'conversa-inicial-1'
const ESCOLHIDA = 'conversa-escolhida-2'

function pastaDoClaude(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'conversa-certa-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const configDir = path.join(base, 'claude')
  const sessionsDir = path.join(base, 'sessions')
  fs.mkdirSync(sessionsDir)
  const gravar = (id, projeto = 'P--projeto') => {
    fs.mkdirSync(path.join(configDir, 'projects', projeto), { recursive: true })
    fs.writeFileSync(path.join(configDir, 'projects', projeto, `${id}.jsonl`), '{}\n')
  }
  const statusline = (bloco, agentSessionId, measuredAt) =>
    fs.writeFileSync(path.join(sessionsDir, `canvas_${bloco}.json`), JSON.stringify({ measuredAt, agentSessionId }))
  return { configDir, sessionsDir, gravar, statusline }
}

test('só segue para conversa já gravada, na mesma pasta de projeto', (t) => {
  const { configDir, gravar } = pastaDoClaude(t)
  const seguir = (para) => podeSeguir({ de: INICIAL, para, configDir })
  gravar(INICIAL)
  assert.equal(seguir(ESCOLHIDA), false, 'depois de um /clear a conversa nova ainda não existe em disco')
  gravar(ESCOLHIDA)
  assert.equal(seguir(ESCOLHIDA), true)
  assert.equal(seguir(INICIAL), false)
  assert.equal(seguir('../fora'), false)
  gravar('de-outro-projeto-3', 'P--outro')
  assert.equal(seguir('de-outro-projeto-3'), false, 'o --resume da pasta do bloco não a acharia')
})

test('/resume dentro do Claude: o terminal passa a guardar a conversa escolhida', async (t) => {
  const { configDir, sessionsDir, gravar } = pastaDoClaude(t)
  gravar(INICIAL)
  gravar(ESCOLHIDA)
  const manager = new PtyProcessManager({
    spawnPty: () => ({ pid: 1, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }),
    claudeSessionLaunch: () => ({ settingsPath: '/dados/session-settings.json' }),
    statuslineSessionsDir: sessionsDir,
    buildAccountEnv: () => ({ CLAUDE_CONFIG_DIR: configDir }),
    validateAccount: () => ({ ok: true, providerId: 'claude' }),
  })
  t.after(() => manager.killAll({ force: true }))
  const recebidas = []
  manager.spawn('canvas:b1', { command: 'claude', accountId: 'conta-1', args: ['--resume', INICIAL], cwd: os.tmpdir(), onSession: (ref) => recebidas.push(ref) })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(recebidas.map((ref) => ref.sessionId), [INICIAL])

  assert.equal(manager.followAgentSession('canvas:b1', INICIAL), false)
  assert.equal(manager.followAgentSession('canvas:b1', null), false)
  assert.equal(manager.followAgentSession('canvas:nenhum', ESCOLHIDA), false)
  assert.equal(manager.followAgentSession('canvas:b1', ESCOLHIDA), true)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(recebidas.at(-1).sessionId, ESCOLHIDA)
  assert.equal(recebidas.at(-1).accountId, 'conta-1')
  assert.equal(recebidas.at(-1).cwd, recebidas[0].cwd)
})

test('na abertura, o bloco que ficou com a conversa antiga passa para a que estava em uso', (t) => {
  const { configDir, sessionsDir, gravar, statusline } = pastaDoClaude(t)
  gravar(INICIAL)
  gravar(ESCOLHIDA)
  const bloco = (id, extra = {}) => ({
    id, type: 'terminal', position: { x: 1, y: 2 },
    data: { label: id, agentSession: { version: 1, provider: 'claude', sessionId: INICIAL, cwd: '/p', capturedAt: Date.parse('2026-12-22T09:00:00Z'), ...extra } },
  })
  statusline('trocou', ESCOLHIDA, '2026-12-23T10:27:00Z')
  statusline('captura-velha', ESCOLHIDA, '2026-12-22T08:00:00Z')
  statusline('sem-arquivo', 'conversa-que-nao-existe-9', '2026-12-23T10:27:00Z')
  statusline('codex', ESCOLHIDA, '2026-12-23T10:27:00Z')
  const salvos = []

  const acertadas = acertarConversasNaAbertura({
    sessionsDir,
    nodes: [bloco('trocou'), bloco('captura-velha'), bloco('sem-arquivo'), bloco('sem-captura'), bloco('codex', { provider: 'codex' }), { id: 'nota', type: 'note', data: {} }],
    saveNode: (node) => salvos.push(node),
    configDirOf: () => configDir,
  })

  assert.equal(acertadas, 1)
  assert.deepEqual(salvos, [{
    ...bloco('trocou'),
    data: { label: 'trocou', agentSession: { version: 1, provider: 'claude', sessionId: ESCOLHIDA, cwd: '/p', capturedAt: Date.parse('2026-12-23T10:27:00Z') } },
  }])
})

test('contrato: o acerto roda antes do registro que apaga as capturas antigas', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8')
  const acerto = main.indexOf('    acertarConversasNaAbertura({')
  assert.ok(acerto > 0 && acerto < main.indexOf('agentUsageWatching = registerAgentUsageIpcHandlers({'))
  assert.match(main, /followAgentSession\(reading\.ptySessionId, reading\.agentSessionId\)/)
})
