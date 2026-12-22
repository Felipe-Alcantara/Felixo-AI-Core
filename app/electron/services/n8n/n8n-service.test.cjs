'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createN8nService, N8N_IMAGE, N8N_CONTAINER, N8N_VOLUME, N8N_RUNNERS_IMAGE, N8N_RUNNERS_CONTAINER, N8N_NETWORK } = require('./n8n-service.cjs')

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

/**
 * Docker pronto, com o contêiner num estado dado (`null` = não existe). `runners` é o estado do
 * contêiner dos runners (`null` = não existe) e `etiqueta` o valor de `felixo.runners` no do n8n.
 * `dados` diz se o volume de uma instalação anterior existe.
 */
function dockerPronto({ status = null, restart = 'unless-stopped', image = N8N_IMAGE, runners = null, etiqueta = '', dados = false, extra = () => null } = {}) {
  return dockerFalso((args) => {
    const sob = extra(args)
    if (sob) return sob
    if (args[0] === 'version') return { code: 0, stdout: '29.3.0\n', stderr: '' }
    if (args[0] === 'inspect') {
      const alvo = args.at(-1)
      if (alvo === N8N_RUNNERS_CONTAINER) {
        return runners ? { code: 0, stdout: `${runners}|${restart}|${N8N_RUNNERS_IMAGE}|\n`, stderr: '' } : { code: 1, stdout: '', stderr: `Error: No such object: ${alvo}` }
      }
      return status ? { code: 0, stdout: `${status}|${restart}|${image}|${etiqueta}\n`, stderr: '' } : { code: 1, stdout: '', stderr: 'Error: No such object: felixo-n8n' }
    }
    if (args[0] === 'volume' && args[1] === 'inspect' && !dados) return { code: 1, stdout: '', stderr: 'Error: no such volume' }
    return { code: 0, stdout: '', stderr: '' }
  })
}

/** Arquivos de ambiente em memória: o conteúdo de cada um e quais foram apagados. */
function ambienteFalso() {
  const arquivos = new Map()
  const apagados = []
  let n = 0
  return {
    arquivos,
    apagados,
    criar: (vars) => {
      const caminho = `env-${++n}`
      arquivos.set(caminho, { ...vars })
      return caminho
    },
    apagar: (caminho) => apagados.push(caminho),
  }
}

function lojaFalsa(inicial = {}) {
  let atual = { ...inicial }
  return { read: () => ({ ...atual }), write: (config) => { atual = { ...config } }, atual: () => atual }
}

const TOKEN = 'a'.repeat(64)

function servico({ docker = dockerPronto(), saude = async () => false, store = lojaFalsa(), ambiente = ambienteFalso(), puxarImagem } = {}) {
  return createN8nService({
    runDocker: docker.runDocker,
    puxarImagem,
    fetchHealth: saude,
    store,
    timezone: 'America/Sao_Paulo',
    esperar: async () => {},
    prazoDeSaudeMs: 10,
    arquivoDeAmbiente: ambiente,
    gerarToken: () => TOKEN,
  })
}

const valorDe = (run, flag) => run.filter((_, i) => run[i - 1] === flag)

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
  assert.deepEqual(comando(docker.chamadas, 'pull'), [['pull', N8N_IMAGE], ['pull', N8N_RUNNERS_IMAGE]])
  assert.match(N8N_IMAGE, /^docker\.io\/n8nio\/n8n:\d+\.\d+\.\d+$/)
  const [run] = comando(docker.chamadas, 'run')
  const par = (flag) => valorDe(run, flag)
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

test('o progresso soma as duas imagens em MB, sem repetir, e o `docker pull` não roda', async () => {
  const docker = dockerPronto()
  const vistos = []
  const puxarImagem = async (imagem, aoBaixar) => {
    if (imagem === N8N_IMAGE) {
      aoBaixar({ baixado: 100_000_000, total: 100_000_000 })
      aoBaixar({ baixado: 100_100_000, total: 200_000_000 })
      aoBaixar({ baixado: 250_000_000, total: 300_000_000 })
    }
    return true
  }
  const r = await servico({ docker, puxarImagem }).install({ confirmed: true }, (p) => vistos.push(p))
  assert.equal(r.ok, true, r.message)
  assert.deepEqual(vistos, [100, 250, 312, 506].map((baixadoMb) => ({ baixadoMb, totalMb: 506 })))
  assert.deepEqual(comando(docker.chamadas, 'pull'), [])
})

test('sem progresso (daemon remoto ou falha na API), cai no `docker pull` e a tela fica sem barra', async () => {
  const docker = dockerPronto()
  const vistos = []
  const puxarImagem = async (imagem) => {
    if (imagem === N8N_IMAGE) throw new Error('pipe fechado')
    return false
  }
  const r = await servico({ docker, puxarImagem }).install({ confirmed: true }, (p) => vistos.push(p))
  assert.equal(r.ok, true, r.message)
  assert.deepEqual(comando(docker.chamadas, 'pull'), [['pull', N8N_IMAGE], ['pull', N8N_RUNNERS_IMAGE]])
  assert.deepEqual(vistos, [null, null])
})

test('instalar separa os nós Code: runner externo na mesma versão, rede própria e nenhuma porta do broker no computador', async () => {
  const docker = dockerPronto()
  const ambiente = ambienteFalso()
  const r = await servico({ docker, ambiente, saude: async () => false }).install({ confirmed: true })
  assert.equal(r.ok, true, r.message)
  assert.equal(N8N_RUNNERS_IMAGE.split(':').at(-1), N8N_IMAGE.split(':').at(-1))

  assert.deepEqual(comando(docker.chamadas, 'network')[0], ['network', 'create', N8N_NETWORK])
  const [n8n, runners] = comando(docker.chamadas, 'run')
  assert.deepEqual(valorDe(n8n, '--network'), [N8N_NETWORK])
  assert.ok(valorDe(n8n, '-e').includes('N8N_RUNNERS_MODE=external'))
  assert.ok(valorDe(n8n, '-e').includes('N8N_RUNNERS_BROKER_LISTEN_ADDRESS=0.0.0.0'))
  assert.deepEqual(valorDe(n8n, '--label'), ['felixo.runners=external'])

  assert.deepEqual(valorDe(runners, '--name'), [N8N_RUNNERS_CONTAINER])
  assert.deepEqual(valorDe(runners, '--network'), [N8N_NETWORK])
  assert.deepEqual(valorDe(runners, '--restart'), ['unless-stopped'])
  assert.deepEqual(valorDe(runners, '-p'), [])
  assert.ok(valorDe(runners, '-e').includes(`N8N_RUNNERS_TASK_BROKER_URI=http://${N8N_CONTAINER}:5679`))
  assert.equal(runners.at(-1), N8N_RUNNERS_IMAGE)

  // O token compartilhado vai por arquivo de ambiente, igual nos dois, e o arquivo é apagado.
  const arquivoN8n = valorDe(n8n, '--env-file')[0]
  assert.equal(valorDe(runners, '--env-file')[0], arquivoN8n)
  assert.deepEqual(ambiente.arquivos.get(arquivoN8n), { N8N_RUNNERS_AUTH_TOKEN: TOKEN })
  assert.deepEqual(ambiente.apagados, [arquivoN8n])
  assert.ok(!docker.chamadas.flat().some((arg) => arg.includes(TOKEN)))
})

test('estado diz se os nós Code rodam à parte: instalação nova sim, instalação antiga não', async () => {
  const nova = await servico({ docker: dockerPronto({ status: 'running', etiqueta: 'external', runners: 'running' }), saude: async () => true }).status()
  assert.equal(nova.runnersExternos, true)
  const antiga = await servico({ docker: dockerPronto({ status: 'running' }), saude: async () => true }).status()
  assert.equal(antiga.runnersExternos, false)
  const semRunner = await servico({ docker: dockerPronto({ status: 'running', etiqueta: 'external' }), saude: async () => true }).status()
  assert.equal(semRunner.runnersExternos, false)
})

test('separar os nós Code numa instalação antiga recria o contêiner com o mesmo volume, só com confirmação', async () => {
  const docker = dockerPronto({ status: 'running', restart: 'no' })
  const n8n = servico({ docker, saude: async () => true })
  assert.equal((await n8n.enableExternalRunners({})).ok, false)
  assert.deepEqual(comando(docker.chamadas, 'rm'), [])

  const r = await n8n.enableExternalRunners({ confirmed: true })
  assert.equal(r.ok, true, r.message)
  // Um runner que tenha sobrado sai junto, para o novo nascer com o mesmo token do n8n.
  assert.deepEqual(comando(docker.chamadas, 'rm'), [['rm', '-f', N8N_CONTAINER, N8N_RUNNERS_CONTAINER]])
  assert.deepEqual(comando(docker.chamadas, 'volume'), [])
  const [n8nRun, runnersRun] = comando(docker.chamadas, 'run')
  assert.deepEqual(valorDe(n8nRun, '-v'), [`${N8N_VOLUME}:/home/node/.n8n`])
  // Quem tinha desligado "iniciar com o computador" continua assim.
  assert.deepEqual(valorDe(n8nRun, '--restart'), ['no'])
  assert.deepEqual(valorDe(runnersRun, '--restart'), ['no'])

  const semInstalar = servico()
  assert.equal((await semInstalar.enableExternalRunners({ confirmed: true })).ok, false)
})

const ANTIGA = 'docker.io/n8nio/n8n:2.49.9'
const COPIA_DA_ANTIGA = /^felixo-n8n-data-backup-2\.49\.9-\d{14}$/

test('separar os nós Code não troca a versão de quem está numa antiga', async () => {
  const docker = dockerPronto({ status: 'running', image: ANTIGA })
  const r = await servico({ docker, saude: async () => true }).enableExternalRunners({ confirmed: true })
  assert.equal(r.ok, true, r.message)
  assert.deepEqual(comando(docker.chamadas, 'run').map((run) => run.at(-1)), [ANTIGA, 'docker.io/n8nio/runners:2.49.9'])

  const estranha = dockerPronto({ status: 'running', image: 'minha/imagem:dev' })
  assert.equal((await servico({ docker: estranha }).enableExternalRunners({ confirmed: true })).ok, false)
  assert.deepEqual(comando(estranha.chamadas, 'rm'), [])
})

test('só quem está numa versão anterior à do app recebe a oferta de atualizar', async () => {
  const antiga = await servico({ docker: dockerPronto({ status: 'exited', image: ANTIGA }) }).status()
  assert.deepEqual([antiga.versaoInstalada, antiga.podeAtualizar], ['2.49.9', true])
  for (const image of [N8N_IMAGE, 'docker.io/n8nio/n8n:3.10.0', 'minha/imagem:dev']) {
    const docker = dockerPronto({ status: 'exited', image })
    const n8n = servico({ docker })
    assert.equal((await n8n.status()).podeAtualizar, false, image)
    assert.equal((await n8n.update({ confirmed: true })).ok, false, image)
    assert.deepEqual([...comando(docker.chamadas, 'stop'), ...comando(docker.chamadas, 'rm')], [], image)
  }
})

test('atualizar desliga o n8n, copia o volume e só então recria na versão do app, só com confirmação', async () => {
  const docker = dockerPronto({ status: 'running', image: ANTIGA, runners: 'running' })
  const consultas = []
  const n8n = servico({ docker, saude: async (url) => (consultas.push(url), true) })
  assert.equal((await n8n.update({})).needsConfirmation, true)
  assert.deepEqual(docker.chamadas, [])

  const r = await n8n.update({ confirmed: true })
  assert.equal(r.ok, true, r.message)
  const passos = docker.chamadas.filter((args) => ['pull', 'stop', 'run', 'rm'].includes(args[0]))
  assert.deepEqual(passos.map((args) => args[0]), ['pull', 'pull', 'stop', 'run', 'rm', 'run', 'run'])
  assert.deepEqual(passos[2], ['stop', N8N_RUNNERS_CONTAINER, N8N_CONTAINER])

  const [copia, n8nRun, runnersRun] = comando(docker.chamadas, 'run')
  const [de, para] = valorDe(copia, '-v')
  assert.equal(de, `${N8N_VOLUME}:/de:ro`)
  assert.match(para.replace(':/para', ''), COPIA_DA_ANTIGA)
  assert.equal(n8nRun.at(-1), N8N_IMAGE)
  assert.deepEqual(valorDe(n8nRun, '-v'), [`${N8N_VOLUME}:/home/node/.n8n`])
  assert.equal(runnersRun.at(-1), N8N_RUNNERS_IMAGE)
  // Só vale como atualizado com o banco já migrado.
  assert.deepEqual(consultas, ['http://127.0.0.1:5678/healthz/readiness'])
  // A mensagem anota a versão anterior e onde ficou a cópia.
  assert.ok(r.message.includes('2.49.9') && r.message.includes(para.replace(':/para', '')), r.message)
})

test('cópia que falha não troca nada: religa o que estava ligado e descarta a cópia pela metade', async () => {
  const docker = dockerPronto({
    status: 'running',
    image: ANTIGA,
    extra: (args) => (args[0] === 'run' ? { code: 1, stdout: '', stderr: 'no space left on device' } : null),
  })
  const r = await servico({ docker }).update({ confirmed: true })
  assert.equal(r.ok, false)
  assert.match(r.message, /disco/)
  assert.deepEqual(comando(docker.chamadas, 'rm'), [])
  assert.deepEqual(comando(docker.chamadas, 'start'), [['start', N8N_CONTAINER]])
  assert.match(comando(docker.chamadas, 'volume')[0][2], COPIA_DA_ANTIGA)
})

test('instalar por cima de dados que sobraram copia o volume antes de o n8n mexer nele', async () => {
  const docker = dockerPronto({ dados: true })
  const r = await servico({ docker }).install({ confirmed: true })
  assert.equal(r.ok, true, r.message)
  const [copia, n8nRun] = comando(docker.chamadas, 'run')
  assert.equal(valorDe(copia, '-v')[0], `${N8N_VOLUME}:/de:ro`)
  assert.equal(n8nRun.at(-1), N8N_IMAGE)
  assert.match(r.message, /felixo-n8n-data-backup-anterior-\d{14}/)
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

test('ligar, desligar e "iniciar com o computador" usam os dois contêineres do app', async () => {
  const docker = dockerPronto({ status: 'exited', runners: 'exited', etiqueta: 'external' })
  const n8n = servico({ docker })
  await n8n.start()
  await n8n.stop()
  await n8n.setAutostart(false)
  await n8n.setAutostart(true)
  assert.deepEqual(docker.chamadas.filter((args) => ['start', 'stop', 'update'].includes(args[0])), [
    ['start', N8N_CONTAINER, N8N_RUNNERS_CONTAINER],
    ['stop', N8N_RUNNERS_CONTAINER, N8N_CONTAINER],
    ['update', '--restart', 'no', N8N_CONTAINER, N8N_RUNNERS_CONTAINER],
    ['update', '--restart', 'unless-stopped', N8N_CONTAINER, N8N_RUNNERS_CONTAINER],
  ])
})

test('instalação antiga, sem runner: ligar e desligar mexem só no contêiner do n8n', async () => {
  const docker = dockerPronto({ status: 'exited' })
  const n8n = servico({ docker })
  await n8n.start()
  await n8n.stop()
  assert.deepEqual(docker.chamadas.filter((args) => ['start', 'stop'].includes(args[0])), [['start', N8N_CONTAINER], ['stop', N8N_CONTAINER]])
})

test('desinstalar tira os contêineres e a rede e mantém os dados; apagar os dados exige confirmação', async () => {
  const docker = dockerPronto({ status: 'running' })
  const store = lojaFalsa({ modo: 'local' })
  const n8n = servico({ docker, store })
  assert.equal((await n8n.uninstall()).ok, true)
  assert.deepEqual(comando(docker.chamadas, 'rm'), [['rm', '-f', N8N_CONTAINER, N8N_RUNNERS_CONTAINER]])
  assert.deepEqual(comando(docker.chamadas, 'network'), [['network', 'rm', N8N_NETWORK]])
  assert.deepEqual(comando(docker.chamadas, 'volume'), [])
  assert.equal(store.atual().modo, 'nenhum')

  assert.equal((await n8n.deleteData({})).ok, false)
  assert.deepEqual(comando(docker.chamadas, 'volume'), [])
  assert.equal((await n8n.deleteData({ confirmed: true })).ok, true)
  assert.deepEqual(comando(docker.chamadas, 'volume').filter((args) => args[1] === 'rm'), [['volume', 'rm', N8N_VOLUME]])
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
