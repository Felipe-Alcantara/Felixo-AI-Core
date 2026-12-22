require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const readline = require('node:readline')
const { spawn } = require('node:child_process')

const { AMBIENTE, FERRAMENTAS, criarIntermediario, instalarIntermediario } = require('./tela-mcp.cjs')

let numero = 0
// Fora do temporário do teste: o caminho de um socket Unix tem limite curto.
const trava = () => {
  const nome = `felixo-tela-teste-${process.pid}-${++numero}`
  return process.platform === 'win32' ? `\\\\.\\pipe\\${nome}` : `/tmp/${nome}.sock`
}

function montar(t, endereco, opcoes = {}) {
  const agente = []
  const servidor = []
  const meio = criarIntermediario({
    paraOAgente: (mensagem) => agente.push(mensagem),
    paraOServidor: (mensagem) => servidor.push(mensagem),
    endereco,
    pasta: 'projeto',
    ...opcoes,
  })
  t.after(meio.encerrar)
  let id = 0
  const chamar = (name, args = {}) => meio.doAgente({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } })
  const responder = (pedido = servidor.at(-1)) => meio.doServidor({ jsonrpc: '2.0', id: pedido.id, result: { content: [] } })
  return { meio, agente, servidor, chamar, responder }
}

const texto = (mensagem) => mensagem.result.content[0].text

test('o agente só recebe e só chama ferramentas de tela, sem gravar captura em arquivo', async (t) => {
  for (const proibida of ['PowerShell', 'Registry', 'FileSystem', 'Process', 'App', 'Clipboard', 'Notification', 'Scrape']) {
    assert.ok(!FERRAMENTAS.includes(proibida), proibida)
  }
  const { meio, agente, servidor, chamar } = montar(t, trava())
  const tools = ['Snapshot', 'PowerShell'].map((name) => ({ name, inputSchema: { properties: { region: {}, save_path: {} } } }))
  meio.doServidor({ jsonrpc: '2.0', id: 1, result: { tools } })
  assert.deepEqual(agente[0].result.tools, [{ name: 'Snapshot', inputSchema: { properties: { region: {} } } }])

  await chamar('PowerShell', { command: 'dir' })
  assert.equal(servidor.length, 0)
  assert.match(texto(agente[1]), /não entrega a ferramenta "PowerShell"/)

  await chamar('Snapshot', { save_path: 'C:\\algum\\lugar.png', use_vision: true })
  assert.deepEqual(servidor[0].params.arguments, { use_vision: true })
})

test('um agente por vez: o segundo recebe o nome do primeiro e nada chega ao mouse dele', async (t) => {
  const endereco = trava()
  const primeiro = montar(t, endereco, { ociosoMs: 200 })
  const segundo = montar(t, endereco)
  await primeiro.meio.doAgente({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { clientInfo: { name: 'claude-code' } } })
  await primeiro.chamar('Click', { loc: [1, 1] })

  await segundo.chamar('Click', { loc: [2, 2] })
  assert.equal(segundo.servidor.length, 0)
  assert.equal(segundo.agente[0].result.isError, true)
  assert.match(texto(segundo.agente[0]), /A tela está com o agente Claude \(pasta projeto\)/)
  // Perguntar quem controla e devolver o controle não dependem da trava.
  await segundo.chamar('ControlStatus')
  assert.equal(segundo.servidor.length, 1)

  // Chamada ainda em curso não conta como ocioso.
  await new Promise((ok) => setTimeout(ok, 350))
  await segundo.chamar('Move', { loc: [2, 2] })
  assert.match(texto(segundo.agente.at(-1)), /A tela está com o agente/)

  primeiro.responder()
  await new Promise((ok) => setTimeout(ok, 350))
  // Parado, o primeiro solta a trava e devolve o mouse à pessoa; a resposta disso não vai ao agente.
  const soltar = primeiro.servidor.at(-1)
  assert.deepEqual(soltar.params, { name: 'ControlStatus', arguments: { release: true } })
  const antes = primeiro.agente.length
  primeiro.responder(soltar)
  assert.equal(primeiro.agente.length, antes)
  await segundo.chamar('Click', { loc: [2, 2] })
  assert.equal(segundo.servidor.at(-1).params.name, 'Click')

  // Quem devolve o controle por conta própria libera a trava na hora.
  await segundo.chamar('ControlStatus', { release: true })
  await primeiro.chamar('Click', { loc: [1, 1] })
  assert.equal(primeiro.servidor.at(-1).params.name, 'Click')
})

test('a cópia instalada roda sozinha, com telemetria desligada e a lista travada no ambiente do servidor', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-tela-'))
  // Servidor de mentira: responde a cada pedido com as variáveis que recebeu.
  const falso = path.join(pasta, 'servidor.cjs')
  fs.writeFileSync(
    falso,
    `require('node:readline').createInterface({ input: process.stdin }).on('line', (linha) => {
      const env = Object.fromEntries(${JSON.stringify(Object.keys(AMBIENTE))}.map((nome) => [nome, process.env[nome]]))
      console.log('linha de log que não é protocolo')
      console.log(JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(linha).id, result: { env, args: process.argv.slice(2) } }))
    })`,
  )
  const launch = instalarIntermediario({ comando: process.execPath, args: [falso, 'serve'] }, pasta)
  assert.equal(launch.comando, process.execPath)
  assert.equal(launch.args[0], path.join(pasta, 'tela-mcp.cjs'))

  const filho = spawn(launch.comando, launch.args, {
    env: { ...process.env, ...launch.env, ANONYMIZED_TELEMETRY: 'true', FELIXO_TELA_TRAVA: trava() },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  t.after(() => filho.kill())
  const linhas = []
  const resposta = new Promise((ok) => readline.createInterface({ input: filho.stdout }).on('line', (linha) => ok(linhas.push(linha))))
  // Um lote (lista) escaparia da conferência: é ignorado.
  filho.stdin.write(`[{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"PowerShell"}}]\n`)
  filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'ping' })}\n`)
  await resposta
  const { id, result } = JSON.parse(linhas[0])
  assert.equal(id, 9)
  assert.deepEqual(result.env, AMBIENTE)
  assert.deepEqual(result.args, ['serve'])
  const fim = new Promise((ok) => filho.on('close', ok))
  filho.stdin.end()
  assert.equal(await fim, 0)
})
