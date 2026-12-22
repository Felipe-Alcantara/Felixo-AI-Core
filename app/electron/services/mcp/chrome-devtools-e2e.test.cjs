'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
/**
 * Contrato com o `chrome-devtools-mcp` de verdade, para rodar a cada troca de versão: o argv que o
 * catálogo gera, o Chrome instalado em modo sem janela e JSON-RPC direto, sem internet. Fica de fora
 * da suíte comum: aponte `FELIXO_CHROME_DEVTOOLS_MCP` para o `bin/chrome-devtools-mcp.js` do pacote.
 */

const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const { killProcessTree } = require('../../core/process-tree.cjs')
const { createMcpCatalog, getBundledMcpCatalogDir } = require('./mcp-catalog.cjs')
const { checkMcpHealth } = require('./mcp-health.cjs')
const { createMcpRegistry } = require('./mcp-registry.cjs')

const BIN = process.env.FELIXO_CHROME_DEVTOOLS_MCP
const skip = BIN ? false : 'defina FELIXO_CHROME_DEVTOOLS_MCP para rodar com o servidor e o Chrome de verdade'

async function instalado() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-cdt-'))
  const catalog = createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir(),
    userData,
    registry: createMcpRegistry({ userData, safeStorage: { isEncryptionAvailable: () => false } }),
    // No lugar do `npm install`: o pacote já baixado, com o argv e o env da entrada.
    installers: { npm: async ({ plano }) => ({ comando: process.execPath, args: [BIN, ...plano.args], env: {} }) },
    health: (server, saude) => checkMcpHealth({ server, saude, spawn }),
  })
  assert.deepEqual(await catalog.preparar('chrome-devtools'), { ok: true })
  const saude = await catalog.testar('chrome-devtools')
  return { server: await catalog.concluir('chrome-devtools'), saude }
}

function abrir(server) {
  // Sem roteamento por página, como no teste do catálogo: as ferramentas valem para a aba aberta.
  // `detached` no POSIX é o que deixa o `killProcessTree` alcançar o grupo; sem ele o teste não sai.
  const child = spawn(server.comando, [...server.args, '--headless', '--no-page-id-routing'], { env: { ...process.env, ...server.env }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: process.platform !== 'win32' })
  const esperando = new Map()
  let buffer = ''
  let proximo = 0
  child.stdout.on('data', (chunk) => {
    const linhas = `${buffer}${chunk}`.split('\n')
    buffer = linhas.pop()
    for (const linha of linhas) {
      const resposta = JSON.parse(linha)
      esperando.get(resposta.id)?.(resposta.result)
    }
  })
  const enviar = (mensagem) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...mensagem })}\n`)
  const pedir = (method, params) => new Promise((ok) => {
    esperando.set(++proximo, ok)
    enviar({ id: proximo, method, params })
  })
  const usar = async (name, args = {}) => {
    const resultado = await pedir('tools/call', { name, arguments: args })
    return { erro: Boolean(resultado.isError), texto: resultado.content.map((item) => item.text ?? item.mimeType).join('\n') }
  }
  const iniciar = async () => {
    await pedir('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } })
    enviar({ method: 'notifications/initialized' })
  }
  return { usar, iniciar, fechar: () => killProcessTree({ pid: child.pid, platformName: process.platform }) }
}

test('Chrome DevTools de verdade: saúde com captura, console, cookie apagado, medição e Lighthouse, file: recusado e dois agentes juntos', { skip, timeout: 180_000 }, async () => {
  const pagina = http.createServer((_pedido, resposta) => {
    resposta.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'sessao=SEGREDO-DO-COOKIE; Path=/' })
    // O título visível é o que dá um LCP para a medição.
    resposta.end('<!doctype html><title>e2e</title><h1>Pagina de teste</h1><script>console.log("linha-do-console")</script>')
  })
  await new Promise((ok) => pagina.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${pagina.address().port}/`
  const { server, saude } = await instalado()
  const agentes = [abrir(server), abrir(server)]
  try {
    assert.equal(saude.ok, true, saude.message)
    assert.match(saude.imagem, /^data:image\/png;base64,/)

    // Dois ao mesmo tempo: cada um com o seu perfil temporário.
    await Promise.all(agentes.map(async (agente) => {
      await agente.iniciar()
      assert.equal((await agente.usar('new_page', { url })).erro, false)
    }))
    const [agente] = agentes
    assert.match((await agente.usar('list_console_messages')).texto, /linha-do-console/)

    // A segunda carga já manda o cookie de volta, que é o que não pode aparecer.
    await agente.usar('navigate_page', { type: 'reload' })
    const lista = (await agente.usar('list_network_requests')).texto
    const pedido = await agente.usar('get_network_request', { reqid: Number(lista.match(/reqid=(\d+)/)[1]) })
    assert.match(pedido.texto, /cookie/i)
    assert.equal(pedido.texto.includes('SEGREDO-DO-COOKIE'), false, pedido.texto)

    // As duas ferramentas que o preset "Auditor de site" manda usar.
    const medicao = await agente.usar('performance_start_trace', { reload: true, autoStop: true })
    assert.equal(medicao.erro, false, medicao.texto)
    assert.match(medicao.texto, /LCP[\s\S]*CLS/)
    const farol = await agente.usar('lighthouse_audit')
    assert.equal(farol.erro, false, farol.texto)
    assert.match(farol.texto, /Accessibility[\s\S]*SEO/)

    assert.equal((await agente.usar('new_page', { url: 'file:///C:/Windows/win.ini' })).erro, true)
  } finally {
    await Promise.all(agentes.map((item) => item.fechar().catch(() => {})))
    pagina.closeAllConnections()
    pagina.close()
  }
})
