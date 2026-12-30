require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const spawn = require('cross-spawn')

const { checkMcpHealth } = require('./mcp-health.cjs')

// Servidor stdio de verdade; o modo vem no primeiro argumento.
const SERVIDOR = `
const modo = process.argv[2]
if (modo === 'morre') { console.error('No module named fastmcp'); process.exit(3) }
const dizer = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
let resto = ''
process.stdin.on('data', (d) => {
  resto += d
  const linhas = resto.split('\\n'); resto = linhas.pop()
  for (const linha of linhas) {
    const m = JSON.parse(linha)
    if (modo === 'mudo') continue
    if (m.id === 1) { process.stdout.write('aviso fora do protocolo\\n'); dizer({ jsonrpc: '2.0', id: 1, result: {} }) }
    if (m.id === 3) {
      // A captura: só o modo bom devolve imagem.
      dizer({ jsonrpc: '2.0', id: 3, result: { content: [modo === 'captura' ? { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' } : { type: 'text', text: m.params.name }] } })
    } else if (m.id === 2 && modo.startsWith('pagina')) {
      // Faz o papel do navegador: abre o endereço pedido e devolve o título, como o Playwright.
      fetch(m.params.arguments.url).then((r) => r.text()).then((html) => {
        const titulo = modo === 'pagina' && process.argv.includes('--headless') ? html.match(/<title>([^<]*)/)[1] : 'em branco'
        dizer({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: '- Page Title: ' + titulo }] } })
      })
    } else if (m.id === 2) {
      const falha = modo.startsWith('falha')
      const texto = 'Authentication failed for ' + process.env.SENHA
      const erro = modo === 'falha-em-json' ? JSON.stringify({ ok: false, erro: { codigo: 'x', mensagem: texto } }) : texto
      dizer({ jsonrpc: '2.0', id: 2, result: { isError: falha, content: [{ type: 'text', text: falha ? erro : m.method }] } })
    }
  }
})
`

const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-saúde-')), 'servidor.cjs')
fs.writeFileSync(arquivo, SERVIDOR)
const stdio = (modo, extra = {}) =>
  checkMcpHealth({
    server: { transporte: 'stdio', comando: process.execPath, args: [arquivo, modo], env: {}, secretValues: { SENHA: 'segredo-xyz' } },
    saude: { tipo: 'ferramenta', ferramenta: 'get_version' },
    spawn,
    ...extra,
  })

test('stdio: aprova quando a ferramenta de leitura responde', async () => {
  assert.deepEqual(await stdio('ok'), { ok: true, message: 'A ferramenta get_version respondeu.' })
})

test('stdio: a falha da ferramenta aparece sem repetir o segredo', async () => {
  const resultado = await stdio('falha')
  assert.equal(resultado.ok, false)
  assert.equal(resultado.message, 'Authentication failed for [oculto]')
  // O Felixo Notion MCP embrulha o erro num JSON: a tela mostra só a frase.
  assert.equal((await stdio('falha-em-json')).message, 'Authentication failed for [oculto]')
})

test('página: abre uma página local, com os argumentos só do teste, e confere o título lido', async () => {
  const saude = { tipo: 'pagina', ferramenta: 'browser_navigate', args: ['--headless'] }
  assert.deepEqual(await stdio('pagina', { saude }), { ok: true, message: 'O navegador abriu a página de teste e leu o título.' })
  assert.match((await stdio('pagina-em-branco', { saude })).message, /não leu o título/)
})

test('página com captura: chama a segunda ferramenta e devolve a imagem; sem imagem, reprova', async () => {
  const saude = { tipo: 'pagina', ferramenta: 'new_page', captura: 'take_screenshot' }
  assert.deepEqual(await stdio('captura', { saude }), { ok: true, message: 'O navegador abriu a página de teste e tirou a captura abaixo.', imagem: 'data:image/png;base64,iVBORw0KGgo=' })
  assert.match((await stdio('captura-sem-imagem', { saude })).message, /não devolveu a captura/)
})

test('stdio: processo que morre diz a causa; mudo estoura o prazo; cancelar interrompe', async () => {
  assert.match((await stdio('morre')).message, /código 3.*No module named fastmcp/)
  assert.deepEqual(await stdio('mudo', { timeoutMs: 1500 }), { ok: false, semResposta: true, message: 'O MCP não respondeu a tempo.' })
  const controle = new AbortController()
  setTimeout(() => controle.abort(), 500)
  assert.equal((await stdio('mudo', { signal: controle.signal })).cancelled, true)
  const sumido = await checkMcpHealth({ server: { transporte: 'stdio', comando: path.join(os.tmpdir(), 'nao-existe-felixo'), args: [], env: {} }, saude: { tipo: 'ferramenta', ferramenta: 'x' }, spawn })
  assert.equal(sumido.ok, false)
})

async function comServidorHttp(tratar, rodar) {
  const servidor = http.createServer((req, res) => {
    let corpo = ''
    req.on('data', (d) => (corpo += d))
    req.on('end', () => tratar(req, res, corpo ? JSON.parse(corpo) : null))
  })
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok))
  try {
    return await rodar(`http://127.0.0.1:${servidor.address().port}/mcp`)
  } finally {
    servidor.closeAllConnections()
    servidor.close()
  }
}

const remoto = (url, secretValues = {}) =>
  checkMcpHealth({ server: { transporte: 'http', url, cabecalhos: {}, secretValues }, saude: { tipo: 'ferramenta', ferramenta: 'saude' }, timeoutMs: 5000 })

test('http: manda o segredo no cabeçalho, mantém a sessão, lê resposta em SSE aberto e encerra a sessão', async () => {
  const pedidos = []
  const resultado = await comServidorHttp(
    (req, res, mensagem) => {
      pedidos.push([mensagem?.method ?? req.method, req.headers['x-token'], req.headers['mcp-session-id']])
      if (mensagem?.id === undefined) return res.writeHead(202).end()
      res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 'sessao-1' })
      res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: mensagem.id, result: {} })}\n\n`)
    },
    (url) => remoto(url, { 'X-Token': 'segredo' }),
  )
  assert.equal(resultado.ok, true)
  assert.deepEqual(pedidos, [
    ['initialize', 'segredo', undefined],
    ['notifications/initialized', 'segredo', 'sessao-1'],
    ['tools/call', 'segredo', 'sessao-1'],
    // Sem o DELETE, a vigia deixaria uma sessão aberta a cada volta.
    ['DELETE', 'segredo', 'sessao-1'],
  ])
})

test('cota esgotada vira frase com a data de volta, seja por 429, por 401 de cota ou pelo texto da ferramenta', async () => {
  const saude = { tipo: 'ferramenta', ferramenta: 'resolve-library-id', argumentos: { libraryName: 'react' }, cotaMensal: 'https://context7.com/dashboard' }
  const pedidos = []
  const testar = (responder) =>
    comServidorHttp(
      (req, res, mensagem) => {
        if (mensagem.id === undefined) return res.writeHead(202).end()
        if (mensagem.method === 'initialize') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: mensagem.id, result: {} }))
        pedidos.push(mensagem.params.arguments)
        responder(res, mensagem.id)
      },
      (url) => checkMcpHealth({ server: { nome: 'Context7', transporte: 'http', url }, saude }),
    )
  const ferramenta = (texto) => (res, id) =>
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: texto }] } }))
  const agora = new Date()
  const proximoMes = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 1)).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
  const esperado = { ok: false, message: `Cota do Context7 esgotada. Volta em ${proximoMes}. Ver o uso: https://context7.com/dashboard` }

  assert.deepEqual(await testar((res) => res.writeHead(429).end('Too many requests')), esperado)
  assert.deepEqual(await testar((res) => res.writeHead(401).end("You've reached Context7's anonymous limit.")), esperado)
  assert.deepEqual(await testar(ferramenta('Rate limited or quota exceeded. Create a free API key.')), esperado)
  assert.match((await testar((res) => res.writeHead(429, { 'retry-after': '120' }).end())).message, /Volta em \d{2}\/\d{2}\/\d{2,4},? \d{2}:\d{2}/)
  assert.deepEqual(pedidos[0], { libraryName: 'react' })
  // Erro que não é de cota continua como veio.
  assert.equal((await testar(ferramenta('Invalid API key.'))).message, 'Invalid API key.')
  assert.equal((await testar((res) => res.writeHead(401).end())).message, 'O servidor respondeu 401 ao chamar resolve-library-id.')
})

test('http: 401 pede login e outro erro mostra o status', async () => {
  assert.equal((await comServidorHttp((_req, res) => res.writeHead(401).end(), remoto)).precisaLogin, true)
  assert.match((await comServidorHttp((_req, res) => res.writeHead(500).end(), remoto)).message, /500/)
})

test('http: a ferramenta recebe os argumentos da entrada, e a recusa dela vem com a ajuda em português', async () => {
  const chamadas = []
  const resultado = await comServidorHttp(
    (_req, res, mensagem) => {
      if (mensagem?.id === undefined) return res.writeHead(202).end()
      if (mensagem.method === 'tools/call') chamadas.push(mensagem.params.arguments)
      const result = mensagem.method === 'tools/call' ? { isError: true, content: [{ type: 'text', text: 'Keyless access is unavailable.\nFix: ...' }] } : {}
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: mensagem.id, result }))
    },
    (url) =>
      checkMcpHealth({
        server: { transporte: 'http', url, cabecalhos: {}, secretValues: {} },
        saude: { tipo: 'ferramenta', ferramenta: 'ler', argumentos: { url: 'https://example.com' }, ajuda: 'Escolha outra entrada.' },
      }),
  )
  assert.deepEqual(chamadas, [{ url: 'https://example.com' }])
  assert.deepEqual(resultado, { ok: false, message: 'Escolha outra entrada. (Keyless access is unavailable.)' })
})

test('saúde por lista: handshake e tools/list, sem chamar ferramenta', async () => {
  const lista = (url) => checkMcpHealth({ server: { transporte: 'http', url, cabecalhos: {} }, saude: { tipo: 'lista' }, timeoutMs: 5000 })
  const metodos = []
  const responder = (req, res, mensagem) => {
    metodos.push(mensagem.method)
    if (mensagem.id === undefined) return res.writeHead(202).end()
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ jsonrpc: '2.0', id: mensagem.id, result: { tools: [] } }))
  }
  assert.deepEqual(await comServidorHttp(responder, lista), { ok: true, message: 'O MCP respondeu.' })
  assert.deepEqual(metodos, ['initialize', 'notifications/initialized', 'tools/list'])
  assert.deepEqual(await stdio('ok', { saude: { tipo: 'lista' } }), { ok: true, message: 'O MCP respondeu.' })
  // Limite por IP, no handshake ou na lista, sai em português de gente.
  for (const metodo of ['initialize', 'tools/list']) {
    const limitado = (req, res, mensagem) => (mensagem.method === metodo ? res.writeHead(429).end() : responder(req, res, mensagem))
    assert.equal((await comServidorHttp(limitado, lista)).message, 'Muitas buscas seguidas; tente em alguns minutos.')
  }
})

test('http: conector que só pede login na primeira ferramenta (Shopify) também pede login', async () => {
  const resultado = await comServidorHttp((_req, res, mensagem) => {
    if (mensagem.method === 'tools/call') return res.writeHead(401).end()
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ jsonrpc: '2.0', id: mensagem.id, result: {} }))
  }, remoto)
  assert.equal(resultado.precisaLogin, true)
})

test('saúde por endereço usa a url da entrada', async () => {
  const resultado = await comServidorHttp(
    (_req, res) => res.writeHead(503).end(),
    (url) => checkMcpHealth({ server: { transporte: 'stdio' }, saude: { tipo: 'dependencia', url } }),
  )
  assert.match(resultado.message, /respondeu 503/)
})
