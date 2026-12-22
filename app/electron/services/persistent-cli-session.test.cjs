require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Este módulo mantém o estado das sessões dentro do factory e depende de
// processo, adapter e streams reais, o que torna caro montar um harness
// completo só para o ciclo de vida dos timers. O teste abaixo é estrutural:
// vigia a invariante que o bug violou, que é barata de verificar por leitura
// e cara de descobrir em produção.
const SOURCE = fs.readFileSync(
  path.join(__dirname, 'persistent-cli-session.cjs'),
  'utf8',
)

/** Corpo de uma função de nível superior do módulo, por chaves balanceadas. */
function corpoDaFuncao(fonte, nome) {
  const inicio = fonte.indexOf(`function ${nome}(`)
  assert.notEqual(inicio, -1, `função ${nome} não encontrada`)

  // Começa depois da lista de parâmetros, senão um default como
  // `options = {}` abriria e fecharia chave antes do corpo de verdade.
  const abreCorpo = fonte.indexOf(') {', inicio)
  assert.notEqual(abreCorpo, -1, `não achei o início do corpo de ${nome}`)

  let profundidade = 0
  for (let i = abreCorpo + 2; i < fonte.length; i += 1) {
    if (fonte[i] === '{') profundidade += 1
    if (fonte[i] === '}') {
      profundidade -= 1
      if (profundidade === 0) return fonte.slice(inicio, i + 1)
    }
  }
  throw new Error(`não consegui delimitar o corpo de ${nome}`)
}

test('as funções que encerram a sessão cancelam o fallback de prompt', () => {
  // Os dois timers pertencem ao mesmo `activeRun`. Nos caminhos de
  // encerramento eles têm de morrer juntos: limpar só o da execução deixava o
  // fallback agendado sobreviver, e ao disparar ele escrevia num stdin já
  // morto — o write falhava e a UI recebia um erro espúrio segundos depois de
  // a thread ter sido parada pelo usuário.
  //
  // A verificação é por função inteira, não por proximidade de linha: nem todo
  // `clearPersistentRunTimer` encerra a execução (em `handlePersistentEvent`
  // ele só marca que houve saída visível, com o prompt ainda por enviar, e ali
  // cancelar o fallback quebraria o fluxo).
  for (const nome of ['handlePersistentClose', 'closePersistentSession', 'failPersistentRun']) {
    const corpo = corpoDaFuncao(SOURCE, nome)
    assert.ok(
      corpo.includes('clearDeferredPromptFallback('),
      `${nome} encerra a execução mas não cancela o fallback de prompt`,
    )
  }
})

test('cada caminho de saída de handlePersistentClose cancela o fallback', () => {
  // A função tem retornos antecipados; um deles esquecido reintroduz o bug.
  const corpo = corpoDaFuncao(SOURCE, 'handlePersistentClose')
  const cancelamentos = corpo.match(/clearDeferredPromptFallback\(/g) ?? []

  assert.ok(
    cancelamentos.length >= 2,
    `esperava um cancelamento por caminho de saída, encontrei ${cancelamentos.length}`,
  )
})

test('o fallback de prompt é sempre cancelado antes de ser reagendado', () => {
  // Reagendar sem cancelar perderia a referência do timer anterior, que
  // seguiria vivo sem ninguém para pará-lo.
  const agendamentos = SOURCE.split('\n').filter((linha) =>
    linha.includes('deferredPromptFallbackTimer = setTimeout('),
  )

  assert.equal(
    agendamentos.length,
    1,
    'há mais de um ponto agendando o fallback — cada um precisaria cancelar o anterior',
  )
  assert.match(
    SOURCE,
    /!activeRun\.deferredPromptFallbackTimer/,
    'o agendamento deveria ser guardado por uma checagem de timer já existente',
  )
})

// ── Conta do chat no processo persistente (15/11/2026) ───────────────────────

test('o processo persistente só é reaproveitado na mesma conta; trocar de conta abre outro com o ambiente dela', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { EventEmitter } = require('node:events')
  const { PassThrough } = require('node:stream')
  const { createPersistentCliSessionManager } = require('./persistent-cli-session.cjs')

  const spawns = []
  const live = new Set()
  const cliManager = {
    spawn(threadId, command, args, cwd, options) {
      spawns.push({ threadId, env: options.env ?? null })
      live.add(threadId)
      const child = new EventEmitter()
      child.stdout = new PassThrough()
      child.stderr = new PassThrough()
      child.pid = spawns.length
      return child
    },
    has: (threadId) => live.has(threadId),
    write: () => true,
    kill(threadId) {
      live.delete(threadId)
      return true
    },
  }
  const manager = createPersistentCliSessionManager({
    cliManager,
    stoppedSessions: new Set(),
    sendTerminalEvents: () => {},
    sendCliEvent: () => {},
    recordModelAvailabilityEvent: () => null,
  })
  const adapter = {
    getPersistentSpawnArgs: () => ({ command: 'cli-falsa', args: [] }),
    createPersistentInput: () => ({ input: 'prompt\n', didStartSession: true, didSendPrompt: true }),
  }
  const model = { id: 'm', name: 'Modelo', cliType: 'codex-app-server' }
  const contaA = { accountId: 'codex-a', label: 'Pessoal', env: { CODEX_HOME: '/perfis/a' } }
  const contaB = { accountId: 'codex-b', label: 'Trabalho', env: { CODEX_HOME: '/perfis/b' } }
  const send = (account) =>
    manager.sendPersistentCliRequest({
      adapter,
      targetWebContents: null,
      streamSessionId: 's',
      threadId: 'thread-1',
      prompt: 'oi',
      context: { isContinuation: false },
      threadSession: {},
      cliType: 'codex-app-server',
      model,
      cwd: '/projeto',
      orchestrationBridge: null,
      orchestrationContext: {},
      account,
    })

  assert.equal(send(contaA).ok, true)
  assert.deepEqual(spawns.map((item) => item.env), [{ CODEX_HOME: '/perfis/a' }])
  assert.equal(manager.canReusePersistentSession('thread-1', model, '/projeto', 'codex-a'), true)
  assert.equal(manager.canReusePersistentSession('thread-1', model, '/projeto', 'codex-b'), false)
  assert.equal(manager.canReusePersistentSession('thread-1', model, '/projeto', null), false)

  // Mesma conta: o processo vivo continua sendo o da conversa (ainda ocupado, não abre outro).
  assert.equal(send(contaA).ok, false)
  assert.equal(spawns.length, 1)

  // Outra conta: o processo da anterior fecha e o novo nasce com o ambiente dela.
  assert.equal(send(contaB).ok, true)
  assert.deepEqual(spawns.map((item) => item.env), [{ CODEX_HOME: '/perfis/a' }, { CODEX_HOME: '/perfis/b' }])

  // Login do sistema: sem ambiente próprio (o cliManager usa o de sempre).
  assert.equal(send(null).ok, true)
  assert.equal(spawns[2].env, null)
  manager.closePersistentSession('thread-1', { force: true })
})

// ── Ações sensíveis e custo por resposta (16/11/2026) ───────────────────────

function permissionHarness(t, options = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { EventEmitter } = require('node:events')
  const { PassThrough } = require('node:stream')
  const { createPersistentCliSessionManager } = require('./persistent-cli-session.cjs')

  const writes = []
  const events = []
  const children = []
  const live = new Set()
  let clock = Date.parse('2026-11-16T03:00:00.000Z')
  let ids = 0
  const cliManager = {
    spawn(threadId) {
      live.add(threadId)
      const child = new EventEmitter()
      child.stdout = new PassThrough()
      child.stderr = new PassThrough()
      children.push(child)
      return child
    },
    has: (threadId) => live.has(threadId),
    write(threadId, input) {
      writes.push(input)
      return live.has(threadId)
    },
    kill(threadId) {
      live.delete(threadId)
      return true
    },
  }
  const manager = createPersistentCliSessionManager({
    cliManager,
    stoppedSessions: new Set(),
    sendTerminalEvents: () => {},
    sendCliEvent: (_target, event) => events.push(event),
    recordModelAvailabilityEvent: () => null,
    now: () => clock,
    createDecisionId: () => `00000000-0000-4000-8000-00000000000${++ids}`,
    ...options,
  })
  // A CLI de mentira devolve o evento que a linha descreve (JSON).
  const adapter = {
    getPersistentSpawnArgs: () => ({ command: 'cli-falsa', args: [] }),
    createPersistentInput: (prompt) => ({ input: `prompt:${prompt}\n`, didStartSession: true, didSendPrompt: true }),
    parseLine: options.parseLine ?? ((line) => JSON.parse(line)),
  }
  const send = (confirmSensitiveActions, extra = {}) =>
    manager.sendPersistentCliRequest({
      adapter,
      targetWebContents: null,
      streamSessionId: 's',
      threadId: 'thread-1',
      prompt: 'oi',
      context: { isContinuation: false, confirmSensitiveActions, ...extra },
      threadSession: {},
      cliType: 'codex-app-server',
      model: { id: 'm', name: 'Modelo', cliType: 'codex-app-server' },
      cwd: '/projeto',
      orchestrationBridge: { handleCliEvent: () => ({ handled: false }) },
      orchestrationContext: { parentThreadId: 'conversa-1' },
    })
  const emit = async (event) => {
    children.at(-1).stdout.write(`${JSON.stringify(event)}\n`)
    await new Promise((resolve) => setImmediate(resolve))
  }
  const permission = {
    type: 'control',
    responseInput: 'APROVA\n',
    permission: { title: 'O Codex quer rodar um comando', detail: 'Comando: rm -rf build', denyInput: 'NEGA\n' },
  }
  const exit = () => children.at(-1).emit('close', 1, null)
  return { manager, writes, events, children, send, emit, exit, permission, advance: (ms) => (clock += ms) }
}

test('ações sensíveis: com a opção, o pedido da CLI espera o sim no chat; o não chega à CLI', async (t) => {
  const h = permissionHarness(t)
  assert.equal(h.send(true).ok, true)
  await h.emit(h.permission)

  assert.equal(h.writes.includes('APROVA\n'), false, 'nada é aprovado sozinho')
  const [card] = h.manager.listPermissionRequests()
  assert.equal(card.kind, 'permission')
  assert.equal(card.reason, 'O Codex quer rodar um comando')
  assert.equal(card.permissionDetail, 'Comando: rm -rf build')
  assert.equal(card.parentThreadId, 'conversa-1')
  assert.equal(card.approveInput, undefined, 'a resposta crua não sai do processo principal')
  assert.equal(h.events.find((event) => event.type === 'provider_switch_request').threadId, 'conversa-1')

  assert.deepEqual(h.manager.respondPermission({ decisionId: card.decisionId, allow: false }), {
    ok: true,
    decisionId: card.decisionId,
    outcome: 'refused',
  })
  assert.equal(h.writes.at(-1), 'NEGA\n')
  assert.equal(h.manager.respondPermission({ decisionId: card.decisionId, allow: true }).code, 'DECISION_NOT_PENDING')
  assert.equal(h.writes.includes('APROVA\n'), false)
})

test('ações sensíveis: sem resposta em 10 minutos o pedido é negado; sem a opção, aprova como antes', async (t) => {
  const h = permissionHarness(t)
  h.send(true)
  await h.emit(h.permission)
  h.advance(9 * 60 * 1000)
  h.manager.expirePermissionRequests()
  assert.equal(h.manager.listPermissionRequests().length, 1)
  h.advance(60 * 1000)
  h.manager.expirePermissionRequests()
  assert.equal(h.manager.listPermissionRequests().length, 0)
  assert.equal(h.writes.at(-1), 'NEGA\n')
  assert.equal(h.events.at(-1).outcome, 'expired')

  // Ligar ou desligar a opção troca o processo: ele nasceu com ou sem acesso total.
  assert.equal(h.manager.canReusePersistentSession('thread-1', { id: 'm', name: 'Modelo', cliType: 'codex-app-server' }, '/projeto', null, {}), false)
  h.manager.closePersistentSession('thread-1', { force: true })
  h.send(false)
  await h.emit(h.permission)
  assert.equal(h.writes.at(-1), 'APROVA\n')
  assert.equal(h.manager.listPermissionRequests().length, 0)
})

test('só leitura nega na hora o que a CLI pedir; mudar o nível de acesso ou só coordenar abre outro processo', async (t) => {
  const h = permissionHarness(t)
  const model = { id: 'm', name: 'Modelo', cliType: 'codex-app-server' }
  const serve = (context) => h.manager.canReusePersistentSession('thread-1', model, '/projeto', null, context)
  h.send(true, { accessLevel: 'read' })
  await h.emit(h.permission)
  assert.equal(h.writes.at(-1), 'NEGA\n')
  assert.equal(h.manager.listPermissionRequests().length, 0)

  assert.equal(serve({ confirmSensitiveActions: true, accessLevel: 'read' }), true)
  assert.equal(serve({ confirmSensitiveActions: true, accessLevel: 'project' }), false)
  assert.equal(serve({ confirmSensitiveActions: true }), false)
  assert.equal(serve({ confirmSensitiveActions: true, accessLevel: 'read', coordinatorOnly: true }), false)
})

test('ações sensíveis: no prazo de 10 minutos vale a recomendada do pedido; sem recomendada, nega', async (t) => {
  const h = permissionHarness(t)
  h.send(true)
  await h.emit({ ...h.permission, permission: { ...h.permission.permission, recommendedAllow: true, kind: 'read' } })
  assert.equal(h.events.find((e) => e.type === 'provider_switch_request').onTimeout, 'allow')
  h.advance(10 * 60 * 1000)
  h.manager.expirePermissionRequests()
  assert.equal(h.writes.at(-1), 'APROVA\n')
  assert.equal(h.events.at(-1).outcome, 'expired')
  assert.match(h.events.at(-1).message, /Aplicada por falta de resposta/)
})

for (const kind of ['delete', 'move', 'execute', 'edit', 'fetch', 'other', undefined]) {
  test(`ações sensíveis: recomendada do tipo ${kind} continua negada no prazo`, async (t) => {
    const h = permissionHarness(t)
    h.send(true)
    await h.emit({ ...h.permission, permission: { ...h.permission.permission, recommendedAllow: true, kind } })
    assert.equal(h.events.find((e) => e.type === 'provider_switch_request').onTimeout, 'deny', String(kind))
    h.advance(10 * 60 * 1000)
    h.manager.expirePermissionRequests()
    assert.equal(h.writes.at(-1), 'NEGA\n', String(kind))
    assert.match(h.events.at(-1).message, /destrutiva/)
  })
}

const PERGUNTA_DE_MCP = {
  id: 7,
  method: 'mcpServer/elicitation/request',
  params: { threadId: 't', serverName: 'eco', mode: 'form', message: 'Enviar mesmo?', requestedSchema: { type: 'object', properties: {} } },
}

const PEDIDOS_DOS_ADAPTADORES = [
  {
    nome: 'Gemini ACP',
    parseLine: require('./adapters/gemini-acp-adapter.cjs').parseLine,
    pedido: (id) => ({
      jsonrpc: '2.0',
      id,
      method: 'session/request_permission',
      params: {
        options: [
          { optionId: 'proceed_always', kind: 'allow_always' },
          { optionId: 'proceed_once', kind: 'allow_once' },
          { optionId: 'cancel', kind: 'reject_once' },
        ],
        toolCall: { title: 'rm -rf build', kind: 'execute' },
      },
    }),
    // "Aprovar tudo" responde um pedido por vez: nada de `allow_always` gravado na CLI.
    sim: { outcome: { outcome: 'selected', optionId: 'proceed_once' } },
  },
  {
    nome: 'Codex app-server',
    parseLine: require('./adapters/codex-app-server-adapter.cjs').parseLine,
    pedido: (id) => ({
      jsonrpc: '2.0',
      id,
      method: 'item/commandExecution/requestApproval',
      params: { command: 'rm -rf build' },
    }),
    sim: { decision: 'accept' },
  },
]

for (const { nome, parseLine, pedido, sim } of PEDIDOS_DOS_ADAPTADORES) {
  test(`${nome}: aprovar tudo desta sessão responde os pendentes e os próximos, e acaba com a sessão`, async (t) => {
    const h = permissionHarness(t, { parseLine })
    const resposta = (id) =>
      h.writes.map((input) => (input.startsWith('{') ? JSON.parse(input) : {})).find((item) => item.id === id)?.result
    h.send(true)
    await h.emit(pedido(1))
    await h.emit(pedido(2))
    const [card] = h.manager.listPermissionRequests()
    assert.equal(card.allowsSession, true)
    assert.equal(card.onTimeout, 'deny', 'a CLI não manda opção recomendada')

    h.manager.respondPermission({ decisionId: card.decisionId, allow: true, forSession: true })
    assert.deepEqual([resposta(1), resposta(2)], [sim, sim])
    await h.emit(pedido(3))
    assert.deepEqual(resposta(3), sim)
    assert.equal(h.manager.listPermissionRequests().length, 0)

    // Sessão nova pergunta de novo: a escolha não é gravada em lugar nenhum.
    h.manager.closePersistentSession('thread-1', { force: true })
    h.send(true)
    await h.emit(pedido(4))
    assert.equal(h.manager.listPermissionRequests().length, 1)
    assert.equal(resposta(4), undefined)
  })
}

test('processo parado que só fecha depois não vira erro nem texto no pedido seguinte', async (t) => {
  const h = permissionHarness(t)
  h.send(false)
  h.manager.closePersistentSession('thread-1')
  h.send(false)

  // No Windows o processo parado ainda escreve e só depois fecha, com o novo já aberto.
  const antes = h.events.length
  h.children[0].stdout.write(`${JSON.stringify({ type: 'text', text: 'resto do pedido parado' })}\n`)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(h.events.length, antes)
  h.children[0].emit('close', null, 'SIGTERM')

  assert.equal(h.children.length, 2)
  assert.deepEqual(h.events.filter((event) => event.type === 'error'), [])
})

test('CLI que morre com pedido na tela leva o card junto', async (t) => {
  const h = permissionHarness(t)
  h.send(true)
  await h.emit(h.permission)
  h.exit()
  assert.equal(h.manager.listPermissionRequests().length, 0)
  assert.equal(h.events.find((event) => event.type === 'provider_switch_resolved').outcome, 'run_finished')
})

test('aprovar tudo desta sessão não cobre pergunta de MCP nem o turno que o app abre sozinho', async (t) => {
  const h = permissionHarness(t, { parseLine: require('./adapters/codex-app-server-adapter.cjs').parseLine })
  const [, codex] = PEDIDOS_DOS_ADAPTADORES
  h.send(true)
  await h.emit(codex.pedido(1))
  h.manager.respondPermission({
    decisionId: h.manager.listPermissionRequests()[0].decisionId,
    allow: true,
    forSession: true,
  })

  await h.emit(PERGUNTA_DE_MCP)
  const [pergunta] = h.manager.listPermissionRequests()
  assert.equal(pergunta.reason, 'Um MCP pede confirmação')
  assert.equal(pergunta.allowsSession, false)
  h.manager.respondPermission({ decisionId: pergunta.decisionId, allow: false })

  await h.emit({ jsonrpc: '2.0', method: 'turn/completed', params: { turn: { status: 'completed' } } })
  assert.equal(h.send(true, { coordinatorOnly: true }).ok, true)
  await h.emit(codex.pedido(9))
  const [doApp] = h.manager.listPermissionRequests()
  assert.equal(doApp.allowsSession, false)
})

test('pergunta de MCP com a confirmação ligada vai ao card, e só o sim da pessoa aceita', async (t) => {
  const h = permissionHarness(t, { parseLine: require('./adapters/codex-app-server-adapter.cjs').parseLine })
  h.send(true)
  await h.emit(PERGUNTA_DE_MCP)
  const [card] = h.manager.listPermissionRequests()
  assert.equal(card.reason, 'Um MCP pede confirmação')
  assert.equal(h.writes.some((input) => input.includes('"action"')), false, 'nada respondido antes da pessoa')

  h.manager.respondPermission({ decisionId: card.decisionId, allow: true })
  assert.equal(JSON.parse(h.writes.at(-1)).result.action, 'accept')
})

test('pergunta de MCP sem a confirmação é recusada na hora, com aviso no painel de atividade', async (t) => {
  const avisos = []
  const h = permissionHarness(t, {
    parseLine: require('./adapters/codex-app-server-adapter.cjs').parseLine,
    sendTerminalEvents: (_target, _thread, events) => avisos.push(...events),
  })
  h.send(false)
  await h.emit(PERGUNTA_DE_MCP)

  assert.equal(JSON.parse(h.writes.at(-1)).result.action, 'decline')
  assert.deepEqual(h.manager.listPermissionRequests(), [])
  assert.equal(avisos.find((aviso) => aviso.title === 'Pedido de MCP recusado')?.chunk, 'MCP eco: Enviar mesmo?')
})

test('Claude: a recusa leva o motivo na própria resposta, sem abrir outro turno', async (t) => {
  const h = permissionHarness(t, { parseLine: require('./adapters/claude-adapter.cjs').parseLine })
  h.send(true)
  await h.emit({ type: 'control_request', request_id: 'req-1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'rm -rf build' } } })
  const [card] = h.manager.listPermissionRequests()
  assert.equal(card.denyWithReason, undefined, 'função não atravessa o IPC')

  h.manager.respondPermission({ decisionId: card.decisionId, allow: false, reason: 'não apague o build' })
  assert.match(JSON.parse(h.writes.at(-1)).response.response.message, /Motivo: não apague o build/)
  assert.match(h.events.at(-1).message, /junto da recusa/)

  const escritas = h.writes.length
  await h.emit({ type: 'result', subtype: 'success', result: 'ok' })
  assert.equal(h.writes.length, escritas)
  assert.equal(h.events.filter((event) => event.type === 'done').length, 1)
})

test('custo do processo persistente: o total acumulado do Claude vira o custo de cada resposta', async (t) => {
  const h = permissionHarness(t)
  h.send(false)
  const custos = []
  const original = h.events.push.bind(h.events)
  h.events.push = (event) => {
    if (event.type === 'done') custos.push(event.cost)
    return original(event)
  }
  await h.emit({ type: 'done', cost: 0.05 })
  h.send(false)
  await h.emit({ type: 'done', cost: 0.12 })
  assert.deepEqual(custos, [0.05, 0.07])
})

test('Claude recebe o prompt na abertura, sem esperar o anúncio da sessão, e uma vez só', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const { createPersistentCliSessionManager } = require('./persistent-cli-session.cjs')
  const claude = require('./adapters/claude-adapter.cjs')
  const escritas = []
  const processo = Object.assign(new (require('node:events').EventEmitter)(), {
    stdout: new (require('node:stream').PassThrough)(),
    stderr: new (require('node:stream').PassThrough)(),
  })
  const sessoes = createPersistentCliSessionManager({
    cliManager: { spawn: () => processo, write: (_thread, texto) => { escritas.push(texto); return true }, kill: () => {}, isRunning: () => true },
    stoppedSessions: new Set(),
    sendTerminalEvents: () => {},
    sendCliEvent: () => {},
    recordModelAvailabilityEvent: () => {},
  })

  const resultado = sessoes.sendPersistentCliRequest({
    adapter: claude, targetWebContents: {}, streamSessionId: 's1', threadId: 'thread-sem-init', prompt: 'Oi', resumePrompt: 'Oi',
    context: {}, threadSession: {}, cliType: 'claude', model: { name: 'Claude' }, cwd: process.cwd(), orchestrationContext: {},
  })

  assert.equal(resultado.ok, true, resultado.message)
  assert.equal(JSON.parse(escritas[0]).message.content[0].text, 'Oi')
  processo.stdout.write(`${JSON.stringify({ type: 'system', subtype: 'init', session_id: 'sessao-1' })}\n`)
  t.mock.timers.tick(5000)
  assert.equal(escritas.length, 1)
})

test('recusa com motivo: vai ao registro e abre o turno seguinte com o motivo, sem encerrar a resposta antes', async (t) => {
  const registro = []
  const h = permissionHarness(t, { recordPermissionRefusal: (decision) => registro.push(decision) })
  h.send(true)
  await h.emit(h.permission)
  const [card] = h.manager.listPermissionRequests()

  h.manager.respondPermission({ decisionId: card.decisionId, allow: false, reason: 'não apague o build' })

  assert.equal(h.writes.at(-1), 'NEGA\n', 'a recusa segue no formato de sempre')
  assert.match(h.events.at(-1).message, /O motivo vai ao agente/)
  assert.equal(registro.length, 1)
  assert.equal(registro[0].refusalReason, 'não apague o build')
  assert.equal(registro[0].state, 'refused')
  assert.equal(registro[0].denyInput, undefined, 'a resposta crua não vai ao registro')

  await h.emit({ type: 'done' })
  assert.equal(
    h.writes.at(-1),
    'prompt:A pessoa recusou este pedido: O Codex quer rodar um comando\nMotivo da recusa: não apague o build\n',
  )
  assert.equal(h.events.some((event) => event.type === 'done'), false, 'a resposta ainda não acabou')
  assert.equal(h.send(true).ok, false, 'a conversa segue ocupada')

  await h.emit({ type: 'done' })
  assert.equal(h.events.filter((event) => event.type === 'done').length, 1)
  assert.equal(h.writes.filter((input) => input.includes('Motivo da recusa')).length, 1, 'o motivo vai uma vez só')
})

test('recusa sem motivo não grava nem manda nada a mais', async (t) => {
  const registro = []
  const h = permissionHarness(t, { recordPermissionRefusal: (decision) => registro.push(decision) })
  h.send(true)
  await h.emit(h.permission)
  const [card] = h.manager.listPermissionRequests()
  h.manager.respondPermission({ decisionId: card.decisionId, allow: false })
  const escritas = h.writes.length

  await h.emit({ type: 'done' })

  assert.equal(h.writes.length, escritas)
  assert.equal(h.events.filter((event) => event.type === 'done').length, 1)
  assert.deepEqual(registro, [])
})
