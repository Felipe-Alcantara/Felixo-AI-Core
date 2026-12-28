require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { montarPermissoes } = require('../__fixtures__/agent-permissions.cjs')
const { ANSWERED_CHANNEL, LEITURA_MS, createAgentRequestFollowup } = require('./agent-request-followup.cjs')
const { VALIDADE_MS, criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')

async function montar(command = 'claude') {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-acompanhar-'))
  const relogio = { t: Date.parse('2026-12-28T12:00:00Z') }
  const agora = () => relogio.t
  const timers = []
  const enviados = []
  const { filaDoTerminal } = await montarPermissoes()
  const acompanhamento = createAgentRequestFollowup({
    getMainWindow: () => ({ isDestroyed: () => false, webContents: { send: (canal, dados) => enviados.push([canal, dados]) } }),
    appPaths: { agentRequests: pasta },
    dependencies: {
      agora,
      observeRequests: () => null,
      timers: {
        setTimeout: (fn, ms) => {
          const timer = { fn, em: relogio.t + ms }
          timers.push(timer)
          return timer
        },
        clearTimeout: (timer) => {
          if (timers.includes(timer)) timers.splice(timers.indexOf(timer), 1)
        },
      },
    },
  })
  const andar = (ms) => {
    relogio.t += ms
    for (const timer of timers.filter((item) => item.em <= relogio.t)) {
      timers.splice(timers.indexOf(timer), 1)
      timer.fn()
    }
  }
  return {
    acompanhamento, enviados, andar,
    terminal: filaDoTerminal(pasta, 'canvas:t1', command, { agora }),
    app: criarRepositorioDePedidos({ pasta, agora }),
  }
}
const PERGUNTA = ['perguntar', { pergunta: 'Qual?', opcoes: ['a', 'b'] }]

test('resposta que chega depois de o comando desistir avisa o terminal que pediu', async () => {
  const { acompanhamento, enviados, andar, terminal, app } = await montar()
  const pedido = terminal.pedir(...PERGUNTA)
  acompanhamento.conferir()
  app.resolver(pedido.id, { aceito: true, resultado: { ok: true, indice: 0, label: 'a' } })
  acompanhamento.conferir()
  assert.deepEqual(enviados, [])
  andar(LEITURA_MS)
  assert.deepEqual(enviados, [[ANSWERED_CHANNEL, { id: pedido.id, nodeId: 't1', aceito: true }]])
})

test('quem ainda esperava já leu: nada é digitado no terminal; num terminal comum também não', async () => {
  const esperando = await montar()
  const lido = esperando.terminal.pedir(...PERGUNTA)
  esperando.acompanhamento.conferir()
  esperando.app.resolver(lido.id, { aceito: false })
  esperando.acompanhamento.conferir()
  esperando.terminal.marcarEntregue(lido.id)
  esperando.andar(LEITURA_MS)
  assert.deepEqual(esperando.enviados, [])

  const shell = await montar('powershell.exe')
  const doShell = shell.terminal.pedir(...PERGUNTA)
  shell.acompanhamento.conferir()
  shell.app.resolver(doShell.id, { aceito: true, resultado: { ok: true, label: 'a' } })
  shell.acompanhamento.conferir()
  shell.andar(LEITURA_MS)
  assert.deepEqual(shell.enviados, [])
})

test('pedido vencido ganha desfecho sozinho, sem acordar o agente', async () => {
  const { acompanhamento, enviados, andar, terminal, app } = await montar()
  const pedido = terminal.pedir('canvas-escrever', { idDoElemento: 'n1', conteudo: 'x' })
  acompanhamento.conferir()
  andar(VALIDADE_MS)
  assert.equal(app.ler(pedido.id).estado, 'recusado')
  assert.equal(app.ler(pedido.id).resultado.expirou, true)
  andar(LEITURA_MS)
  assert.deepEqual(enviados, [])
})

test('fechar o terminal tira os pedidos dele, e só os dele; reaberto, o agente pede de novo', async () => {
  const { acompanhamento, terminal, app } = await montar()
  const dele = terminal.pedir(...PERGUNTA, { retomarResposta: true })
  const deFora = app.registrar(...PERGUNTA)
  acompanhamento.conferir()
  acompanhamento.aoFecharTerminal('canvas:t1')
  assert.equal(app.ler(dele.id).estado, 'recusado')
  assert.equal(app.ler(deFora.id).estado, 'pendente')
  assert.notEqual(terminal.pedir(...PERGUNTA, { retomarResposta: true }).id, dele.id)
})
