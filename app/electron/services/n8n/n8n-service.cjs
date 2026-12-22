'use strict'

/**
 * @module n8n-service
 * Adição opcional do n8n (decisão de 25/11/2026, task 3fa91f95-497e-8191): o AI Core instala e
 * gerencia a instância OFICIAL do n8n pelo Docker, ou conecta a uma que a pessoa já tem (URL).
 * Nada do n8n vai no instalador do app; quem baixa a imagem é a pessoa, com o clique dela.
 *
 * - Um contêiner (`felixo-n8n`) e um volume (`felixo-n8n-data`, banco e chave de criptografia,
 *   que o próprio n8n gera e guarda no volume: nenhum segredo passa por argumento de processo).
 * - Porta só em 127.0.0.1: nenhuma outra máquina da rede alcança a instância.
 * - `restart: unless-stopped`: volta sozinho quando o Docker inicia (o n8n fica ligado com o app
 *   fechado, decisão do Felipe) e respeita a parada manual.
 * - Versão fixada: o banco do n8n só migra para frente, então nunca `latest`.
 *
 * - Nós Code em runner externo (task 42391f95-497e-8194): o modo interno roda o código no processo
 *   do n8n, com acesso às credenciais ("insecure by design"). O runner é outro contêiner, na mesma
 *   versão, numa rede própria; o broker (5679) não ganha porta no computador. É o que libera os
 *   agentes a criar e editar workflows pelo MCP.
 *
 * Tudo que fala com o mundo é injetado (`runDocker`, `puxarImagem`, `fetchHealth`, `store`), para o
 * teste rodar sem Docker nem rede.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

/** Estável em 11/12/2026 (npm `stable`; Docker Hub, digest sha256:ad0b4e46…). Trocar é tarefa própria, com backup. */
const N8N_VERSION = '2.49.9'
const N8N_IMAGE = `docker.io/n8nio/n8n:${N8N_VERSION}`
/** O runner precisa da mesma versão do n8n (doc de task runners). */
const N8N_RUNNERS_IMAGE = `docker.io/n8nio/runners:${N8N_VERSION}`
/** As imagens do app com o tamanho comprimido amd64 no Docker Hub, para a tela avisar antes de baixar. */
const IMAGENS = [
  { nome: N8N_IMAGE, bytes: 374_173_409 },
  { nome: N8N_RUNNERS_IMAGE, bytes: 192_667_680 },
]
const TOTAL_BYTES = IMAGENS.reduce((soma, { bytes }) => soma + bytes, 0)
const N8N_IMAGE_MB = Math.round(TOTAL_BYTES / 1e6)
const N8N_CONTAINER = 'felixo-n8n'
const N8N_RUNNERS_CONTAINER = 'felixo-n8n-runners'
const N8N_NETWORK = 'felixo-n8n-net'
const N8N_VOLUME = 'felixo-n8n-data'
const N8N_PORT = 5678
const BROKER_PORT = 5679
const LOCAL_URL = `http://127.0.0.1:${N8N_PORT}`
/** Marca no contêiner do n8n: criado em modo externo. Ler o ambiente traria o token junto. */
const ETIQUETA_RUNNERS = 'felixo.runners'

/** Arquivo de ambiente só para o `docker run` ler: o token não entra na linha de comando. */
const arquivoDeAmbientePadrao = {
  criar(vars) {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-n8n-env-'))
    const caminho = path.join(pasta, 'runners.env')
    fs.writeFileSync(caminho, Object.entries(vars).map(([nome, valor]) => `${nome}=${valor}\n`).join(''), { mode: 0o600 })
    return caminho
  },
  apagar(caminho) {
    try {
      fs.unlinkSync(caminho)
      fs.rmdirSync(path.dirname(caminho))
    } catch {
      // Já apagado; o sistema limpa a pasta temporária.
    }
  },
}

const PULL_TIMEOUT_MS = 30 * 60 * 1000
const COMMAND_TIMEOUT_MS = 60 * 1000
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Erro do docker traduzido; o texto original vai junto, curto, para a pessoa poder pesquisar. */
function explicarFalha(resultado, acao) {
  const bruto = `${resultado?.stderr ?? ''}${resultado?.stdout ?? ''}`.trim()
  if (/port is already allocated|address already in use/i.test(bruto)) {
    return `Não foi possível ${acao}: a porta ${N8N_PORT} já está em uso por outro programa. Se for outro n8n seu, conecte a ele por URL.`
  }
  if (/no space left/i.test(bruto)) return `Não foi possível ${acao}: falta espaço em disco para o Docker.`
  if (/connect|daemon|pipe/i.test(bruto)) return `Não foi possível ${acao}: o Docker não está respondendo. Abra o Docker Desktop e tente de novo.`
  const resumo = bruto.split(/\r?\n/).filter(Boolean).at(-1)?.slice(0, 200)
  return `Não foi possível ${acao}.${resumo ? ` O Docker disse: ${resumo}` : ''}`
}

/**
 * Aceita https em qualquer lugar e http só nesta máquina (endereço de rede em http mandaria a
 * sessão do editor sem cifra). Devolve a URL sem barra final, ou `null`.
 */
function normalizarUrl(bruta) {
  if (typeof bruta !== 'string') return null
  let url
  try {
    url = new URL(bruta.trim())
  } catch {
    return null
  }
  if (url.username || url.password || url.search || url.hash) return null
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) return null
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

/**
 * @param {object} deps
 * @param {(args: string[], options: { timeoutMs: number }) => Promise<{ code: number, stdout?: string, stderr?: string }>} deps.runDocker
 *   Roda `docker` com os argumentos, sem shell. Lança com `code: 'ENOENT'` quando não há Docker.
 * @param {ReturnType<typeof import('./n8n-pull.cjs').createN8nPull>} [deps.puxarImagem] - Baixa com
 *   progresso; `false` (o padrão) cai no `docker pull`.
 * @param {(url: string) => Promise<boolean>} deps.fetchHealth - `true` se a URL respondeu 200.
 * @param {{ read: () => { modo?: string, url?: string }, write: (config: object) => void }} deps.store
 * @param {string} [deps.timezone] - Fuso do sistema, para os gatilhos de horário do n8n.
 * @param {(ms: number) => Promise<void>} [deps.esperar]
 * @param {number} [deps.prazoDeSaudeMs] - Quanto esperar o n8n responder depois de criar ou ligar.
 * @param {{ criar: (vars: Record<string, string>) => string, apagar: (caminho: string) => void }} [deps.arquivoDeAmbiente]
 * @param {() => string} [deps.gerarToken] - Segredo compartilhado entre o n8n e o runner.
 */
function createN8nService({
  runDocker,
  puxarImagem = async () => false,
  fetchHealth,
  store,
  timezone = 'UTC',
  esperar,
  prazoDeSaudeMs = 120000,
  arquivoDeAmbiente = arquivoDeAmbientePadrao,
  gerarToken = () => crypto.randomBytes(32).toString('hex'),
}) {
  const dormir = esperar ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))

  async function docker(args, timeoutMs = COMMAND_TIMEOUT_MS) {
    try {
      return await runDocker(args, { timeoutMs })
    } catch (error) {
      if (error?.code === 'ENOENT') return { code: -1, ausente: true, stdout: '', stderr: '' }
      return { code: -1, stdout: '', stderr: String(error?.message ?? error) }
    }
  }

  /** `ausente` (sem o comando), `parado` (o comando existe e o daemon não responde) ou `pronto`. */
  async function detectarDocker() {
    const r = await docker(['version', '--format', '{{.Server.Version}}'])
    if (r.ausente) return { docker: 'ausente' }
    if (r.code !== 0) return { docker: 'parado' }
    return { docker: 'pronto', dockerVersao: (r.stdout ?? '').trim() }
  }

  /** `null` quando o contêiner não existe. */
  async function lerConteiner(nome = N8N_CONTAINER) {
    const formato = `{{.State.Status}}|{{.HostConfig.RestartPolicy.Name}}|{{.Config.Image}}|{{index .Config.Labels "${ETIQUETA_RUNNERS}"}}`
    const r = await docker(['inspect', '--format', formato, nome])
    if (r.code !== 0) return null
    const [status, restart, imagem, runners] = (r.stdout ?? '').trim().split('|')
    return { status, restart, iniciaComComputador: restart !== 'no' && restart !== '', imagem, runnersExternos: runners === 'external' }
  }

  /** Os contêineres do app que existem, na ordem de ligar (o n8n antes do runner, que se conecta a ele). */
  async function conteineres() {
    const runner = await lerConteiner(N8N_RUNNERS_CONTAINER)
    return runner ? [N8N_CONTAINER, N8N_RUNNERS_CONTAINER] : [N8N_CONTAINER]
  }

  /** Cria a rede, o n8n em modo externo e o runner. O token só existe no arquivo temporário e nos contêineres. */
  async function criarConteineres(restart) {
    const rede = await docker(['network', 'create', N8N_NETWORK])
    if (rede.code !== 0 && !/already exists/i.test(`${rede.stderr}${rede.stdout}`)) {
      return { ok: false, message: explicarFalha(rede, 'criar a rede do n8n') }
    }
    const envFile = arquivoDeAmbiente.criar({ N8N_RUNNERS_AUTH_TOKEN: gerarToken() })
    try {
      const n8n = await docker([
        'run', '-d',
        '--name', N8N_CONTAINER,
        '--restart', restart,
        '--network', N8N_NETWORK,
        '--label', `${ETIQUETA_RUNNERS}=external`,
        '-p', `127.0.0.1:${N8N_PORT}:5678`,
        '-v', `${N8N_VOLUME}:/home/node/.n8n`,
        '--env-file', envFile,
        '-e', 'N8N_DIAGNOSTICS_ENABLED=false',
        '-e', 'N8N_RUNNERS_MODE=external',
        // Escuta em todas as interfaces DENTRO da rede do Docker; nenhuma porta do broker é publicada.
        '-e', 'N8N_RUNNERS_BROKER_LISTEN_ADDRESS=0.0.0.0',
        '-e', `GENERIC_TIMEZONE=${timezone}`,
        '-e', `TZ=${timezone}`,
        N8N_IMAGE,
      ])
      if (n8n.code !== 0) return { ok: false, message: explicarFalha(n8n, 'criar o contêiner do n8n') }
      const runner = await docker([
        'run', '-d',
        '--name', N8N_RUNNERS_CONTAINER,
        '--restart', restart,
        '--network', N8N_NETWORK,
        '--env-file', envFile,
        '-e', `N8N_RUNNERS_TASK_BROKER_URI=http://${N8N_CONTAINER}:${BROKER_PORT}`,
        '-e', 'N8N_RUNNERS_AUTO_SHUTDOWN_TIMEOUT=15',
        N8N_RUNNERS_IMAGE,
      ])
      if (runner.code !== 0) return { ok: false, message: explicarFalha(runner, 'criar o contêiner dos runners') }
      return { ok: true }
    } finally {
      arquivoDeAmbiente.apagar(envFile)
    }
  }

  /** `aoProgredir` recebe `{ baixadoMb, totalMb }` das imagens somadas, ou `null` quando não há como saber. */
  async function baixar(aoProgredir = () => {}) {
    let prontos = 0
    let ultimo = ''
    const avisar = (baixado, total) => {
      const progresso = { baixadoMb: Math.round(baixado / 1e6), totalMb: Math.round(total / 1e6) }
      const chave = `${progresso.baixadoMb}/${progresso.totalMb}`
      if (chave === ultimo) return
      ultimo = chave
      aoProgredir(progresso)
    }
    for (const { nome, bytes } of IMAGENS) {
      const depois = TOTAL_BYTES - prontos - bytes
      // O daemon anuncia o tamanho de cada camada só ao começá-la: até lá vale o tamanho conhecido.
      const comProgresso = await puxarImagem(nome, ({ baixado, total }) =>
        avisar(prontos + baixado, prontos + Math.max(bytes, total) + depois),
      ).catch(() => false)
      if (!comProgresso) {
        ultimo = ''
        aoProgredir(null)
        const pull = await docker(['pull', nome], PULL_TIMEOUT_MS)
        if (pull.code !== 0) return { ok: false, message: explicarFalha(pull, 'baixar o n8n') }
      }
      prontos += bytes
      if (comProgresso) avisar(prontos, prontos + depois)
    }
    return { ok: true }
  }

  const saudavel = (base) => fetchHealth(`${base}/healthz`).catch(() => false)

  async function esperarSaude() {
    const fim = Date.now() + prazoDeSaudeMs
    do {
      if (await saudavel(LOCAL_URL)) return true
      await dormir(2000)
    } while (Date.now() < fim)
    return false
  }

  const imagem = { nome: N8N_IMAGE, versao: N8N_VERSION, tamanhoMb: N8N_IMAGE_MB }

  async function status() {
    const config = store.read()
    if (config.modo === 'remoto' && config.url) {
      return { modo: 'remoto', url: config.url, estado: (await saudavel(config.url)) ? 'rodando' : 'sem-resposta', imagem }
    }
    const detectado = await detectarDocker()
    const base = { modo: 'local', url: LOCAL_URL, imagem, ...detectado }
    if (detectado.docker === 'ausente') return { ...base, modo: 'nenhum', estado: 'sem-docker' }
    if (detectado.docker === 'parado') return { ...base, estado: 'docker-parado' }
    const conteiner = await lerConteiner()
    if (!conteiner) return { ...base, modo: 'nenhum', estado: 'nao-instalado' }
    const runnersExternos = conteiner.runnersExternos && (await lerConteiner(N8N_RUNNERS_CONTAINER)) !== null
    const comum = { ...base, iniciaComComputador: conteiner.iniciaComComputador, imagemInstalada: conteiner.imagem, runnersExternos }
    if (conteiner.status === 'running') return { ...comum, estado: (await saudavel(LOCAL_URL)) ? 'rodando' : 'ligando' }
    if (['created', 'exited', 'paused'].includes(conteiner.status)) return { ...comum, estado: 'parado' }
    return { ...comum, estado: 'com-erro', detalhe: conteiner.status }
  }

  async function exigirDockerPronto() {
    const { docker: situacao } = await detectarDocker()
    if (situacao === 'ausente') return 'O Docker não está instalado. Instale o Docker Desktop (docker.com) e volte aqui.'
    if (situacao === 'parado') return 'O Docker não está rodando. Abra o Docker Desktop e tente de novo.'
    return null
  }

  async function install(request, aoProgredir) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: 'Confirme o download antes de instalar.', imagem }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    if (await lerConteiner()) return { ok: false, message: 'O n8n do AI Core já está instalado. Use Ligar.' }
    if (await saudavel(LOCAL_URL)) {
      return { ok: false, message: `Já existe um n8n respondendo em ${LOCAL_URL}. Para usar esse, conecte a ele por URL.` }
    }

    const baixado = await baixar(aoProgredir)
    if (!baixado.ok) return baixado
    const criado = await criarConteineres('unless-stopped')
    if (!criado.ok) return criado

    store.write({ modo: 'local' })
    const pronto = await esperarSaude()
    return { ok: true, message: pronto ? 'n8n instalado e rodando.' : 'n8n instalado; ainda está iniciando.' }
  }

  /**
   * Instalação de antes dos runners: recria o contêiner do n8n em modo externo, com o mesmo volume
   * (workflows e credenciais ficam), e cria o runner. Mantém a escolha de iniciar com o computador.
   */
  async function enableExternalRunners(request, aoProgredir) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: 'Confirme antes de recriar o contêiner.' }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    const atual = await lerConteiner()
    if (!atual) return { ok: false, message: 'O n8n do AI Core não está instalado.' }
    const baixado = await baixar(aoProgredir)
    if (!baixado.ok) return baixado
    const removido = await docker(['rm', '-f', N8N_CONTAINER, N8N_RUNNERS_CONTAINER])
    if (removido.code !== 0 && !/no such container/i.test(`${removido.stderr}${removido.stdout}`)) {
      return { ok: false, message: explicarFalha(removido, 'recriar o contêiner do n8n') }
    }
    const criado = await criarConteineres(atual.restart === 'no' ? 'no' : 'unless-stopped')
    if (!criado.ok) return criado
    const pronto = await esperarSaude()
    return { ok: true, message: pronto ? 'Os nós Code agora rodam à parte.' : 'Os nós Code agora rodam à parte; o n8n ainda está iniciando.' }
  }

  async function acao(args, verbo) {
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    const r = await docker(args)
    return r.code === 0 ? { ok: true } : { ok: false, message: explicarFalha(r, verbo) }
  }

  async function start() {
    const r = await acao(['start', ...(await conteineres())], 'ligar o n8n')
    if (!r.ok) return r
    return { ok: true, message: (await esperarSaude()) ? 'n8n ligado.' : 'n8n ligado; ainda está iniciando.' }
  }

  // O runner sai primeiro: sem o n8n ele ficaria tentando se reconectar.
  const stop = async () => acao(['stop', ...(await conteineres()).reverse()], 'desligar o n8n')

  const setAutostart = async (ligado) =>
    acao(['update', '--restart', ligado ? 'unless-stopped' : 'no', ...(await conteineres())], 'mudar o início com o computador')

  /** Contêineres e rede; `rm -f` de um que não existe só avisa, e a rede pode já ter saído. */
  async function removerConteineres() {
    const r = await docker(['rm', '-f', N8N_CONTAINER, N8N_RUNNERS_CONTAINER])
    if (r.code !== 0 && !/no such container/i.test(`${r.stderr}${r.stdout}`)) return r
    await docker(['network', 'rm', N8N_NETWORK])
    return { code: 0 }
  }

  async function uninstall() {
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    const r = await removerConteineres()
    if (r.code !== 0) return { ok: false, message: explicarFalha(r, 'desinstalar o n8n') }
    store.write({ modo: 'nenhum' })
    return { ok: true, message: `n8n desinstalado. Os workflows e credenciais continuam no volume ${N8N_VOLUME}.` }
  }

  async function deleteData(request) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: 'Apagar os dados exige confirmação.' }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    // O volume em uso não sai: tira os contêineres antes (sem erro se já não existem).
    await removerConteineres()
    const r = await docker(['volume', 'rm', N8N_VOLUME])
    if (r.code !== 0 && !/no such volume/i.test(`${r.stderr}${r.stdout}`)) return { ok: false, message: explicarFalha(r, 'apagar os dados do n8n') }
    store.write({ modo: 'nenhum' })
    return { ok: true, message: 'Dados do n8n apagados.' }
  }

  async function connectUrl(bruta) {
    const url = normalizarUrl(bruta)
    if (!url) {
      return { ok: false, message: 'Use um endereço https:// (ou http:// só em localhost), sem usuário e senha no endereço.' }
    }
    if (!(await saudavel(url))) return { ok: false, message: `${url} não respondeu como um n8n (${url}/healthz).` }
    store.write({ modo: 'remoto', url })
    return { ok: true, message: 'Conectado ao n8n.' }
  }

  function disconnect() {
    store.write({ modo: 'nenhum' })
    return { ok: true }
  }

  function editorUrl() {
    const config = store.read()
    return config.modo === 'remoto' && config.url ? config.url : LOCAL_URL
  }

  return { status, install, enableExternalRunners, start, stop, setAutostart, uninstall, deleteData, connectUrl, disconnect, editorUrl }
}

module.exports = {
  createN8nService,
  normalizarUrl,
  N8N_CONTAINER,
  N8N_IMAGE,
  N8N_IMAGE_MB,
  N8N_NETWORK,
  N8N_PORT,
  N8N_RUNNERS_CONTAINER,
  N8N_RUNNERS_IMAGE,
  N8N_VERSION,
  N8N_VOLUME,
}
