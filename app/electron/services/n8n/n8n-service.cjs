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
 * Tudo que fala com o mundo é injetado (`runDocker`, `fetchHealth`, `store`), para o teste rodar
 * sem Docker nem rede.
 */

/** Estável em 11/12/2026 (npm `stable`; Docker Hub, digest sha256:ad0b4e46…). Trocar é tarefa própria, com backup. */
const N8N_VERSION = '2.49.9'
const N8N_IMAGE = `docker.io/n8nio/n8n:${N8N_VERSION}`
/** Tamanho comprimido da imagem amd64 no Docker Hub (374.173.409 bytes), para a tela avisar antes de baixar. */
const N8N_IMAGE_MB = 374
const N8N_CONTAINER = 'felixo-n8n'
const N8N_VOLUME = 'felixo-n8n-data'
const N8N_PORT = 5678
const LOCAL_URL = `http://127.0.0.1:${N8N_PORT}`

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
 * @param {(url: string) => Promise<boolean>} deps.fetchHealth - `true` se a URL respondeu 200.
 * @param {{ read: () => { modo?: string, url?: string }, write: (config: object) => void }} deps.store
 * @param {string} [deps.timezone] - Fuso do sistema, para os gatilhos de horário do n8n.
 * @param {(ms: number) => Promise<void>} [deps.esperar]
 * @param {number} [deps.prazoDeSaudeMs] - Quanto esperar o n8n responder depois de criar ou ligar.
 */
function createN8nService({ runDocker, fetchHealth, store, timezone = 'UTC', esperar, prazoDeSaudeMs = 120000 }) {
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
  async function lerConteiner() {
    const r = await docker(['inspect', '--format', '{{.State.Status}}|{{.HostConfig.RestartPolicy.Name}}|{{.Config.Image}}', N8N_CONTAINER])
    if (r.code !== 0) return null
    const [status, restart, imagem] = (r.stdout ?? '').trim().split('|')
    return { status, iniciaComComputador: restart !== 'no' && restart !== '', imagem }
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
    const comum = { ...base, iniciaComComputador: conteiner.iniciaComComputador, imagemInstalada: conteiner.imagem }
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

  async function install(request) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: 'Confirme o download antes de instalar.', imagem }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    if (await lerConteiner()) return { ok: false, message: 'O n8n do AI Core já está instalado. Use Ligar.' }
    if (await saudavel(LOCAL_URL)) {
      return { ok: false, message: `Já existe um n8n respondendo em ${LOCAL_URL}. Para usar esse, conecte a ele por URL.` }
    }

    const pull = await docker(['pull', N8N_IMAGE], PULL_TIMEOUT_MS)
    if (pull.code !== 0) return { ok: false, message: explicarFalha(pull, 'baixar o n8n') }

    const run = await docker([
      'run', '-d',
      '--name', N8N_CONTAINER,
      '--restart', 'unless-stopped',
      '-p', `127.0.0.1:${N8N_PORT}:5678`,
      '-v', `${N8N_VOLUME}:/home/node/.n8n`,
      '-e', 'N8N_DIAGNOSTICS_ENABLED=false',
      '-e', `GENERIC_TIMEZONE=${timezone}`,
      '-e', `TZ=${timezone}`,
      N8N_IMAGE,
    ])
    if (run.code !== 0) return { ok: false, message: explicarFalha(run, 'criar o contêiner do n8n') }

    store.write({ modo: 'local' })
    const pronto = await esperarSaude()
    return { ok: true, message: pronto ? 'n8n instalado e rodando.' : 'n8n instalado; ainda está iniciando.' }
  }

  async function acao(args, verbo) {
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    const r = await docker(args)
    return r.code === 0 ? { ok: true } : { ok: false, message: explicarFalha(r, verbo) }
  }

  async function start() {
    const r = await acao(['start', N8N_CONTAINER], 'ligar o n8n')
    if (!r.ok) return r
    return { ok: true, message: (await esperarSaude()) ? 'n8n ligado.' : 'n8n ligado; ainda está iniciando.' }
  }

  const stop = () => acao(['stop', N8N_CONTAINER], 'desligar o n8n')

  const setAutostart = (ligado) =>
    acao(['update', '--restart', ligado ? 'unless-stopped' : 'no', N8N_CONTAINER], 'mudar o início com o computador')

  async function uninstall() {
    const r = await acao(['rm', '-f', N8N_CONTAINER], 'desinstalar o n8n')
    if (r.ok) store.write({ modo: 'nenhum' })
    return r.ok ? { ok: true, message: `n8n desinstalado. Os workflows e credenciais continuam no volume ${N8N_VOLUME}.` } : r
  }

  async function deleteData(request) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: 'Apagar os dados exige confirmação.' }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    // O volume em uso não sai: tira o contêiner antes (sem erro se ele já não existe).
    await docker(['rm', '-f', N8N_CONTAINER])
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

  return { status, install, start, stop, setAutostart, uninstall, deleteData, connectUrl, disconnect, editorUrl }
}

module.exports = { createN8nService, normalizarUrl, N8N_CONTAINER, N8N_IMAGE, N8N_IMAGE_MB, N8N_PORT, N8N_VERSION, N8N_VOLUME }
