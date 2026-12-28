'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const Module = require('node:module')
const originalLoad = Module._load
const handlers = new Map()
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return { ipcMain: { handle: (name, handler) => handlers.set(name, handler) } }
  }
  return originalLoad.call(this, request, parent, isMain)
}
const { ENVIAR_ACTION, ESCREVER_ACTION, NODE_UPDATED_CHANNEL, registerAgentCanvasWriteIpcHandlers } = require('./agent-canvas-write-ipc-handlers.cjs')
const { criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')
const { montarPermissoes } = require('../__fixtures__/agent-permissions.cjs')
Module._load = originalLoad

function appPaths() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-canvas-write-'))
  return { root, agentRequests: path.join(root, 'agent-requests') }
}

function fakeCanvasRepository(nodes) {
  const saved = []
  return {
    list: () => nodes,
    save: (node) => { saved.push(node) },
    saved,
  }
}

function fakeWindow() {
  const sent = []
  return {
    isDestroyed: () => false,
    webContents: { send: (channel, payload) => sent.push({ channel, payload }) },
    sent,
  }
}

test('escrita recusada: pedido fica recusado, nada é persistido', async () => {
  handlers.clear()
  const paths = appPaths()
  const repo = fakeCanvasRepository([{ id: 'n1', type: 'note', data: { text: 'antigo' } }])
  const controller = registerAgentCanvasWriteIpcHandlers({
    getMainWindow: () => undefined,
    database: {},
    appPaths: paths,
    dependencies: { canvasRepository: repo },
  })
  const pedido = controller.pedidos.registrar(ESCREVER_ACTION, { idDoElemento: 'n1', conteudo: 'novo' })

  try {
    const resolveRequest = handlers.get('canvas:resolve-write-request')
    const result = await resolveRequest(null, { id: pedido.id, aceito: false })

    assert.equal(result.ok, true)
    assert.equal(result.resolved.estado, 'recusado')
    assert.deepEqual(repo.saved, [])
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

test('escrita aceita: persiste a nova data, avisa a janela e resolve como aceito', async () => {
  handlers.clear()
  const paths = appPaths()
  const repo = fakeCanvasRepository([{ id: 'n1', type: 'note', data: { text: 'antigo', label: 'Minha nota' } }])
  const window = fakeWindow()
  const controller = registerAgentCanvasWriteIpcHandlers({
    getMainWindow: () => window,
    database: {},
    appPaths: paths,
    dependencies: { canvasRepository: repo },
  })
  const pedido = controller.pedidos.registrar(ESCREVER_ACTION, { idDoElemento: 'n1', conteudo: 'texto do agente' })

  try {
    const resolveRequest = handlers.get('canvas:resolve-write-request')
    const result = await resolveRequest(null, { id: pedido.id, aceito: true })

    assert.equal(result.ok, true)
    assert.equal(result.resultado.ok, true)
    assert.equal(result.resolved.estado, 'aceito')
    assert.equal(repo.saved.length, 1)
    assert.equal(repo.saved[0].data.text, 'texto do agente')
    assert.equal(repo.saved[0].data.label, 'Minha nota')
    assert.equal(window.sent.length, 1)
    assert.equal(window.sent[0].channel, NODE_UPDATED_CHANNEL)
    assert.deepEqual(window.sent[0].payload, { id: 'n1', data: { text: 'texto do agente', label: 'Minha nota' } })
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

test('escrita aceita mas elemento sumiu do canvas: resolve como não aceito, sem persistir', async () => {
  handlers.clear()
  const paths = appPaths()
  const repo = fakeCanvasRepository([])
  const controller = registerAgentCanvasWriteIpcHandlers({
    getMainWindow: () => undefined,
    database: {},
    appPaths: paths,
    dependencies: { canvasRepository: repo },
  })
  const pedido = controller.pedidos.registrar(ESCREVER_ACTION, { idDoElemento: 'nao-existe', conteudo: 'x' })

  try {
    const resolveRequest = handlers.get('canvas:resolve-write-request')
    const result = await resolveRequest(null, { id: pedido.id, aceito: true })

    assert.equal(result.ok, true)
    assert.equal(result.resultado.ok, false)
    assert.match(result.resultado.message, /Nenhum elemento com id/)
    assert.equal(controller.pedidos.ler(pedido.id).estado, 'recusado')
    assert.deepEqual(repo.saved, [])
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

// Bancada de `canvas enviar`: dois terminais e uma nota; o relógio anda 1 min a cada pedido.
function bancadaDeEnvio() {
  handlers.clear()
  const paths = appPaths()
  const relogio = { agora: Date.now() - 30 * 60_000 }
  const controller = registerAgentCanvasWriteIpcHandlers({
    getMainWindow: () => undefined,
    database: {},
    appPaths: paths,
    dependencies: {
      canvasRepository: fakeCanvasRepository([
        { id: 'a', type: 'terminal', data: { label: 'Coordenador' } },
        { id: 'b', type: 'terminal', data: {} },
        { id: 'n1', type: 'note', data: {} },
      ]),
      createRequests: (opcoes) => criarRepositorioDePedidos({ ...opcoes, agora: () => relogio.agora }),
    },
  })
  const enviar = (de, para, passo = 60_000) => {
    relogio.agora += passo
    return controller.pedidos.registrar(ENVIAR_ACTION, { idDoElemento: para, texto: 'rode os testes', origemTerminalId: `canvas:${de}` })
  }
  const chamar = (canal, params) => handlers.get(canal)(null, params)
  const pendentes = async () => (await chamar('canvas:list-write-requests')).requests.map((pedido) => pedido.id)
  const fechar = () => {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
  return { controller, paths, enviar, chamar, pendentes, fechar }
}

test('envio: só é liberado no clique, uma vez, e o renderer informa se chegou', async () => {
  const { controller, enviar, chamar, pendentes, fechar } = bancadaDeEnvio()
  try {
    const pedido = enviar('a', 'b')
    assert.deepEqual(await pendentes(), [pedido.id])

    const primeiro = await chamar('canvas:resolve-write-request', { id: pedido.id, aceito: true })
    assert.deepEqual([primeiro.resultado.ok, primeiro.remetente], [true, 'Coordenador'])
    const segundo = await chamar('canvas:resolve-write-request', { id: pedido.id, aceito: true })
    assert.equal(segundo.resolved, null)
    assert.equal(controller.pedidos.ler(pedido.id).texto, undefined)

    await chamar('canvas:report-send-delivery', { id: pedido.id, entregue: true })
    assert.deepEqual(controller.pedidos.ler(pedido.id).resultado, { ok: true, entregue: true })
    assert.equal((await chamar('canvas:report-send-delivery', { id: pedido.id, entregue: false })).resolved, null)

    const recusado = enviar('a', 'b')
    await chamar('canvas:resolve-write-request', { id: recusado.id, aceito: false })
    assert.deepEqual(controller.pedidos.ler(recusado.id).resultado, { ok: false, recusadoPor: 'pessoa' })

    const semTerminal = enviar('a', 'b')
    await chamar('canvas:resolve-write-request', { id: semTerminal.id, aceito: true })
    await chamar('canvas:report-send-delivery', { id: semTerminal.id, entregue: false, message: 'O terminal não está rodando.' })
    const falha = controller.pedidos.ler(semTerminal.id)
    assert.deepEqual([falha.estado, falha.resultado.message], ['recusado', 'O terminal não está rodando.'])
  } finally {
    fechar()
  }
})

test('envio: o laço A para B, B para A é cortado, e o limite por par também', async () => {
  const { controller, enviar, pendentes, fechar } = bancadaDeEnvio()
  const motivo = (pedido) => controller.pedidos.ler(pedido.id).resultado?.message
  try {
    const idasEVoltas = [0, 1, 2, 3, 4, 5].map((i) => (i % 2 ? enviar('b', 'a', 1000) : enviar('a', 'b', 1000)))
    const laco = enviar('a', 'b', 1000)
    assert.deepEqual(await pendentes(), idasEVoltas.map((pedido) => pedido.id))
    assert.match(motivo(laco), /Laço cortado/)

    // Sem alternar não é laço: vale o teto do par na última hora (6 + 4 = 10).
    const seguidos = [0, 1, 2, 3].map(() => enviar('b', 'a', 1000))
    const demais = enviar('b', 'a', 1000)
    assert.equal((await pendentes()).length, 10)
    assert.equal(motivo(seguidos[3]), undefined)
    assert.match(motivo(demais), /Limite de 10 envios/)
  } finally {
    fechar()
  }
})

test('envio: destino que não é terminal, o próprio bloco e arquivo gravado à mão com Esc são recusados', async () => {
  const { controller, paths, enviar, pendentes, fechar } = bancadaDeEnvio()
  try {
    const paraNota = enviar('a', 'n1')
    const paraSiMesmo = enviar('a', 'a')
    // Quem grava o JSON direto pula a validação da CLI; o app confere de novo.
    const forjado = enviar('a', 'b')
    const arquivo = path.join(paths.agentRequests, `${forjado.id}.json`)
    fs.writeFileSync(arquivo, JSON.stringify({ ...forjado, texto: `oi${String.fromCharCode(27)}[201~` }))

    assert.deepEqual(await pendentes(), [])
    assert.match(controller.pedidos.ler(paraNota.id).resultado.message, /a um terminal/)
    assert.match(controller.pedidos.ler(paraSiMesmo.id).resultado.message, /si mesmo/)
    assert.match(controller.pedidos.ler(forjado.id).resultado.message, /controle ou invisíveis/)
  } finally {
    fechar()
  }
})

test('pedido inexistente ou já resolvido não é aceito de novo', async () => {
  handlers.clear()
  const paths = appPaths()
  const controller = registerAgentCanvasWriteIpcHandlers({
    getMainWindow: () => undefined,
    database: {},
    appPaths: paths,
    dependencies: { canvasRepository: fakeCanvasRepository([]) },
  })

  try {
    const resolveRequest = handlers.get('canvas:resolve-write-request')
    const result = await resolveRequest(null, { id: 'id-que-nao-existe', aceito: true })

    assert.equal(result.ok, true)
    assert.equal(result.resolved, null)
    assert.match(result.message, /não está mais pendente/)
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

test('lista só os pedidos de escrita pendentes, sem misturar com outras ações da fila', async () => {
  handlers.clear()
  const paths = appPaths()
  const controller = registerAgentCanvasWriteIpcHandlers({
    getMainWindow: () => undefined,
    database: {},
    appPaths: paths,
    dependencies: { canvasRepository: fakeCanvasRepository([]) },
  })
  const escrever = controller.pedidos.registrar(ESCREVER_ACTION, { idDoElemento: 'n1', conteudo: 'x' })
  controller.pedidos.registrar('abrir-pagina', { url: 'https://example.com' })

  try {
    const listRequests = handlers.get('canvas:list-write-requests')
    const result = await listRequests()

    assert.equal(result.ok, true)
    assert.deepEqual(result.requests.map((item) => item.id), [escrever.id])
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

test('liberado: o painel pode aceitar sozinho; sem permissão, ou com o arquivo trocado, o main recusa o aceite sem clique', async () => {
  handlers.clear()
  const paths = appPaths()
  const repo = fakeCanvasRepository([{ id: 'n1', type: 'note', data: { text: 'antigo' } }])
  const { permissoes, filaDoTerminal } = await montarPermissoes()
  const controller = registerAgentCanvasWriteIpcHandlers({
    getMainWindow: () => undefined,
    database: {},
    appPaths: paths,
    dependencies: { canvasRepository: repo, permissoes },
  })
  const terminal = filaDoTerminal(paths.agentRequests, 'canvas:t1', 'claude')
  const pedido = terminal.registrar(ESCREVER_ACTION, { idDoElemento: 'n1', conteudo: 'novo' })
  const aceitarSozinho = (id) => handlers.get('canvas:resolve-write-request')(null, { id, aceito: true, automatico: true })

  try {
    assert.match((await aceitarSozinho(pedido.id)).message, /não está liberado/)
    assert.deepEqual(repo.saved, [])

    await permissoes.definir({ agente: 'claude', acoes: [ESCREVER_ACTION], liberar: true })
    const { requests } = await handlers.get('canvas:list-write-requests')()
    assert.deepEqual([requests[0].agente, requests[0].liberado], ['claude', true])

    const trocado = terminal.registrar(ESCREVER_ACTION, { idDoElemento: 'n1', conteudo: 'combinado' })
    fs.writeFileSync(path.join(paths.agentRequests, `${trocado.id}.json`), JSON.stringify({ ...trocado, conteudo: 'outra coisa' }))
    assert.match((await aceitarSozinho(trocado.id)).message, /não está liberado/)
    assert.deepEqual(repo.saved, [])

    assert.equal((await aceitarSozinho(pedido.id)).resolved.estado, 'aceito')
    assert.equal(repo.saved.length, 1)
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})
