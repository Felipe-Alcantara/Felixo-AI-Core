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
 * - Versão nova não entra sozinha: quem já tem o n8n clica em atualizar, e o volume é copiado antes
 *   de ela escrever nele. Vale também para instalar por cima de dados que sobraram.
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
const { appText } = require('../../core/app-locale.cjs')

/**
 * Estável em 22/12/2026 (Docker Hub `stable`, digest sha256:ede5a597…); a linha 3.x só sai em Docker.
 * Trocar é tarefa própria, testando a imagem nova numa cópia do volume.
 */
const N8N_VERSION = '3.7.4'
/**
 * As duas imagens de uma versão (o runner precisa da mesma do n8n, doc de task runners), com o tamanho
 * comprimido amd64 da versão do app, para a tela avisar antes de baixar; em outra versão é estimativa.
 */
const imagensDe = (versao) => [
  { nome: `docker.io/n8nio/n8n:${versao}`, bytes: 311_593_441 },
  { nome: `docker.io/n8nio/runners:${versao}`, bytes: 194_277_686 },
]
const IMAGENS = imagensDe(N8N_VERSION)
const [N8N_IMAGE, N8N_RUNNERS_IMAGE] = IMAGENS.map(({ nome }) => nome)
const TOTAL_BYTES = IMAGENS.reduce((soma, { bytes }) => soma + bytes, 0)
const N8N_IMAGE_MB = Math.round(TOTAL_BYTES / 1e6)
const N8N_CONTAINER = 'felixo-n8n'
const N8N_RUNNERS_CONTAINER = 'felixo-n8n-runners'
const N8N_NETWORK = 'felixo-n8n-net'
const N8N_VOLUME = 'felixo-n8n-data'
/** Cópias do volume feitas antes de trocar de versão: `felixo-n8n-data-backup-<de>-<data e hora>`. */
const N8N_BACKUP_PREFIXO = `${N8N_VOLUME}-backup-`
const N8N_PORT = 5678
const BROKER_PORT = 5679
const LOCAL_URL = `http://127.0.0.1:${N8N_PORT}`
const PRONTO = '/healthz/readiness'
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

/** `2.49.9` de `docker.io/n8nio/n8n:2.49.9`; `null` numa imagem que o app não pôs ali. */
const versaoDaImagem = (nome) => /^(?:docker\.io\/)?n8nio\/n8n:(\d+\.\d+\.\d+)$/.exec(nome ?? '')?.[1] ?? null
const anteriorA = (versao, outra) => versao.localeCompare(outra, 'en', { numeric: true }) < 0

const PULL_TIMEOUT_MS = 30 * 60 * 1000
const COMMAND_TIMEOUT_MS = 60 * 1000
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Erro do docker traduzido; o texto original vai junto, curto, para a pessoa poder pesquisar. */
function explicarFalha(resultado, acao) {
  const bruto = `${resultado?.stderr ?? ''}${resultado?.stdout ?? ''}`.trim()
  if (/port is already allocated|address already in use/i.test(bruto)) {
    return appText(`Não foi possível ${acao}: a porta ${N8N_PORT} já está em uso por outro programa. Se for outro n8n seu, conecte a ele por URL.`, `Couldn't ${acao}: port ${N8N_PORT} is already used by another program. If it's another n8n of yours, connect to it by URL.`)
  }
  if (/no space left/i.test(bruto)) return appText(`Não foi possível ${acao}: falta espaço em disco para o Docker.`, `Couldn't ${acao}: there isn't enough disk space for Docker.`)
  if (/connect|daemon|pipe/i.test(bruto)) return appText(`Não foi possível ${acao}: o Docker não está respondendo. Abra o Docker Desktop e tente de novo.`, `Couldn't ${acao}: Docker isn't responding. Open Docker Desktop and try again.`)
  const resumo = bruto.split(/\r?\n/).filter(Boolean).at(-1)?.slice(0, 200)
  return appText(`Não foi possível ${acao}.${resumo ? ` O Docker disse: ${resumo}` : ''}`, `Couldn't ${acao}.${resumo ? ` Docker said: ${resumo}` : ''}`)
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
  async function criarConteineres(restart, versao = N8N_VERSION) {
    const [imagemDoN8n, imagemDoRunner] = imagensDe(versao).map(({ nome }) => nome)
    const rede = await docker(['network', 'create', N8N_NETWORK])
    if (rede.code !== 0 && !/already exists/i.test(`${rede.stderr}${rede.stdout}`)) {
      return { ok: false, message: explicarFalha(rede, appText('criar a rede do n8n', 'create the n8n network')) }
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
        imagemDoN8n,
      ])
      if (n8n.code !== 0) return { ok: false, message: explicarFalha(n8n, appText('criar o contêiner do n8n', 'create the n8n container')) }
      const runner = await docker([
        'run', '-d',
        '--name', N8N_RUNNERS_CONTAINER,
        '--restart', restart,
        '--network', N8N_NETWORK,
        '--env-file', envFile,
        '-e', `N8N_RUNNERS_TASK_BROKER_URI=http://${N8N_CONTAINER}:${BROKER_PORT}`,
        '-e', 'N8N_RUNNERS_AUTO_SHUTDOWN_TIMEOUT=15',
        imagemDoRunner,
      ])
      if (runner.code !== 0) return { ok: false, message: explicarFalha(runner, appText('criar o contêiner dos runners', 'create the runners container')) }
      return { ok: true }
    } finally {
      arquivoDeAmbiente.apagar(envFile)
    }
  }

  /** `aoProgredir` recebe `{ baixadoMb, totalMb }` das imagens somadas, ou `null` quando não há como saber. */
  async function baixar(aoProgredir = () => {}, versao = N8N_VERSION) {
    let prontos = 0
    let ultimo = ''
    const avisar = (baixado, total) => {
      const progresso = { baixadoMb: Math.round(baixado / 1e6), totalMb: Math.round(total / 1e6) }
      const chave = `${progresso.baixadoMb}/${progresso.totalMb}`
      if (chave === ultimo) return
      ultimo = chave
      aoProgredir(progresso)
    }
    for (const { nome, bytes } of imagensDe(versao)) {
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

  /** `/healthz` responde assim que o servidor sobe; o `readiness`, só com o banco já migrado. */
  async function esperarSaude(caminho = '/healthz') {
    const fim = Date.now() + prazoDeSaudeMs
    do {
      if (await fetchHealth(`${LOCAL_URL}${caminho}`).catch(() => false)) return true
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
    const versaoInstalada = versaoDaImagem(conteiner.imagem)
    const comum = {
      ...base,
      iniciaComComputador: conteiner.iniciaComComputador,
      imagemInstalada: conteiner.imagem,
      versaoInstalada,
      podeAtualizar: versaoInstalada !== null && anteriorA(versaoInstalada, N8N_VERSION),
      runnersExternos,
    }
    if (conteiner.status === 'running') return { ...comum, estado: (await saudavel(LOCAL_URL)) ? 'rodando' : 'ligando' }
    if (['created', 'exited', 'paused'].includes(conteiner.status)) return { ...comum, estado: 'parado' }
    return { ...comum, estado: 'com-erro', detalhe: conteiner.status }
  }

  async function exigirDockerPronto() {
    const { docker: situacao } = await detectarDocker()
    if (situacao === 'ausente') return appText('O Docker não está instalado. Instale o Docker Desktop (docker.com) e volte aqui.', 'Docker isn\'t installed. Install Docker Desktop (docker.com) and come back here.')
    if (situacao === 'parado') return appText('O Docker não está rodando. Abra o Docker Desktop e tente de novo.', 'Docker isn\'t running. Open Docker Desktop and try again.')
    return null
  }

  async function install(request, aoProgredir) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: appText('Confirme o download antes de instalar.', 'Confirm the download before installing.'), imagem }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    if (await lerConteiner()) return { ok: false, message: appText('O n8n do AI Core já está instalado. Use Ligar.', 'AI Core\'s n8n is already installed. Use Turn on.') }
    if (await saudavel(LOCAL_URL)) {
      return { ok: false, message: appText(`Já existe um n8n respondendo em ${LOCAL_URL}. Para usar esse, conecte a ele por URL.`, `An n8n is already responding at ${LOCAL_URL}. To use that one, connect to it by URL.`) }
    }

    const baixado = await baixar(aoProgredir)
    if (!baixado.ok) return baixado
    // Dados de uma instalação anterior: a versão nova os migra sem volta, então saem copiados antes.
    let aviso = ''
    if ((await docker(['volume', 'inspect', N8N_VOLUME])).code === 0) {
      const copia = await copiarDados('anterior')
      if (!copia.ok) return copia
      aviso = appText(` Os dados que já existiam foram copiados antes para o volume ${copia.volume}.`, ` The data that already existed was first copied to the volume ${copia.volume}.`)
    }
    const criado = await criarConteineres('unless-stopped')
    if (!criado.ok) return { ...criado, message: `${criado.message}${aviso}` }

    store.write({ modo: 'local' })
    const pronto = await esperarSaude(PRONTO)
    return { ok: true, message: `${pronto ? 'n8n instalado e rodando.' : appText('n8n instalado; ainda está iniciando.', 'n8n installed; it\'s still starting.')}${aviso}` }
  }

  /**
   * Copia o volume (banco e chave de criptografia), com o n8n parado, antes de outra versão escrever
   * nele. Cada cópia é um volume novo: nada é sobrescrito.
   */
  async function copiarDados(de) {
    const volume = `${N8N_BACKUP_PREFIXO}${de}-${new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)}`
    const r = await docker(
      ['run', '--rm', '--network', 'none', '--user', 'root', '--entrypoint', 'sh',
        '-v', `${N8N_VOLUME}:/de:ro`, '-v', `${volume}:/para`, N8N_IMAGE, '-c', 'cp -a /de/. /para/'],
      PULL_TIMEOUT_MS,
    )
    if (r.code === 0) return { ok: true, volume }
    await docker(['volume', 'rm', volume])
    return { ok: false, message: explicarFalha(r, appText('fazer a cópia de segurança dos dados do n8n', 'back up the n8n data')) }
  }

  /** Troca os contêineres, mantendo o volume e a escolha de iniciar com o computador. */
  async function recriar(atual, versao) {
    const removido = await docker(['rm', '-f', N8N_CONTAINER, N8N_RUNNERS_CONTAINER])
    if (removido.code !== 0 && !/no such container/i.test(`${removido.stderr}${removido.stdout}`)) {
      return { ok: false, message: explicarFalha(removido, appText('recriar o contêiner do n8n', 'recreate the n8n container')) }
    }
    return criarConteineres(atual.restart === 'no' ? 'no' : 'unless-stopped', versao)
  }

  /**
   * Instalação de antes dos runners: recria o contêiner do n8n em modo externo, com o mesmo volume
   * (workflows e credenciais ficam), e cria o runner. Fica na versão instalada: trocar de versão é
   * só pelo `update`, que copia os dados antes.
   */
  async function enableExternalRunners(request, aoProgredir) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: appText('Confirme antes de recriar o contêiner.', 'Confirm before recreating the container.') }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    const atual = await lerConteiner()
    if (!atual) return { ok: false, message: appText('O n8n do AI Core não está instalado.', 'AI Core\'s n8n isn\'t installed.') }
    const versao = versaoDaImagem(atual.imagem)
    if (!versao) return { ok: false, message: appText(`O app não reconhece a imagem deste contêiner (${atual.imagem}); ele não foi mexido.`, `The app doesn't recognize this container's image (${atual.imagem}); it wasn't touched.`) }
    const baixado = await baixar(aoProgredir, versao)
    if (!baixado.ok) return baixado
    const criado = await recriar(atual, versao)
    if (!criado.ok) return criado
    const pronto = await esperarSaude()
    return { ok: true, message: pronto ? appText('Os nós Code agora rodam à parte.', 'Code nodes now run separately.') : appText('Os nós Code agora rodam à parte; o n8n ainda está iniciando.', 'Code nodes now run separately; n8n is still starting.') }
  }

  /**
   * Leva uma instalação mais antiga para a versão do app: para o n8n, copia o volume e só então recria
   * os contêineres. O banco só migra para frente; voltar é restaurar a cópia (Guia do Usuário).
   */
  async function update(request, aoProgredir) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: appText('Confirme antes de atualizar o n8n.', 'Confirm before updating n8n.') }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    const atual = await lerConteiner()
    const de = versaoDaImagem(atual?.imagem)
    if (!de || !anteriorA(de, N8N_VERSION)) return { ok: false, message: appText('Não há versão mais nova para esta instalação.', 'There\'s no newer version for this installation.') }
    const baixado = await baixar(aoProgredir)
    if (!baixado.ok) return baixado

    const nomes = await conteineres()
    const parado = await docker(['stop', ...[...nomes].reverse()])
    if (parado.code !== 0) return { ok: false, message: explicarFalha(parado, appText('desligar o n8n para copiar os dados', 'turn off n8n to copy the data')) }
    const copia = await copiarDados(de)
    if (!copia.ok) {
      if (atual.status === 'running') await docker(['start', ...nomes])
      return copia
    }
    const guardado = appText(`Os dados da ${de} estão copiados no volume ${copia.volume}.`, `The data from ${de} is copied in the volume ${copia.volume}.`)
    const criado = await recriar(atual, N8N_VERSION)
    if (!criado.ok) return { ok: false, message: `${criado.message} ${guardado}` }
    return (await esperarSaude(PRONTO))
      ? { ok: true, message: appText(`n8n atualizado para a ${N8N_VERSION}. ${guardado}`, `n8n updated to ${N8N_VERSION}. ${guardado}`) }
      : { ok: false, message: appText(`O n8n ${N8N_VERSION} ainda não respondeu. ${guardado} Se ele não subir, o Guia do Usuário explica como voltar.`, `n8n ${N8N_VERSION} hasn't responded yet. ${guardado} If it doesn't come up, the User Guide explains how to go back.`) }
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
    return { ok: true, message: (await esperarSaude()) ? 'n8n ligado.' : appText('n8n ligado; ainda está iniciando.', 'n8n on; it\'s still starting.') }
  }

  // O runner sai primeiro: sem o n8n ele ficaria tentando se reconectar.
  const stop = async () => acao(['stop', ...(await conteineres()).reverse()], 'desligar o n8n')

  const setAutostart = async (ligado) =>
    acao(['update', '--restart', ligado ? 'unless-stopped' : 'no', ...(await conteineres())], appText('mudar o início com o computador', 'change the start with the computer'))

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
    return { ok: true, message: appText(`n8n desinstalado. Os workflows e credenciais continuam no volume ${N8N_VOLUME}.`, `n8n uninstalled. The workflows and credentials remain in the volume ${N8N_VOLUME}.`) }
  }

  async function deleteData(request) {
    if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: appText('Apagar os dados exige confirmação.', 'Deleting the data requires confirmation.') }
    const semDocker = await exigirDockerPronto()
    if (semDocker) return { ok: false, message: semDocker }
    // "Apagar os dados" leva junto as cópias das atualizações: elas guardam as mesmas credenciais.
    const copias = await docker(['volume', 'ls', '--quiet', '--filter', `name=${N8N_BACKUP_PREFIXO}`])
    if (copias.code !== 0) return { ok: false, message: explicarFalha(copias, appText('apagar os dados do n8n', 'delete the n8n data')) }
    const volumes = [N8N_VOLUME, ...String(copias.stdout ?? '').split('\n').map((nome) => nome.trim()).filter((nome) => nome.startsWith(N8N_BACKUP_PREFIXO))]
    // O volume em uso não sai: tira os contêineres antes (sem erro se já não existem).
    await removerConteineres()
    for (const volume of volumes) {
      const r = await docker(['volume', 'rm', volume])
      if (r.code !== 0 && !/no such volume/i.test(`${r.stderr}${r.stdout}`)) return { ok: false, message: explicarFalha(r, appText('apagar os dados do n8n', 'delete the n8n data')) }
    }
    store.write({ modo: 'nenhum' })
    return { ok: true, message: appText('Dados do n8n apagados.', 'n8n data deleted.') }
  }

  async function connectUrl(bruta) {
    const url = normalizarUrl(bruta)
    if (!url) {
      return { ok: false, message: appText('Use um endereço https:// (ou http:// só em localhost), sem usuário e senha no endereço.', 'Use an https:// address (or http:// only on localhost), with no username or password in the address.') }
    }
    if (!(await saudavel(url))) return { ok: false, message: appText(`${url} não respondeu como um n8n (${url}/healthz).`, `${url} didn't respond as an n8n (${url}/healthz).`) }
    store.write({ modo: 'remoto', url })
    return { ok: true, message: appText('Conectado ao n8n.', 'Connected to n8n.') }
  }

  function disconnect() {
    store.write({ modo: 'nenhum' })
    return { ok: true }
  }

  function editorUrl() {
    const config = store.read()
    return config.modo === 'remoto' && config.url ? config.url : LOCAL_URL
  }

  return { status, install, enableExternalRunners, update, start, stop, setAutostart, uninstall, deleteData, connectUrl, disconnect, editorUrl }
}

module.exports = {
  createN8nService,
  normalizarUrl,
  N8N_BACKUP_PREFIXO,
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
