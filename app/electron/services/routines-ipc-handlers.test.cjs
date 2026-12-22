'use strict'

require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { executar } = require('../cli/felixo.cjs')
const { criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')
const { registerRoutineIpcHandlers } = require('./routines-ipc-handlers.cjs')

function montar(t, { escolha = { canceled: false, filePaths: ['C:\\obs.exe'] } } = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-rotina-ipc-'))
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }))
  const pedidos = criarRepositorioDePedidos({ pasta: path.join(pasta, 'pedidos') })
  const canais = new Map()
  const chamadas = []
  const rotinas = new Map()
  const service = {
    find: (id) => rotinas.get(id) ?? null,
    create: async (definicao, extra) => {
      chamadas.push(['create', definicao, extra])
      rotinas.set('r-00000001', { id: 'r-00000001', ...definicao })
      return { id: 'r-00000001' }
    },
    remove: async (id) => chamadas.push(['remove', id]),
    list: async () => [],
  }
  registerRoutineIpcHandlers({
    getMainWindow: () => undefined,
    appPaths: { agentRequests: path.join(pasta, 'pedidos') },
    service,
    dependencies: {
      ipcMain: { handle: (canal, fn) => canais.set(canal, fn) },
      dialog: { showOpenDialog: async () => escolha },
      observeRequests: () => null,
    },
  })
  const arquivoRotinas = path.join(pasta, 'rotinas.json')
  const cli = (...args) =>
    executar(args, { criarPedidos: () => pedidos, arquivoRotinas: () => arquivoRotinas, diretorioAtual: () => pasta })
  const chamar = (canal, params) => canais.get(canal)({}, params)
  return { cli, chamar, pedidos, chamadas, rotinas, arquivoRotinas }
}

const PROPOR = ['rotina', 'propor', '--nome=Abrir o OBS', '--acao=abrir-programa', '--quando=ao-entrar']

test('felixo rotina propor: nada é criado até a pessoa aceitar e escolher o programa', async (t) => {
  const { cli, chamar, pedidos, chamadas } = montar(t)

  assert.equal((await cli(...PROPOR)).codigo, 0)
  assert.equal(chamadas.length, 0)
  const { requests } = await chamar('canvas:list-routine-requests')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].titulo, 'Criar a rotina "Abrir o OBS"?')
  assert.ok(requests[0].detalhes.includes('Quando: Toda vez que você entrar no computador.'))

  assert.deepEqual(await chamar('canvas:decide-routine-request', { id: requests[0].id, aceitar: true }), { ok: true })
  assert.equal(chamadas[0][2].programa, 'C:\\obs.exe')
  assert.equal(pedidos.ler(requests[0].id).estado, 'aceito')
  assert.equal((await chamar('canvas:decide-routine-request', { id: requests[0].id, aceitar: true })).ok, false)
  assert.equal(chamadas.length, 1)
})

test('rotina: recusar não cria, e fechar o diálogo de arquivo deixa o pedido esperando', async (t) => {
  const { cli, chamar, pedidos, chamadas } = montar(t, { escolha: { canceled: true, filePaths: [] } })
  await cli(...PROPOR)
  const [{ id }] = (await chamar('canvas:list-routine-requests')).requests

  assert.match((await chamar('canvas:decide-routine-request', { id, aceitar: true })).message, /Nenhum programa/)
  assert.equal(pedidos.ler(id).estado, 'pendente')
  await chamar('canvas:decide-routine-request', { id, aceitar: false })
  assert.equal(pedidos.ler(id).estado, 'recusado')
  assert.equal(chamadas.length, 0)
})

test('felixo rotina propor de ajuste: o cartão diz a mudança e o aceite não abre diálogo de arquivo', async (t) => {
  const { cli, chamar, chamadas } = montar(t, { escolha: { canceled: true, filePaths: [] } })
  const propor = (modo) => cli('rotina', 'propor', '--nome=Noite', '--acao=ajuste', '--receita=tema', `--modo=${modo}`, '--quando=diaria', '--hora=19:00')

  const recusada = await propor('roxo')
  assert.equal(recusada.codigo, 2)
  if (process.platform === 'darwin') return assert.match(recusada.erro, /ainda não tem ajuste/)
  assert.match(recusada.erro, /--modo=claro/)

  assert.equal((await propor('escuro')).codigo, 0)
  const [{ id, detalhes }] = (await chamar('canvas:list-routine-requests')).requests
  assert.ok(detalhes.includes('O que faz: Mudar o tema para escuro.'))
  assert.ok(detalhes.some((linha) => linha.includes('desfazer')))
  assert.deepEqual(await chamar('canvas:decide-routine-request', { id, aceitar: true }), { ok: true })
  assert.deepEqual(chamadas[0][1].params, { modo: 'escuro' })
})

test('felixo rotina: ação fora da lista é recusada, e remover também espera o clique', async (t) => {
  const { cli, chamar, chamadas, arquivoRotinas } = montar(t)

  const recusada = await cli('rotina', 'propor', '--nome=Limpar', '--acao=del /q *', '--quando=ao-entrar')
  assert.equal(recusada.codigo, 2)
  assert.match(recusada.erro, /não reconhecida/)
  assert.deepEqual((await chamar('canvas:list-routine-requests')).requests, [])

  assert.equal((await cli('rotina', 'listar')).saida, 'Nenhuma rotina criada pelo app.')
  assert.equal((await cli('rotina', 'remover', 'r-00000001')).codigo, 2)
  fs.writeFileSync(arquivoRotinas, JSON.stringify({ rotinas: [{ id: 'r-00000001', nome: 'OBS', acao: 'abrir-programa', quando: 'ao-entrar' }] }))
  assert.match((await cli('rotina', 'listar')).saida, /^r-00000001 {2}ativa {4}OBS:/)
  assert.equal((await cli('rotina', 'remover', 'r-00000001')).codigo, 0)
  assert.equal(chamadas.length, 0)

  const [{ id, aceitar }] = (await chamar('canvas:list-routine-requests')).requests
  assert.equal(aceitar, 'Remover')
  await chamar('canvas:decide-routine-request', { id, aceitar: true })
  assert.deepEqual(chamadas, [['remove', 'r-00000001']])
})
