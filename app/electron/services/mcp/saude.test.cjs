require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const spawn = require('cross-spawn')

const { createMcpSaude } = require('./saude.cjs')

// Servidor de verdade: responde ao `initialize` e, em /parar, fecha a porta e continua vivo.
const SERVIDOR = `
const http = require('node:http')
console.log('subiu com a senha ' + process.env.SENHA)
setInterval(() => {}, 1000)
const servidor = http.createServer((pedido, resposta) => {
  if (pedido.url === '/parar') { resposta.end(); servidor.close(); servidor.closeAllConnections(); return }
  resposta.writeHead(200, { 'content-type': 'application/json', connection: 'close' })
  resposta.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))
})
servidor.listen(Number(process.argv[2]), '127.0.0.1')
`

function escutar(responder) {
  const servidor = http.createServer(responder)
  return new Promise((ok) => servidor.listen(0, '127.0.0.1', () => ok(servidor)))
}

async function portaLivre() {
  const servidor = await escutar(() => {})
  const { port } = servidor.address()
  await new Promise((ok) => servidor.close(ok))
  return port
}

// Cadastro mínimo com o formato que o registro devolve.
function cadastro(...servidores) {
  return {
    servidores,
    list: () => servidores.map(({ secretValues, ...publico }) => publico),
    resolve: (ids) => servidores.filter((server) => ids.includes(server.id)),
  }
}

const definicao = (extra) => ({
  id: 'zap',
  nome: 'Zap',
  transporte: 'http',
  execucao: 'compartilhado',
  emTodoAgente: true,
  cabecalhos: {},
  env: {},
  secretValues: {},
  ...extra,
})

async function ate(saude, estado, id = 'zap') {
  for (let tentativa = 0; tentativa < 100; tentativa++) {
    await saude.verificar(id, { completa: false })
    if (saude.lista()[0].estado === estado) return
    await new Promise((ok) => setTimeout(ok, 100))
  }
  assert.fail(`ficou em "${saude.lista()[0].estado}": ${saude.lista()[0].motivo}`)
}

test('processo vivo com a porta fechada: marca que não responde, reinicia e cinco agentes usam um só processo', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-saude-'))
  const script = path.join(pasta, 'servidor.cjs')
  fs.writeFileSync(script, SERVIDOR)
  const porta = await portaLivre()
  const url = `http://127.0.0.1:${porta}/mcp`
  const registry = cadastro(
    definicao({ url, comando: process.execPath, args: [script, String(porta)], segredos: ['SENHA'], secretValues: { SENHA: 'valor-que-nao-pode-vazar' } }),
  )
  let relogio = 1_000_000
  let subidas = 0
  const saude = createMcpSaude({
    registry,
    logsDir: path.join(pasta, 'logs'),
    spawn: (...args) => {
      subidas += 1
      return spawn(...args)
    },
    intervaloMs: 1e9,
    now: () => relogio,
  })
  t.after(() => saude.encerrar())

  saude.iniciar()
  await ate(saude, 'pronto')
  // Cinco agentes abrindo juntos, e o cadastro salvo de novo: o processo continua um.
  saude.sincronizar()
  await Promise.all(Array.from({ length: 5 }, () => saude.verificar('zap', { completa: false })))
  assert.equal(subidas, 1)

  await fetch(`http://127.0.0.1:${porta}/parar`).then((resposta) => resposta.text())
  await saude.verificar('zap', { completa: false })
  assert.equal(saude.lista()[0].estado, 'falhou')
  assert.equal(saude.lista()[0].motivo, `O servidor não responde em 127.0.0.1:${porta}.`)
  assert.equal(subidas, 1, 'uma sonda sem resposta não derruba ninguém')

  relogio += 11_000
  await saude.verificar('zap', { completa: false })
  assert.equal(subidas, 2)
  await ate(saude, 'pronto')

  await saude.reiniciar('zap')
  assert.equal(subidas, 3)
  await ate(saude, 'pronto')

  const log = saude.log('zap')
  assert.match(log, /início/)
  assert.match(log, /subiu com a senha \[oculto\]/)
  assert.ok(!log.includes('valor-que-nao-pode-vazar'))
})

test('programa que morre ao abrir: o estado continua dizendo a causa', async (t) => {
  const url = `http://127.0.0.1:${await portaLivre()}/mcp`
  const registry = cadastro(definicao({ url, comando: process.execPath, args: ['-e', 'process.exit(3)'] }))
  const logs = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-saude-'))
  const saude = createMcpSaude({ registry, logsDir: logs, spawn, intervaloMs: 1e9 })
  t.after(() => saude.encerrar())

  saude.iniciar()
  for (let tentativa = 0; tentativa < 100 && !saude.log('zap').includes('código 3'); tentativa++) {
    await new Promise((ok) => setTimeout(ok, 100))
  }
  await saude.verificar('zap', { completa: false })
  assert.equal(saude.lista()[0].estado, 'falhou')
  assert.match(saude.lista()[0].motivo, /O servidor encerrou \(código 3\)/)
})

test('servidor local que o app não abriu é perguntado no máximo uma vez por minuto', async () => {
  const registry = cadastro(definicao({ url: 'http://127.0.0.1:8000/mcp', execucao: 'por-agente' }))
  let agora = 0
  let perguntas = 0
  const saude = createMcpSaude({
    registry,
    logsDir: os.tmpdir(),
    spawn: () => assert.fail('não era para subir'),
    now: () => agora,
    check: async () => ((perguntas += 1), { ok: true }),
  })
  for (agora of [0, 10_000, 50_000]) await saude.tick()
  assert.equal(perguntas, 1)
  agora = 60_000
  await saude.tick()
  assert.equal(perguntas, 2)
  assert.equal(saude.lista()[0].estado, 'pronto')
})

test('login e dependência: cada camada tem o seu estado, e nenhuma reinicia quem responde', async (t) => {
  let status = 200
  let statusDaPonte = 503
  const mcp = await escutar((pedido, resposta) => {
    resposta.writeHead(status, { 'content-type': 'application/json' })
    resposta.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))
  })
  const ponte = await escutar((pedido, resposta) => {
    resposta.writeHead(statusDaPonte)
    resposta.end()
  })
  t.after(() => {
    mcp.close()
    ponte.close()
  })
  const registry = cadastro(
    definicao({
      url: `http://127.0.0.1:${mcp.address().port}/mcp`,
      comando: 'nunca-deve-rodar',
      saude: { tipo: 'dependencia', url: `http://127.0.0.1:${ponte.address().port}/api/health`, ajuda: 'Abra o QR.' },
    }),
  )
  const saude = createMcpSaude({ registry, logsDir: os.tmpdir(), spawn: () => assert.fail('não era para subir'), intervaloMs: 1e9 })
  t.after(() => saude.encerrar())
  saude.iniciar()

  await saude.verificar('zap')
  assert.equal(saude.lista()[0].estado, 'falhou')
  assert.equal(saude.lista()[0].motivo, 'O servidor responde, mas o que ele precisa não está pronto. Abra o QR.')

  // Dependência que pede senha não vira vermelho à toa: o app só diz que não conferiu.
  statusDaPonte = 401
  await saude.verificar('zap')
  assert.equal(saude.lista()[0].estado, 'pronto')
  assert.match(saude.lista()[0].motivo, /não conferiu a sessão/)

  status = 401
  await saude.verificar('zap')
  assert.equal(saude.lista()[0].estado, 'precisa-login')
})

test('quem não é local só é testado a pedido, e instância única por stdio nunca ganha uma cópia', async () => {
  const registry = cadastro(
    definicao({ id: 'fora', url: 'https://exemplo.invalid/mcp', execucao: 'remoto' }),
    definicao({ id: 'unico', transporte: 'stdio', url: undefined, comando: 'x', args: [] }),
  )
  const sondados = []
  const saude = createMcpSaude({
    registry,
    logsDir: os.tmpdir(),
    spawn: () => assert.fail('não era para subir'),
    check: async ({ server }) => {
      sondados.push(server.id)
      return { ok: true, message: '' }
    },
  })

  await saude.tick()
  assert.deepEqual(sondados, [])
  await saude.verificar('fora')
  await saude.verificar('unico')
  assert.deepEqual(sondados, ['fora'])
  assert.deepEqual(saude.lista().map((item) => item.estado), ['pronto', 'desconhecido'])
  await assert.rejects(() => saude.reiniciar('fora'), /não é mantido no ar/)
  assert.throws(() => saude.log('../segredo'), /não encontrado/)
})
