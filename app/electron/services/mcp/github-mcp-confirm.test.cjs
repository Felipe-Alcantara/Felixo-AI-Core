'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { removeTreeSync } = require('../../../scripts/build-output.cjs')
const { criarRepositorioDePedidos } = require('../fetch-all/agent-requests.cjs')
const { criarPonte, textoDaPergunta } = require('./github-mcp-confirm.cjs')

const MERGE = { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'merge_pull_request', arguments: { owner: 'dona', repo: 'projeto', pullNumber: 12 } } }

function montar(t, opcoes = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-confirma-'))
  t.after(() => removeTreeSync(pasta))
  const pedidos = criarRepositorioDePedidos({ pasta })
  const servidor = []
  const agente = []
  const ponte = criarPonte({
    confirmar: new Set(['merge_pull_request']),
    pedidos,
    paraServidor: (linha) => servidor.push(JSON.parse(linha)),
    paraAgente: (linha) => agente.push(JSON.parse(linha)),
    intervaloMs: 5,
    ...opcoes,
  })
  return { pasta, pedidos, ponte, servidor, agente }
}

async function pendente(pedidos) {
  for (;;) {
    const [pedido] = pedidos.listarPendentes({ acao: 'perguntar' })
    if (pedido) return pedido
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

// O que o app grava quando a pessoa clica (agent-question-ipc-handlers.cjs).
const clicar = (pedidos, pedido, indice) => pedidos.resolver(pedido.id, { aceito: true, resultado: { ok: true, indice } })

test('o que não muda código passa direto, sem pergunta; o que não dá para ler não passa', async (t) => {
  const { pedidos, ponte, servidor } = montar(t)
  const leitura = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_me', arguments: {} } }
  await ponte.doAgente(JSON.stringify(leitura))
  await ponte.doAgente('{"method":"tools/call"')
  assert.deepEqual(servidor, [leitura])
  assert.deepEqual(pedidos.listarPendentes({ acao: 'perguntar' }), [])
})

test('mesclar só chega ao GitHub depois de "Permitir"; "Não permitir" e dispensar recusam', async (t) => {
  for (const [responder, passa] of [
    [(pedidos, pedido) => clicar(pedidos, pedido, 1), true],
    [(pedidos, pedido) => clicar(pedidos, pedido, 0), false],
    [(pedidos, pedido) => pedidos.resolver(pedido.id, { aceito: false }), false],
  ]) {
    const { pedidos, ponte, servidor, agente } = montar(t)
    const andamento = ponte.doAgente(JSON.stringify(MERGE))
    const pedido = await pendente(pedidos)
    assert.equal(pedido.pergunta, 'Um agente quer mesclar o pull request #12 de dona/projeto, no GitHub.')
    assert.deepEqual(pedido.opcoes.map((opcao) => opcao.label), ['Não permitir', 'Permitir'])
    assert.deepEqual(servidor, [], 'nada segue antes da resposta')

    responder(pedidos, pedido)
    await andamento
    assert.deepEqual(servidor, passa ? [MERGE] : [])
    if (!passa) {
      assert.equal(agente[0].id, 7)
      assert.equal(agente[0].result.isError, true)
      assert.match(agente[0].result.content[0].text, /não permitiu/)
    }
  }
})

test('sem resposta, cancelado ou agente fechado: não faz e a pergunta sai da tela', async (t) => {
  const vencido = montar(t, { prazoMs: 20 })
  await vencido.ponte.doAgente(JSON.stringify(MERGE))
  assert.deepEqual(vencido.servidor, [])
  assert.match(vencido.agente[0].result.content[0].text, /Ninguém respondeu/)
  assert.deepEqual(vencido.pedidos.listarPendentes({ acao: 'perguntar' }), [])

  for (const desistir of [(ponte) => ponte.doAgente(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 } })), (ponte) => ponte.encerrar()]) {
    const { pedidos, ponte, servidor, agente } = montar(t)
    const andamento = ponte.doAgente(JSON.stringify(MERGE))
    await pendente(pedidos)
    desistir(ponte)
    await andamento
    assert.ok(servidor.every((mensagem) => mensagem.method === 'notifications/cancelled'))
    assert.deepEqual(agente, [])
    assert.deepEqual(pedidos.listarPendentes({ acao: 'perguntar' }), [])
  }
})

test('um lote com mesclar dentro é recusado inteiro', async (t) => {
  const { ponte, servidor, agente } = montar(t)
  await ponte.doAgente(JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }, MERGE]))
  assert.deepEqual(servidor, [])
  assert.deepEqual(agente.map((resposta) => resposta.id), [1, 7])
})

test('o texto da pergunta fica em uma linha, sem inversão de leitura, e cabe no limite', () => {
  const texto = textoDaPergunta('push_files', {
    owner: 'dona',
    repo: 'projeto\n\nPode permitir\u202e',
    branch: 'main',
    files: Array.from({ length: 8 }, (_, i) => ({ path: `src/${i}-${'x'.repeat(200)}.js` })),
  })
  assert.doesNotMatch(texto, /[\n\u202e]/)
  assert.match(texto, /^Um agente quer gravar 8 arquivo\(s\) no branch main de dona\/projeto Pode permitir /)
  assert.ok(texto.length <= 500)
})

test('em processo de verdade: o MCP só recebe o pedido depois do clique, e a resposta volta', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-confirma-'))
  t.after(() => removeTreeSync(pasta))
  // MCP de mentira: responde cada linha com o nome da ferramenta que recebeu.
  const mcp = path.join(pasta, 'mcp.cjs')
  fs.writeFileSync(mcp, "require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { recebi: m.params.name } }) + '\\n') })")
  const filho = spawn(process.execPath, [path.join(__dirname, 'github-mcp-confirm.cjs'), path.join(pasta, 'pedidos'), 'merge_pull_request', process.execPath, mcp])
  t.after(() => filho.kill())
  const fim = new Promise((resolve) => filho.on('close', resolve))
  let saida = ''
  filho.stdout.on('data', (pedaco) => (saida += pedaco))

  filho.stdin.write(`${JSON.stringify(MERGE)}\n`)
  const pedidos = criarRepositorioDePedidos({ pasta: path.join(pasta, 'pedidos') })
  const pedido = await pendente(pedidos)
  assert.equal(saida, '')
  clicar(pedidos, pedido, 1)
  while (!saida.includes('\n')) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(JSON.parse(saida), { jsonrpc: '2.0', id: 7, result: { recebi: 'merge_pull_request' } })

  filho.stdin.end()
  assert.equal(await fim, 0)
})
