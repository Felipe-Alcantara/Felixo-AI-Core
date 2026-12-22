'use strict'
require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createN8nApiClient, resumirErro } = require('./n8n-api-client.cjs')
const { createN8nKeyStore } = require('./n8n-key-store.cjs')
const { createN8nExecutionsService, createN8nFailureWatch } = require('./n8n-executions-service.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createN8nExecutionsService } = require('./n8n-executions-service.cjs')

const URL_LOCAL = 'http://127.0.0.1:5678'

const resposta = (status, corpo) => ({
  status,
  ok: status >= 200 && status < 300,
  text: async () => (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)),
})

/** n8n falso: responde por caminho e anota o que foi pedido. */
function n8nFalso(rotas) {
  const pedidos = []
  const fetchImpl = async (url, opcoes) => {
    pedidos.push({ url, ...opcoes })
    const caminho = url.replace(`${URL_LOCAL}/api/v1`, '')
    const rota = Object.entries(rotas).find(([prefixo]) => caminho.startsWith(prefixo))
    if (!rota) return resposta(404, {})
    return typeof rota[1] === 'function' ? rota[1](caminho) : resposta(200, rota[1])
  }
  return { fetchImpl, pedidos }
}

const chavesEmMemoria = (inicial = null) => {
  let salvo = inicial
  return {
    ler: (url) => (salvo && salvo.url === url ? salvo.chave : null),
    salvar: (url, chave) => {
      salvo = { url, chave }
      return { ok: true }
    },
    apagar: () => {
      salvo = null
    },
  }
}

const servicoN8n = (estado = 'rodando') => {
  const estadoAtual = { estado, chamadas: 0 }
  return {
    estadoAtual,
    editorUrl: () => URL_LOCAL,
    status: async () => {
      estadoAtual.chamadas += 1
      return { modo: 'local', url: URL_LOCAL, estado: estadoAtual.estado }
    },
  }
}

const EXECUCAO_OK = { id: '2', workflowId: 'w1', status: 'success', mode: 'trigger', startedAt: '2026-12-12T10:00:00.000Z', stoppedAt: '2026-12-12T10:00:03.500Z' }
const EXECUCAO_ERRO = { id: '1', workflowId: 'w1', status: 'error', mode: 'manual', startedAt: '2026-12-12T09:00:00.000Z', stoppedAt: '2026-12-12T09:00:01.000Z' }

const ROTAS = {
  '/executions/1?includeData=true': { data: { resultData: { error: { message: 'Falhou para joao@cliente.com em https://api.x.com/v1?token=abc123def456\nstack...', node: { name: 'HTTP Request' } } } } },
  '/executions?status=running': { data: [] },
  '/executions?': { data: [EXECUCAO_OK, EXECUCAO_ERRO], nextCursor: null },
  '/workflows?': { data: [{ id: 'w1', name: 'Publicar posts', nodes: [{ parameters: { apiKey: 'segredo' } }] }], nextCursor: null },
}

test('resumirErro: uma linha, com o nó, sem e-mail nem token', () => {
  const resumo = resumirErro({ data: { resultData: { lastNodeExecuted: 'HTTP', error: { message: 'Bearer abcdefghijklmnop1234 recusado para ana@x.com\nsegunda linha' } } } })
  assert.match(resumo, /^HTTP: /)
  assert.doesNotMatch(resumo, /abcdefghijklmnop1234|ana@x\.com|segunda linha/)
  assert.equal(resumirErro({}), null)
  assert.ok(resumirErro({ data: { resultData: { error: { message: 'x'.repeat(900) } } } }).length <= 200)
})

test('lista execuções com nome, duração e erro resumido, sem vazar o resto', async () => {
  const falso = n8nFalso(ROTAS)
  const servico = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves: chavesEmMemoria({ url: URL_LOCAL, chave: 'k' }) })

  const r = await servico.listar()

  assert.equal(r.ok, true)
  assert.equal(r.estado, 'rodando')
  assert.deepEqual(r.workflows, [{ id: 'w1', name: 'Publicar posts' }])
  assert.equal(r.execucoes[0].workflowName, 'Publicar posts')
  assert.equal(r.execucoes[0].durationMs, 3500)
  assert.match(r.execucoes[1].erro, /^HTTP Request: Falhou/)
  assert.doesNotMatch(JSON.stringify(r), /segredo|abc123def456|joao@cliente|"k"/)
  assert.equal(falso.pedidos[0].headers['X-N8N-API-KEY'], 'k')
  assert.equal(falso.pedidos[0].redirect, 'manual')

  // O erro de uma execução terminada não muda: a segunda leitura não busca os dados de novo.
  await servico.listar()
  assert.equal(falso.pedidos.filter((p) => p.url.includes('includeData=true')).length, 1)
})

test('execução em espera não tem duração: o n8n grava stoppedAt ao pausar', async () => {
  const espera = { ...EXECUCAO_OK, id: '3', status: 'waiting' }
  const falso = n8nFalso({ '/executions?status=running': { data: [] }, '/executions?': { data: [espera] }, '/workflows?': { data: [] } })
  const servico = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves: chavesEmMemoria({ url: URL_LOCAL, chave: 'k' }) })

  assert.equal((await servico.listar()).execucoes[0].durationMs, null)
})

test('sem chave não consulta a API; chave salva para outra URL não é usada', async () => {
  const falso = n8nFalso(ROTAS)
  const servico = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves: chavesEmMemoria({ url: 'https://outro.exemplo.com', chave: 'k' }) })

  assert.deepEqual(await servico.listar(), { ok: true, estado: 'rodando', semChave: true })
  assert.equal(falso.pedidos.length, 0)
})

test('n8n fora do ar: informa o estado e para de consultar até voltar', async () => {
  const n8n = servicoN8n('parado')
  let chamadas = 0
  let noAr = false
  const fetchImpl = async (url, opcoes) => {
    chamadas += 1
    if (!noAr) throw new Error('ECONNREFUSED')
    return n8nFalso(ROTAS).fetchImpl(url, opcoes)
  }
  const servico = createN8nExecutionsService({ n8n, client: createN8nApiClient({ fetchImpl }), chaves: chavesEmMemoria({ url: URL_LOCAL, chave: 'k' }) })

  assert.deepEqual(await servico.listar(), { ok: true, estado: 'parado', modo: 'local' })
  const depoisDaPrimeira = chamadas
  assert.deepEqual(await servico.listar(), { ok: true, estado: 'parado', modo: 'local' })
  assert.equal(chamadas, depoisDaPrimeira)

  noAr = true
  n8n.estadoAtual.estado = 'rodando'
  assert.equal((await servico.listar()).execucoes.length, 2)
})

test('falhas do aviso: só error e crashed, sem os dados, e os workflows são lidos uma vez', async () => {
  const porStatus = {
    error: [{ id: '1', workflowId: 'w1', status: 'error', startedAt: '2026-12-12T09:00:00.000Z' }],
    crashed: [{ id: '2', workflowId: 'w9', status: 'crashed', startedAt: '2026-12-12T10:00:00.000Z' }],
  }
  const falso = n8nFalso({
    '/executions?': (caminho) => resposta(200, { data: porStatus[new URLSearchParams(caminho.split('?')[1]).get('status')] }),
    '/workflows?': { data: [{ id: 'w1', name: 'Relatório do dia' }] },
  })
  const servico = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves: chavesEmMemoria({ url: URL_LOCAL, chave: 'k' }) })

  assert.deepEqual(await servico.falhas(), [
    { id: '2', workflowId: 'w9', workflowName: 'Workflow w9', status: 'crashed', startedAt: '2026-12-12T10:00:00.000Z' },
    { id: '1', workflowId: 'w1', workflowName: 'Relatório do dia', status: 'error', startedAt: '2026-12-12T09:00:00.000Z' },
  ])
  await servico.falhas()
  assert.equal(falso.pedidos.filter((p) => p.url.includes('/workflows?')).length, 1)
  assert.equal(falso.pedidos.filter((p) => p.url.includes('includeData')).length, 0)
})

test('checagem das falhas: sem chave não pede nada; a cada 5 minutos; n8n fora recua até 15', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const passar = async (minutos) => {
    for (let i = 0; i < minutos; i += 1) {
      t.mock.timers.tick(60_000)
      await new Promise(setImmediate)
    }
  }

  const falso = n8nFalso(ROTAS)
  const semChave = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves: chavesEmMemoria() })
  const avisos = []
  const calado = createN8nFailureWatch({ consultar: semChave.falhas, avisar: (f) => avisos.push(f) })
  calado.ligar(true)
  await passar(20)
  calado.ligar(false)
  assert.equal(falso.pedidos.length, 0)
  assert.equal(avisos.length, 0)

  let consultas = 0
  let noAr = false
  const vigia = createN8nFailureWatch({
    consultar: async () => {
      consultas += 1
      if (!noAr) throw new Error('n8n fora')
      return []
    },
    avisar: (f) => avisos.push(f),
  })
  vigia.ligar(true)
  await new Promise(setImmediate) // a primeira consulta falha e agenda a próxima antes do relógio andar
  await passar(9)
  assert.equal(consultas, 1)
  await passar(1) // 10 min
  assert.equal(consultas, 2)
  await passar(14)
  assert.equal(consultas, 2)
  await passar(1) // 25 min: o recuo para em 15
  assert.equal(consultas, 3)
  noAr = true
  await passar(15) // 40 min
  assert.deepEqual([consultas, avisos.length], [4, 1])
  await passar(5) // voltou: de novo a cada 5 min
  assert.deepEqual([consultas, avisos.length], [5, 2])
  vigia.ligar(false)
  await passar(60)
  assert.equal(consultas, 5)
})

test('chave recusada vira mensagem fixa', async () => {
  const falso = n8nFalso({ '/': () => resposta(401, { message: 'unauthorized: k' }) })
  const servico = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves: chavesEmMemoria({ url: URL_LOCAL, chave: 'k' }) })

  const r = await servico.listar()

  assert.equal(r.ok, false)
  assert.equal(r.chaveRecusada, true)
  assert.match(r.message, /recusou a chave/)
})

test('repetir e parar exigem confirmação e id bem formado', async () => {
  const falso = n8nFalso({ '/executions/1/retry': {}, '/executions/9/stop': {} })
  const servico = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves: chavesEmMemoria({ url: URL_LOCAL, chave: 'k' }) })

  assert.equal((await servico.repetir({ id: '1' })).needsConfirmation, true)
  assert.equal((await servico.parar({ id: '../../x', confirmed: true })).ok, false)
  assert.equal(falso.pedidos.length, 0)

  assert.equal((await servico.repetir({ id: '1', confirmed: true })).ok, true)
  assert.equal((await servico.parar({ id: '9', confirmed: true })).ok, true)
  assert.deepEqual(falso.pedidos.map((p) => p.method), ['POST', 'POST'])
})

test('salvar chave testa no n8n antes e não guarda a recusada', async () => {
  const chaves = chavesEmMemoria()
  const falso = n8nFalso({ '/workflows?': (caminho) => resposta(caminho.length ? 200 : 500, { data: [] }) })
  const recusado = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: async () => resposta(401, {}) }), chaves })
  assert.equal((await recusado.salvarChave('ruim')).ok, false)
  assert.equal(chaves.ler(URL_LOCAL), null)

  const aceito = createN8nExecutionsService({ n8n: servicoN8n(), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves })
  assert.equal((await aceito.salvarChave('  boa  ')).ok, true)
  assert.equal(chaves.ler(URL_LOCAL), 'boa')

  const desligado = createN8nExecutionsService({ n8n: servicoN8n('parado'), client: createN8nApiClient({ fetchImpl: falso.fetchImpl }), chaves })
  assert.equal((await desligado.salvarChave('x')).ok, false)
})

test('cofre da chave: cifrado, amarrado à URL e recusado sem chaveiro', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-chave-'))
  const safeStorage = assincrono({
    isEncryptionAvailable: () => true,
    encryptString: (texto) => Buffer.from(texto, 'utf8').map((b) => b ^ 0x5a),
    decryptString: (buffer) => Buffer.from(buffer.map((b) => b ^ 0x5a)).toString('utf8'),
  })
  const cofre = createN8nKeyStore({ userData, safeStorage })

  assert.equal((await cofre.salvar(URL_LOCAL, 'chave-secreta')).ok, true)
  assert.equal(cofre.ler(URL_LOCAL), 'chave-secreta')
  assert.equal(cofre.ler('https://outro.exemplo.com'), null)
  assert.doesNotMatch(fs.readFileSync(path.join(userData, 'addons', 'n8n', 'api-key.bin'), 'utf8'), /chave-secreta/)
  await cofre.apagar()
  assert.equal(cofre.ler(URL_LOCAL), null)

  const semChaveiro = createN8nKeyStore({ userData, safeStorage: { ...safeStorage, getSelectedStorageBackend: () => 'basic_text' } })
  assert.equal((await semChaveiro.salvar(URL_LOCAL, 'x')).ok, false)
})
