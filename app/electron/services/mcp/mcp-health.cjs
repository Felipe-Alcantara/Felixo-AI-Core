'use strict'

/**
 * @module mcp-health
 * Teste de saúde de um MCP: fala o protocolo (initialize e, quando a entrada
 * pede, uma ferramenta de leitura). "Conectado" não basta: há servidor que
 * conecta com o programa dele fechado e só falha na primeira ferramenta.
 * Onde cada chamada gasta o limite do serviço, a entrada pede só `tools/list`
 * (`saude.tipo: "lista"`).
 */

const http = require('node:http')

const { killProcessTree } = require('../../core/process-tree.cjs')
const { REDACTED } = require('../secret-redaction.cjs')
const { lerBusca, lerQuemSou } = require('./notion-mcp.cjs')
const { appText } = require('../../core/app-locale.cjs')

// Num PC sem memória livre, só subir o Python do MCP do OBS levou 25 s.
const HEALTH_TIMEOUT_MS = 60_000
const PROTOCOL = '2025-06-18'
const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'felixo-ai-core', version: '1' } },
}
const INITIALIZED = { jsonrpc: '2.0', method: 'notifications/initialized' }
const pedeLogin = () => ({ ok: false, precisaLogin: true, message: appText('O servidor pede login. Ele é feito pelo próprio agente, no navegador.', 'The server asks for sign-in. The agent itself does it, in the browser.') })
const toolCall = (name, args = {}) => ({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } })
const TOOL_LIST = { jsonrpc: '2.0', id: 2, method: 'tools/list' }
const limite = () => appText('Muitas buscas seguidas; tente em alguns minutos.', 'Too many searches in a row; try again in a few minutes.')

const TITULO_DE_TESTE = 'Teste do Felixo AI Core'

/** Página local, só em 127.0.0.1 e só durante o teste: prova que o navegador abre e lê sem usar a internet. */
async function comPaginaDeTeste(usar) {
  const servidor = http.createServer((_pedido, resposta) => {
    resposta.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    resposta.end(`<!doctype html><title>${TITULO_DE_TESTE}</title><p>Se o agente lê isto, o navegador funciona.</p>`)
  })
  await new Promise((ok, erro) => servidor.once('error', erro).listen(0, '127.0.0.1', ok))
  try {
    return await usar(`http://127.0.0.1:${servidor.address().port}/`)
  } finally {
    servidor.closeAllConnections()
    servidor.close()
  }
}

const COTA = /quota|rate.?limit|anonymous limit|limit reached/i

/**
 * @param {object} options
 * @param {object} options.server definição no formato do registro, com `secretValues`.
 * @param {{ tipo: string, ferramenta?: string, argumentos?: object, url?: string, args?: string[], captura?: string, cotaMensal?: string }} options.saude
 *   `cotaMensal` é o painel de uso de um serviço com cota por mês: a recusa por cota vira frase com a data de volta.
 * @returns {Promise<{ ok: boolean, message: string, precisaLogin?: boolean, cancelled?: boolean, semResposta?: boolean, imagem?: string }>}
 */
async function checkMcpHealth({ server, saude, spawn, fetchImpl = fetch, signal, timeoutMs = HEALTH_TIMEOUT_MS, platformName = process.platform, env = process.env, killTree = killProcessTree }) {
  const deadline = AbortSignal.timeout(timeoutMs)
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline
  const secrets = Object.values(server.secretValues ?? {}).filter(Boolean)
  // Mensagem do servidor pode repetir o que mandamos: nenhum segredo volta para a tela.
  const limpar = (text) => secrets.reduce((acc, value) => acc.split(value).join(REDACTED), String(text)).slice(0, 400)

  try {
    if (saude.tipo === 'http' || saude.tipo === 'dependencia') {
      const url = saude.url ?? server.url
      const response = await fetchImpl(url, { signal: combined })
      await response.body?.cancel()
      if (response.ok) return { ok: true, message: appText('O endereço respondeu.', 'The address responded.') }
      const pedeSenha = response.status === 401 || response.status === 403
      return { ok: false, ...(pedeSenha ? { precisaLogin: true } : {}), message: appText(`O endereço ${url} respondeu ${response.status}.`, `The address ${url} responded ${response.status}.`) }
    }
    if (saude.tipo === 'pagina') {
      // Os argumentos a mais valem só no teste (sem janela); o agente usa os do cadastro.
      return await comPaginaDeTeste((url) =>
        stdioSession({
          server: { ...server, args: [...server.args, ...(saude.args ?? [])] },
          depois: toolCall(saude.ferramenta, { url }), ferramenta: saude.ferramenta, captura: saude.captura,
          // Quem só abre a página não devolve o título: a prova é a captura.
          esperado: saude.captura ? undefined : TITULO_DE_TESTE,
          spawn, signal: combined, platformName, env, killTree, limpar,
        }),
      )
    }
    if (saude.tipo === 'notion') {
      const perguntar = (ferramenta, argumentos, ler) =>
        stdioSession({ server, depois: toolCall(ferramenta, argumentos), ferramenta, ler, spawn, signal: combined, platformName, env, killTree, limpar })
      const quem = await perguntar('API-get-self', {}, lerQuemSou)
      return quem.ok ? await perguntar('API-post-search', { page_size: 100 }, (texto) => lerBusca(texto, quem.workspace)) : quem
    }
    const call = server.transporte === 'stdio' ? stdioSession : httpSession
    const depois = saude.tipo === 'lista' ? TOOL_LIST : saude.ferramenta ? toolCall(saude.ferramenta, saude.argumentos) : null
    const resultado = await call({ server, depois, ferramenta: saude.ferramenta, cotaMensal: saude.cotaMensal, spawn, fetchImpl, signal: combined, platformName, env, killTree, limpar })
    if (saude.cotaMensal && !resultado.ok && (resultado.cota || COTA.test(resultado.message))) {
      return semCota(server.nome, saude.cotaMensal, resultado.retryAfter)
    }
    if (resultado.ok || resultado.precisaLogin || !saude.ajuda) return resultado
    // A recusa costuma vir em inglês e escrita para o agente: a entrada diz o que a pessoa faz.
    return { ...resultado, message: limpar(`${appText(saude.ajuda, saude.ajudaEn ?? saude.ajuda)} (${resultado.message.split('\n')[0]})`) }
  } catch (error) {
    if (signal?.aborted) return { ok: false, cancelled: true, message: appText('O teste foi cancelado.', 'The test was cancelled.') }
    if (deadline.aborted) return { ok: false, semResposta: true, message: appText('O MCP não respondeu a tempo.', 'The MCP didn\'t respond in time.') }
    return { ok: false, semResposta: true, message: limpar(appText(`Não foi possível falar com o MCP: ${error.cause?.message ?? error.message}`, `Couldn't talk to the MCP: ${error.cause?.message ?? error.message}`)) }
  }
}

function judge(answer, ferramenta, limpar, esperado, ler) {
  if (answer.error) return { ok: false, message: limpar(answer.error.message ?? appText('O MCP recusou o pedido.', 'The MCP refused the request.')) }
  if (answer.result?.isError) {
    const text = answer.result.content?.find((item) => item.type === 'text')?.text
    // O Felixo Notion MCP manda o erro como `{"ok": false, "erro": {"mensagem": ...}}`.
    return { ok: false, message: limpar(parse(text)?.erro?.mensagem ?? text ?? `A ferramenta ${ferramenta} falhou.`) }
  }
  if (ler) {
    const lido = ler(answer.result?.content?.find((item) => item.type === 'text')?.text)
    return { ...lido, message: limpar(lido.message) }
  }
  if (esperado) {
    const leu = answer.result?.content?.some((item) => item.text?.includes(esperado))
    return leu
      ? { ok: true, message: appText('O navegador abriu a página de teste e leu o título.', 'The browser opened the test page and read the title.') }
      : { ok: false, message: appText('O navegador respondeu, mas não leu o título da página de teste.', 'The browser responded, but didn\'t read the test page title.') }
  }
  return { ok: true, message: ferramenta ? `A ferramenta ${ferramenta} respondeu.` : appText('O MCP respondeu.', 'The MCP responded.') }
}

/** A captura da página de teste vira a imagem que a tela mostra. */
function julgarCaptura(answer, ferramenta, limpar) {
  const falhou = judge(answer, ferramenta, limpar)
  if (!falhou.ok) return falhou
  const imagem = answer.result?.content?.find((item) => item.type === 'image' && /^image\/(png|jpeg|webp)$/.test(item.mimeType))
  return imagem
    ? { ok: true, message: appText('O navegador abriu a página de teste e tirou a captura abaixo.', 'The browser opened the test page and took the capture below.'), imagem: `data:${imagem.mimeType};base64,${imagem.data}` }
    : { ok: false, message: appText('O navegador respondeu, mas não devolveu a captura da página de teste.', 'The browser responded, but didn\'t return the test page capture.') }
}

function stdioSession({ server, depois, ferramenta, esperado, captura, ler, spawn, signal, platformName, env, killTree, limpar }) {
  return new Promise((resolve, reject) => {
    const child = spawn(server.comando, server.args, {
      env: { ...env, ...server.env, ...server.secretValues },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: platformName !== 'win32',
    })
    let buffer = ''
    let errors = ''
    let done = false
    const finish = async (settle, value) => {
      if (done) return
      done = true
      signal.removeEventListener('abort', onAbort)
      // A árvore inteira morre antes de resolver: quem chama pode apagar a pasta em seguida.
      await killTree({ pid: child.pid, platformName }).catch(() => {})
      settle(value)
    }
    const onAbort = () => void finish(reject, new Error('interrompido'))
    signal.addEventListener('abort', onAbort, { once: true })
    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`)

    child.stdin.on('error', () => {})
    child.stderr.on('data', (chunk) => (errors = `${errors}${chunk}`.slice(-2000)))
    child.on('error', (error) => void finish(reject, error))
    child.on('close', (code) => {
      const detail = errors.trim().split('\n').slice(-1)[0]
      void finish(resolve, { ok: false, message: limpar(appText(`O MCP encerrou antes de responder (código ${code}). ${detail ?? ''}`, `The MCP exited before responding (code ${code}). ${detail ?? ''}`).trim()) })
    })
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        const answer = parse(line)
        if (answer?.id === 1 && !answer.error && depois) {
          send(INITIALIZED)
          send(depois)
        } else if (answer?.id === 2 && captura && judge(answer, ferramenta, limpar).ok) {
          send({ ...toolCall(captura), id: 3 })
        } else if (answer?.id === 1 || answer?.id === 2) {
          void finish(resolve, judge(answer, ferramenta, limpar, esperado, ler))
        } else if (answer?.id === 3) {
          void finish(resolve, julgarCaptura(answer, captura, limpar))
        }
      }
    })
    send(INITIALIZE)
  })
}

async function httpSession({ server, depois, ferramenta, cotaMensal, fetchImpl, signal, limpar }) {
  const base = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...server.cabecalhos,
    ...server.secretValues,
  }
  let session = null
  const post = async (message) => {
    const response = await fetchImpl(server.url, {
      method: 'POST',
      headers: { ...base, ...(session ? { 'mcp-session-id': session, 'mcp-protocol-version': PROTOCOL } : {}) },
      body: JSON.stringify(message),
      signal,
    })
    session = response.headers.get('mcp-session-id') ?? session
    if (!response.ok) {
      const recusa = await response.text().catch(() => '')
      const cota = response.status === 429 || COTA.test(recusa)
      return { status: response.status, ...(cota && { cota, retryAfter: response.headers.get('retry-after') }) }
    }
    if (message.id === undefined) {
      await response.body?.cancel()
      return { status: response.status }
    }
    return { status: response.status, answer: await readAnswer(response, message.id) }
  }

  try {
    return await conversa()
  } finally {
    // A saúde pergunta a cada poucos segundos: sessão aberta se acumularia no servidor.
    if (session) {
      await fetchImpl(server.url, { method: 'DELETE', headers: { ...base, 'mcp-session-id': session }, signal }).then(
        (response) => response.body?.cancel(),
        () => {},
      )
    }
  }

  async function conversa() {
    const marcaDeCota = ({ cota, retryAfter }) => (cota ? { cota, retryAfter } : {})
    const first = await post(INITIALIZE)
    if (first.status === 401 || first.status === 403) {
      return { ...pedeLogin(), ...marcaDeCota(first) }
    }
    if (!first.answer) {
      return { ok: false, message: first.status === 429 ? limite() : appText(`O servidor respondeu ${first.status} sem uma resposta MCP.`, `The server responded ${first.status} without an MCP response.`), ...marcaDeCota(first) }
    }
    if (first.answer.error || !depois) return judge(first.answer, null, limpar)
    await post(INITIALIZED)
    const second = await post(depois)
    // Há conector que aceita o initialize sem login e só o pede na primeira ferramenta. Em serviço
    // com cota por mês e login opcional (Context7), o 401 não quer dizer isso: mostra o status.
    if (second.status === 401 && !cotaMensal) return { ...pedeLogin(), ...marcaDeCota(second) }
    if (!second.answer) {
      const pedido = ferramenta ? `chamar ${ferramenta}` : appText('listar as ferramentas', 'list the tools')
      return { ok: false, message: second.status === 429 ? limite() : appText(`O servidor respondeu ${second.status} ao ${pedido}.`, `The server responded ${second.status} to ${pedido}.`), ...marcaDeCota(second) }
    }
    return judge(second.answer, ferramenta, limpar)
  }
}

/** `Retry-After` quando o serviço manda; senão a cota mensal recomeça no dia 1º (UTC). */
function semCota(nome, painel, retryAfter, agora = new Date()) {
  const segundos = Number(retryAfter)
  const volta =
    segundos > 0
      ? new Date(agora.getTime() + segundos * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
      : new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 1)).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
  return { ok: false, message: appText(`Cota do ${nome} esgotada. Volta em ${volta}. Ver o uso: ${painel}`, `${nome} quota used up. Back on ${volta}. View usage: ${painel}`) }
}

// Streamable HTTP responde em JSON ou num fluxo SSE que pode ficar aberto.
async function readAnswer(response, id) {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    return parse(await response.text())
  }
  let buffer = ''
  const decoder = new TextDecoder()
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      const answer = line.startsWith('data:') ? parse(line.slice(5)) : null
      if (answer?.id === id) return answer
    }
  }
  return null
}

function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

module.exports = { checkMcpHealth }
