'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

const {
  REMONTE_MS,
  VALIDADE_MS,
  createWebviewHistoryCarrier,
  registerWebviewHistoryIpcHandlers,
} = require('./webview-history.cjs')

const ENTRADAS = [
  { url: 'https://exemplo.test/um', title: 'um', pageState: 'AAA' },
  { url: 'https://exemplo.test/dois', title: 'dois', pageState: 'BBB' },
]

function cenario({ restore } = {}) {
  const sessoes = new Map()
  const sessao = (particao) => {
    if (!sessoes.has(particao)) sessoes.set(particao, { particao })
    return sessoes.get(particao)
  }
  const guests = new Map()
  let agora = 1000
  const carrier = createWebviewHistoryCarrier({ fromId: (id) => guests.get(id), fromPartition: sessao, now: () => agora })

  const janela = { webContents: new EventEmitter() }
  carrier.attach(janela)

  const guest = (particao, { carregando = false, tipo = 'webview' } = {}) => {
    const novo = {
      restaurado: [],
      carregado: [],
      session: sessao(particao),
      getType: () => tipo,
      isLoadingMainFrame: () => carregando,
      loadURL: (destino) => (novo.carregado.push(destino), Promise.resolve()),
      navigationHistory: {
        getAllEntries: () => ENTRADAS,
        getActiveIndex: () => 1,
        restore: restore ?? ((pedido) => (novo.restaurado.push(pedido), Promise.resolve())),
      },
    }
    return novo
  }
  const antigo = guest('persist:a')
  guests.set(7, antigo)

  const anexar = (src, particao) => {
    const params = { src, partition: particao }
    janela.webContents.emit('will-attach-webview', {}, {}, params)
    return params
  }
  const anexado = (novo) => janela.webContents.emit('did-attach-webview', {}, novo)

  return { carrier, guest, guests, anexar, anexado, passar: (ms) => (agora += ms) }
}

test('o guest novo recebe o histórico do antigo no lugar de abrir o endereço', () => {
  const c = cenario()
  assert.equal(c.carrier.guardar(7), true)

  const params = c.anexar('https://exemplo.test/dois', 'persist:a')
  assert.equal(params.src, '', 'o endereço não pode carregar antes do histórico')

  const novo = c.guest('persist:a')
  c.anexado(novo)
  assert.deepEqual(novo.restaurado, [{ entries: ENTRADAS, index: 1 }])
})

test('o bloco que monta o <webview> duas vezes seguidas restaura também o que fica', () => {
  // StrictMode: o primeiro guest é descartado logo depois de anexar.
  const c = cenario()
  c.carrier.guardar(7)
  assert.equal(c.anexar('https://exemplo.test/dois', 'persist:a').src, '')
  assert.equal(c.anexar('https://exemplo.test/dois', 'persist:a').src, '')

  const [primeiro, segundo] = [c.guest('persist:a'), c.guest('persist:a')]
  c.anexado(primeiro)
  c.anexado(segundo)
  assert.deepEqual([primeiro.restaurado.length, segundo.restaurado.length], [1, 1])

  // Depois disso não: traria de volta o estado de antes.
  c.passar(REMONTE_MS)
  assert.equal(c.anexar('https://exemplo.test/dois', 'persist:a').src, 'https://exemplo.test/dois')
})

test('outro perfil, outro endereço ou guardado vencido abrem o endereço como antes', () => {
  const c = cenario()
  c.carrier.guardar(7)
  assert.equal(c.anexar('https://exemplo.test/dois', 'persist:b').src, 'https://exemplo.test/dois')
  assert.equal(c.anexar('https://exemplo.test/um', 'persist:a').src, 'https://exemplo.test/um')
  c.passar(VALIDADE_MS)
  assert.equal(c.anexar('https://exemplo.test/dois', 'persist:a').src, 'https://exemplo.test/dois')
})

test('quem já está carregando ou é de outra sessão não recebe o histórico alheio', () => {
  const c = cenario()
  c.carrier.guardar(7)
  c.anexar('https://exemplo.test/dois', 'persist:a')

  const comEndereco = c.guest('persist:a', { carregando: true })
  const outroPerfil = c.guest('persist:b')
  c.anexado(comEndereco)
  c.anexado(outroPerfil)
  assert.deepEqual([comEndereco.restaurado, outroPerfil.restaurado], [[], []])

  const certo = c.guest('persist:a')
  c.anexado(certo)
  assert.equal(certo.restaurado.length, 1)
})

test('histórico recusado pelo Electron não deixa o bloco em branco', () => {
  const c = cenario({
    restore: () => {
      throw new Error('recusado')
    },
  })
  c.carrier.guardar(7)
  c.anexar('https://exemplo.test/dois', 'persist:a')
  const novo = c.guest('persist:a')
  c.anexado(novo)
  assert.deepEqual(novo.carregado, ['https://exemplo.test/dois'])
})

test('só guarda o histórico de um <webview>', () => {
  const c = cenario()
  c.guests.set(1, c.guest('persist:a', { tipo: 'window' }))
  assert.equal(c.carrier.guardar(1), false)
  assert.equal(c.carrier.guardar(99), false)
  assert.equal(c.carrier.guardar('7'), false)
})

test('o canal responde sempre: sem resposta o renderer ficaria parado', () => {
  let ouvinte
  const ipcMain = { on: (canal, listener) => canal === 'webview-history:keep' && (ouvinte = listener) }
  registerWebviewHistoryIpcHandlers(ipcMain, {
    guardar: (id) => {
      if (id === 2) throw new Error('guest sumiu')
      return true
    },
  })

  const ok = {}
  ouvinte(ok, 1)
  assert.equal(ok.returnValue, true)

  const falha = {}
  assert.throws(() => ouvinte(falha, 2))
  assert.equal(falha.returnValue, false)
})
