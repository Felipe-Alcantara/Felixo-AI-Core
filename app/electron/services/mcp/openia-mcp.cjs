'use strict'

/**
 * @module openia-mcp
 * O que o catálogo genérico não faz para o Openia, que gasta dinheiro (task 3fa91f95-497e-814c):
 *
 * - a chave do OpenRouter não passa pelo agente. Os outros MCPs recebem o segredo pelo ambiente do
 *   terminal, onde um simples `env` do agente o poria na conversa. Aqui o agente abre esta ponte,
 *   que busca a chave no app por um canal local e só a entrega ao processo do servidor;
 * - a imagem vai para a pasta vigiada do bloco, e dali vira bloco no canvas
 *   (`generated-media-watcher.cjs`).
 *
 * A ponte da chave serve também ao Felixo Notion MCP: no ambiente do terminal ela iria, em texto, para
 * o `shell_snapshots` do Codex (medido no 0.180.0) e para a conversa de quem rodasse um `env`.
 *
 * shortcut: tira a chave do caminho do agente, não do alcance dele: outro processo da mesma pessoa
 * ainda lê o ambiente do servidor. Barreira de verdade pede sandbox; até lá, quem segura o gasto é
 * o limite da chave no OpenRouter, que o servidor exige.
 *
 * Uso da ponte (montado por `entregar`):
 *   node openia-mcp.cjs <canal> <comando do MCP> [args...]
 */

const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const ORIGEM = 'catalogo:openia'
const COM_PONTE = new Set([ORIGEM, 'catalogo:felixo-notion'])
const BILHETE = 'FELIXO_OPENIA_BILHETE'
const SAIDA = 'OPENIA_MCP_SAIDA'
const TAMANHO_DO_BILHETE = 36

/**
 * @param {object} deps
 * @param {(sessionId: string) => string} deps.pastaDoBloco pasta vigiada do terminal; `''` fora do canvas.
 */
function createOpeniaMcp({ pastaDoBloco, platformName = process.platform, execPath = process.execPath }) {
  /** bilhete → { segredos, emUso }. Vale enquanto o terminal existir, para um servidor por vez. */
  const bilhetes = new Map()
  const windows = platformName === 'win32'
  const nome = `felixo-${randomUUID().slice(0, 13)}`
  // O sistema recusa socket com caminho longo (104 letras no macOS): temporário fundo cai no /tmp.
  const temporario = Buffer.byteLength(os.tmpdir()) > 70 ? '/tmp' : os.tmpdir()
  const canal = windows ? `\\\\.\\pipe\\${nome}` : path.join(temporario, `${nome}.sock`)
  let servidor = null

  function atender(conexao) {
    let pedido = ''
    conexao.setEncoding('utf8')
    conexao.on('error', () => {})
    conexao.on('data', (parte) => {
      pedido += parte
      if (pedido.length < TAMANHO_DO_BILHETE) return
      conexao.removeAllListeners('data')
      const entrada = bilhetes.get(pedido)
      if (!entrada || entrada.emUso) return conexao.destroy()
      // A conexão fica aberta enquanto o servidor vive: até lá o bilhete não serve a mais ninguém.
      entrada.emUso = true
      conexao.on('close', () => (entrada.emUso = false))
      conexao.resume()
      conexao.write(`${JSON.stringify(entrada.segredos)}\n`)
    })
  }

  function abrirCanal() {
    // Com o app aberto por dias, o sistema pode limpar o temporário e levar o socket.
    if (servidor && (windows || fs.existsSync(canal))) return
    servidor?.close()
    const novo = net.createServer(atender)
    servidor = novo
    novo.on('error', (error) => {
      console.warn(`[felixo] canal das chaves de MCP: ${error.message}`)
      if (servidor === novo) servidor = null
    })
    novo.listen(canal, () => {
      if (!windows) fs.chmodSync(canal, 0o600)
    })
    novo.unref()
  }

  /** Um MCP da ponte como vai para a sessão do agente, sem a chave; os outros passam como vieram. */
  function entregar(server, sessionId) {
    if (!COM_PONTE.has(server.origem)) return server
    abrirCanal()
    const bilhete = randomUUID()
    bilhetes.set(bilhete, { segredos: server.secretValues, emUso: false })
    const pasta = server.origem === ORIGEM ? pastaDoBloco(sessionId) : ''
    return {
      ...server,
      comando: execPath,
      args: [__filename, canal, server.comando, ...server.args],
      env: { ...server.env, ELECTRON_RUN_AS_NODE: '1', [BILHETE]: bilhete, ...(pasta ? { [SAIDA]: pasta } : {}) },
      secretValues: {},
      aoFechar: () => bilhetes.delete(bilhete),
    }
  }

  function encerrar() {
    servidor?.close()
    servidor = null
  }

  return { entregar, encerrar }
}

function ponte([canal, comando, ...args]) {
  const env = { ...process.env }
  // O servidor é Python: não precisa saber que esta ponte roda no executável do app.
  delete env.ELECTRON_RUN_AS_NODE
  delete env[BILHETE]
  const conexao = net.connect(canal, () => conexao.write(process.env[BILHETE] ?? ''))
  let resposta = ''
  let filho = null
  const recusada = () => {
    if (filho) return // O app fechou com o agente aberto: o servidor segue com a chave que já tem.
    process.stderr.write('O app não entregou a chave deste MCP. Abra o agente de novo pelo Felixo AI Core.\n')
    process.exit(1)
  }
  conexao.setEncoding('utf8')
  conexao.on('error', () => {})
  conexao.on('close', recusada)
  conexao.on('data', (parte) => {
    resposta += parte
    if (filho || !resposta.endsWith('\n')) return
    filho = spawn(comando, args, { stdio: ['pipe', 'pipe', 'inherit'], env: { ...env, ...JSON.parse(resposta) }, windowsHide: true })
    filho.stdin.on('error', () => {})
    process.stdin.pipe(filho.stdin)
    filho.stdout.pipe(process.stdout)
    filho.on('error', (error) => {
      process.stderr.write(`Não foi possível abrir o servidor do MCP: ${error.message}\n`)
      process.exit(1)
    })
    filho.on('close', (codigo) => process.exit(codigo ?? 1))
    for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => filho.kill())
  })
}

if (require.main === module) ponte(process.argv.slice(2))

module.exports = { createOpeniaMcp }
