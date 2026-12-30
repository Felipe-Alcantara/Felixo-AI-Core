require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { chaveiro, montarPermissoes } = require('../__fixtures__/agent-permissions.cjs')
const { ACOES_LIBERAVEIS, agenteDoComando, createAgentPermissions } = require('./agent-permissions.cjs')
const { ACOES_ACEITAS } = require('./fetch-all/agent-requests.cjs')

const pastaDaFila = () => fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-fila-'))
const NOTA = { idDoElemento: 'n1', conteudo: 'oi' }

test('quem nunca mexeu continua sendo perguntado em tudo', async () => {
  const { permissoes, filaDoTerminal } = await montarPermissoes()
  const pedido = filaDoTerminal(pastaDaFila(), 'canvas:t1', 'claude').registrar('canvas-escrever', NOTA)

  assert.equal(permissoes.liberado(pedido), false)
  assert.deepEqual(permissoes.anotar(pedido), { agente: 'claude', liberado: false })
  assert.ok(permissoes.listar().agentes.every(({ liberadas }) => liberadas.length === 0))
})

test('liberado vale para todo terminal daquele agente, depois de reabrir o app e o agente, e some ao desfazer', async () => {
  const { permissoes, reabrir, filaDoTerminal } = await montarPermissoes()
  await permissoes.definir({ agente: 'claude', acoes: ['canvas-escrever'], liberar: true })

  const depois = await reabrir()
  const pasta = pastaDaFila()
  const doClaude = filaDoTerminal(pasta, 'canvas:outro-bloco', 'claude.cmd').registrar('canvas-escrever', NOTA)
  const doCodex = filaDoTerminal(pasta, 'canvas:t2', 'codex').registrar('canvas-escrever', NOTA)
  const outraAcao = filaDoTerminal(pasta, 'canvas:t1', 'claude').registrar('abrir-pagina', { url: 'https://example.com' })
  assert.equal(depois.liberado(doClaude), true)
  assert.equal(depois.liberado(doCodex), false)
  assert.equal(depois.liberado(outraAcao), false)

  await depois.definir({ agente: 'claude', acoes: ['canvas-escrever'], liberar: false })
  assert.equal((await reabrir()).liberado(doClaude), false)
})

test('desfazer "Liberar tudo" devolve a escolha de antes, também depois de reabrir o app', async () => {
  const { permissoes, reabrir } = await montarPermissoes()
  const doClaude = (api) => api.listar().agentes[0]
  await permissoes.definir({ agente: 'claude', acoes: ['canvas-escrever', 'github-comando:trabalho'], liberar: true })
  await permissoes.definir({ agente: 'claude', acoes: ACOES_LIBERAVEIS, liberar: true })
  assert.deepEqual(doClaude(permissoes).antes, ['canvas-escrever', 'github-comando:trabalho'])

  // O que a tela manda ao desligar a chave: tudo o que está ligado, menos o que já estava antes.
  const depois = await reabrir()
  const { liberadas, antes } = doClaude(depois)
  await depois.definir({ agente: 'claude', acoes: liberadas.filter((acao) => !antes.includes(acao)), liberar: false })
  assert.deepEqual(doClaude(await reabrir()), { agente: 'claude', liberadas: ['canvas-escrever', 'github-comando:trabalho'], antes: [] })
})

test('quem mexe numa permissão só depois de "Liberar tudo" decidiu de novo: não há mais o que devolver', async () => {
  const { permissoes } = await montarPermissoes()
  await permissoes.definir({ agente: 'claude', acoes: ['canvas-escrever'], liberar: true })
  await permissoes.definir({ agente: 'claude', acoes: ACOES_LIBERAVEIS, liberar: true })
  await permissoes.definir({ agente: 'claude', acoes: ['canvas-escrever'], liberar: false })
  assert.deepEqual(permissoes.listar().agentes[0].antes, [])
})

test('desfazer com o chaveiro travado não deixa no disco a permissão de antes', async () => {
  let travado = false
  const cofre = chaveiro()
  const safeStorage = { ...cofre, encryptStringAsync: async (texto) => { if (travado) throw new Error('trancado'); return cofre.encryptStringAsync(texto) } }
  const { permissoes, reabrir } = await montarPermissoes({ safeStorage })
  await permissoes.definir({ agente: 'claude', acoes: ACOES_LIBERAVEIS, liberar: true })
  travado = true
  await permissoes.definir({ agente: 'claude', acoes: ACOES_LIBERAVEIS, liberar: false })
  travado = false
  assert.ok((await reabrir()).listar().agentes.every(({ liberadas }) => liberadas.length === 0))
})

test('"liberar tudo" nunca alcança o que o projeto sempre confirma', async () => {
  const sempre = ['executar-plano', 'rotina-criar', 'rotina-remover', 'sistema-aplicar', 'sistema-desfazer', 'pagina-script', 'perguntar']
  assert.ok(sempre.every((acao) => ACOES_ACEITAS.includes(acao) && !ACOES_LIBERAVEIS.includes(acao)))

  const { permissoes, filaDoTerminal } = await montarPermissoes()
  await permissoes.definir({ agente: 'claude', acoes: ACOES_LIBERAVEIS, liberar: true })
  const pedido = filaDoTerminal(pastaDaFila(), 'canvas:t1', 'claude').registrar('perguntar', { pergunta: 'Apago?', opcoes: ['Sim', 'Não'] })
  assert.equal(permissoes.liberado(pedido), false)
  assert.deepEqual(permissoes.anotar(pedido), {})
  for (const acao of [...sempre, '*', 'github-comando:*']) {
    await assert.rejects(() => permissoes.definir({ agente: 'claude', acoes: [acao], liberar: true }), /desconhecida/)
  }
  await assert.rejects(() => permissoes.definir({ agente: '__proto__', acoes: ['canvas-escrever'], liberar: true }), /desconhecida/)
})

test('um agente não se libera sozinho: nem se passando por outro, nem mexendo no pedido, nem no arquivo', async () => {
  const { permissoes, arquivo, reabrir, filaDoTerminal } = await montarPermissoes()
  await permissoes.definir({ agente: 'claude', acoes: ['canvas-escrever'], liberar: true })
  const pasta = pastaDaFila()
  const doClaude = filaDoTerminal(pasta, 'canvas:t1', 'claude').registrar('canvas-escrever', NOTA)
  const doCodex = filaDoTerminal(pasta, 'canvas:t2', 'codex').registrar('canvas-escrever', NOTA)

  // O Codex diz que é o Claude, copia a assinatura dele ou troca o que o Claude pediu.
  assert.equal(permissoes.liberado({ ...doCodex, autor: { ...doCodex.autor, agente: 'claude' } }), false)
  assert.equal(permissoes.liberado({ ...doCodex, autor: doClaude.autor }), false)
  assert.equal(permissoes.liberado({ ...doClaude, conteudo: 'outra coisa' }), false)
  assert.equal(permissoes.liberado({ ...doClaude, autor: undefined }), false)
  // A chave do terminal não está em lugar nenhum do pedido.
  const cracha = permissoes.crachaPara('canvas:t1', 'claude')
  assert.ok(!fs.readFileSync(path.join(pasta, `${doClaude.id}.json`), 'utf8').includes(cracha.split('.')[1]))

  // Reescrever o arquivo das permissões só faz voltar a perguntar, e o arquivo não é aceito como válido.
  fs.writeFileSync(arquivo, JSON.stringify({ segredo: 'a'.repeat(64), liberado: { codex: ACOES_LIBERAVEIS } }))
  const mexido = await reabrir()
  assert.equal(mexido.liberado(doCodex), false)
  assert.equal(mexido.listar().persistente, false)
})

test('sem chaveiro a escolha vale só nesta sessão, e a tela sabe disso', async () => {
  const semCifra = { encryptStringAsync: async () => { throw new Error('trancado') } }
  const { permissoes, arquivo, filaDoTerminal } = await montarPermissoes({ safeStorage: semCifra })
  await permissoes.definir({ agente: 'claude', acoes: ['canvas-escrever'], liberar: true })
  const pedido = filaDoTerminal(pastaDaFila(), 'canvas:t1', 'claude').registrar('canvas-escrever', NOTA)
  assert.equal(permissoes.liberado(pedido), true)
  assert.equal(permissoes.listar().persistente, false)
  assert.equal(fs.existsSync(arquivo), false)
})

test('uma conta do GitHub liberada pelo cartão não libera as outras', async () => {
  const { permissoes, filaDoTerminal } = await montarPermissoes()
  const pedido = filaDoTerminal(pastaDaFila(), 'canvas:t1', 'claude').registrar('github-comando', {
    conta: 'Trabalho', executavel: 'git', args: ['push'], cwd: path.resolve('repo'),
  })
  assert.equal(await permissoes.liberarPedido(pedido, 'Trabalho'), true)
  assert.equal(permissoes.liberado(pedido, 'trabalho'), true)
  assert.equal(permissoes.liberado(pedido, 'pessoal'), false)
  assert.deepEqual(permissoes.listar().agentes[0].liberadas, ['github-comando:trabalho'])
})

test('mudar avisa quem atende a fila e a janela; o IPC recusa o que não conhece', async () => {
  const handlers = new Map()
  const enviados = []
  const permissoes = createAgentPermissions({
    userData: fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-permissoes-')),
    safeStorage: {},
    ipcMain: { handle: (canal, handler) => handlers.set(canal, handler) },
    getMainWindow: () => ({ isDestroyed: () => false, webContents: { send: (canal, dados) => enviados.push([canal, dados]) } }),
  })
  let avisos = 0
  permissoes.aoMudar(() => (avisos += 1))
  const resposta = await handlers.get('agent-permissions:set')(null, { agente: 'codex', acoes: ['abrir-pagina'], liberar: true })
  assert.equal(resposta.ok, true)
  assert.equal(avisos, 1)
  assert.equal(enviados[0][0], 'agent-permissions:changed')
  assert.deepEqual(enviados[0][1].agentes.find(({ agente }) => agente === 'codex').liberadas, ['abrir-pagina'])
  assert.equal((await handlers.get('agent-permissions:set')(null, undefined)).ok, false)
  assert.equal((await handlers.get('agent-permissions:list')()).permissoes.agentes.length, 8)
})

test('o tipo do agente sai do comando do terminal', () => {
  assert.equal(agenteDoComando('C:\\Users\\x\\claude.cmd'), 'claude')
  assert.equal(agenteDoComando('/usr/bin/codex'), 'codex')
  assert.equal(agenteDoComando('agy'), 'antigravity')
  assert.equal(agenteDoComando('powershell.exe'), 'outro')
  assert.equal(agenteDoComando(undefined), 'outro')
  assert.equal(agenteDoComando('constructor'), 'outro')
})
