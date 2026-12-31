require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { installPhoneHook, takePhoneEvents } = require('./phone-events.cjs')

const SESSION = '11111111-2222-4333-8444-555555555555'
const FILE = path.join(os.tmpdir(), SESSION, 'remote-control', `${SESSION}.jsonl`)

function setup(t) {
  // Espaço e acento no caminho: a pasta de dados fica dentro da pasta da pessoa.
  const baseDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ganchos-')), 'Usuário João')
  t.after(() => fs.rmSync(path.dirname(baseDir), { recursive: true, force: true }))
  const hook = installPhoneHook(baseDir)
  const fire = (input) =>
    spawnSync(hook.commandFor('pasta1'), { shell: true, input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' })
  return { ...hook, fire }
}

const input = (hook_event_name, extra = {}) => ({ session_id: SESSION, transcript_path: FILE, cwd: '/projeto', hook_event_name, ...extra })

test('o gancho entrega o id, a pasta e o arquivo da conversa, sem imprimir nada', (t) => {
  const { eventsDir, fire } = setup(t)
  const run = fire(input('UserPromptSubmit', { prompt: 'Arrume\n o login', permission_mode: 'default' }))
  // O que um gancho de UserPromptSubmit imprime entra na conversa da pessoa.
  assert.deepEqual([run.status, run.stdout, run.stderr], [0, '', ''])
  const [event, ...others] = takePhoneEvents(eventsDir)
  assert.equal(others.length, 0)
  assert.equal(typeof event.at, 'number')
  assert.deepEqual({ ...event, at: 0 }, {
    event: 'UserPromptSubmit', server: 'pasta1', sessionId: SESSION, cwd: '/projeto', file: FILE, title: 'Arrume o login', mode: 'default', at: 0,
  })
})

test('os eventos saem na ordem em que aconteceram, uma vez só', (t) => {
  const { eventsDir, fire } = setup(t)
  fire(input('SessionStart'))
  fire(input('Notification', { notification_type: 'permission_prompt' }))
  const events = takePhoneEvents(eventsDir)
  assert.deepEqual(events.map(({ event, kind }) => [event, kind]), [['SessionStart', undefined], ['Notification', 'permission_prompt']])
  assert.deepEqual(takePhoneEvents(eventsDir), [])
})

test('entrada inválida não quebra a sessão da pessoa nem vira evento', (t) => {
  const { eventsDir, fire } = setup(t)
  const run = fire('isto não é JSON')
  assert.deepEqual([run.status, run.stdout], [0, ''])
  fire({ hook_event_name: 'Stop' })
  assert.deepEqual(takePhoneEvents(eventsDir), [])
})

test('arquivo cortado, estranho ou com id que é caminho é descartado e apagado', (t) => {
  const { eventsDir } = setup(t)
  const good = { event: 'Stop', server: 'pasta1', sessionId: SESSION, cwd: '/projeto', file: FILE, at: 1 }
  const write = (name, value) => fs.writeFileSync(path.join(eventsDir, name), typeof value === 'string' ? value : JSON.stringify(value))
  write('1.json', '{"event":"St')
  write('2.json', { ...good, sessionId: '../../fora' })
  write('3.json', { ...good, file: 'relativo.jsonl' })
  write('4.json', { ...good, event: 'Inventado' })
  write('5.json', 'null')
  write('6.json', good)
  assert.deepEqual(takePhoneEvents(eventsDir), [good])
  assert.deepEqual(fs.readdirSync(eventsDir), [])
})

test('sem a pasta não há evento nem erro', () => {
  assert.deepEqual(takePhoneEvents(path.join(os.tmpdir(), 'nunca-criada')), [])
})
