'use strict'

/**
 * @module openia-mcp
 * A chave de um MCP não passa pelo agente. No ambiente do terminal ela iria, em texto, para o
 * `shell_snapshots` do Codex ao abrir (medido no 0.180.0) e para a conversa de quem rodasse um `env`.
 * Nasceu para o Openia, que gasta dinheiro (task 3fa91f95-497e-814c), e vale para todo MCP com chave:
 *
 * - de programa (stdio): o agente abre esta ponte, que busca a chave no app por um canal local e só a
 *   entrega ao processo do servidor;
 * - de endereço (http): o agente fala com o app em 127.0.0.1, e o app põe a chave no pedido.
 *
 * O agente só leva um bilhete, que morre com o terminal. Do Openia fica aqui também a pasta vigiada do
 * bloco, de onde a imagem vira bloco no canvas (`generated-media-watcher.cjs`).
 *
 * shortcut: tira a chave do caminho do agente, não do alcance dele: outro processo da mesma pessoa
 * ainda lê o ambiente do servidor. Barreira de verdade pede sandbox; até lá, quem segura o gasto é
 * o limite da chave no OpenRouter, que o servidor exige.
 *
 * shortcut: quem entrega é o app. Um agente que segue vivo depois de o app fechar perde os MCPs de
 * endereço com chave até ser reaberto; guardar porta e bilhetes se isso incomodar.
 *
 * Uso da ponte (montado por `entregar`):
 *   node openia-mcp.cjs <canal> [comando do MCP] [args...]
 */

const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const tls = require('node:tls')
// No Windows, `npx` e `uvx` são `.cmd`, que o spawn do Node não abre.
const spawn = require('cross-spawn')

const ORIGEM = 'catalogo:openia'
const BILHETE = 'FELIXO_OPENIA_BILHETE'
const CABECALHO = 'X-Felixo-Bilhete'
const SAIDA = 'OPENIA_MCP_SAIDA'
const TAMANHO_DO_BILHETE = 36

/**
 * @param {object} deps
 * @param {(sessionId: string) => string} deps.pastaDoBloco pasta vigiada do terminal; `''` fora do canvas.
 */
function createOpeniaMcp({ pastaDoBloco, platformName = process.platform, execPath = process.execPath }) {
  /** bilhete → { programa, segredos, umPorVez, emUso }. Vale enquanto o terminal existir. */
  const bilhetes = new Map()
  /** O mesmo para MCP de endereço: bilhete → { url, segredos }. À parte, porque aqui a chave não sai do app. */
  const remotos = new Map()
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
      // A conexão fica aberta enquanto o servidor vive: até lá o do Openia não serve a mais ninguém. Os
      // outros servem: cada sub-agente do Codex abre a própria cópia do servidor.
      entrada.emUso = entrada.umPorVez
      conexao.on('close', () => (entrada.emUso = false))
      conexao.resume()
      conexao.write(`${JSON.stringify({ programa: entrada.programa, segredos: entrada.segredos })}\n`)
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

  let porta = 0
  const repasse = http.createServer((pedido, resposta) => {
    const falhou = (error) => {
      if (resposta.headersSent) return resposta.destroy()
      resposta.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end(`O app não alcançou o servidor deste MCP (${error.code ?? 'erro desconhecido'}).`)
    }
    try {
      repassar(pedido, resposta, falhou)
    } catch (error) {
      // Chave com letra que não cabe num cabeçalho: o Node recusa na hora, e aqui é o processo do app.
      falhou(error)
    }
  })

  function repassar(pedido, resposta, falhou) {
    const { [CABECALHO.toLowerCase()]: bilhete, host: _host, connection: _conexao, ...cabecalhos } = pedido.headers
    const destino = remotos.get(bilhete)
    if (!destino) return resposta.writeHead(403).end()
    const { request } = destino.url.startsWith('https:') ? https : http
    const saida = request(destino.url, { method: pedido.method, headers: { ...cabecalhos, ...destino.segredos }, agent: agenteDe(destino.url) }, (veio) => {
      const { connection: _dele, 'keep-alive': _prazo, ...recebidos } = veio.headers
      resposta.writeHead(veio.statusCode, recebidos)
      // Já: um canal de eventos pode ficar minutos sem mandar nada, e a CLI espera os cabeçalhos.
      resposta.flushHeaders()
      veio.on('error', () => resposta.destroy())
      veio.pipe(resposta)
    })
    saida.on('error', falhou)
    resposta.on('close', () => saida.destroy())
    pedido.pipe(saida)
  }
  repasse.on('error', (error) => console.warn(`[felixo] repasse dos MCPs de endereço: ${error.message}`))
  const pronto = new Promise((resolve) => {
    repasse.listen(0, '127.0.0.1', () => {
      porta = repasse.address().port
      resolve()
    })
  })
  repasse.unref()

  /** Um MCP com chave como vai para a sessão do agente, sem ela; os outros passam como vieram. */
  function entregar(original, sessionId) {
    const pasta = original.origem === ORIGEM ? pastaDoBloco(sessionId) : ''
    const server = pasta ? { ...original, env: { ...original.env, [SAIDA]: pasta } } : original
    if (Object.keys(server.secretValues).length === 0) return server
    const bilhete = randomUUID()
    if (server.transporte === 'http') {
      remotos.set(bilhete, { url: server.url, segredos: server.secretValues })
      return { ...server, url: `http://127.0.0.1:${porta}/${server.id}`, secretValues: { [CABECALHO]: bilhete }, peloApp: true, aoFechar: () => remotos.delete(bilhete) }
    }
    abrirCanal()
    // A ponte gasta o ELECTRON_RUN_AS_NODE dela; o servidor que também roda no executável do app precisa do seu.
    const comoNode = server.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: server.env.ELECTRON_RUN_AS_NODE } : {}
    const programa = [server.comando, ...server.args]
    // O comando vai pelo canal: a linha do Codex passa pelo cmd.exe no Windows, que para em 8191 letras.
    // Com `${VAR}`, que só a CLI sabe trocar, ele segue na configuração.
    const naConfig = programa.some((parte) => parte.includes('${')) ? programa : []
    bilhetes.set(bilhete, { programa, segredos: { ...comoNode, ...server.secretValues }, umPorVez: server.origem === ORIGEM, emUso: false })
    return {
      ...server,
      comando: execPath,
      args: [__filename, canal, ...naConfig],
      env: { ...server.env, ELECTRON_RUN_AS_NODE: '1', [BILHETE]: bilhete },
      secretValues: {},
      aoFechar: () => bilhetes.delete(bilhete),
    }
  }

  function encerrar() {
    servidor?.close()
    servidor = null
    repasse.close()
    repasse.closeAllConnections()
  }

  return { entregar, encerrar, pronto }
}

const agentes = {}
/** Como a CLI faria: pelo proxy do ambiente e aceitando também os certificados instalados no sistema. */
function agenteDe(url) {
  if (url.startsWith('http:')) return (agentes.http ??= new http.Agent({ proxyEnv: process.env }))
  return (agentes.https ??= new https.Agent({ proxyEnv: process.env, ca: [...tls.getCACertificates('default'), ...tls.getCACertificates('system')] }))
}

function ponte([canal, ...naConfig]) {
  const env = { ...process.env }
  // O servidor não precisa saber que esta ponte roda no executável do app.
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
    const { programa, segredos } = JSON.parse(resposta)
    const [comando, ...args] = naConfig.length > 0 ? naConfig : programa
    filho = spawn(comando, args, { stdio: ['pipe', 'pipe', 'inherit'], env: { ...env, ...segredos }, windowsHide: true })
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
