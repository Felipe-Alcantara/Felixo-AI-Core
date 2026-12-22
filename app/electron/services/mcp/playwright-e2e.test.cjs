'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
/**
 * Contrato com o `@playwright/mcp` de verdade, para rodar a cada troca de versão: instala pelo
 * catálogo (npm embutido, com internet), usa o navegador do computador e fala JSON-RPC direto com o
 * argv do cadastro, que abre janela. Fica de fora da suíte comum: `FELIXO_PLAYWRIGHT_E2E=1`.
 */

const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const { killProcessTree } = require('../../core/process-tree.cjs')
const { createBundledMcpCatalog } = require('./mcp-catalog-app.cjs')
const { detectarNavegador } = require('./mcp-installers.cjs')
const { createMcpRegistry } = require('./mcp-registry.cjs')

const skip = process.env.FELIXO_PLAYWRIGHT_E2E ? false : 'defina FELIXO_PLAYWRIGHT_E2E=1 para instalar e rodar o servidor de verdade'

const PAGINA = '<!doctype html><meta charset="utf-8"><title>Pagina do ensaio</title>'
  + '<p id="estado">Nada enviado</p><button onclick="estado.textContent=\'Pedido enviado\'">Enviar pedido</button>'

function abrir(server, cwd) {
  const child = spawn(server.comando, server.args, { cwd, env: { ...process.env, ...server.env }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: process.platform !== 'win32' })
  const saiu = new Promise((ok) => child.once('exit', ok))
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
  // Fechar a entrada é como o agente encerra o servidor: o navegador sai junto e apaga o perfil temporário.
  const fechar = async () => {
    child.stdin.end()
    const morto = setTimeout(() => void killProcessTree({ pid: child.pid, platformName: process.platform }), 10_000)
    await saiu
    clearTimeout(morto)
  }
  return { usar, pedir, iniciar, fechar }
}

test('Playwright de verdade: instala pelo catálogo, dois agentes juntos, clica, lê, captura e recusa file:', { skip, timeout: 300_000 }, async (t) => {
  const pagina = http.createServer((_pedido, resposta) => resposta.writeHead(200, { 'content-type': 'text/html' }).end(PAGINA))
  await new Promise((ok) => pagina.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${pagina.address().port}/`

  // Acento e espaço no caminho, como na pasta de muita gente.
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo ensaio de navegação '))
  const projeto = fs.mkdtempSync(path.join(os.tmpdir(), 'projeto-'))
  const catalog = createBundledMcpCatalog({
    userData,
    registry: createMcpRegistry({ userData, safeStorage: { isEncryptionAvailable: () => false } }),
    isPackaged: false,
  })
  const agentes = []
  try {
    assert.deepEqual(await catalog.preparar('playwright', { onLog: (linha) => process.stdout.write(linha) }), { ok: true })
    const saude = await catalog.testar('playwright')
    assert.equal(saude.ok, true, saude.message)
    const server = await catalog.concluir('playwright')

    const navegador = server.args[server.args.indexOf('--browser') + 1]
    console.log(`navegador: ${detectarNavegador() ?? 'nenhum no computador, o app baixou o Chromium'} (--browser ${navegador})`)
    assert.equal(navegador, detectarNavegador() ?? 'chromium')
    assert.equal(server.comando, process.execPath)
    assert.ok(server.args[0].startsWith(userData), server.args[0])
    assert.deepEqual(server.ferramentasForaDaSessao, ['browser_run_code_unsafe'])

    // Dois ao mesmo tempo, na mesma pasta: cada um com o seu perfil.
    agentes.push(abrir(server, projeto), abrir(server, projeto))
    await Promise.all(agentes.map(async (agente) => {
      await agente.iniciar()
      const aberta = await agente.usar('browser_navigate', { url })
      assert.equal(aberta.erro, false, aberta.texto)
      assert.match(aberta.texto, /Page Title: Pagina do ensaio/)
      // A navegação devolve só o link para um arquivo (0.0.88); o texto vem na resposta do snapshot.
      const lida = await agente.usar('browser_snapshot')
      assert.match(lida.texto, /Nada enviado/)
      const botao = lida.texto.match(/button "Enviar pedido" \[ref=(\w+)\]/)?.[1]
      assert.ok(botao, lida.texto)
      let clique = await agente.usar('browser_click', { target: botao })
      // Com dois navegadores no xvfb, um clique já estourou os 5 s do servidor: o agente repetiria.
      if (clique.erro && clique.texto.includes('TimeoutError')) clique = await agente.usar('browser_click', { target: botao })
      assert.equal(clique.erro, false, clique.texto)
      assert.match((await agente.usar('browser_snapshot')).texto, /Pedido enviado/)
    }))

    const [agente] = agentes
    const captura = await agente.usar('browser_take_screenshot')
    assert.equal(captura.erro, false, captura.texto)
    const saidas = path.join(userData, 'mcp', 'saidas', 'playwright')
    assert.ok(fs.readdirSync(saidas).some((nome) => nome.endsWith('.png')), `sem captura em ${saidas}`)

    const arquivo = await agente.usar('browser_navigate', { url: 'file:///etc/hosts' })
    assert.equal(arquivo.erro, true, arquivo.texto)

    await Promise.all(agentes.splice(0).map((item) => item.fechar()))
    assert.deepEqual(fs.readdirSync(projeto), [], 'o navegador não escreve na pasta do projeto')
    // Só informa: o Testar e um terminal encerrado à força deixam a pasta de perfil no temporário,
    // e o fechamento normal já deixou um numa de várias rodadas no Windows. É do servidor, não do app.
    t.diagnostic(`perfis temporários que sobraram: ${fs.readdirSync(os.tmpdir()).filter((nome) => /^playwright.*profile/i.test(nome)).length}`)
  } finally {
    await Promise.all(agentes.map((item) => item.fechar()))
    pagina.closeAllConnections()
    pagina.close()
  }
})
