require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { createPhoneSessions } = require('./phone-sessions-service.cjs')

const SESSION = '11111111-2222-4333-8444-555555555555'
const line = (type, content) => `${JSON.stringify({ type, message: { content } })}\n`

/** O serviço com tudo de verdade, menos o processo do Claude, o relógio e o diálogo nativo. */
function harness(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'celular-'))
  const folders = ['a', 'b'].map((name) => path.join(root, 'projetos', name))
  for (const folder of folders) fs.mkdirSync(folder, { recursive: true })
  const store = options.store ?? new Map()
  const servers = []
  const questions = []
  const sent = []
  const power = { on: new Set(), start: (kind) => (power.on.add(kind), 7), stop: () => power.on.clear() }
  const setup = { version: '2.1.358', answer: 1, now: 1_000_000 }
  const service = createPhoneSessions({
    settings: { get: (key) => structuredClone(store.get(key) ?? null), set: (key, value) => store.set(key, structuredClone(value)) },
    baseDir: path.join(root, 'app'),
    homeDir: path.join(root, 'casa'),
    listProjects: () => folders,
    validateAccount: (id) => (id === 'chave' ? { ok: false, message: 'Conta por chave de API não serve.' } : { ok: true }),
    buildEnv: (accountId) => ({ PATH: '/bin', CONTA: String(accountId) }),
    getVersion: async () => setup.version,
    gmailComEnvio: () => false,
    nodeDir: () => '/node-do-app',
    resolveClaude: () => 'claude',
    ask: async (question) => (questions.push(question), setup.answer),
    powerSaveBlocker: power,
    emit: (channel, payload) => sent.push([channel, payload]),
    measureMemory: async () => 240,
    endOrphans: async (records) => void (setup.orphans = records),
    observe: () => null,
    now: () => setup.now,
    setIntervalFn: () => 0,
    clearIntervalFn: () => {},
    createServer: ({ folder, prepare, onChange }) => {
      const server = {
        folder,
        launches: [],
        state: 'off',
        status: () => ({ state: server.state, reason: server.reason ?? null, message: '', pid: server.state === 'off' ? null : 50 + servers.indexOf(server) }),
        start() {
          server.launches.push(prepare())
          server.become('running')
        },
        async stop() {
          server.become('off')
        },
        retry: () => server.start(),
        become(state, reason) {
          Object.assign(server, { state, reason })
          onChange()
        },
      }
      servers.push(server)
      return server
    },
    ...options.service,
  })
  t.after(() => {
    service.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })

  const file = path.join(root, 'conversa', 'remote-control', `${SESSION}.jsonl`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let sequence = 0
  return {
    root, folders, store, servers, questions, sent, power, setup, service, file,
    up: () => servers.filter((server) => server.state !== 'off'),
    write: (...lines) => fs.appendFileSync(file, lines.join('')),
    /** O gancho de uma conversa da pasta, como o script o grava. */
    async hook(event, extra = {}, folder = folders[0]) {
      const settings = servers.findLast((server) => server.folder === folder).launches.at(-1).args
      const key = /server-([0-9a-f]+)\.json/.exec(settings.join(' '))[1]
      const name = String((sequence += 1)).padStart(4, '0')
      fs.writeFileSync(path.join(root, 'app', 'eventos', `${name}.json`), JSON.stringify({ event, server: key, sessionId: SESSION, cwd: folder, file, at: sequence, ...extra }))
      await service.tick()
    },
    state: async () => (await service.conversation(SESSION)).state,
  }
}

async function running(t, options) {
  const env = harness(t, options)
  await env.service.start()
  await env.service.configure({ enabled: true })
  await env.service.configure({ addFolder: env.folders[0] })
  return env
}

test('desligado: não abre processo, não cria pasta e não segura a suspensão', async (t) => {
  const { service, servers, power, root } = harness(t)
  await service.start()
  assert.equal((await service.status()).enabled, false)
  assert.deepEqual([servers.length, power.on.size, fs.existsSync(path.join(root, 'app'))], [0, 0, false])
})

test('ligado com uma pasta: um servidor, com o modo e o arquivo de regras depois do verbo', async (t) => {
  const { servers, folders, power, service } = await running(t)
  const [{ command, args, env }] = servers[0].launches
  assert.equal(command, 'claude')
  assert.equal(args[0], 'remote-control')
  assert.equal(args[args.indexOf('--spawn') + 1], 'same-dir')
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'default')
  assert.equal(args.includes('--no-create-session-in-dir'), false)
  assert.equal(args[args.indexOf('--name') + 1], 'Felixo - a')
  const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'))
  assert.equal(settings.permissions.defaultMode, 'default')
  assert.ok(settings.hooks.UserPromptSubmit)
  assert.equal(env.PATH, ['/bin', '/node-do-app'].join(path.delimiter))
  assert.deepEqual([...power.on], ['prevent-app-suspension'])
  const { folders: listed, suggestions } = await service.status()
  assert.deepEqual(listed.map(({ path: folder, projects, state, memoryMb }) => [folder, projects, state, memoryMb]), [[folders[0], 1, 'running', 240]])
  // A pasta-mãe dos dois projetos continua sugerida.
  assert.deepEqual(suggestions, [{ path: path.dirname(folders[0]), projects: 2 }])
})

test('sem pasta escolhida o computador pode dormir', async (t) => {
  const { service, power } = harness(t)
  await service.start()
  await service.configure({ enabled: true })
  assert.equal(power.on.size, 0)
})

test('a mesma pasta de novo não sobe outro servidor; pasta recusada diz por quê', async (t) => {
  const { service, folders, servers, root } = await running(t)
  await service.configure({ addFolder: folders[0] + path.sep })
  assert.equal(servers.length, 1)
  const result = await service.configure({ addFolder: path.join(root, 'sumiu') })
  assert.deepEqual([result.ok, /não existe/.test(result.message)], [false, true])
})

test('Claude antigo ou ausente: não sobe e diz a versão que falta', async (t) => {
  for (const version of ['2.1.320', null]) {
    const env = harness(t)
    env.setup.version = version
    await env.service.start()
    await env.service.configure({ enabled: true, addFolder: env.folders[0] })
    assert.equal(env.servers.length, 0)
    const status = await env.service.status()
    assert.deepEqual([status.versionOk, status.version, status.minimumVersion], [false, version, '2.1.321'])
  }
})

test('versão que não deu para ler agora não derruba quem está no ar', async (t) => {
  const env = await running(t)
  await env.hook('UserPromptSubmit', { title: 'Oi' })
  env.setup.version = null
  await env.service.configure({ addFolder: env.folders[1] })
  assert.deepEqual([env.up().length, await env.state(), env.questions.length], [2, 'working', 0])
})

test('conta em uso pelo celular não pode ser removida; desligada, pode', async (t) => {
  const { service } = await running(t)
  await service.configure({ accountId: 'outra' })
  assert.equal(service.usesAccount('outra'), true)
  assert.equal(service.usesAccount('terceira'), false)
  await service.configure({ enabled: false })
  assert.equal(service.usesAccount('outra'), false)
})

test('conta por chave de API é recusada', async (t) => {
  const { service } = await running(t)
  assert.deepEqual(await service.configure({ accountId: 'chave' }), { ok: false, message: 'Conta por chave de API não serve.' })
})

test('a conversa vira bloco na primeira mensagem, com o começo dela no título', async (t) => {
  const { service, hook, sent, write, state } = await running(t)
  await hook('SessionStart')
  assert.deepEqual(service.list(), [])

  write(line('user', 'Arrume o login'))
  await hook('UserPromptSubmit', { title: 'Arrume o login', mode: 'default' })
  assert.deepEqual(service.list(), [{ id: SESSION, title: 'Arrume o login' }])
  assert.deepEqual(sent.at(-1), ['phone-sessions:session', { id: SESSION }])
  const conversation = await service.conversation(SESSION)
  assert.deepEqual([conversation.ok, conversation.mode, conversation.items.length], [true, 'default', 1])
  assert.equal(await state(), 'working')
})

test('bloco criado não volta: nem com mensagem nova, nem na abertura seguinte', async (t) => {
  const { service, hook, store } = await running(t)
  await hook('UserPromptSubmit', { title: 'Oi' })
  service.placed(SESSION)
  await hook('UserPromptSubmit', { title: 'De novo' })
  assert.deepEqual(service.list(), [])

  const next = harness(t, { store })
  await next.service.start()
  assert.deepEqual(next.service.list(), [])
})

test('ao reabrir o app a conversa continua legível, como encerrada até chegar mensagem nova', async (t) => {
  const { hook, write, store, file } = await running(t)
  write(line('user', 'Oi'), line('assistant', [{ type: 'text', text: 'Olá' }]))
  await hook('UserPromptSubmit', { title: 'Oi' })

  const next = harness(t, { store })
  await next.service.start()
  const reopened = await next.service.conversation(SESSION)
  assert.deepEqual([reopened.state, reopened.items.map((item) => item.text)], ['ended', ['Oi', 'Olá']])
  assert.ok(file)
})

test('espera a pessoa no celular: pelo pedido de permissão, pela notificação ou pela pergunta do Claude', async (t) => {
  const { hook, write, state, service } = await running(t)
  write(line('user', 'Oi'))
  await hook('UserPromptSubmit', { title: 'Oi' })
  for (const [event, extra] of [['PermissionRequest', {}], ['Notification', { kind: 'permission_prompt' }]]) {
    await hook(event, extra)
    assert.equal(await state(), 'waiting', event)
    // A resposta da pessoa aparece no arquivo como o resultado da ferramenta.
    write(line('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]))
    await service.tick()
    assert.equal(await state(), 'working', event)
  }
  await hook('Notification', { kind: 'idle_prompt' })
  assert.equal(await state(), 'working')

  // Sem gancho nenhum: a pergunta em aberto está no próprio arquivo.
  write(line('assistant', [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: {} }]))
  await service.tick()
  assert.equal(await state(), 'waiting')
})

test('a vez termina parada; a sessão que acaba ou o servidor que cai, encerrada', async (t) => {
  const { hook, state, servers } = await running(t)
  for (const event of ['Stop', 'StopFailure', 'Interrupt']) {
    await hook('UserPromptSubmit', { title: 'Oi' })
    await hook(event)
    assert.equal(await state(), 'idle', event)
  }
  await hook('SessionEnd')
  assert.equal(await state(), 'ended')

  await hook('UserPromptSubmit', { title: 'Oi' })
  servers[0].become('retrying')
  assert.equal(await state(), 'ended')
  // O servidor voltou e trouxe a conversa.
  servers[0].become('running')
  await hook('SessionStart')
  assert.equal(await state(), 'idle')
})

test('evento que chega depois de o servidor sair não deixa a conversa trabalhando para sempre', async (t) => {
  const { hook, service, state, servers, folders } = await running(t)
  await service.configure({ addFolder: folders[1] })
  await hook('UserPromptSubmit', { title: 'Oi' })
  servers[0].become('retrying')
  await hook('UserPromptSubmit', { title: 'Atrasado' })
  assert.equal(await state(), 'ended')
  await service.configure({ removeFolder: folders[0] })
  await hook('PermissionRequest')
  assert.equal(await state(), 'ended')
})

test('a conversa que anda avisa a janela; parada, não', async (t) => {
  const { hook, write, sent, service } = await running(t)
  write(line('user', 'Oi'))
  await hook('UserPromptSubmit', { title: 'Oi' })
  sent.length = 0
  await service.tick()
  assert.deepEqual(sent, [])
  write(line('assistant', [{ type: 'text', text: 'Olá' }]))
  await service.tick()
  assert.deepEqual(sent, [['phone-sessions:session', { id: SESSION }]])
})

test('conversa que não dá para ler: espera o arquivo nascer, depois diz isso; desconhecida também', async (t) => {
  const { hook, service, setup, sent, write } = await running(t)
  // O gancho dispara antes de o Claude gravar a primeira linha.
  await hook('UserPromptSubmit', { title: 'Oi' })
  assert.deepEqual([(await service.conversation(SESSION)).ok, (await service.conversation(SESSION)).items], [true, []])

  // Arquivo num formato que o app não conhece: conta como ilegível, não como conversa vazia.
  write('{"formato":"novo"}\n')
  await service.tick()
  sent.length = 0
  setup.now += 10_000
  await service.tick()
  await service.tick()
  assert.deepEqual(sent, [['phone-sessions:session', { id: SESSION }]])
  const unreadable = await service.conversation(SESSION)
  assert.deepEqual([unreadable.ok, unreadable.state], [false, 'working'])
  assert.match(unreadable.message, /continua normal no celular/)
  assert.equal((await service.conversation('outra-sessao-qualquer')).ok, false)
})

const INTERRUPTS = {
  desligar: () => ({ enabled: false }),
  'tirar a pasta': ({ folders }) => ({ removeFolder: folders[0] }),
  'trocar a conta': () => ({ accountId: 'outra' }),
  'desligar o acesso total': () => ({ fullAccess: false }),
}
for (const [name, patch] of Object.entries(INTERRUPTS)) {
  test(`${name} com conversa aberta pergunta antes; "não" deixa tudo como estava`, async (t) => {
    const env = await running(t)
    await env.service.configure({ fullAccess: true })
    await env.hook('UserPromptSubmit', { title: 'Oi' })
    const before = structuredClone(env.store.get('app.phoneSessions'))

    env.setup.answer = 0
    const refused = await env.service.configure(patch(env))
    assert.deepEqual([refused.ok, refused.cancelled, env.questions.length], [true, true, 1])
    assert.deepEqual(env.store.get('app.phoneSessions'), before)
    assert.equal(await env.state(), 'working')

    env.setup.answer = 1
    const accepted = await env.service.configure(patch(env))
    assert.equal(accepted.cancelled, undefined)
    assert.equal(await env.state(), 'ended')
  })
}

test('sem conversa aberta, nenhuma dessas mudanças pergunta', async (t) => {
  const env = await running(t)
  await env.service.configure({ fullAccess: true })
  await env.service.configure({ fullAccess: false })
  await env.service.configure({ accountId: 'outra' })
  assert.equal(env.up()[0].launches.at(-1).env.CONTA, 'outra')
  await env.service.configure({ removeFolder: env.folders[0] })
  await env.service.configure({ enabled: false })
  assert.deepEqual([env.questions.length, env.up().length, env.power.on.size], [0, 0, 0])
})

test('ligar o acesso total e adicionar pasta não interrompem ninguém; o modo entra quando a conversa acaba', async (t) => {
  const env = await running(t)
  const mode = (server) => server.launches.at(-1).args[server.launches.at(-1).args.indexOf('--permission-mode') + 1]
  await env.hook('UserPromptSubmit', { title: 'Oi' })

  await env.service.configure({ addFolder: env.folders[1] })
  await env.service.configure({ fullAccess: true })
  assert.equal(env.questions.length, 0)
  assert.equal(await env.state(), 'working')
  const [busy, free] = env.folders.map((folder) => env.up().find((server) => server.folder === folder))
  assert.deepEqual([mode(busy), mode(free)], ['default', 'bypassPermissions'])
  assert.deepEqual((await env.service.status()).folders.map((folder) => folder.accessPending), [true, false])

  await env.hook('SessionEnd')
  assert.equal(mode(env.up().find((server) => server.folder === env.folders[0])), 'bypassPermissions')
})

test('respondida a pergunta, o servidor do app sobe e o do terminal da resposta sai: seriam dois na mesma pasta', async (t) => {
  const ended = []
  const { servers, service } = await running(t, { service: { endAnswerTerminal: (settingsFile) => ended.push(settingsFile) } })
  ended.length = 0
  servers[0].become('blocked', 'trust')
  const [{ terminalArgs }] = (await service.status()).folders
  assert.deepEqual(terminalArgs, servers[0].launches[0].args)
  assert.deepEqual(ended, [])
  servers[0].become('running')
  assert.deepEqual(ended, [terminalArgs[terminalArgs.indexOf('--settings') + 1]])
})

test('nova tentativa não regrava as regras: mudar o arquivo impediria sessões no servidor do terminal', async (t) => {
  const { servers } = await running(t)
  const { args } = servers[0].launches[0]
  const file = args[args.indexOf('--settings') + 1]
  fs.utimesSync(file, 1, 1)
  servers[0].start()
  assert.equal(fs.statSync(file).mtimeMs, 1_000)
})

test('mudar a regra de enviar e-mail vale no servidor assim que ele fica sem conversa', async (t) => {
  let send = true
  const env = await running(t, { service: { gmailComEnvio: () => send } })
  const denied = () => {
    const { args } = env.servers[0].launches.at(-1)
    return Boolean(JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8')).permissions.deny)
  }
  await env.hook('UserPromptSubmit', { title: 'Oi' })
  send = false
  await env.service.tick()
  assert.equal(denied(), false)
  await env.hook('SessionEnd')
  assert.equal(denied(), true)
})

test('só o app abre o servidor dele num terminal, e só enquanto o Claude espera a resposta', async (t) => {
  const { service, servers } = await running(t)
  const { args } = servers[0].launches[0]
  assert.equal(service.mayRunInTerminal(args), false)
  servers[0].become('blocked', 'trust')
  assert.equal(service.mayRunInTerminal(args), true)
  servers[0].become('blocked', 'login')
  assert.equal(service.mayRunInTerminal(args), false)
  await service.configure({ enabled: false })
  assert.equal(service.mayRunInTerminal(args), false)
  // O da própria pessoa não é da conta do app.
  assert.equal(service.mayRunInTerminal(['remote-control', '--settings', '/dela.json']), true)
  assert.equal(service.mayRunInTerminal(['remote-control']), true)
})

test('o computador só fica acordado com pasta de pé: bloqueada, ele pode dormir', async (t) => {
  const { servers, power } = await running(t)
  servers[0].become('blocked', 'login')
  assert.equal(power.on.size, 0)
  servers[0].become('running')
  assert.equal(power.on.size, 1)
  // Rede que caiu: o app está religando, e dormir deixaria o celular sem volta.
  servers[0].become('retrying')
  assert.equal(power.on.size, 1)
})

test('mudança pedida com o app ainda abrindo espera a limpeza da abertura', async (t) => {
  const store = new Map([['app.phoneServers', [{ pid: 9, settings: 'server-x.json' }]]])
  let release
  const env = harness(t, { store, service: { endOrphans: () => new Promise((resolve) => (release = resolve)) } })
  const starting = env.service.start()
  const change = env.service.configure({ enabled: true, addFolder: env.folders[0] })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(env.servers.length, 0)
  release()
  await Promise.all([starting, change])
  assert.deepEqual(store.get('app.phoneServers').map(({ pid }) => pid), [50])
})

test('o que sobrou de uma queda do app é encerrado antes de subir servidor novo', async (t) => {
  const store = new Map([['app.phoneServers', [{ pid: 9, settings: 'server-x.json' }]]])
  const env = harness(t, { store })
  await env.service.start()
  assert.deepEqual(env.setup.orphans, [{ pid: 9, settings: 'server-x.json' }])
  await env.service.configure({ enabled: true, addFolder: env.folders[0] })
  assert.deepEqual(store.get('app.phoneServers').map(({ pid }) => pid), [50])
  await env.service.configure({ enabled: false })
  assert.deepEqual(store.get('app.phoneServers'), [])
})

test('sair do app espera os servidores encerrarem, e nada nasce depois', async (t) => {
  const { service, up, folders, store } = await running(t)
  let quits = 0
  let prevented = 0
  const event = { preventDefault: () => (prevented += 1) }
  const quit = new Promise((resolve) => {
    assert.equal(service.holdQuit(event, { quit: () => resolve((quits += 1)) }), true)
  })
  await quit
  assert.deepEqual([prevented, quits, up().length], [1, 1, 0])
  // Saída normal não deixa nada para a abertura seguinte procurar.
  assert.deepEqual(store.get('app.phoneServers'), [])
  assert.equal(service.holdQuit(event, { quit: () => (quits += 1) }), false)
  await service.configure({ addFolder: folders[1] })
  assert.equal(up().length, 0)
})
