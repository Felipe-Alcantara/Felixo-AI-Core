'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * "Manter os agentes vivos", do lado do app: keeper, `PtyProcessManager`,
 * cliente e serviço de verdade, pelo socket, com o PTY e a cópia do runtime
 * falsos. Cada `openApp` é uma execução do app sobre a mesma pasta de dados.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { createPtyHost } = require('./pty-host-server.cjs')
const { createPtyHostKeeper, terminalEnv } = require('./pty-host-keeper.cjs')
const { PtyProcessManager } = require('./pty-process-manager.cjs')
const wire = require('./pty-host-wire.cjs')
const { removeTreeSync } = require('../../scripts/build-output.cjs')
const { esperarAte } = require('../../scripts/test-support/esperar-ate.cjs')

function fakeSpawn() {
  const all = []
  const spawnPty = (file, args, options) => {
    let onData = () => {}
    let onExit = () => {}
    const pty = {
      pid: 1000 + all.length,
      options,
      written: [],
      killed: false,
      onData: (callback) => (onData = callback),
      onExit: (callback) => (onExit = callback),
      write: (data) => pty.written.push(data),
      resize: () => {},
      kill: () => {
        pty.killed = true
        onExit({ exitCode: 0 })
      },
      emit: (data) => onData(data),
    }
    all.push(pty)
    return pty
  }
  return { spawnPty, all }
}

/** Um computador: a pasta de dados e o serviço que o keeper "sobe" nela. */
function machine(t, { version, minVersion } = {}) {
  const userData = fs.mkdtempSync(path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', 'fx-'))
  t.after(() => removeTreeSync(userData))
  const address = process.platform === 'win32' ? wire.hostAddress(userData) : path.join(userData, 's', 'host.sock')
  const fake = fakeSpawn()
  const state = { launches: 0, stopped: 0, asked: [], answer: 0, enabled: false }
  let host = null
  const launch = async ({ tokenFile }) => {
    state.launches += 1
    host = createPtyHost({
      spawnPty: fake.spawnPty,
      token: wire.readToken(tokenFile),
      runtime: path.join(userData, 'pty-host', 'runtime', 's1'),
      onIdle: () => (state.stopped += 1),
      ...(version ? { version, minVersion } : {}),
    })
    await host.listen(address)
  }
  t.after(() => host?.close())
  const runtime = {
    planRuntime: () => ({ stamp: 's1', totalBytes: 10, files: [] }),
    installRuntime: async (root) => {
      fs.mkdirSync(path.join(root, 's1'), { recursive: true })
      return path.join(root, 's1')
    },
    readRuntime: (dir) => (fs.existsSync(dir) ? { dir, exe: path.join(dir, 'exe'), script: path.join(dir, 's.cjs') } : null),
    pruneRuntimes: async () => {},
    removeDir: async (dir) => removeTreeSync(dir),
  }

  /** Abre o app: `screens` são os blocos do canvas (`null` = não deu para ler). */
  async function openApp({ screens = null } = {}) {
    const adopted = []
    const keeper = createPtyHostKeeper({
      userData,
      address,
      runtime,
      launch: (options) => void launch(options),
      settings: { get: () => state.enabled, set: (_key, value) => (state.enabled = value) },
      listScreens: () => screens,
      ask: async (question) => {
        state.asked.push(question.titulo)
        return state.answer
      },
      onAdopted: (ids) => adopted.push(ids),
      logger: { warn: () => {} },
    })
    const local = fakeSpawn()
    const manager = new PtyProcessManager({
      resolveServiceSpawn: () => keeper.spawn(),
      discoverAgentSession: () => null,
      logger: { warn: () => {} },
    })
    // Sem o serviço o terminal nasceria no node-pty de verdade: aqui, num falso.
    const resolve = manager.resolveSpawnPty.bind(manager)
    manager.resolveSpawnPty = () => (keeper.spawn() ? resolve() : local.spawnPty)
    keeper.start(manager)
    await keeper.pending()
    t.after(() => keeper.disconnect())
    const open = (sessionId) => {
      const seen = { output: '', exit: null }
      manager.spawn(sessionId, {
        command: 'claude',
        reuseExisting: true,
        onData: (data) => (seen.output += data),
        onExit: (event) => (seen.exit = event),
      })
      return seen
    }
    /** O app sai para atualizar (ou reiniciar): solta o serviço. */
    const update = () => {
      keeper.markRestarting()
      manager.releaseService()
      keeper.disconnect()
    }
    return { keeper, manager, local, adopted, open, update }
  }

  return { userData, fake, state, openApp }
}

test('desligada e sem sobra: nenhuma pasta, nenhum processo e nenhuma espera', async (t) => {
  const { userData, state, openApp } = machine(t)
  const { keeper, local, open } = await openApp()

  assert.equal(keeper.pending(), null)
  assert.equal(keeper.spawn(), null)
  assert.equal(keeper.mayHaveSessions(), false)
  open('canvas:a')
  assert.equal(local.all.length, 1, 'o terminal nasce no próprio app')
  assert.equal(state.launches, 0)
  assert.equal(fs.existsSync(path.join(userData, 'pty-host')), false)
  assert.equal(keeper.holdQuit({ preventDefault: () => assert.fail('o Sair não espera') }, {}), false)
})

test('atualizar solta o agente, e o app seguinte o adota com a tela e a saída continuada', async (t) => {
  const { fake, state, openApp } = machine(t)
  state.enabled = true
  const first = await openApp()
  const before = first.open('canvas:a')
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir no serviço')
  // A pergunta de atributos que o primeiro xterm já respondeu.
  fake.all[0].emit('um \x1b[c')
  await esperarAte(() => before.output === 'um \x1b[c', 'a saída chegar')
  assert.equal(first.local.all.length, 0)
  assert.equal(first.manager.contarSessoesVivas({ foraDoServico: true }), 0)

  // O que o app manda encerrar antes de instalar não alcança os do serviço.
  first.manager.killAll({ force: true, keepService: true })
  assert.equal(first.manager.has('canvas:a'), true)
  first.update()
  assert.equal(first.manager.has('canvas:a'), false)
  await new Promise((resolve) => setTimeout(resolve, 50))
  // Perguntada com o app fora: essa ainda espera resposta.
  fake.all[0].emit('dois \x1b[6n')

  const second = await openApp()
  assert.deepEqual(second.keeper.survivors(), ['canvas:a'])
  assert.deepEqual(second.adopted, [['canvas:a']])
  const after = second.open('canvas:a')
  assert.equal(after.output, 'um dois \x1b[6n', 'a tela de volta, sem repetir a pergunta já respondida')
  assert.equal(second.manager.replayTruncated('canvas:a'), false)
  assert.equal(fake.all.length, 1, 'o mesmo processo, sem agente novo')
  assert.equal(second.manager.listarSessoesVivas()[0].command, 'claude')

  fake.all[0].emit('três')
  await esperarAte(() => after.output === 'um dois \x1b[6ntrês', 'a saída continuar')
  second.manager.write('canvas:a', 'oi\r')
  await esperarAte(() => fake.all[0].written.length === 1, 'a escrita chegar')
  assert.equal(fake.all[0].killed, false)
  second.manager.kill('canvas:a', { force: true })
  await esperarAte(() => fake.all[0].killed, 'o bloco excluído encerrar o agente')
})

test('"Sair" segura o app até o serviço encerrar tudo', async (t) => {
  const { fake, state, openApp } = machine(t)
  state.enabled = true
  const app = await openApp()
  app.open('canvas:a')
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir')

  let prevented = 0
  let quit = 0
  const event = { preventDefault: () => (prevented += 1) }
  assert.equal(app.keeper.holdQuit(event, { quit: () => (quit += 1) }), true)
  await esperarAte(() => quit === 1, 'o app voltar a sair')
  await esperarAte(() => state.stopped === 1, 'o serviço sair')
  assert.deepEqual([prevented, fake.all[0].killed], [1, true])
  assert.equal(app.keeper.holdQuit(event, {}), false, 'a segunda passada não segura')
})

test('o agente cujo bloco não existe mais é encerrado, nunca fica sem tela', async (t) => {
  const { fake, state, openApp } = machine(t)
  state.enabled = true
  const first = await openApp()
  first.open('canvas:fica')
  first.open('canvas:sumiu')
  await esperarAte(() => fake.all.length === 2, 'os PTYs abrirem')
  first.update()

  const screens = new Set(['canvas:fica'])
  const second = await openApp({ screens })
  assert.deepEqual(second.keeper.survivors(), ['canvas:fica'])
  await esperarAte(() => fake.all[1].killed, 'o sem bloco encerrar')
  assert.equal(fake.all[0].killed, false)

  // Excluído antes de o canvas montar o bloco: o renderer não manda encerrar nada.
  second.keeper.dropRemoved()
  assert.equal(second.manager.contarSessoesVivas(), 1)
  screens.delete('canvas:fica')
  second.keeper.dropRemoved()
  await esperarAte(() => fake.all[0].killed, 'o bloco excluído sem ter sido montado encerrar')
})

test('serviço de outra versão: a pessoa decide, e o agente não se perde sem ela mandar', async (t) => {
  const { fake, state, openApp } = machine(t, { version: 99, minVersion: 99 })
  state.enabled = true
  // O primeiro app sobe o serviço "do futuro" e, por ser incompatível com ele, pergunta.
  const first = await openApp()
  assert.equal(state.launches, 1)
  first.keeper.disconnect()

  const second = await openApp()
  assert.equal(state.asked.at(-1), 'Agentes de outra versão do app')
  assert.equal(second.keeper.spawn(), null, 'deixado rodando, os terminais novos nascem no app')
  assert.equal(state.stopped, 0)
  second.open('canvas:b')
  assert.equal(second.local.all.length, 1)
  assert.equal(fake.all.length, 0)

  state.answer = 1
  await openApp()
  await esperarAte(() => state.stopped >= 1, 'o serviço velho encerrar')
})

test('desligar apaga a cópia; com agente no serviço, só depois de ele acabar', async (t) => {
  const { userData, fake, state, openApp } = machine(t)
  const home = path.join(userData, 'pty-host')
  const app = await openApp()

  assert.equal((await app.keeper.setEnabled(true)).enabled, true)
  assert.equal(state.launches, 1)
  app.open('canvas:a')
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir no serviço')

  assert.equal((await app.keeper.setEnabled(false)).sessions, 1)
  assert.equal(fs.existsSync(home), true)
  assert.equal(app.keeper.spawn(), null)
  app.keeper.markRestarting()
  assert.equal(app.keeper.keepsSessions(), false, 'desligada, atualizar encerra como sempre')

  app.update()
  const second = await openApp()
  assert.deepEqual(second.keeper.survivors(), ['canvas:a'], 'desligada, o que sobrou ainda aparece')
  second.manager.kill('canvas:a', { force: true })
  second.keeper.disconnect()
  await esperarAte(() => fake.all[0].killed, 'o agente acabar')

  await openApp()
  await esperarAte(() => !fs.existsSync(home), 'a cópia sair')
})

test('o keeper tem tudo que o `main.cjs` e o IPC chamam nele', () => {
  // `agentKeeper.enabled is not a function` passou por todos os testes e quebrava o botão de atualizar.
  const keeper = createPtyHostKeeper({ userData: os.tmpdir(), settings: { get: () => false } })
  const sources = ['../main.cjs', 'pty-ipc-handlers.cjs'].map((name) => fs.readFileSync(path.join(__dirname, name), 'utf8'))
  const called = sources.flatMap((source) => [...source.matchAll(/(?:agentKeeper|dependencies\.service)\??\.(\w+)/g)].map((match) => match[1]))
  assert.ok(called.length > 8, 'o contrato não achou as chamadas')
  assert.deepEqual([...new Set(called)].filter((name) => typeof keeper[name] !== 'function'), [])
})

test('o agente que sobrevive troca o `node` do app pelo da cópia e perde a montagem do AppImage', () => {
  const linux = terminalEnv(
    {
      PATH: '/tmp/.mount_F:/usr/bin:/d/clis/runtime-bin',
      LD_LIBRARY_PATH: '/tmp/.mount_F/usr/lib:/opt/lib',
      APPDIR: '/tmp/.mount_F',
      HOME: '/home/u',
    },
    { platformName: 'linux', runtimeBin: '/d/clis/runtime-bin', shimDir: '/d/copia/shims' },
  )
  assert.deepEqual([linux.PATH, linux.LD_LIBRARY_PATH, linux.HOME], ['/usr/bin:/d/copia/shims', '/opt/lib', '/home/u'])

  const windows = terminalEnv(
    { Path: 'C:\\x;C:\\D\\Clis\\runtime-bin\\' },
    { platformName: 'win32', runtimeBin: 'c:\\d\\clis\\runtime-bin', shimDir: 'C:\\copia\\shims' },
  )
  assert.equal(windows.Path, 'C:\\x;C:\\copia\\shims')
  assert.deepEqual(terminalEnv({ PATH: '/a' }, { platformName: 'linux' }), { PATH: '/a' })
})
