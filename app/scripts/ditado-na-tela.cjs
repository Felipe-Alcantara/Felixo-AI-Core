'use strict'
/** Passos de tela do ditado, comuns aos roteiros validar-ditado-{linux,windows,macos}.cjs. */
const http = require('node:http')

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** `tecla` é o atalho do ditado no teclado do Playwright (Control+Shift+M; no Mac, Meta+Shift+M). */
function controlesDoDitado(page, tecla) {
  const estado = () => page.evaluate(() => document.querySelector('[data-dictation-state]')?.getAttribute('data-dictation-state') ?? 'sem-botao')
  // O aviso é um portal fora do botão: acha pelo "Fechar" que ele carrega.
  const mensagem = () => page.evaluate(() => [...document.querySelectorAll('[role="alert"],[role="status"]')]
    .find((el) => [...el.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Fechar'))?.querySelector('p')?.textContent ?? null)
  const atalho = () => page.keyboard.press(tecla)
  const esperarEstado = async (alvo, ms = 60_000) => {
    const fim = Date.now() + ms
    while (Date.now() < fim) {
      if (alvo.includes(await estado())) return true
      await wait(150)
    }
    return false
  }
  const configurar = (config) => page.evaluate((c) => window.felixo.speech.saveConfig(c), config)
  /** Começa a gravar; na nuvem, confirma antes o balão de custo. */
  const gravar = async () => {
    await atalho()
    await esperarEstado(['recording', 'confirming', 'error'], 15_000)
    const confirmou = (await estado()) === 'confirming'
    if (confirmou) await page.getByRole('button', { name: 'Gravar', exact: true }).click()
    await esperarEstado(['recording', 'error'], 15_000)
    return { confirmou, gravando: (await estado()) === 'recording' }
  }
  const fecharAviso = () => page.evaluate(() => {
    ;[...document.querySelectorAll('[role="alert"] button,[role="status"] button')].find((b) => b.textContent.trim() === 'Fechar')?.click()
  })
  /** Cria um bloco com um shell de verdade e abre a gaveta dele, onde o texto ditado cai. */
  const abrirTerminal = async (command, args) => {
    await page.evaluate(async (data) => {
      const bridge = window.felixo.canvas
      await bridge.clear()
      await bridge.save({ id: 'ditado-shell', type: 'terminal', position: { x: 200, y: 200 }, width: 560, height: 360, data })
    }, { label: 'Shell do ditado', command, args, cwd: '' })
    await page.reload()
    await page.waitForSelector('[data-terminal-expand-trigger="ditado-shell"]', { timeout: 90_000 })
    await page.locator('[data-terminal-expand-trigger="ditado-shell"]').first().click()
    await page.waitForSelector('[data-canvas-terminal-drawer] .xterm-rows', { timeout: 60_000 })
    await wait(3000)
  }
  const textoTerminal = () => page.evaluate(() => document.querySelector('[data-canvas-terminal-drawer] .xterm-rows')?.innerText ?? '')
  const cronometro = () => page.evaluate(() => document.querySelector('[role="timer"]')?.textContent ?? null)
  return { estado, mensagem, atalho, esperarEstado, configurar, gravar, fecharAviso, abrirTerminal, textoTerminal, cronometro }
}

/** Servidor local que recusa a chave como a OpenAI (401) e guarda o cabeçalho que recebeu. */
async function servidorQueRecusa(porta = 8766) {
  let autorizacao = null
  const servidor = http.createServer((req, res) => {
    autorizacao = req.headers.authorization ?? null
    req.resume()
    req.on('end', () => {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: {
        // Com a chave mascarada no texto, como a OpenAI faz.
        message: 'Incorrect API key provided: sk-teste*********0000. You can find your API key at https://platform.openai.com/account/api-keys.',
        type: 'invalid_request_error', param: null, code: 'invalid_api_key',
      } }))
    })
  })
  await new Promise((resolve, reject) => servidor.once('error', reject).listen(porta, '127.0.0.1', resolve))
  return { close: () => servidor.close(), autorizacao: () => autorizacao }
}

module.exports = { controlesDoDitado, servidorQueRecusa, wait }
