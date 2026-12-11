'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createN8nService, N8N_IMAGE, N8N_CONTAINER, N8N_VOLUME } = require('./n8n-service.cjs')

/**
 * Docker falso: cada chamada fica em `chamadas`; `responder(args)` devolve `{ code, stdout, stderr }`
 * ou lança (ENOENT = sem Docker no PATH).
 */
function dockerFalso(responder = () => ({ code: 0, stdout: '', stderr: '' })) {
  const chamadas = []
  const runDocker = async (args) => {
    chamadas.push(args)
    return responder(args)
  }
  return { chamadas, runDocker }
}

/** Docker pronto, com o contêiner num estado dado (`null` = não existe). */
function dockerPronto({ status = null, restart = 'unless-stopped', image = N8N_IMAGE, extra = () => null } = {}) {
  return dockerFalso((args) => {
    const sob = extra(args)
    if (sob) return sob
    if (args[0] === 'version') return { code: 0, stdout: '29.3.0\n', stderr: '' }
    if (args[0] === 'inspect') {
      return status ? { code: 0, stdout: `${status}|${restart}|${image}\n`, stderr: '' } : { code: 1, stdout: '', stderr: 'Error: No such object: felixo-n8n' }
    }
    return { code: 0, stdout: '', stderr: '' }
  })
}

function lojaFalsa(inicial = {}) {
  let atual = { ...inicial }
  return { read: () => ({ ...atual }), write: (config) => { atual = { ...config } }, atual: () => atual }
}

function servico({ docker = dockerPronto(), saude = async () => false, store = lojaFalsa() } = {}) {
  return createN8nService({ runDocker: docker.runDocker, fetchHealth: saude, store, timezone: 'America/Sao_Paulo', esperar: async () => {}, prazoDeSaudeMs: 10 })
}

const comando = (chamadas, nome) => chamadas.filter((args) => args[0] === nome)

test('sem Docker no PATH: estado "sem-docker" e instalar não chama o docker', async () => {
  const docker = dockerFalso(() => {
    throw Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' })
  })
  const n8n = servico({ docker })
  assert.equal((await n8n.status()).estado, 'sem-docker')
  const r = await n8n.install({ confirmed: true })
  assert.equal(r.ok, false)
  assert.deepEqual(comando(docker.chamadas, 'pull'), [])
})

test('Docker instalado mas parado: estado "docker-parado"', async () => {
  const docker = dockerFalso((args) => (args[0] === 'version' ? { code: 1, stdout: '', stderr: 'failed to connect to the docker API at npipe' } : { code: 0 }))
  assert.equal((await servico({ docker }).status()).estado, 'docker-parado')
})

test('instalar sem confirmação recusa antes de baixar ou criar qualquer coisa', async () => {
  const docker = dockerPronto()
  const r = await servico({ docker }).install({})
  assert.equal(r.ok, false)
  assert.deepEqual([...comando(docker.chamadas, 'pull'), ...comando(docker.chamadas, 'run')], [])
})

test('instalar baixa a versão fixada e cria o contêiner só em 127.0.0.1, com volume, sem telemetria e sem privilégio', async () => {
  const docker = dockerPronto()
  const store = lojaFalsa()
  let saudeChamadas = 0
  const r = await servico({ docker, store, saude: async () => ++saudeChamadas > 1 }).install({ confirmed: true })
  assert.equal(r.ok, true, r.message)
  assert.deepEqual(comando(docker.chamadas, 'pull'), [['pull', N8N_IMAGE]])
  assert.match(N8N_IMAGE, /^docker\.io\/n8nio\/n8n:\d+\.\d+\.\d+$/)
  const [run] = comando(docker.chamadas, 'run')
  const par = (flag) => run.filter((_, i) => run[i - 1] === flag)
  assert.deepEqual(par('-p'), ['127.0.0.1:5678:5678'])
  assert.deepEqual(par('--restart'), ['unless-stopped'])
  assert.deepEqual(par('--name'), [N8N_CONTAINER])
  assert.deepEqual(par('-v'), [`${N8N_VOLUME}:/home/node/.n8n`])
  assert.ok(par('-e').includes('N8N_DIAGNOSTICS_ENABLED=false'))
  assert.ok(par('-e').includes('TZ=America/Sao_Paulo'))
  assert.ok(!run.some((arg) => /privileged/.test(arg)))
  assert.equal(run.at(-1), N8N_IMAGE)
  assert.equal(store.atual().modo, 'local')
})

test('com outro n8n já respondendo na porta 5678, instalar recusa e sugere conectar por URL', async () => {
  const docker = dockerPronto()
  const r = await servico({ docker, saude: async () => true }).install({ confirmed: true })
  assert.equal(r.ok, false)
  assert.match(r.message, /5678/)
  assert.deepEqual(comando(docker.chamadas, 'pull'), [])
})

test('estado local: rodando com saúde, ligando sem saúde, parado, e se inicia com o computador', async () => {
  assert.deepEqual(
    (({ estado, iniciaComComputador }) => ({ estado, iniciaComComputador }))(await servico({ docker: dockerPronto({ status: 'running' }), saude: async () => true }).status()),
    { estado: 'rodando', iniciaComComputador: true },
  )
  assert.equal((await servico({ docker: dockerPronto({ status: 'running' }) }).status()).estado, 'ligando')
  const parado = await servico({ docker: dockerPronto({ status: 'exited', restart: 'no' }) }).status()
  assert.deepEqual([parado.estado, parado.iniciaComComputador], ['parado', false])
  assert.equal((await servico().status()).estado, 'nao-instalado')
})

test('ligar, desligar e "iniciar com o computador" usam o contêiner do app', async () => {
  const docker = dockerPronto({ status: 'exited' })
  const n8n = servico({ docker })
  await n8n.start()
  await n8n.stop()
  await n8n.setAutostart(false)
  await n8n.setAutostart(true)
  assert.deepEqual(
    docker.chamadas.filter((args) => ['start', 'stop', 'update'].includes(args[0])),
    [['start', N8N_CONTAINER], ['stop', N8N_CONTAINER], ['update', '--restart', 'no', N8N_CONTAINER], ['update', '--restart', 'unless-stopped', N8N_CONTAINER]],
  )
})

test('desinstalar tira o contêiner e mantém os dados; apagar os dados exige confirmação', async () => {
  const docker = dockerPronto({ status: 'running' })
  const store = lojaFalsa({ modo: 'local' })
  const n8n = servico({ docker, store })
  assert.equal((await n8n.uninstall()).ok, true)
  assert.deepEqual(comando(docker.chamadas, 'rm'), [['rm', '-f', N8N_CONTAINER]])
  assert.deepEqual(comando(docker.chamadas, 'volume'), [])
  assert.equal(store.atual().modo, 'nenhum')

  assert.equal((await n8n.deleteData({})).ok, false)
  assert.deepEqual(comando(docker.chamadas, 'volume'), [])
  assert.equal((await n8n.deleteData({ confirmed: true })).ok, true)
  assert.deepEqual(comando(docker.chamadas, 'volume'), [['volume', 'rm', N8N_VOLUME]])
})

test('falha do docker vira mensagem em português, sem esconder o motivo', async () => {
  const docker = dockerPronto({ status: 'exited', extra: (args) => (args[0] === 'start' ? { code: 1, stdout: '', stderr: 'Bind for 127.0.0.1:5678 failed: port is already allocated' } : null) })
  const r = await servico({ docker }).start()
  assert.equal(r.ok, false)
  assert.match(r.message, /porta 5678/)
})

test('conectar por URL: recusa http fora desta máquina, testa a saúde e só então guarda', async () => {
  const store = lojaFalsa()
  const fora = servico({ store, saude: async () => true })
  assert.equal((await fora.connectUrl('http://n8n.exemplo.com')).ok, false)
  assert.equal((await fora.connectUrl('https://user:senha@n8n.exemplo.com')).ok, false)

  const semResposta = servico({ store, saude: async () => false })
  assert.equal((await semResposta.connectUrl('https://n8n.exemplo.com')).ok, false)
  assert.equal(store.atual().modo, undefined)

  const vistos = []
  const ok = servico({ store, saude: async (url) => (vistos.push(url), true) })
  const r = await ok.connectUrl(' https://n8n.exemplo.com/ ')
  assert.equal(r.ok, true, r.message)
  assert.deepEqual(vistos, ['https://n8n.exemplo.com/healthz'])
  assert.deepEqual(store.atual(), { modo: 'remoto', url: 'https://n8n.exemplo.com' })
  assert.equal((await ok.status()).estado, 'rodando')
  assert.equal(ok.editorUrl(), 'https://n8n.exemplo.com')
})

test('http em localhost vale para uma instância por URL (servidor próprio nesta máquina)', async () => {
  const r = await servico({ saude: async () => true }).connectUrl('http://localhost:5679')
  assert.equal(r.ok, true, r.message)
})

test('o editor local abre em 127.0.0.1:5678', () => {
  assert.equal(servico({ store: lojaFalsa({ modo: 'local' }) }).editorUrl(), 'http://127.0.0.1:5678')
})
