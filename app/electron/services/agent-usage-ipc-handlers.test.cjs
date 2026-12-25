'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const handlers = new Map()
const listeners = new Map()
const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return {
      ipcMain: {
        handle: (channel, handler) => handlers.set(channel, handler),
        on: (channel, handler) => listeners.set(channel, handler),
        removeListener: (channel) => listeners.delete(channel),
      },
    }
  }
  return originalLoad.call(this, request, parent, isMain)
}
const { registerAgentUsageIpcHandlers } = require('./agent-usage-ipc-handlers.cjs')
Module._load = originalLoad

// Os testes de IPC não tocam a pasta de captura do app de verdade.
const semCaptura = () => ({ start() {}, stop() {}, list: () => [] })

test('agent usage IPC validates input and forwards only normalized parameters', async () => {
  const calls = []
  const service = {
    list: async () => ({ ok: true, providers: [], accounts: [] }),
    refresh: async () => ({ ok: true, providers: [], accounts: [] }),
    refreshAccount: async (id) => {
      calls.push(['refresh-account', id])
      return { ok: true, providers: [], accounts: [] }
    },
    removeAccount: async (id) => {
      calls.push(['remove', id])
      return { ok: true, removed: true }
    },
    consumeResetCredit: async (params) => {
      calls.push(['consume', params])
      return { ok: true, consumed: true }
    },
  }
  registerAgentUsageIpcHandlers({ service })

  const removed = await handlers.get('agent-usage:remove-account')({}, ' account-1 ')
  assert.equal(removed.ok, true)
  assert.deepEqual(calls[0], ['remove', 'account-1'])

  const consumed = await handlers.get('agent-usage:consume-reset-credit')({}, {
    accountId: ' account-1 ',
    creditId: ' credit-1 ',
  })
  assert.equal(consumed.ok, true)
  assert.deepEqual(calls[1], [
    'consume',
    { accountId: 'account-1', creditId: 'credit-1' },
  ])

  const invalidConsume = await handlers.get('agent-usage:consume-reset-credit')({}, {
    accountId: 'account-1',
  })
  assert.equal(invalidConsume.ok, false)
  assert.equal(calls.length, 2)

  const refreshed = await handlers.get('agent-usage:refresh-account')({}, ' account-1 ')
  assert.equal(refreshed.ok, true)
  assert.deepEqual(calls[2], ['refresh-account', 'account-1'])

  for (const invalidId of [undefined, '', '   ', 42, { id: 'account-1' }]) {
    const invalidRefresh = await handlers.get('agent-usage:refresh-account')({}, invalidId)
    assert.equal(invalidRefresh.ok, false, `id ${JSON.stringify(invalidId)} deve ser recusado`)
  }
  assert.equal(calls.length, 3, 'id inválido não chega ao serviço')
})

test('agent usage IPC liga visibilidade, política de energia e refresh manual ao scheduler central', async () => {
  const calls = []
  const service = {
    list: async () => ({ ok: true, providers: [], accounts: [] }),
    refresh: async () => {
      calls.push('refresh')
      return { ok: true, providers: [], accounts: [] }
    },
    refreshAccount: async () => ({ ok: true, providers: [], accounts: [] }),
  }
  let schedulerOptions
  const scheduler = {
    setConsumerState: (...args) => calls.push(['consumer', ...args]),
    refreshPowerPolicy: () => calls.push('power-policy'),
    setWindowVisible: (visible) => calls.push(['window', visible]),
    setSuspended: (suspended) => calls.push(['suspended', suspended]),
    manualRefreshStarted: async () => {
      calls.push('manual-start')
      return 123
    },
    manualRefreshFinished: (dashboard, options) => calls.push(['manual-finish', dashboard, options]),
    stop: () => calls.push('stop'),
  }
  const windowListeners = new Map()
  const window = {
    isDestroyed: () => false,
    isVisible: () => true,
    webContents: { id: 7, send() {} },
    on: (event, handler) => windowListeners.set(event, handler),
    removeListener: (event) => windowListeners.delete(event),
  }
  const powerListeners = new Map()
  const powerMonitor = {
    getSystemIdleTime: () => 90,
    isOnBatteryPower: () => true,
    on: (event, handler) => powerListeners.set(event, handler),
    removeListener: (event) => powerListeners.delete(event),
  }
  const watching = registerAgentUsageIpcHandlers({
    createSessionCapture: semCaptura,
    service,
    getMainWindow: () => window,
    powerMonitor,
    createWatcher: () => ({ start() {}, stop() {} }),
    createScheduler: (options) => {
      schedulerOptions = options
      return scheduler
    },
  })

  assert.equal(schedulerOptions.getSystemIdleTime(), 90)
  assert.equal(schedulerOptions.isOnBatteryPower(), true)
  assert.deepEqual(schedulerOptions.getActiveSessions(), [])

  listeners.get('agent-usage:scheduler-state')(
    { sender: window.webContents },
    'canvas-panel',
    { visible: true, performanceMode: false },
  )
  listeners.get('agent-usage:scheduler-state')(
    { sender: { id: 99 } },
    'canvas-panel',
    { visible: true, performanceMode: false },
  )
  assert.deepEqual(calls.filter((call) => Array.isArray(call) && call[0] === 'consumer'), [
    ['consumer', '7:canvas-panel', { visible: true, performanceMode: false }],
  ])

  powerListeners.get('on-battery')()
  powerListeners.get('suspend')()
  powerListeners.get('resume')()
  windowListeners.get('hide')()
  assert.deepEqual(
    calls.filter((call) => typeof call === 'string' || Array.isArray(call)),
    [
      ['consumer', '7:canvas-panel', { visible: true, performanceMode: false }],
      'power-policy',
      ['suspended', true],
      ['suspended', false],
      ['window', false],
    ],
  )

  const refreshed = await handlers.get('agent-usage:refresh')({})
  assert.equal(refreshed.ok, true)
  assert.deepEqual(calls.slice(-3), [
    'manual-start',
    'refresh',
    ['manual-finish', refreshed, { startedAt: 123 }],
  ])

  // macOS: a principal fechou escondida e outra abriu. Só a nova diz se há janela à vista.
  const newWindowListeners = new Map()
  watching.watchWindow({
    on: (event, handler) => newWindowListeners.set(event, handler),
    removeListener: (event) => newWindowListeners.delete(event),
  })
  assert.equal(windowListeners.size, 0)
  newWindowListeners.get('show')()
  assert.deepEqual(calls.at(-1), ['window', true])

  watching.stopWatching()
  assert.equal(newWindowListeners.size, 0)
  assert.equal(listeners.has('agent-usage:scheduler-state'), false)
  assert.equal(windowListeners.size, 0)
  assert.equal(powerListeners.size, 0)
  assert.equal(calls.at(-1), 'stop')
})

test('agent usage IPC não devolve ao renderer segredo que veio dentro da mensagem de uma exceção', async () => {
  const falha = () => {
    throw new Error('spawn falhou: OPENAI_API_KEY=CANARIOipc0a1b2c e https://u:CANARIOipcurl9z@proxy.example.com')
  }
  registerAgentUsageIpcHandlers({
    createSessionCapture: semCaptura,
    service: { list: falha, refresh: falha, refreshAccount: falha, reconnect: falha, removeAccount: falha, consumeResetCredit: falha },
  })

  const respostas = await Promise.all([
    handlers.get('agent-usage:list')({}),
    handlers.get('agent-usage:refresh')({}),
    handlers.get('agent-usage:refresh-account')({}, 'account-1'),
    handlers.get('agent-usage:reconnect')({}),
    handlers.get('agent-usage:remove-account')({}, 'account-1'),
    handlers.get('agent-usage:consume-reset-credit')({}, { accountId: 'account-1', creditId: 'credit-1' }),
  ])

  for (const resposta of respostas) {
    assert.equal(resposta.ok, false)
    assert.doesNotMatch(JSON.stringify(resposta), /CANARIO/)
    assert.match(resposta.message, /spawn falhou/, 'o motivo continua legível; só o segredo sai')
  }
})

test('a status line avisa a tela de uma conta só, e uma confirmação só com o painel visível', async () => {
  const sent = []
  let watcherOnChange
  let visible = false
  let refreshResult = null
  const service = {
    refreshLocal: async () => refreshResult,
    describeAccount: async (accountId) => ({ id: accountId, latestSample: { status: 'current' } }),
  }
  const window = {
    isDestroyed: () => false,
    isVisible: () => true,
    webContents: { id: 7, send: (channel, payload) => sent.push([channel, payload]) },
    on() {},
    removeListener() {},
  }
  const watching = registerAgentUsageIpcHandlers({
    createSessionCapture: semCaptura,
    service,
    getMainWindow: () => window,
    createWatcher: ({ onChange }) => {
      watcherOnChange = onChange
      return { start() {}, stop() {} }
    },
    createScheduler: () => ({
      isConsumerVisible: () => visible,
      setConsumerState() {},
      refreshPowerPolicy() {},
      setWindowVisible() {},
      setSuspended() {},
      stop() {},
    }),
  })

  try {
    // Número novo: a conta vai para a tela, com o painel aberto ou fechado.
    refreshResult = { ok: true, kind: 'sample', accountId: 'claude-account' }
    await watcherOnChange('claude')
    // Leitura repetida com o painel fechado: nada (antes, o painel inteiro ia a cada resposta do Claude).
    refreshResult = { ok: true, kind: 'confirmed', accountId: 'claude-account' }
    await watcherOnChange('claude')
    // Painel aberto: a confirmação vai, para a hora da medição e o selo de desatualizado seguirem certos.
    visible = true
    await watcherOnChange('claude')
    refreshResult = null
    await watcherOnChange('claude')

    assert.deepEqual(sent.map(([channel]) => channel), ['agent-usage:account-changed', 'agent-usage:account-changed'])
    assert.deepEqual(sent[0][1], { id: 'claude-account', latestSample: { status: 'current' } })
  } finally {
    watching.stopWatching?.()
  }
})

test('a captura por terminal entrega a janela à conta do terminal e manda o lote de sessões ao renderer', async () => {
  const sent = []
  const lidas = []
  let capturaOpcoes
  const chamadas = []
  const lidos = []
  const service = {
    refreshLocal: async (providerId, opcoes) => {
      chamadas.push([providerId, opcoes])
      return { ok: true, kind: 'sample', accountId: opcoes.accountId }
    },
    describeAccount: async (accountId) => ({ id: accountId }),
  }
  const window = {
    isDestroyed: () => false,
    isVisible: () => true,
    webContents: { id: 7, send: (channel, payload) => sent.push([channel, payload]) },
    on() {},
    removeListener() {},
  }
  const watching = registerAgentUsageIpcHandlers({
    service,
    getMainWindow: () => window,
    onSessionReadings: (lote) => lidos.push(lote),
    createWatcher: () => ({ start() {}, stop() {} }),
    // O registro de sessões recebe cada leitura; se ele falhar, o renderer ainda é avisado.
    onSessionReading: (reading) => {
      lidas.push(reading)
      throw new Error('banco ocupado')
    },
    createSessionCapture: (opcoes) => {
      capturaOpcoes = opcoes
      return { start() {}, stop() {}, list: () => [{ ptySessionId: 'canvas-a' }] }
    },
    createScheduler: () => ({
      isConsumerVisible: () => false,
      setConsumerState() {},
      refreshPowerPolicy() {},
      setWindowVisible() {},
      setSuspended() {},
      stop() {},
    }),
  })

  try {
    await capturaOpcoes.recordWindows({
      providerId: 'claude',
      accountId: 'conta-b',
      measuredAt: '2026-11-17T12:00:00.000Z',
      accountWindows: [{ key: 'five_hour' }],
    })
    assert.deepEqual(chamadas[0], [
      'claude',
      {
        accountId: 'conta-b',
        reading: { ok: true, collectedAt: '2026-11-17T12:00:00.000Z', metrics: [{ key: 'five_hour' }], identity: null },
      },
    ])
    assert.deepEqual(sent, [['agent-usage:account-changed', { id: 'conta-b' }]])

    capturaOpcoes.onChanged({ changed: [{ ptySessionId: 'canvas-a' }], removed: [] })
    assert.equal(sent.at(-1)[0], 'agent-usage:session-changed')
    assert.deepEqual(lidas, [{ ptySessionId: 'canvas-a' }])
    // O orquestrador soma o custo dos agentes que abriu a partir deste mesmo lote.
    assert.deepEqual(lidos, [{ changed: [{ ptySessionId: 'canvas-a' }], removed: [] }])
    assert.deepEqual(await handlers.get('agent-usage:sessions')({}), [{ ptySessionId: 'canvas-a' }])
  } finally {
    watching.stopWatching?.()
  }
})

test('external-sessions devolve a lista e fica vazia quando não dá para conferir', async () => {
  let falhar = false
  const watching = registerAgentUsageIpcHandlers({
    service: {},
    createWatcher: () => ({ start() {}, stop() {} }),
    createSessionCapture: semCaptura,
    createScheduler: () => ({ stop() {}, setWindowVisible() {} }),
    listExternalSessions: async () => {
      if (falhar) throw new Error('sem powershell')
      return [{ pid: 1 }]
    },
  })

  try {
    const listar = handlers.get('agent-usage:external-sessions')
    assert.deepEqual(await listar({}), [{ pid: 1 }])
    falhar = true
    assert.deepEqual(await listar({}), [])
  } finally {
    watching.stopWatching?.()
  }
})

test('claude-cost-history lê as pastas informadas, limita o período e devolve erro sem vazar', async () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-cost-ipc-'))
  fs.mkdirSync(path.join(root, 'projects', 'p'), { recursive: true })
  const now = new Date().toISOString()
  const line = (id, timestamp) =>
    JSON.stringify({ type: 'assistant', cwd: '/a/projeto-x', timestamp, requestId: id, message: { id, model: 'm', usage: { input_tokens: 7, output_tokens: 1 } } })
  fs.writeFileSync(path.join(root, 'projects', 'p', 'a.jsonl'), [line('1', now), line('2', '2020-01-01T00:00:00.000Z')].join('\n'))
  // A mesma pasta serve de CODEX_HOME: uma conversa do Codex, com modelo que a tabela tem.
  fs.mkdirSync(path.join(root, 'sessions'))
  fs.writeFileSync(path.join(root, 'sessions', 'rollout-a.jsonl'), [
    { type: 'session_meta', payload: { cwd: '/a/projeto-y' } },
    { type: 'turn_context', payload: { model: 'outro' } },
    { type: 'token_usage_record', payload: { response_id: 'r', usage: { input_tokens: 1000000, output_tokens: 0 } } },
  ].map((item) => JSON.stringify({ timestamp: now, ...item })).join('\n'))
  try {
    registerAgentUsageIpcHandlers({
      service: { list: async () => ({}), refresh: async () => ({}), refreshAccount: async () => ({}), refreshLocal: async () => ({}) },
      createSessionCapture: semCaptura,
      getClaudeRoots: () => [root],
      getCodexRoots: () => [root],
      claudePricingFile: path.join(root, 'nao-existe.json'),
      // Sem arquivo do usuário, o preço vem da tabela; 'm' não está nela, então fica "sem preço".
      aiPricing: { get: async () => ({ origin: 'reserva', table: { asOf: '2026-11-18', currency: 'USD', models: [{ id: 'outro', input: 1, output: 2, cacheRead: null, cacheWrite5m: null, cacheWrite1h: null }], subscriptions: [] } }) },
    })
    const result = await handlers.get('agent-usage:claude-cost-history')({}, { days: 5 })
    assert.equal(result.ok, true)
    assert.equal(result.pricing.asOf, '2026-11-18')
    assert.deepEqual(result.unpricedModels, ['m'])
    assert.deepEqual(result.rows.map((row) => [row.origin, row.project, row.input, row.costUsd]), [
      ['claude', 'projeto-x', 7, null],
      ['codex', 'projeto-y', 1000000, 1],
    ])

    const pricing = await handlers.get('agent-usage:ai-pricing')({}, { force: true })
    assert.equal(pricing.ok, true)
    assert.equal(pricing.origin, 'reserva')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('ligar e desligar a coleta do Claude chama a status line injetada, devolve o estado novo e traduz a falha sem vazar detalhe', async () => {
  const calls = []
  let ligada = false
  const statusline = {
    status: () => ({ installed: ligada }),
    install: () => {
      calls.push('install')
      ligada = true
      return { ok: true }
    },
    uninstall: () => {
      calls.push('uninstall')
      ligada = false
      return { ok: true }
    },
  }
  const vazio = async () => ({ ok: true, providers: [], accounts: [] })
  registerAgentUsageIpcHandlers({
    service: { list: vazio, refresh: vazio, refreshAccount: vazio, addAccount: vazio, removeAccount: vazio, consumeResetCredit: vazio },
    statusline,
    createSessionCapture: semCaptura,
  })

  assert.deepEqual(await handlers.get('agent-usage:claude-statusline-status')(null), { ok: true, installed: false })
  assert.deepEqual(await handlers.get('agent-usage:enable-claude-statusline')(null), { ok: true, installed: true })
  assert.deepEqual(await handlers.get('agent-usage:disable-claude-statusline')(null), { ok: true, installed: false })
  assert.deepEqual(calls, ['install', 'uninstall'])

  // Uma falha do serviço vira resposta de erro, não exceção para o renderer.
  statusline.install = () => {
    throw new Error('sem permissão em /caminho/privado')
  }
  const falha = await handlers.get('agent-usage:enable-claude-statusline')(null)
  assert.equal(falha.ok, false)
  assert.equal(typeof falha.message, 'string')
})

test('o andamento, cada conta que responde e a mudança de lista chegam à tela pelo canal certo', async () => {
  let avisar
  const enviados = []
  const { stopWatching } = registerAgentUsageIpcHandlers({
    createSessionCapture: semCaptura,
    createWatcher: () => ({ start() {}, stop() {} }),
    getMainWindow: () => ({ isDestroyed: () => false, webContents: { send: (canal, valor) => enviados.push([canal, valor]) } }),
    service: {
      list: async () => ({ ok: true, accounts: ['lista'] }),
      refreshAccount: async () => ({ ok: true }),
      describeAccount: async (id) => ({ id }),
      subscribe: (listener) => {
        avisar = listener
        return () => {
          avisar = null
        }
      },
    },
  })

  avisar({ type: 'progress', progress: { done: 1, total: 3, pending: ['b'] } })
  avisar({ type: 'login', accountId: 'a', relinked: false })
  avisar({ type: 'login', accountId: 'b', relinked: true })
  avisar({ type: 'dashboard' })
  await new Promise((resolve) => setImmediate(resolve))

  assert.deepEqual(enviados, [
    ['agent-usage:progress', { done: 1, total: 3, pending: ['b'] }],
    ['agent-usage:account-changed', { id: 'a' }],
    ['agent-usage:changed', { ok: true, accounts: ['lista'] }],
    ['agent-usage:changed', { ok: true, accounts: ['lista'] }],
  ])
  stopWatching()
  assert.equal(avisar, null)
})

test('usage-stats grava o registro próprio ao pedir e sozinho, depois que o app abre', async (t) => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-stats-ipc-'))
  fs.mkdirSync(path.join(root, 'projects', 'p'), { recursive: true })
  fs.writeFileSync(path.join(root, 'projects', 'p', 'a.jsonl'), JSON.stringify({ type: 'assistant', sessionId: 'a', cwd: '/a/projeto-x', timestamp: '2026-03-02T12:00:00.000Z', requestId: '1', message: { id: '1', model: 'm', usage: { input_tokens: 7, output_tokens: 1 } } }))
  const usageStatsFile = path.join(root, 'usage-stats.json')
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const watching = registerAgentUsageIpcHandlers({
    service: { list: async () => ({}), refresh: async () => ({}), refreshAccount: async () => ({}), refreshLocal: async () => ({}) },
    createSessionCapture: semCaptura,
    getClaudeRoots: () => [root],
    usageStatsFile,
  })
  try {
    t.mock.timers.tick(5 * 60 * 1000)
    for (let turn = 0; turn < 500 && !fs.existsSync(usageStatsFile); turn += 1) await new Promise((resolve) => setImmediate(resolve))
    assert.ok(fs.existsSync(usageStatsFile), 'a coleta em segundo plano gravou o registro')

    const result = await handlers.get('agent-usage:usage-stats')()
    assert.equal(result.ok, true)
    assert.equal(result.warning, null)
    assert.deepEqual(result.sessions.map((session) => session.project), ['projeto-x'])
  } finally {
    watching.stopWatching()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a coleta em segundo plano das estatísticas roda no máximo uma vez por dia', async (t) => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-stats-dia-'))
  const usageStatsFile = path.join(root, 'usage-stats.json')
  fs.writeFileSync(usageStatsFile, '{"version":1,"sessions":{}}')
  let reads = 0
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const watching = registerAgentUsageIpcHandlers({
    service: { list: async () => ({}), refresh: async () => ({}), refreshAccount: async () => ({}), refreshLocal: async () => ({}) },
    createSessionCapture: semCaptura,
    getClaudeRoots: () => {
      reads += 1
      return []
    },
    usageStatsFile,
  })
  try {
    t.mock.timers.tick(5 * 60 * 1000)
    assert.equal(reads, 0, 'registro de agora: abrir o app não relê as conversas')

    const ontem = new Date(Date.now() - 25 * 60 * 60 * 1000)
    fs.utimesSync(usageStatsFile, ontem, ontem)
    t.mock.timers.tick(6 * 60 * 60 * 1000)
    assert.equal(reads, 1)

    // Mesmo sem nada novo para gravar, a coleta conta: a próxima só no dia seguinte.
    for (let turn = 0; turn < 500 && fs.statSync(usageStatsFile).mtimeMs < Date.now() - 60_000; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve))
    }
    t.mock.timers.tick(6 * 60 * 60 * 1000)
    assert.equal(reads, 1)
  } finally {
    watching.stopWatching()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
