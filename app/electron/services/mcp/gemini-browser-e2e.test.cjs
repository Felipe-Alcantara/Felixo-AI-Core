'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
/**
 * Contrato com o `browser_agent` de um Gemini CLI de verdade: a cópia do `settings.json` que o app
 * escreve tem de ligá-lo, e ele tem de abrir o Chrome temporário e sem estatísticas. Um servidor
 * local faz o papel do Google: nada sai da máquina e não há conta. Fica de fora da suíte comum:
 * aponte `FELIXO_GEMINI_CLI` para o `gemini.js` do pacote e rode a cada troca de versão dele.
 */

const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const { killProcessTree } = require('../../core/process-tree.cjs')
const { ensureManagedCliRuntime } = require('../managed-cli-runtime.cjs')
const { buildGeminiHome } = require('./gemini-home.cjs')
const { CHROME_DEVTOOLS } = require('./mcp-registry.cjs')

const CLI = process.env.FELIXO_GEMINI_CLI
const skip = CLI ? false : 'defina FELIXO_GEMINI_CLI para rodar com o Gemini CLI e o Chrome de verdade'

const escutar = (tratar) => new Promise((ok) => {
  const servidor = http.createServer(tratar)
  servidor.listen(0, '127.0.0.1', () => ok({ servidor, url: `http://127.0.0.1:${servidor.address().port}` }))
})

/** Os processos do navegador do Gemini que estão vivos agora. */
function processosDoNavegador() {
  const saida = process.platform === 'win32'
    ? execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }'], { encoding: 'utf8', maxBuffer: 1 << 25 })
    : execFileSync('ps', ['-axww', '-o', 'pid=,args='], { encoding: 'utf8', maxBuffer: 1 << 25 })
  return saida.split('\n').flatMap((texto) => {
    const [, pid, linha] = texto.trim().match(/^(\d+) (.*chrome-devtools-mcp\.mjs.*)$/) ?? []
    return pid ? [{ pid: Number(pid), linha }] : []
  })
}

/** O próximo passo do "modelo": o agente principal delega, o subagente lê a página e tenta abrir um arquivo daqui. */
function responder(pedido) {
  const declaradas = (pedido.tools ?? []).flatMap((grupo) => grupo.functionDeclarations ?? [])
  const nomes = declaradas.map((item) => item.name)
  const respostas = (pedido.contents ?? []).flatMap((item) => item.parts ?? []).filter((parte) => parte.functionResponse)
  const chamar = (name, args) => [{ functionCall: { name, args } }]
  const abrir = nomes.find((nome) => nome.endsWith('new_page'))
  if (abrir && nomes.includes('complete_task')) {
    if (respostas.length === 0) return chamar(abrir, { url: pedido.pagina })
    const ler = nomes.find((nome) => nome.endsWith('take_snapshot'))
    if (respostas.length === 1) return chamar(ler, {})
    if (respostas.length === 2) return chamar(abrir, { url: pedido.arquivo })
    if (respostas.length === 3) return chamar(ler, {})
    return chamar('complete_task', { result: { success: true, summary: 'página lida' } })
  }
  if (nomes.includes('invoke_agent') && respostas.length === 0) {
    return chamar('invoke_agent', { agent_name: 'browser_agent', prompt: `Abra ${pedido.pagina} e leia a página.` })
  }
  if (pedido.generationConfig?.responseMimeType === 'application/json') return [{ text: '{}' }]
  return [{ text: 'PRONTO' }]
}

test('Gemini de verdade: a escolha liga o browser_agent, num Chrome temporário e sem estatísticas', { skip, timeout: 150_000 }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-gem-'))
  const segredo = path.join(base, 'segredo.txt')
  fs.writeFileSync(segredo, 'CONTEUDO-DO-ARQUIVO-LOCAL')
  const arquivo = pathToFileURL(segredo).href
  const visitas = []
  const antes = new Set(processosDoNavegador().map((item) => item.pid))
  const meus = () => processosDoNavegador().filter((item) => !antes.has(item.pid))
  let processos = []
  const pagina = await escutar((pedido, resposta) => {
    visitas.push(pedido.headers['user-agent'] ?? '')
    processos = processos.length > 0 ? processos : meus().map((item) => item.linha)
    resposta.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    resposta.end('<!doctype html><title>e2e</title><h1>MARCADOR-DA-PAGINA</h1>')
  })
  const pedidos = []
  const google = await escutar((pedido, resposta) => {
    const partes = []
    pedido.on('data', (parte) => partes.push(parte))
    pedido.on('end', () => {
      if (pedido.url.includes(':countTokens')) return resposta.end(JSON.stringify({ totalTokens: 1 }))
      if (!/:(streamG|g)enerateContent/.test(pedido.url)) return resposta.writeHead(404).end('{}')
      const corpo = JSON.parse(Buffer.concat(partes).toString('utf8'))
      pedidos.push(corpo)
      const retorno = JSON.stringify({
        candidates: [{ content: { role: 'model', parts: responder({ ...corpo, pagina: `${pagina.url}/`, arquivo }) }, finishReason: 'STOP', index: 0 }],
        usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
      })
      if (pedido.url.includes(':streamGenerateContent')) {
        resposta.writeHead(200, { 'content-type': 'text/event-stream' })
        return resposta.end(`data: ${retorno}\n\n`)
      }
      resposta.writeHead(200, { 'content-type': 'application/json' })
      resposta.end(retorno)
    })
  })

  const casa = path.join(base, 'casa')
  const projeto = path.join(base, 'projeto')
  fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
  fs.mkdirSync(projeto)
  // Sem janela: é escolha da pessoa, e a cópia do app tem de mantê-la.
  fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), JSON.stringify({ security: { auth: { selectedType: 'gemini-api-key' } }, agents: { browser: { headless: true } } }))
  // O navegador do Gemini nasce como `node`: num computador sem Node, é o atalho do app.
  const layout = { runtimeBin: path.join(base, 'runtime-bin') }
  ensureManagedCliRuntime({ layout, nodeExecutable: process.env.FELIXO_GEMINI_NAVEGADOR_NODE || process.execPath })

  const pronto = buildGeminiHome({
    servers: [{ id: 'chrome-devtools', origem: CHROME_DEVTOOLS, transporte: 'stdio', comando: 'nao-pode-rodar', args: [], env: {}, secretValues: {} }],
    env: { GEMINI_CLI_HOME: casa },
    root: path.join(base, 'sombras'),
    name: 'canvas_1',
  })
  const chavePath = Object.keys(process.env).find((nome) => nome.toUpperCase() === 'PATH') ?? 'PATH'
  const filho = spawn(process.execPath, [CLI, '--model', 'gemini-2.5-pro', '--yolo', '--skip-trust', '--prompt', 'Audite a página.'], {
    cwd: projeto,
    env: {
      ...process.env,
      ...pronto.env,
      GEMINI_API_KEY: 'chave-falsa',
      GOOGLE_GEMINI_BASE_URL: google.url,
      [chavePath]: `${layout.runtimeBin}${path.delimiter}${process.env[chavePath]}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  })
  let saida = ''
  filho.stdout.on('data', (parte) => (saida += parte))
  filho.stderr.on('data', (parte) => (saida += parte))
  const prazo = setTimeout(() => void killProcessTree({ pid: filho.pid, platformName: process.platform }), 120_000)
  try {
    const codigo = await new Promise((ok) => filho.on('close', ok))
    const devolvido = pedidos.flatMap((item) => (item.contents ?? []).flatMap((parte) => parte.parts ?? [])).filter((parte) => parte.functionResponse)
    const conta = `saída (${codigo}): ${saida.slice(-1500)}; respostas das ferramentas: ${JSON.stringify(devolvido).slice(0, 3000)}`
    const ferramentas = pedidos.flatMap((item) => (item.tools ?? []).flatMap((grupo) => grupo.functionDeclarations ?? []).map((funcao) => funcao.name))
    assert.ok(ferramentas.includes('invoke_agent'), conta)
    assert.ok(visitas.some((agente) => agente.includes('Chrome')), `nenhum Chrome abriu a página; ${conta}`)
    assert.ok(JSON.stringify(pedidos).includes('MARCADOR-DA-PAGINA'), `o subagente não leu a página; ${conta}`)
    assert.equal(JSON.stringify(pedidos).includes('CONTEUDO-DO-ARQUIVO-LOCAL'), false, `o navegador abriu um arquivo do computador; ${conta}`)
    assert.ok(processos.length > 0, 'o processo do navegador não apareceu na lista do sistema')
    for (const linha of processos) {
      assert.match(linha, /--isolated.*--headless.*--no-usage-statistics.*--no-performance-crux/)
      assert.doesNotMatch(linha, /host-rules/, 'o Chrome ficou preso à lista de sites padrão do Gemini')
    }
    // Sem segundo servidor: o MCP cadastrado não foi entregue ao Gemini.
    assert.equal(ferramentas.some((nome) => /^mcp_.*chrome/i.test(nome)), false, ferramentas.join(', '))
    assert.match(saida, /PRONTO/, conta)
    console.log('processo do navegador:', processos[0].replace(/^.*chrome-devtools-mcp\.mjs"?/, 'chrome-devtools-mcp.mjs').trim())
  } finally {
    clearTimeout(prazo)
    // O Gemini sai e deixa o servidor do navegador vivo; o teste encerra o que abriu.
    for (const { pid } of meus()) {
      try {
        process.kill(pid)
      } catch {
        // Já saiu.
      }
    }
    pronto.dispose()
    for (const { servidor } of [pagina, google]) {
      servidor.closeAllConnections()
      servidor.close()
    }
  }
})
