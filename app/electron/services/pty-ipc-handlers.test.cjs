require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

// Stub `electron` so the handler module can be loaded under node:test. The
// stub exposes a tiny `ipcMain` that records registered handlers so each test
// can invoke them directly.
const handlers = new Map()
const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return {
      ipcMain: {
        handle(channel, listener) {
          handlers.set(channel, listener)
        },
      },
    }
  }

  return originalLoad.call(this, request, parent, isMain)
}

const {
  registerPtyIpcHandlers,
  requireSessionId,
  toErrorResult,
} = require('./pty-ipc-handlers.cjs')
const { PtyProcessManager } = require('./pty-process-manager.cjs')

Module._load = originalLoad

function createFakeManager() {
  return {
    calls: [],
    spawn(sessionId, options) {
      this.calls.push({ method: 'spawn', sessionId, options })
      // Emit one data + exit event so we can assert the bridge forwards them.
      options.onData?.('boot\r\n')
      options.onExit?.({ exitCode: 0, signal: undefined })
    },
    write(sessionId, data) {
      this.calls.push({ method: 'write', sessionId, data })
      return true
    },
    resize(sessionId, cols, rows) {
      this.calls.push({ method: 'resize', sessionId, cols, rows })
      return true
    },
    kill(sessionId, options) {
      this.calls.push({ method: 'kill', sessionId, options })
      return true
    },
    killAll(options) {
      this.calls.push({ method: 'killAll', options })
    },
  }
}

function setup({ validateAccount, cliVersions, extra } = {}) {
  handlers.clear()
  const sent = []
  const window = {
    isDestroyed: () => false,
    webContents: {
      send: (channel, payload) => sent.push({ channel, payload }),
    },
  }
  const manager = createFakeManager()
  const api = registerPtyIpcHandlers(() => window, { manager, validateAccount, cliVersions, ...extra })
  const invoke = (channel, params) => handlers.get(channel)(null, params)

  return { manager, sent, api, invoke }
}

test('requireSessionId rejects empty or non-string ids', () => {
  assert.equal(requireSessionId('term-1'), 'term-1')
  assert.throws(() => requireSessionId(''), /sessionId is required/)
  assert.throws(() => requireSessionId('   '), /sessionId is required/)
  assert.throws(() => requireSessionId(undefined), /sessionId is required/)
})

test('toErrorResult prefers the error message and falls back otherwise', () => {
  assert.deepEqual(toErrorResult(new Error('boom'), 'fallback'), {
    ok: false,
    message: 'boom',
  })
  assert.deepEqual(toErrorResult('not-an-error', 'fallback'), {
    ok: false,
    message: 'fallback',
  })
})

test('pty:spawn starts a session and streams data/exit to the window', () => {
  const { manager, sent, invoke } = setup()

  const result = invoke('pty:spawn', {
    sessionId: 'term-1',
    command: 'claude',
    cols: 100,
    rows: 30,
  })

  assert.deepEqual(result, { ok: true, sessionId: 'term-1' })
  const spawnCall = manager.calls.find((call) => call.method === 'spawn')
  assert.equal(spawnCall.sessionId, 'term-1')
  assert.equal(spawnCall.options.command, 'claude')

  assert.deepEqual(sent, [
    // Em lote, e o exit grava o lote antes de sair: o fim nunca passa na frente do dado.
    { channel: 'pty:data', payload: [{ sessionId: 'term-1', data: 'boot\r\n' }] },
    {
      channel: 'pty:exit',
      payload: { sessionId: 'term-1', exitCode: 0, signal: undefined },
    },
  ])
})

test('pty:spawn repassa a escolha de sessão do GitHub só quando é texto', () => {
  const { manager, invoke } = setup()

  invoke('pty:spawn', { sessionId: 'term-gh', command: 'claude', githubSessionChoice: 'sessao-1' })
  invoke('pty:spawn', { sessionId: 'term-gh2', command: 'claude', githubSessionChoice: { id: 'x' } })

  const [com, sem] = manager.calls.filter((call) => call.method === 'spawn')
  assert.equal(com.options.githubSessionChoice, 'sessao-1')
  assert.equal(sem.options.githubSessionChoice, undefined)
})

test('pty:spawn repassa o nome do bloco como papel só quando é texto', () => {
  const { manager, invoke } = setup()

  invoke('pty:spawn', { sessionId: 'term-papel', command: 'claude', blockRole: 'Checador' })
  invoke('pty:spawn', { sessionId: 'term-sem', command: 'claude', blockRole: { nome: 'x' } })

  const [com, sem] = manager.calls.filter((call) => call.method === 'spawn')
  assert.equal(com.options.blockRole, 'Checador')
  assert.equal(sem.options.blockRole, undefined)
})

test('pty:spawn com modo fast pedido: pergunta a cada terminal Claude e só liga com "sim"', async () => {
  const perguntas = []
  let resposta = true
  const { manager, invoke } = setup({
    extra: {
      fastModeRequested: ({ command }) => command === 'claude',
      confirmFastMode: async (pedido) => {
        perguntas.push(pedido)
        return resposta
      },
    },
  })
  const confirmados = () => manager.calls.filter((call) => call.method === 'spawn').map((call) => call.options.fastModeConfirmed)

  assert.equal((await invoke('pty:spawn', { sessionId: 't1', command: 'claude' })).ok, true)
  resposta = false
  assert.equal((await invoke('pty:spawn', { sessionId: 't2', command: 'claude', accountId: 'conta-b' })).ok, true)
  // Outra CLI não pergunta; o parâmetro vindo do renderer nunca vale como confirmação.
  invoke('pty:spawn', { sessionId: 't3', command: 'codex', fastModeConfirmed: true })
  await invoke('pty:spawn', { sessionId: 't4', command: 'claude', fastModeConfirmed: true })

  assert.deepEqual(confirmados(), [true, false, false, false])
  assert.equal(perguntas.length, 3)
})

test('pty:spawn: se a pergunta do modo fast falha, o terminal abre sem o fast', async () => {
  const { manager, invoke } = setup({
    extra: { fastModeRequested: () => true, confirmFastMode: async () => { throw new Error('sem janela') } },
  })
  assert.equal((await invoke('pty:spawn', { sessionId: 't1', command: 'claude' })).ok, true)
  assert.equal(manager.calls.find((call) => call.method === 'spawn').options.fastModeConfirmed, false)
})

test('pty:spawn com a CLI do app incompleta não abre o processo e devolve a mensagem do app', () => {
  handlers.clear()
  const manager = createFakeManager()
  const gate = { check: () => ({ block: true, message: 'A instalação do Claude ficou incompleta; reinstalando.' }) }
  registerPtyIpcHandlers(() => null, { manager, cliHealthGate: gate })

  const result = handlers.get('pty:spawn')(null, { sessionId: 's', command: 'claude' })

  assert.deepEqual(result, { ok: false, code: 'CLI_INCOMPLETE', message: 'A instalação do Claude ficou incompleta; reinstalando.' })
  assert.equal(manager.calls.some((call) => call.method === 'spawn'), false)
})

test('pty:spawn com a CLI do sistema quebrada abre e escreve o aviso no terminal', async () => {
  handlers.clear()
  const sent = []
  const window = { isDestroyed: () => false, webContents: { send: (channel, payload) => sent.push({ channel, payload }) } }
  const manager = createFakeManager()
  registerPtyIpcHandlers(() => window, { manager, cliHealthGate: { check: () => ({ warn: true, message: 'Claude do sistema incompleto.' }) } })

  const result = handlers.get('pty:spawn')(null, { sessionId: 's', command: 'claude' })

  assert.equal(result.ok, true)
  assert.match(JSON.stringify(sent), /Claude do sistema incompleto/)
})

test('pty:spawn returns an error result for a missing sessionId', () => {
  const { manager, invoke } = setup()

  const result = invoke('pty:spawn', {})

  assert.equal(result.ok, false)
  assert.match(result.message, /sessionId is required/)
  assert.equal(
    manager.calls.some((call) => call.method === 'spawn'),
    false,
  )
})

test('pty:spawn rejects a stale account before calling the manager', () => {
  const { manager, invoke } = setup({
    validateAccount: (accountId, providerId) => {
      assert.equal(accountId, 'conta-codex')
      assert.equal(providerId, 'claude')
      return { ok: false, message: 'A conta selecionada pertence a outro provedor.' }
    },
  })

  const result = invoke('pty:spawn', {
    sessionId: 'term-stale-account',
    command: 'claude',
    accountId: 'conta-codex',
  })

  assert.deepEqual(result, {
    ok: false,
    message: 'A conta selecionada pertence a outro provedor.',
  })
  assert.equal(manager.calls.some((call) => call.method === 'spawn'), false)
})

test('pty:spawn rejects provider metadata incompatible with the command', () => {
  const { manager, invoke } = setup()

  const result = invoke('pty:spawn', {
    sessionId: 'term-wrong-provider',
    command: 'claude',
    providerId: 'codex',
    accountId: 'conta-codex',
  })

  assert.equal(result.ok, false)
  assert.match(result.message, /provedor incompatível/)
  assert.equal(manager.calls.some((call) => call.method === 'spawn'), false)
})

test('pty:spawn repassa o modo de conta e recusa modo fora do contrato ou cadeia sem conta', () => {
  const { manager, invoke } = setup({ validateAccount: () => ({ ok: true }) })

  assert.equal(invoke('pty:spawn', { sessionId: 'fixa', command: 'codex', accountId: 'conta-a' }).ok, true)
  assert.equal(
    invoke('pty:spawn', { sessionId: 'fixa-explicita', command: 'codex', accountId: 'conta-a', accountMode: 'pinned' }).ok,
    true,
  )
  // `chain` sem ticket é o spawn comum na conta pedida (reinício do bloco);
  // a troca em si só abre com o ticket confirmado (ver os testes abaixo).
  assert.equal(
    invoke('pty:spawn', { sessionId: 'cadeia', command: 'codex', accountId: 'conta-a', accountMode: 'chain' }).ok,
    true,
  )
  const spawns = manager.calls.filter((call) => call.method === 'spawn')
  assert.equal(spawns[0].options.accountMode, undefined, 'ausente fica para o gerenciador decidir (fixa)')
  assert.equal(spawns[1].options.accountMode, 'pinned')
  assert.equal(spawns[2].options.accountMode, 'chain')

  const invalido = invoke('pty:spawn', { sessionId: 'x', command: 'codex', accountId: 'conta-a', accountMode: 'automatica' })
  assert.deepEqual(invalido, { ok: false, message: 'Modo de conta do terminal inválido.' })
  const semConta = invoke('pty:spawn', { sessionId: 'y', command: 'codex', accountMode: 'chain' })
  assert.equal(semConta.ok, false)
  assert.match(semConta.message, /precisa de uma conta/)
  assert.equal(manager.calls.filter((call) => call.method === 'spawn').length, 3)
})

test('pty:spawn devolve o código quando a sessão viva é de outra conta', () => {
  const { manager, invoke } = setup({ validateAccount: () => ({ ok: true }) })
  manager.spawn = () => {
    throw Object.assign(new Error('A sessão viva deste bloco está em outra conta.'), {
      code: 'PTY_SESSION_ACCOUNT_MISMATCH',
    })
  }

  assert.deepEqual(
    invoke('pty:spawn', { sessionId: 'canvas:b', command: 'codex', accountId: 'conta-b', reuseExisting: true }),
    { ok: false, message: 'A sessão viva deste bloco está em outra conta.', code: 'PTY_SESSION_ACCOUNT_MISMATCH' },
  )
})

test('pty:write forwards input to the manager', async () => {
  const { manager, invoke } = setup()

  // O handler ficou assíncrono de propósito: ele só responde depois que a
  // carga saiu de verdade, para quem escreve distinguir "aceito" de "entregue".
  const result = await invoke('pty:write', { sessionId: 'term-1', data: 'ls\n' })

  assert.deepEqual(result, { ok: true, delivered: true })
  assert.deepEqual(
    manager.calls.find((call) => call.method === 'write'),
    { method: 'write', sessionId: 'term-1', data: 'ls\n' },
  )
})

test('pty:resize forwards dimensions to the manager', () => {
  const { manager, invoke } = setup()

  const result = invoke('pty:resize', { sessionId: 'term-1', cols: 120, rows: 40 })

  assert.deepEqual(result, { ok: true, applied: true })
  assert.deepEqual(
    manager.calls.find((call) => call.method === 'resize'),
    { method: 'resize', sessionId: 'term-1', cols: 120, rows: 40 },
  )
})

test('pty:kill forwards the force flag to the manager', () => {
  const { manager, invoke } = setup()

  const result = invoke('pty:kill', { sessionId: 'term-1', force: true })

  assert.deepEqual(result, { ok: true, killed: true })
  assert.deepEqual(
    manager.calls.find((call) => call.method === 'kill'),
    { method: 'kill', sessionId: 'term-1', options: { force: true } },
  )
})

test('pty:cli-versions devolve a versão de cada CLI de agente', async () => {
  const versions = { claude: '2.1.285', codex: '0.156.1', gemini: null }
  const { invoke } = setup({ cliVersions: { snapshot: async () => versions } })

  assert.deepEqual(await invoke('pty:cli-versions'), { ok: true, versions })
})

test('pty:cli-versions sem o serviço, ou com ele falhando, não quebra o renderer', async () => {
  assert.deepEqual(await setup().invoke('pty:cli-versions'), { ok: true, versions: {} })

  const failing = setup({
    cliVersions: {
      snapshot: async () => {
        throw new Error('detector caiu')
      },
    },
  })
  assert.deepEqual(await failing.invoke('pty:cli-versions'), { ok: false, message: 'detector caiu' })
})

test('dispose force-kills every session', () => {
  const { manager, api } = setup()

  api.dispose()

  assert.deepEqual(
    manager.calls.find((call) => call.method === 'killAll'),
    { method: 'killAll', options: { force: true } },
  )
})


test('pty:write so responde depois que a escrita drenou', async () => {
  // Sem esperar o dreno, o verificador do renderer confere a tela cedo demais
  // e reescreve um texto que ainda estava saindo — duplicando o contexto.
  const { manager, invoke } = setup()
  let drenou = false
  manager.aguardarEscritas = async () => {
    await new Promise((resolve) => setImmediate(resolve))
    drenou = true
  }

  const resultado = await invoke('pty:write', { sessionId: 'term-1', data: 'oi' })

  assert.equal(drenou, true, 'a resposta veio antes do dreno terminar')
  assert.deepEqual(resultado, { ok: true, delivered: true })
})

test('pty:write nao espera dreno quando a sessao recusou a escrita', async () => {
  const { manager, invoke } = setup()
  manager.write = () => false
  let esperou = false
  manager.aguardarEscritas = async () => {
    esperou = true
  }

  const resultado = await invoke('pty:write', { sessionId: 'term-1', data: 'oi' })

  assert.equal(esperou, false)
  assert.deepEqual(resultado, { ok: true, delivered: false })
})

// Manager e fila reais: a PTY falsa é o único dublê.
for (const [caso, encerrar] of [
  ['o processo sai', (pty) => pty.exit({ exitCode: 0 })],
  ['o bloco é fechado à força', (_pty, manager) => manager.kill('term-1', { force: true })],
]) {
  test(`pty:write devolve delivered false quando ${caso} no meio do texto`, async () => {
    handlers.clear()
    let escrito = ''
    let aoEscrever = () => {}
    const pty = {
      pid: 4242,
      write: (dados) => {
        escrito += dados
        aoEscrever()
      },
      resize() {},
      kill() {},
      onData() {},
      onExit: (listener) => (pty.exit = listener),
    }
    const manager = new PtyProcessManager({ spawnPty: () => pty })
    registerPtyIpcHandlers(() => null, { manager })
    manager.spawn('term-1', {})
    const enviar = (data) => handlers.get('pty:write')(null, { sessionId: 'term-1', data })
    const texto = 'a'.repeat(4000)

    assert.deepEqual(await enviar(texto), { ok: true, delivered: true })
    assert.equal(escrito, texto)

    escrito = ''
    // Encerra logo depois do primeiro bloco, antes da pausa até o segundo.
    aoEscrever = () => {
      aoEscrever = () => {}
      setImmediate(() => encerrar(pty, manager))
    }

    assert.deepEqual(await enviar(texto), { ok: true, delivered: false })
    assert.ok(escrito.length < texto.length, 'o texto saiu inteiro: o teste não provou nada')
    manager.killAll({ force: true })
  })
}

test('pty:spawn avisa a saída da sessão a quem acompanha a cadeia de contas', () => {
  handlers.clear()
  const exited = []
  const manager = createFakeManager()
  registerPtyIpcHandlers(() => null, { manager, onSessionExit: (sessionId) => exited.push(sessionId) })
  const result = handlers.get('pty:spawn')(null, { sessionId: 'canvas:a', command: 'codex' })
  assert.equal(result.ok, true)
  assert.deepEqual(exited, ['canvas:a'])
})

// ── Ticket da cadeia de contas (§4.1): serviço real sobre SQLite ──────────

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createStorageDatabase } = require('./storage/sqlite-database.cjs')
const { createAccountChainRepository } = require('./storage/account-chain-repository.cjs')
const { createAccountChainService } = require('./accounts/account-chain-service.cjs')
const { CHAIN_TICKET_REFUSED } = require('./pty-ipc-handlers.cjs')

const TICKET = '11111111-2222-4333-8444-555555555555'
const OTHER_TICKET = '99999999-2222-4333-8444-555555555555'

function setupChainTicket(t) {
  const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pty-chain-ticket-'))
  const database = createStorageDatabase({ databaseDir })
  t.after(() => {
    database.close()
    fs.rmSync(databaseDir, { recursive: true, force: true })
  })
  const repository = createAccountChainRepository(database)
  const nowMs = Date.parse('2026-09-28T12:00:00.000Z')
  const service = createAccountChainService({
    repository,
    policy: {
      evaluateEligibility: () => ({ eligible: false, reason: 'membro-desabilitado' }),
      rankCandidates: () => [],
      resolveCooldownEnd: () => ({ untilAt: null, untilSource: 'checagem' }),
    },
    checkLogin: async () => null,
    describeAccount: () => null,
    listAccounts: () => [],
    listLiveSessions: () => [],
    now: () => nowMs,
  })
  // Proposta já confirmada pela pessoa para a conta B (o `confirm` tem os próprios testes).
  repository.insertSwitchEvent({
    id: TICKET,
    kind: 'continuation',
    state: 'confirmed',
    sourceSessionId: 'canvas:origem',
    lineageId: 'linhagem-1',
    hop: 1,
    fromAccountId: 'conta-a',
    fromProviderId: 'codex',
    toAccountId: 'conta-b',
    toProviderId: 'codex',
    reason: 'Limite de uso na conta Pessoal (Codex)',
    proposedAt: new Date(nowMs - 60_000).toISOString(),
    decidedAt: new Date(nowMs - 10_000).toISOString(),
    expiresAt: new Date(nowMs + 60_000).toISOString(),
  })
  handlers.clear()
  const manager = createFakeManager()
  manager.spawn = function spawn(sessionId, options) {
    this.calls.push({ method: 'spawn', sessionId, options })
  }
  registerPtyIpcHandlers(() => null, {
    manager,
    validateAccount: () => ({ ok: true }),
    chainTickets: {
      begin: (request) => service.beginTicketSpawn(request),
      finish: (request) => service.finishTicketSpawn(request),
      lineage: (request) => service.lineageForSession(request),
    },
  })
  const spawn = (params) =>
    handlers.get('pty:spawn')(null, { command: 'codex', providerId: 'codex', ...params })
  return { repository, manager, spawn }
}

test('sem ticket é o spawn comum na conta pedida, fixo ou da cadeia; ticket inválido é recusado', (t) => {
  const { manager, spawn } = setupChainTicket(t)

  // O ticket protege só o 1º spawn da troca: sem ele, o bloco da cadeia abre
  // como um fixo, na conta pedida (conferida por validateAccount), sem linhagem.
  const chain = spawn({ sessionId: 'canvas:sem-troca', accountId: 'conta-b', accountMode: 'chain' })
  assert.deepEqual(chain, { ok: true, sessionId: 'canvas:sem-troca' })
  assert.equal(manager.calls[0].options.accountMode, 'chain')

  const pinned = spawn({ sessionId: 'canvas:fixo', accountId: 'conta-b', accountMode: 'pinned' })
  assert.deepEqual(pinned, { ok: true, sessionId: 'canvas:fixo' })
  const plain = spawn({ sessionId: 'canvas:sem-modo', accountId: 'conta-b' })
  assert.equal(plain.ok, true)
  assert.equal(manager.calls.length, 3)
  assert.equal(manager.calls.every((call) => call.options.lineageId === undefined), true)

  // Ticket mal formado, ticket em bloco fixo e ticket inexistente também não passam.
  for (const params of [
    { sessionId: 'canvas:x', accountId: 'conta-b', accountMode: 'chain', chainTicket: 'nao-e-uuid' },
    { sessionId: 'canvas:x', accountId: 'conta-b', accountMode: 'pinned', chainTicket: TICKET },
    { sessionId: 'canvas:x', accountId: 'conta-b', accountMode: 'chain', chainTicket: OTHER_TICKET },
  ]) {
    assert.equal(spawn(params).code, CHAIN_TICKET_REFUSED)
  }
  assert.equal(manager.calls.length, 3)
})

test('bloco da cadeia reabre sem ticket na mesma conta e mantém a linhagem da troca', (t) => {
  const { repository, manager, spawn } = setupChainTicket(t)

  const opened = spawn({ sessionId: 'canvas:novo', accountId: 'conta-b', accountMode: 'chain', chainTicket: TICKET })
  assert.equal(opened.ok, true)

  // Reinício do app, "Reiniciar" e reanexo depois de recarregar a janela: o
  // renderer não guarda o ticket (é de uso único) e manda o spawn sem ele.
  const reopened = spawn({ sessionId: 'canvas:novo', accountId: 'conta-b', accountMode: 'chain', reuseExisting: true })
  assert.deepEqual(reopened, { ok: true, sessionId: 'canvas:novo' })
  assert.equal(manager.calls.length, 2)
  assert.equal(manager.calls[1].options.accountMode, 'chain')
  assert.equal(manager.calls[1].options.accountId, 'conta-b')
  // A linhagem segue: o teto de saltos e as contas visitadas não recomeçam.
  assert.equal(manager.calls[1].options.lineageId, 'linhagem-1')
  assert.equal(repository.getSwitchEvent(TICKET).state, 'spawned')

  // Em outra conta o bloco abre como qualquer outro, sem herdar a linhagem.
  const other = spawn({ sessionId: 'canvas:novo', accountId: 'conta-c', accountMode: 'chain' })
  assert.equal(other.ok, true)
  assert.equal(manager.calls[2].options.lineageId, undefined)
})

test('ticket confirmado abre um bloco só, na conta confirmada, e grava a linhagem', (t) => {
  const { repository, manager, spawn } = setupChainTicket(t)

  const wrongAccount = spawn({ sessionId: 'canvas:novo', accountId: 'conta-c', accountMode: 'chain', chainTicket: TICKET })
  assert.equal(wrongAccount.code, CHAIN_TICKET_REFUSED)
  assert.equal(manager.calls.length, 0)
  assert.equal(repository.getSwitchEvent(TICKET).state, 'confirmed')

  const opened = spawn({ sessionId: 'canvas:novo', accountId: 'conta-b', accountMode: 'chain', chainTicket: TICKET })
  assert.deepEqual(opened, { ok: true, sessionId: 'canvas:novo' })
  assert.equal(manager.calls[0].options.lineageId, 'linhagem-1')
  assert.equal(manager.calls[0].options.accountMode, 'chain')
  const event = repository.getSwitchEvent(TICKET)
  assert.equal(event.state, 'spawned')
  assert.equal(event.targetSessionId, 'canvas:novo')

  // Uso único: outro bloco com o mesmo ticket é recusado.
  const reused = spawn({ sessionId: 'canvas:outro', accountId: 'conta-b', accountMode: 'chain', chainTicket: TICKET })
  assert.equal(reused.code, CHAIN_TICKET_REFUSED)
  assert.equal(manager.calls.length, 1)

  // O mesmo bloco (reload, reinício) com o mesmo ticket vira spawn comum.
  const reload = spawn({ sessionId: 'canvas:novo', accountId: 'conta-b', accountMode: 'chain', chainTicket: TICKET, reuseExisting: true })
  assert.equal(reload.ok, true)
  assert.equal(manager.calls.length, 2)
  assert.equal(manager.calls[1].options.lineageId, 'linhagem-1')
})

test('spawn que falha com ticket marca a troca como falha, sem nova tentativa', (t) => {
  const { repository, manager, spawn } = setupChainTicket(t)
  manager.spawn = () => {
    throw new Error('node-pty indisponível')
  }
  const failed = spawn({ sessionId: 'canvas:novo', accountId: 'conta-b', accountMode: 'chain', chainTicket: TICKET })
  assert.equal(failed.ok, false)
  assert.equal(repository.getSwitchEvent(TICKET).state, 'spawn_failed')
  assert.equal(spawn({ sessionId: 'canvas:novo', accountId: 'conta-b', accountMode: 'chain', chainTicket: TICKET }).code, CHAIN_TICKET_REFUSED)
})

test('pty:spawn avisa replayTruncated só no reanexo de uma sessão que passou do replay', () => {
  const { manager, invoke } = setup()
  let truncated = true
  manager.has = () => true
  manager.replayTruncated = () => truncated

  assert.deepEqual(invoke('pty:spawn', { sessionId: 'canvas:t1', reuseExisting: true }), {
    ok: true,
    sessionId: 'canvas:t1',
    reused: true,
    replayTruncated: true,
  })

  truncated = false
  assert.deepEqual(invoke('pty:spawn', { sessionId: 'canvas:t1', reuseExisting: true }), {
    ok: true,
    sessionId: 'canvas:t1',
    reused: true,
  })

  // Processo novo: não há reanexo, então não há corte a avisar.
  truncated = true
  assert.deepEqual(invoke('pty:spawn', { sessionId: 'canvas:t1' }), { ok: true, sessionId: 'canvas:t1' })
})

test('pty:archive-read devolve a página pedida e só repassa offset e tamanho válidos', async () => {
  const { manager, invoke } = setup()
  const reads = []
  manager.outputArchive = {
    read: async (sessionId, request) => {
      reads.push({ sessionId, request })
      return { text: 'trecho', start: 10, end: 16, total: 16, firstOffset: 0 }
    },
  }

  assert.deepEqual(await invoke('pty:archive-read', { sessionId: 'canvas:t1', before: 16, maxBytes: 6 }), {
    ok: true,
    text: 'trecho',
    start: 10,
    end: 16,
    total: 16,
    firstOffset: 0,
  })
  await invoke('pty:archive-read', { sessionId: 'canvas:t1', before: -1, maxBytes: '9' })
  assert.deepEqual(reads, [
    { sessionId: 'canvas:t1', request: { before: 16, maxBytes: 6 } },
    { sessionId: 'canvas:t1', request: { before: undefined, maxBytes: undefined } },
  ])

  const missing = await invoke('pty:archive-read', {})
  assert.equal(missing.ok, false)
})

test('pty:archive-clear apaga o arquivo e devolve a falha em vez de lançar', async () => {
  const { manager, invoke } = setup()
  let cleared = 0
  manager.outputArchive = { clear: async () => { cleared += 1 } }
  assert.deepEqual(await invoke('pty:archive-clear'), { ok: true })
  assert.equal(cleared, 1)

  manager.outputArchive = { clear: async () => { throw new Error('arquivo preso') } }
  const failed = await invoke('pty:archive-clear')
  assert.equal(failed.ok, false)
  assert.match(failed.message, /arquivo preso/)
})

test('pty:archive-read sem arquivo configurado responde erro em vez de lançar', async () => {
  const { invoke } = setup()
  const result = await invoke('pty:archive-read', { sessionId: 'canvas:t1' })
  assert.equal(result.ok, false)
  assert.match(result.message, /arquivo da saída/)
})

test('dispose grava o lote pendente do arquivo antes de matar os PTYs', () => {
  const { manager, api } = setup()
  const order = []
  manager.outputArchive = { flushAllSync: () => order.push('flushAllSync') }
  const killAll = manager.killAll.bind(manager)
  manager.killAll = (options) => {
    order.push('killAll')
    killAll(options)
  }

  api.dispose()
  assert.deepEqual(order, ['flushAllSync', 'killAll'])
})

/** Manager que guarda o onData de cada sessão, para o teste emitir quando quiser. */
function setupWithStreams() {
  handlers.clear()
  const sent = []
  const window = { isDestroyed: () => false, webContents: { send: (channel, payload) => sent.push({ channel, payload }) } }
  const streams = new Map()
  const flow = []
  const manager = {
    ...createFakeManager(),
    spawn(sessionId, options) {
      streams.set(sessionId, options)
    },
    has: (sessionId) => streams.has(sessionId),
    setFlowPaused: (sessionId, paused) => {
      flow.push({ sessionId, paused })
      return true
    },
  }
  const timers = []
  const batcher = require('./pty-data-batcher.cjs').createPtyDataBatcher({
    send: (batch) => sent.push({ channel: 'pty:data', payload: batch }),
    setTimer: (fn) => {
      timers.push(fn)
      return fn
    },
    clearTimer: (fn) => {
      const index = timers.indexOf(fn)
      if (index >= 0) timers.splice(index, 1)
    },
  })
  registerPtyIpcHandlers(() => window, { manager, batcher })
  const invoke = (channel, params) => handlers.get(channel)(null, params)
  const tick = () => timers.splice(0).forEach((fn) => fn())
  return { sent, streams, flow, invoke, tick }
}

test('pty:data de várias sessões sai numa mensagem só, concatenada por sessão', () => {
  const { sent, streams, invoke, tick } = setupWithStreams()
  invoke('pty:spawn', { sessionId: 'canvas:a' })
  invoke('pty:spawn', { sessionId: 'canvas:b' })
  streams.get('canvas:a').onData('a1')
  streams.get('canvas:b').onData('b1')
  streams.get('canvas:a').onData('a2')
  assert.deepEqual(sent, [])

  tick()
  assert.deepEqual(sent, [
    { channel: 'pty:data', payload: [{ sessionId: 'canvas:a', data: 'a1a2' }, { sessionId: 'canvas:b', data: 'b1' }] },
  ])
})

test('depois de um pty:write, o eco sai sem esperar o lote', async () => {
  const { sent, streams, invoke } = setupWithStreams()
  invoke('pty:spawn', { sessionId: 'canvas:a' })
  await invoke('pty:write', { sessionId: 'canvas:a', data: 'x' })
  streams.get('canvas:a').onData('x')
  assert.deepEqual(sent, [{ channel: 'pty:data', payload: [{ sessionId: 'canvas:a', data: 'x' }] }])
})

test('pty:kill grava o lote da sessão antes de matar; o reanexo descarta o lote (o replay já o contém)', () => {
  const { sent, streams, invoke, tick } = setupWithStreams()
  invoke('pty:spawn', { sessionId: 'canvas:a' })
  invoke('pty:spawn', { sessionId: 'canvas:b' })
  streams.get('canvas:a').onData('fim do a')
  invoke('pty:kill', { sessionId: 'canvas:a', force: true })
  assert.deepEqual(sent, [{ channel: 'pty:data', payload: [{ sessionId: 'canvas:a', data: 'fim do a' }] }])

  streams.get('canvas:b').onData('já no replay')
  invoke('pty:spawn', { sessionId: 'canvas:b', reuseExisting: true })
  tick()
  assert.equal(sent.length, 1, 'o pendente do reanexo não sai')
})

test('pty:flow repassa só o booleano de pausa ao gerenciador', () => {
  const { flow, invoke } = setupWithStreams()
  assert.deepEqual(invoke('pty:flow', { sessionId: 'canvas:a', paused: true }), { ok: true, changed: true })
  invoke('pty:flow', { sessionId: 'canvas:a', paused: 'sim' })
  assert.deepEqual(flow, [
    { sessionId: 'canvas:a', paused: true },
    { sessionId: 'canvas:a', paused: false },
  ])
  assert.equal(invoke('pty:flow', {}).ok, false)
})

// --- A vez do Codex por perfil (codex-launch-gate.cjs) -----------------------

const { createCodexLaunchGate } = require('./codex-launch-gate.cjs')

/** Gerenciador falso que conhece o perfil do Codex de cada conta, como o de verdade. */
function setupComVez({ spacingMs = 60 } = {}) {
  handlers.clear()
  const manager = createFakeManager()
  manager.vivas = new Set()
  manager.has = (sessionId) => manager.vivas.has(sessionId)
  manager.codexProfileFor = ({ command, accountId, providerId }) =>
    (providerId ?? (command === 'codex' ? 'codex' : null)) === 'codex' ? `perfil:${accountId ?? 'padrao'}` : null
  const fim = []
  const chainTickets = {
    begin: () => ({ ok: true, lineageId: 'linhagem-1' }),
    finish: (params) => fim.push(params),
  }
  const window = { isDestroyed: () => false, webContents: { send: () => {} } }
  registerPtyIpcHandlers(() => window, {
    manager,
    validateAccount: (_accountId, providerId) => ({ ok: true, providerId }),
    chainTickets,
    codexLaunchGate: createCodexLaunchGate({ spacingMs }),
  })
  const invoke = (channel, params) => handlers.get(channel)(null, params)
  const spawns = () => manager.calls.filter((call) => call.method === 'spawn').map((call) => call.sessionId)
  return { manager, invoke, spawns, fim }
}

test('o segundo Codex do mesmo perfil espera a vez; o primeiro abre na hora', async () => {
  const { invoke, spawns } = setupComVez()
  const primeiro = invoke('pty:spawn', { sessionId: 'a', command: 'codex', accountId: 'conta-a', providerId: 'codex' })
  assert.equal(primeiro.ok, true)
  const segundo = invoke('pty:spawn', { sessionId: 'b', command: 'codex', accountId: 'conta-a', providerId: 'codex' })
  assert.equal(typeof segundo.then, 'function')
  assert.deepEqual(spawns(), ['a'])
  assert.equal((await segundo).ok, true)
  assert.deepEqual(spawns(), ['a', 'b'])
})

test('outro perfil, outra CLI e o reanexo não esperam', () => {
  const { manager, invoke, spawns } = setupComVez()
  assert.equal(invoke('pty:spawn', { sessionId: 'a', command: 'codex', accountId: 'conta-a', providerId: 'codex' }).ok, true)
  assert.equal(invoke('pty:spawn', { sessionId: 'b', command: 'codex', accountId: 'conta-b', providerId: 'codex' }).ok, true)
  assert.equal(invoke('pty:spawn', { sessionId: 'c', command: 'claude', accountId: 'conta-c', providerId: 'claude' }).ok, true)
  manager.vivas.add('a')
  assert.equal(invoke('pty:spawn', { sessionId: 'a', command: 'codex', accountId: 'conta-a', providerId: 'codex', reuseExisting: true }).ok, true)
  assert.deepEqual(spawns(), ['a', 'b', 'c', 'a'])
})

test('fechado enquanto esperava a vez, o bloco não abre depois e o ticket da cadeia volta sem uso', async () => {
  const { invoke, spawns, fim } = setupComVez()
  invoke('pty:spawn', { sessionId: 'a', command: 'codex', accountId: 'conta-a', providerId: 'codex' })
  const esperando = invoke('pty:spawn', {
    sessionId: 'b',
    command: 'codex',
    accountId: 'conta-a',
    providerId: 'codex',
    accountMode: 'chain',
    chainTicket: '11111111-2222-4333-8444-555555555555',
  })
  assert.equal(invoke('pty:kill', { sessionId: 'b' }).ok, true)
  const resultado = await esperando
  assert.equal(resultado.ok, false)
  assert.equal(resultado.code, 'PTY_SPAWN_CANCELLED')
  assert.deepEqual(spawns(), ['a'])
  assert.deepEqual(fim, [{ ticket: '11111111-2222-4333-8444-555555555555', sessionId: 'b', ok: false }])
})

test('o OpenCode só abre depois de a versão dele ser lida; os outros abrem na hora', async () => {
  let lida
  const asked = []
  const { invoke, manager } = setup({
    cliVersions: { get: (provider) => (asked.push(provider), new Promise((resolve) => { lida = resolve })) },
  })
  const spawns = () => manager.calls.filter((call) => call.method === 'spawn').map((call) => call.sessionId)

  assert.equal(invoke('pty:spawn', { sessionId: 'h', command: 'hermes' }).ok, true)
  const esperando = invoke('pty:spawn', { sessionId: 'o', command: 'opencode' })
  assert.deepEqual(spawns(), ['h'])
  assert.deepEqual(asked, ['opencode'])
  lida('2.6.7')
  assert.equal((await esperando).ok, true)
  assert.deepEqual(spawns(), ['h', 'o'])
})

test('pty:list-sessions entrega as conversas do gerenciador e confere os tipos dos parâmetros', async () => {
  const sessions = { folder: [{ sessionId: 'codex-aaaaaaaa', cwd: '/repo', modifiedAt: 1 }], account: [] }
  const { invoke, manager } = setup()
  manager.listAgentSessions = (options) => {
    manager.listed = options
    return sessions
  }

  const result = await invoke('pty:list-sessions', { command: 'codex', cwd: '/repo', accountId: 42 })

  assert.deepEqual(result, { ok: true, ...sessions })
  assert.deepEqual(manager.listed, { command: 'codex', cwd: '/repo', accountId: undefined, providerId: undefined })
})

test('pty:live-sessions diz quem está de pé, com o id, a última saída e a conversa conhecida', async () => {
  assert.deepEqual(await setup().invoke('pty:live-sessions'), { ok: true, sessions: [] })

  const { invoke, manager } = setup()
  manager.listarSessoesVivas = () => [{ sessionId: 'canvas:a', lastOutputAt: 7, cwd: '/repo', accountId: 'conta' }]
  assert.deepEqual(await invoke('pty:live-sessions'), { ok: true, sessions: [{ sessionId: 'canvas:a', lastOutputAt: 7 }] })

  const agentSession = { version: 1, provider: 'claude', sessionId: 'conversa-1' }
  manager.listarSessoesVivas = () => [{ sessionId: 'canvas:b', lastOutputAt: null, cwd: '/repo', agentSession }]
  assert.deepEqual(await invoke('pty:live-sessions'), { ok: true, sessions: [{ sessionId: 'canvas:b', lastOutputAt: null, agentSession }] })
})

test('pty:list-sessions sem suporte do gerenciador responde vazio, e erro vira resultado de erro', async () => {
  assert.deepEqual(await setup().invoke('pty:list-sessions', {}), { ok: true, folder: [], account: [] })

  const { invoke, manager } = setup()
  manager.listAgentSessions = () => {
    throw new Error('conta inválida')
  }
  assert.deepEqual(await invoke('pty:list-sessions', { command: 'codex' }), { ok: false, message: 'conta inválida' })
})

test('registro de sessoes: spawn, Enter, kill e saida chegam so como metadados', async () => {
  handlers.clear()
  const log = []
  const manager = createFakeManager()
  let exit
  manager.spawn = (sessionId, options) => {
    exit = options.onExit
  }
  const window = { isDestroyed: () => false, webContents: { send() {} } }
  registerPtyIpcHandlers(() => window, {
    manager: { ...manager, has: () => true },
    sessionLog: {
      start: (info) => log.push(['start', info.sessionId, info.args, info.responsible]),
      interaction: (id, chars, insertion) => log.push(['interaction', id, chars, insertion?.source]),
      end: (id, reason) => log.push(['end', id, reason]),
      setCliSession: () => {},
    },
  })
  const invoke = (channel, params) => handlers.get(channel)(null, params)

  await invoke('pty:spawn', { sessionId: 's1', command: 'claude', args: ['--model', 'opus'], responsible: 'Ana' })
  await invoke('pty:write', { sessionId: 's1', data: 'senha-secreta' }) // sem Enter: nada
  await invoke('pty:write', { sessionId: 's1', data: '\r' })
  await invoke('pty:write', { sessionId: 's1', data: '\x1b[200~linha\r\x1b[201~' }) // colagem: não envia
  await invoke('pty:write', { sessionId: 's1', data: '\r', insertion: { source: 'catalog' } })
  await invoke('pty:write', { sessionId: 's1', data: '\r', automatic: true }) // aceite de tela do app
  await invoke('pty:kill', { sessionId: 's1' })
  exit({ exitCode: 0 })

  assert.deepEqual(log, [
    ['start', 's1', ['--model', 'opus'], 'Ana'],
    ['interaction', 's1', 1, undefined],
    ['interaction', 's1', 1, 'catalog'],
    ['end', 's1', 'killed'],
  ])
})

test('pty:spawn com o fast marcado no bloco: tira o marcador dos argumentos e só liga com "sim"', async () => {
  let resposta = true
  const { manager, invoke } = setup({
    extra: { fastModeRequested: ({ askedByAgent }) => askedByAgent === true, confirmFastMode: async () => resposta },
  })
  const abertos = () => manager.calls.filter((call) => call.method === 'spawn').map((call) => call.options)

  await invoke('pty:spawn', { sessionId: 't1', command: 'claude', args: ['--model', 'opus', '--felixo-claude-fast'] })
  resposta = false
  await invoke('pty:spawn', { sessionId: 't2', command: 'claude', args: ['--felixo-claude-fast'] })

  assert.deepEqual(abertos().map((o) => o.args), [['--model', 'opus'], []])
  assert.deepEqual(abertos().map((o) => [o.fastModeByAgent, o.fastModeConfirmed]), [[true, true], [true, false]])
})

test('pty:read-conversation lê só a conversa que o main conhece daquele terminal', async (t) => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-conversa-ipc-'))
  t.after(() => fs.rmSync(configDir, { recursive: true, force: true }))
  const sessionId = '33333333-2222-4333-8444-555555555555'
  fs.mkdirSync(path.join(configDir, 'projects', 'C--projeto'), { recursive: true })
  fs.writeFileSync(
    path.join(configDir, 'projects', 'C--projeto', `${sessionId}.jsonl`),
    '{"type":"user","message":{"content":"oi"}}\n',
  )
  const { manager, invoke } = setup()

  // Sem terminal Claude conhecido (shell, outra CLI, fechado), nada é lido.
  assert.deepEqual(await invoke('pty:read-conversation', { sessionId: 'canvas:shell' }), { ok: false })

  manager.getClaudeConversationTarget = (id) =>
    id === 'canvas:t1' ? { ptySessionId: id, agentSessionId: sessionId, configDir, spawnedAt: 0 } : null
  assert.deepEqual(await invoke('pty:read-conversation', { sessionId: 'canvas:t1', file: '/etc/passwd' }), {
    ok: true,
    text: 'Usuário:\noi',
    truncated: false,
  })
  assert.equal((await invoke('pty:read-conversation', {})).ok, false)
})
