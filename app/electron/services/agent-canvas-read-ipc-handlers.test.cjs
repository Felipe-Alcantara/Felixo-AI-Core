'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const Module = require('node:module')
const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') return {}
  return originalLoad.call(this, request, parent, isMain)
}
const { ESPERAR_ACTION, LER_ACTION, LISTAR_ACTION, registerAgentCanvasReadIpcHandlers } = require('./agent-canvas-read-ipc-handlers.cjs')
const { criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')
const { PtyProcessManager } = require('./pty-process-manager.cjs')
Module._load = originalLoad

function appPaths() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-canvas-read-'))
  return { root, agentRequests: path.join(root, 'agent-requests'), canvasFiles: path.join(root, 'canvas-files') }
}

function fakeCanvasRepository(nodes) {
  return { list: () => nodes }
}

test('canvas-listar: resolve com os elementos do canvas, sem confirmação humana', async () => {
  const paths = appPaths()
  const nodes = [
    { id: 't1', type: 'terminal', data: { label: 'Claude · local' } },
    { id: 'n1', type: 'note', data: { text: 'anotação' } },
  ]
  const controller = registerAgentCanvasReadIpcHandlers({
    database: {},
    appPaths: paths,
    getTerminalLogStore: () => null,
    dependencies: { canvasRepository: fakeCanvasRepository(nodes) },
  })
  const pedido = controller.pedidos.registrar(LISTAR_ACTION)

  try {
    await controller.processPending()
    const resolvido = controller.pedidos.ler(pedido.id)

    assert.equal(resolvido.estado, 'aceito')
    assert.equal(resolvido.resultado.ok, true)
    assert.deepEqual(resolvido.resultado.elementos.map((item) => item.id), ['t1', 'n1'])
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

test('canvas-ler: lê o terminal certo e redige o resultado com a função injetada', async () => {
  const paths = appPaths()
  const nodes = [{ id: 't1', type: 'terminal', data: {} }]
  const fakeStore = { getSessions: async () => [{ sessionId: 't1', chunks: [{ chunk: 'token=segredo123' }] }] }
  const redigido = []
  const controller = registerAgentCanvasReadIpcHandlers({
    database: {},
    appPaths: paths,
    getTerminalLogStore: () => fakeStore,
    dependencies: {
      canvasRepository: fakeCanvasRepository(nodes),
      redact: (texto) => { redigido.push(texto); return 'REDIGIDO' },
    },
  })
  const pedido = controller.pedidos.registrar(LER_ACTION, { idDoElemento: 't1' })

  try {
    await controller.processPending()
    const resolvido = controller.pedidos.ler(pedido.id)

    assert.equal(resolvido.estado, 'aceito')
    assert.equal(resolvido.resultado.ok, true)
    assert.equal(resolvido.resultado.content, 'REDIGIDO')
    assert.deepEqual(redigido, ['token=segredo123'])
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

// Bancada de `canvas esperar`: relógio e sessão falsos; os pedidos usam o mesmo relógio.
function bancadaDeEspera() {
  const paths = appPaths()
  const relogio = { agora: 1_000_000 }
  const sessao = { status: { lastOutputAt: relogio.agora, encerrada: false, exitCode: null }, saida: '' }
  const controller = registerAgentCanvasReadIpcHandlers({
    database: {},
    appPaths: paths,
    getTerminalLogStore: () => null,
    getPtyManager: () => ({
      readStatus: () => sessao.status,
      readOutput: () => ({ output: sessao.saida, cols: 80, rows: 24 }),
    }),
    dependencies: {
      canvasRepository: fakeCanvasRepository([{ id: 't1', type: 'terminal', data: {} }, { id: 'n1', type: 'note', data: {} }]),
      createRequests: (opcoes) => criarRepositorioDePedidos({ ...opcoes, agora: () => relogio.agora }),
      now: () => relogio.agora,
      renderizarTextoDaTela: async (saida) => saida,
    },
  })
  const esperar = (detalhes) =>
    controller.pedidos.registrar(ESPERAR_ACTION, { idDoElemento: 't1', ociosidadeMs: 30_000, timeoutMs: 90_000, ...detalhes })
  const fechar = () => {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
  return { controller, relogio, sessao, esperar, fechar }
}

test('canvas-esperar ocioso: fica pendente enquanto há saída e conclui no silêncio; o prazo devolve "ainda não"', async () => {
  const { controller, relogio, sessao, esperar, fechar } = bancadaDeEspera()
  try {
    const pedido = esperar({ condicao: 'ocioso' })
    await controller.processPending()
    assert.equal(controller.pedidos.ler(pedido.id).estado, 'pendente')

    relogio.agora += 20_000
    sessao.status.lastOutputAt = relogio.agora
    relogio.agora += 29_000
    await controller.avaliarEsperas()
    assert.equal(controller.pedidos.ler(pedido.id).estado, 'pendente')

    relogio.agora += 1_000
    await controller.avaliarEsperas()
    assert.deepEqual(controller.pedidos.ler(pedido.id).resultado, { ok: true, atingida: true, motivo: 'sem saída há 30 s' })

    // Nunca imprimiu: silêncio não é "terminou".
    sessao.status.lastOutputAt = null
    const semTrabalho = esperar({ condicao: 'ocioso' })
    await controller.processPending()
    relogio.agora += 90_000
    await controller.avaliarEsperas()
    assert.equal(controller.pedidos.ler(semTrabalho.id).resultado.atingida, false)
  } finally {
    fechar()
  }
})

test('canvas-esperar texto e saiu: olha a tela redigida, barra regex catastrófica e não espera processo morto', async () => {
  const { controller, sessao, esperar, fechar } = bancadaDeEspera()
  const resultadoDe = async (detalhes) => {
    const pedido = esperar(detalhes)
    await controller.processPending()
    return controller.pedidos.ler(pedido.id).resultado
  }
  try {
    sessao.saida = `rodando\nTESTES OK\nchave ghp_${'a'.repeat(36)}\n${'a'.repeat(40)}b`
    assert.equal((await resultadoDe({ condicao: 'texto', padrao: '^TESTES OK$' })).atingida, true)
    // O segredo está mascarado: a regex não serve para sondar o valor.
    const sonda = esperar({ condicao: 'texto', padrao: 'ghp_aaaa' })
    await controller.processPending()
    assert.equal(controller.pedidos.ler(sonda.id).estado, 'pendente')

    const lenta = await resultadoDe({ condicao: 'texto', padrao: '(a+)+$' })
    assert.equal(lenta.ok, false)
    assert.match(lenta.message, /expressão regular/)

    sessao.status = { lastOutputAt: 1, encerrada: true, exitCode: 3 }
    await controller.avaliarEsperas()
    assert.match(controller.pedidos.ler(sonda.id).resultado.message, /terminou sem o texto/)
    assert.deepEqual(await resultadoDe({ condicao: 'saiu' }), { ok: true, atingida: true, motivo: 'o processo terminou (código 3)' })
    assert.match((await resultadoDe({ condicao: 'saiu', idDoElemento: 'n1' })).message, /por um terminal/)
    assert.match((await resultadoDe({ condicao: 'saiu', idDoElemento: 'nada' })).message, /Nenhum elemento/)
  } finally {
    fechar()
  }
})

test('canvas-ler: id inexistente ainda resolve o pedido (aceito), só o resultado interno é ok:false', async () => {
  const paths = appPaths()
  const controller = registerAgentCanvasReadIpcHandlers({
    database: {},
    appPaths: paths,
    getTerminalLogStore: () => null,
    dependencies: { canvasRepository: fakeCanvasRepository([]) },
  })
  const pedido = controller.pedidos.registrar(LER_ACTION, { idDoElemento: 'nao-existe' })

  try {
    await controller.processPending()
    const resolvido = controller.pedidos.ler(pedido.id)

    assert.equal(resolvido.estado, 'aceito')
    assert.equal(resolvido.resultado.ok, false)
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

test('getTerminalLogStore ausente (log store ainda não existe no boot) não derruba canvas-ler de terminal', async () => {
  const paths = appPaths()
  const nodes = [{ id: 't1', type: 'terminal', data: {} }]
  const controller = registerAgentCanvasReadIpcHandlers({
    database: {},
    appPaths: paths,
    getTerminalLogStore: () => null,
    dependencies: { canvasRepository: fakeCanvasRepository(nodes) },
  })
  const pedido = controller.pedidos.registrar(LER_ACTION, { idDoElemento: 't1' })

  try {
    await controller.processPending()
    const resolvido = controller.pedidos.ler(pedido.id)

    assert.equal(resolvido.estado, 'aceito')
    assert.equal(resolvido.resultado.ok, true)
    assert.match(resolvido.resultado.message, /sem saída registrada/)
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

test('nao mistura pedido de leitura de canvas com outros pedidos da mesma fila (abrir-pagina)', async () => {
  const paths = appPaths()
  const controller = registerAgentCanvasReadIpcHandlers({
    database: {},
    appPaths: paths,
    getTerminalLogStore: () => null,
    dependencies: { canvasRepository: fakeCanvasRepository([]) },
  })
  const outraAcao = controller.pedidos.registrar('abrir-pagina', { url: 'https://example.com' })
  const listar = controller.pedidos.registrar(LISTAR_ACTION)

  try {
    await controller.processPending()

    assert.equal(controller.pedidos.ler(listar.id).estado, 'aceito')
    assert.equal(controller.pedidos.ler(outraAcao.id).estado, 'pendente')
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
})

// ESC e CRLF montados por código: o texto do teste é a saída crua de um PTY.
const ESC = String.fromCharCode(27)
const CRLF = String.fromCharCode(13, 10)

function criarManagerComPty() {
  let pty
  const manager = new PtyProcessManager({
    spawnPty: () => {
      pty = { pid: 1, dataListeners: [], write() {}, resize() {}, kill() {}, onData(l) { this.dataListeners.push(l) }, onExit() {} }
      return pty
    },
  })
  // O PTY de um bloco do canvas usa canvas:<id>, nunca o id puro que o listar devolve.
  manager.spawn('canvas:terminal-1', {})
  return { manager, emitir: (texto) => pty.dataListeners.forEach((l) => l(texto)) }
}

async function lerTerminal1({ manager }) {
  const paths = appPaths()
  const controller = registerAgentCanvasReadIpcHandlers({
    database: {},
    appPaths: paths,
    getTerminalLogStore: () => null,
    getPtyManager: () => manager,
    dependencies: {
      canvasRepository: fakeCanvasRepository([{ id: 'terminal-1', type: 'terminal', data: {} }]),
      redact: (texto) => texto.replace(/token=[^ ]+/, 'token=***'),
    },
  })
  const pedido = controller.pedidos.registrar(LER_ACTION, { idDoElemento: 'terminal-1' })
  try {
    await controller.processPending()
    return controller.pedidos.ler(pedido.id).resultado
  } finally {
    controller.pararDeObservarPedidos()
    fs.rmSync(paths.root, { recursive: true, force: true })
  }
}

test('canvas-ler: terminal do canvas em tela normal devolve as linhas sem ANSI e com segredo mascarado', async () => {
  const pty = criarManagerComPty()
  pty.emitir(ESC + '[32mprimeira' + ESC + '[0m' + CRLF + 'token=segredo123' + CRLF)

  const resultado = await lerTerminal1(pty)

  assert.equal(resultado.ok, true)
  assert.equal(resultado.content, 'primeira' + String.fromCharCode(10) + 'token=***')
})

test('canvas-ler: terminal do canvas em tela alternativa devolve o que está visível', async () => {
  const pty = criarManagerComPty()
  pty.emitir('antes' + CRLF)
  pty.emitir(ESC + '[?1049h' + ESC + '[2J' + ESC + '[1;1Htela cheia do agente' + ESC + '[3;1Hrodape')

  const resultado = await lerTerminal1(pty)

  assert.match(resultado.content, /tela cheia do agente/)
  assert.match(resultado.content, /rodape/)
  assert.ok(!resultado.content.includes(ESC))
  assert.equal(resultado.message, undefined)
})

test('canvas-ler: terminal do canvas sem PTY vivo continua respondendo "sem saída"', async () => {
  const resultado = await lerTerminal1({ manager: new PtyProcessManager({ spawnPty: () => ({}) }) })

  assert.equal(resultado.ok, true)
  assert.equal(resultado.message, 'Terminal sem saída registrada ainda.')
})
