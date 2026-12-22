'use strict'

/**
 * @module youtube-mcp
 * Login do Google para o yutu, feito pelo app com o projeto Google da própria pessoa. O `yutu auth`
 * não serve: o binário do Windows procura "localhost" no DNS e falha antes de abrir o navegador
 * (medido na 0.11.0 e na 0.11.2), e grava o token em arquivo. Aqui o cliente e o token vão direto
 * para o cofre e chegam ao yutu por variável de ambiente, em base64.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')

const YOUTUBE_ID = 'youtube'
const CLIENTE = 'YUTU_CREDENTIAL'
const TOKEN = 'YUTU_CACHE_TOKEN'
// Os três que o yutu pede (`pkg/auth/auth.go`).
const ESCOPOS = ['youtube', 'youtube.force-ssl', 'youtube.channel-memberships.creator'].map((nome) => `https://www.googleapis.com/auth/${nome}`)
// Endereços fixos: os do arquivo importado não valem, senão ele diria para onde mandar o login.
const AUTORIZAR = 'https://accounts.google.com/o/oauth2/auth'
const TROCAR = 'https://oauth2.googleapis.com/token'
const CANAL = 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true'
const PRAZO_MS = 5 * 60_000
const TAMANHO_MAXIMO = 20_000

const MENSAGENS = {
  semLogin: 'Ainda falta entrar com o Google.',
  venceu: 'O login do Google não vale mais (com o projeto em modo de teste ele dura 7 dias). Clique em "Entrar com o Google".',
  semApi: 'Ligue a "YouTube Data API v3" no seu projeto do Google Cloud e teste de novo.',
  cota: 'A cota do YouTube do seu projeto acabou por hoje. Ela volta à meia-noite do horário do Pacífico.',
  semCanal: 'Esta conta Google não tem canal no YouTube. Entre com a conta dona do canal.',
  instalado: 'O programa está instalado e respondeu. Conclua e entre com o Google.',
}

const paraBase64 = (valor) => Buffer.from(JSON.stringify(valor), 'utf8').toString('base64')
const deBase64 = (valor) => JSON.parse(Buffer.from(valor, 'base64').toString('utf8'))

/** Do `client_secret.json` só ficam o id e o segredo do cliente "App para computador". */
function lerCliente(texto) {
  let dados
  try {
    dados = JSON.parse(texto)
  } catch {
    throw new Error('Este arquivo não é o client_secret.json: o conteúdo não é JSON.')
  }
  const app = dados?.installed
  if (typeof app?.client_id !== 'string' || typeof app?.client_secret !== 'string' || !app.client_id || !app.client_secret) {
    throw new Error(
      dados?.web
        ? 'Este cliente é do tipo "Aplicativo da Web". Crie um do tipo "App para computador" e baixe o JSON dele.'
        : 'Este arquivo não é o client_secret.json de um cliente do tipo "App para computador".',
    )
  }
  return { client_id: app.client_id, client_secret: app.client_secret }
}

/** O que o yutu lê em `YUTU_CREDENTIAL`; a biblioteca do Google exige `redirect_uris`. */
const credencial = (cliente) => ({ installed: { ...cliente, auth_uri: AUTORIZAR, token_uri: TROCAR, redirect_uris: ['http://localhost'] } })

/** Abre o navegador e espera o Google voltar para um endereço local com o código (PKCE e `state`). */
async function pedirCodigo({ clientId, abrirNavegador, signal }) {
  const verifier = crypto.randomBytes(32).toString('base64url')
  const state = crypto.randomBytes(16).toString('base64url')
  let entregar
  let recusar
  const resposta = new Promise((ok, falha) => {
    entregar = ok
    recusar = falha
  })
  resposta.catch(() => {})
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    // `depois` roda com a resposta já entregue: só então o servidor pode ser derrubado.
    const falar = (status, texto, depois) => response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end(texto, depois)
    if (url.pathname !== '/') return falar(404, 'Nada aqui.')
    if (url.searchParams.get('state') !== state) return falar(400, 'Este endereço não é do pedido atual. Volte ao app e tente de novo.')
    const code = url.searchParams.get('code')
    if (!code) return falar(200, 'Acesso não autorizado. Pode fechar esta página e voltar ao app.', () => recusar(new Error('O acesso não foi autorizado no Google.')))
    return falar(200, 'Pronto. Pode fechar esta página e voltar ao app.', () => entregar(code))
  })
  const cancelar = () => recusar(new Error(signal.reason?.name === 'TimeoutError' ? 'O login demorou demais. Tente de novo.' : 'O login foi cancelado.'))
  try {
    await new Promise((ok, falha) => server.once('error', falha).listen(0, '127.0.0.1', ok))
    if (signal.aborted) cancelar()
    else signal.addEventListener('abort', cancelar, { once: true })
    const redirectUri = `http://127.0.0.1:${server.address().port}`
    const pedido = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: ESCOPOS.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    })
    if (!signal.aborted) await abrirNavegador(`${AUTORIZAR}?${pedido}`)
    return { code: await resposta, redirectUri, verifier }
  } finally {
    signal.removeEventListener('abort', cancelar)
    server.close()
    server.closeAllConnections()
  }
}

/**
 * @param {object} options
 * @param {{ resolve(ids: string[]): object[], save(server: object, secrets: object): Promise<unknown> }} options.registry
 * @param {typeof fetch} options.fetchImpl
 * @param {(url: string) => Promise<unknown>} options.openExternal
 * @param {() => Promise<string | null>} options.escolherArquivo seletor de arquivos; `null` quando a pessoa fecha
 */
function createYoutubeMcp({ registry, fetchImpl, openExternal, escolherArquivo, fileSystem = fs, prazoMs = PRAZO_MS }) {
  let emCurso = null

  const instalado = () =>
    registry.resolve([YOUTUBE_ID]).find((server) => server.id === YOUTUBE_ID && server.origem === `catalogo:${YOUTUBE_ID}`)

  async function trocarToken(campos, signal) {
    const resposta = await fetchImpl(TROCAR, { method: 'POST', body: new URLSearchParams(campos), signal })
    const dados = await resposta.json().catch(() => ({}))
    if (resposta.ok && typeof dados.access_token === 'string') return dados
    if (dados.error === 'invalid_grant' && campos.grant_type === 'refresh_token') throw new Error(MENSAGENS.venceu)
    throw new Error(`O Google recusou o login (${dados.error_description ?? dados.error ?? resposta.status}).`)
  }

  async function nomeDoCanal(accessToken, signal) {
    const resposta = await fetchImpl(CANAL, { headers: { authorization: `Bearer ${accessToken}` }, signal })
    const dados = await resposta.json().catch(() => ({}))
    if (!resposta.ok) {
      const motivos = JSON.stringify(dados.error ?? {})
      if (/accessNotConfigured|SERVICE_DISABLED/.test(motivos)) throw new Error(MENSAGENS.semApi)
      if (/quotaExceeded/.test(motivos)) throw new Error(MENSAGENS.cota)
      throw new Error(`O YouTube recusou o pedido (${dados.error?.message ?? resposta.status}).`)
    }
    const nome = dados.items?.[0]?.snippet?.title
    if (!nome) throw new Error(MENSAGENS.semCanal)
    return nome
  }

  /** Roda uma conferência e devolve no formato do teste de saúde, sem lançar. */
  async function relatar(acao) {
    try {
      return { ok: true, message: `Conectado ao canal ${await acao()}.` }
    } catch (error) {
      return { ok: false, message: error.message }
    }
  }

  function clienteGuardado(server) {
    try {
      return lerCliente(Buffer.from(server.secretValues[CLIENTE], 'base64').toString('utf8'))
    } catch {
      return null
    }
  }

  /** Entra no Google (pedindo o arquivo na primeira vez, ou quando `outroArquivo`) e guarda no cofre. */
  async function entrar({ outroArquivo = false } = {}) {
    const server = instalado()
    if (!server) return { ok: false, message: 'Instale o YouTube pelo catálogo antes.' }
    emCurso?.abort()
    const controller = new AbortController()
    emCurso = controller
    return relatar(async () => {
      let cliente = outroArquivo ? null : clienteGuardado(server)
      if (!cliente) {
        const arquivo = await escolherArquivo()
        if (!arquivo) throw new Error('Nenhum arquivo escolhido.')
        if (fileSystem.statSync(arquivo).size > TAMANHO_MAXIMO) throw new Error('Este arquivo é grande demais para ser o client_secret.json.')
        cliente = lerCliente(fileSystem.readFileSync(arquivo, 'utf8'))
      }
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(prazoMs)])
      const { code, redirectUri, verifier } = await pedirCodigo({ clientId: cliente.client_id, abrirNavegador: openExternal, signal })
      const dados = await trocarToken({ ...cliente, code, code_verifier: verifier, redirect_uri: redirectUri, grant_type: 'authorization_code' }, signal)
      if (!dados.refresh_token) throw new Error('O Google não devolveu o acesso permanente. Revogue o acesso em myaccount.google.com/permissions e entre de novo.')
      const token = {
        access_token: dados.access_token,
        token_type: 'Bearer',
        refresh_token: dados.refresh_token,
        expiry: new Date(Date.now() + (Number(dados.expires_in) || 3600) * 1000).toISOString(),
      }
      // Guarda antes de ler o canal: se a API ainda estiver desligada, "Testar conexão" resolve depois.
      // Lido de novo: desinstalar durante o login não pode recriar o cadastro.
      const atual = instalado()
      if (!atual) throw new Error('O YouTube foi desinstalado durante o login.')
      await registry.save(atual, { [CLIENTE]: paraBase64(credencial(cliente)), [TOKEN]: paraBase64(token) })
      return nomeDoCanal(dados.access_token, signal)
    })
  }

  /** O login guardado ainda vale? Diz o nome do canal ou o motivo. */
  async function conexao() {
    const server = instalado()
    if (!server?.secretValues[CLIENTE] || !server.secretValues[TOKEN]) return { ok: false, message: MENSAGENS.semLogin }
    return relatar(async () => {
      const signal = AbortSignal.timeout(30_000)
      const { client_id, client_secret } = lerCliente(Buffer.from(server.secretValues[CLIENTE], 'base64').toString('utf8'))
      const { refresh_token } = deBase64(server.secretValues[TOKEN])
      const dados = await trocarToken({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }, signal)
      return nomeDoCanal(dados.access_token, signal)
    })
  }

  function cancelar() {
    emCurso?.abort()
    return { ok: true }
  }

  /** No assistente o teste roda antes do login: a ferramenta recusa, e isso não é defeito. */
  function explicar(id, health) {
    if (id !== YOUTUBE_ID || health.ok || health.semResposta || health.cancelled) return health
    return { ok: true, message: MENSAGENS.instalado }
  }

  return { entrar, conexao, cancelar, explicar }
}

module.exports = { createYoutubeMcp, lerCliente, ESCOPOS, MENSAGENS }
