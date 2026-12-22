'use strict'

/**
 * @module tela-mcp
 * Intermediário entre o agente e o Windows-MCP (entrada `controle-da-tela` do catálogo). O servidor
 * não tem trava entre processos, e dois agentes disputariam o mesmo mouse: um por vez segura um pipe
 * nomeado, que o Windows solta sozinho se o processo cair. É também a segunda barreira das
 * ferramentas: a lista é conferida aqui, além da variável que o servidor lê.
 * Roda copiado para a pasta da instalação, no Node do app: só pode usar módulos do Node.
 */

const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const readline = require('node:readline')
const { spawn } = require('node:child_process')

const ID = 'controle-da-tela'
/** Ver e mexer na tela. Ficam de fora shell, registro, arquivos, processos, programas e área de transferência. */
const FERRAMENTAS = [
  'Screenshot', 'Snapshot', 'ControlStatus', 'DisplayInventory', 'Wait', 'WaitFor',
  'Click', 'Type', 'Scroll', 'Move', 'Shortcut', 'MultiSelect', 'MultiEdit',
]
// Vale por cima do que a máquina e o cadastro disserem.
const AMBIENTE = {
  ANONYMIZED_TELEMETRY: 'false',
  POSTHOG_API_KEY: '',
  FASTMCP_CHECK_FOR_UPDATES: 'off',
  WINDOWS_MCP_TOOLS: FERRAMENTAS.join(','),
  // Mexer o mouse ou Ctrl+Alt+Shift+Backspace devolve o controle à pessoa, com aviso na tela.
  WINDOWS_MCP_CONTROL: 'true',
  // `strict`: a permissão é pedida já para olhar a tela, não só para clicar e digitar.
  WINDOWS_MCP_CONTROL_POLICY: 'strict',
  WINDOWS_MCP_LANGUAGE: 'pt-BR',
}
// Sem chamada há este tempo, a tela fica livre para outro agente.
const OCIOSO_MS = 2 * 60_000
const ID_DE_SOLTAR = 'felixo-soltar'

const enderecoDaTrava = () => `\\\\.\\pipe\\felixo-controle-da-tela-${os.userInfo().username}`

/** Pega a trava escutando em `endereco`; ocupada, devolve o nome que o dono anuncia. */
function pegarTrava(endereco, nome) {
  return new Promise((resolve) => {
    const dono = net.createServer((socket) => socket.on('error', () => {}).end(nome))
    dono.once('error', () => {
      let outro = ''
      const socket = net.connect(endereco)
      socket.setEncoding('utf8').on('data', (texto) => (outro += texto))
      socket.on('error', () => {}).on('close', () => resolve({ ocupada: outro || 'desconhecido' }))
    })
    dono.listen(endereco, () => resolve({ dono: dono.unref() }))
  })
}

function nomeDoAgente(cliente = '', pasta = '') {
  const conhecido = ['Claude', 'Codex', 'Gemini'].find((nome) => cliente.toLowerCase().includes(nome.toLowerCase()))
  return `${conhecido ?? (cliente || 'sem nome')}${pasta ? ` (pasta ${pasta})` : ''}`
}

/** `save_path` gravaria um PNG em qualquer pasta do computador. */
function semGravar(ferramenta) {
  delete ferramenta.inputSchema?.properties?.save_path
  return ferramenta
}

function criarIntermediario({ paraOAgente, paraOServidor, endereco = enderecoDaTrava(), ociosoMs = OCIOSO_MS, pasta = path.basename(process.cwd()) }) {
  let agente = nomeDoAgente('', pasta)
  let trava = null
  let relogio
  let fila = Promise.resolve()
  const emCurso = new Set()

  const largar = () => {
    clearTimeout(relogio)
    trava?.close()
    trava = null
  }
  // Devolve o mouse e tira o aviso da tela junto com a trava.
  const soltarPorOcio = () => {
    largar()
    paraOServidor({ jsonrpc: '2.0', id: ID_DE_SOLTAR, method: 'tools/call', params: { name: 'ControlStatus', arguments: { release: true } } })
  }
  const contarOcio = () => {
    clearTimeout(relogio)
    if (trava && emCurso.size === 0) relogio = setTimeout(soltarPorOcio, ociosoMs).unref()
  }
  const recusar = (id, texto) => paraOAgente({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: texto }], isError: true } })

  async function tratar(mensagem) {
    const { id, method, params } = mensagem
    if (method === 'initialize') agente = nomeDoAgente(params?.clientInfo?.name, pasta)
    if (method === 'notifications/cancelled' && emCurso.delete(params?.requestId)) contarOcio()
    if (method !== 'tools/call') return paraOServidor(mensagem)

    const nome = params?.name
    if (!FERRAMENTAS.includes(nome)) return recusar(id, `O Felixo não entrega a ferramenta "${nome}" do controle da tela.`)
    if (nome === 'ControlStatus') {
      if (params.arguments?.release) largar()
    } else {
      if (!trava) {
        const { dono, ocupada } = await pegarTrava(endereco, agente)
        if (!dono) return recusar(id, `A tela está com o agente ${ocupada}. Nada foi feito. Espere ele terminar, ou feche o terminal dele, e tente de novo.`)
        trava = dono
      }
      clearTimeout(relogio)
      emCurso.add(id)
    }
    delete params.arguments?.save_path
    paraOServidor(mensagem)
  }

  return {
    // Em fila: pegar a trava é assíncrono e não pode trocar a ordem dos pedidos.
    doAgente: (mensagem) => (fila = fila.then(() => tratar(mensagem))),
    doServidor(mensagem) {
      if (mensagem.id === ID_DE_SOLTAR) return
      if (Array.isArray(mensagem.result?.tools)) {
        mensagem.result.tools = mensagem.result.tools.filter((item) => FERRAMENTAS.includes(item.name)).map(semGravar)
      }
      if (!mensagem.method && emCurso.delete(mensagem.id)) contarOcio()
      paraOAgente(mensagem)
    },
    encerrar: largar,
  }
}

/** Só objeto JSON passa: um lote (lista) escaparia da conferência, e linha de log não é protocolo. */
function ler(linha) {
  try {
    const mensagem = JSON.parse(linha)
    return mensagem && typeof mensagem === 'object' && !Array.isArray(mensagem) ? mensagem : null
  } catch {
    return null
  }
}

/** Copia este arquivo para a pasta da instalação (o app muda de lugar e é empacotado) e devolve o que o agente executa. */
function instalarIntermediario({ comando, args = [] }, pasta, node = process.execPath) {
  // shortcut: a cópia só muda ao reinstalar o MCP; atualizar junto na abertura se o intermediário mudar muito.
  const copia = path.join(pasta, 'tela-mcp.cjs')
  fs.writeFileSync(copia, fs.readFileSync(__filename, 'utf8'))
  return { comando: node, args: [copia, comando, ...args], env: { ELECTRON_RUN_AS_NODE: '1' } }
}

function main([comando, ...args], { endereco } = {}) {
  const servidor = spawn(comando, args, {
    env: { ...process.env, ...AMBIENTE, ELECTRON_RUN_AS_NODE: undefined },
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  })
  const escrever = (saida) => (mensagem) => saida.write(`${JSON.stringify(mensagem)}\n`)
  const meio = criarIntermediario({ paraOAgente: escrever(process.stdout), paraOServidor: escrever(servidor.stdin), endereco })
  const ouvir = (entrada, tratar) =>
    readline.createInterface({ input: entrada }).on('line', (linha) => {
      const mensagem = ler(linha)
      if (mensagem) tratar(mensagem)
    })
  ouvir(process.stdin, meio.doAgente).on('close', () => servidor.stdin.end())
  ouvir(servidor.stdout, meio.doServidor)
  servidor.stdin.on('error', () => {})
  servidor.on('error', (error) => {
    process.stderr.write(`Não foi possível abrir o controle da tela: ${error.message}\n`)
    process.exit(1)
  })
  servidor.on('close', (code) => process.exit(code ?? 1))
}

if (require.main === module) main(process.argv.slice(2), { endereco: process.env.FELIXO_TELA_TRAVA || undefined })

module.exports = { AMBIENTE, FERRAMENTAS, ID, criarIntermediario, instalarIntermediario }
