require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')
const { registerGithubRequestIpcHandlers } = require('./github-request-ipc-handlers.cjs')

const CWD = path.resolve('repo-do-agente')
const SESSOES = [
  { id: 'gh-1', login: 'felipe-trabalho', loggedIn: true },
  { id: 'gh-2', login: 'saiu', loggedIn: false },
]

function montar(extras = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-gh-'))
  const appPaths = { agentRequests: path.join(raiz, 'agent-requests') }
  const relogio = { t: Date.parse('2026-12-01T12:00:00Z') }
  const execucoes = []
  const controller = registerGithubRequestIpcHandlers({
    getMainWindow: () => null,
    appPaths,
    githubSessions: {
      list: () => SESSOES,
      buildEnvForChoice: (id) => ({ ok: true, patch: { GH_CONFIG_DIR: `/perfis/${id}` } }),
    },
    resolveGhPath: () => '/bin/gh',
    dependencies: {
      ipcMain: { handle() {} },
      observeRequests: () => null,
      agora: () => relogio.t,
      baseEnv: () => ({ PATH: '/bin', GH_TOKEN: 'do-ambiente' }),
      execFile: (arquivo, args, opcoes, callback) => {
        execucoes.push({ arquivo, args, opcoes })
        const saida = extras.saida ?? { stdout: 'ok', stderr: '' }
        callback(extras.erro ?? null, saida.stdout, saida.stderr)
      },
      ...extras.dependencies,
    },
  })
  const repositorio = criarRepositorioDePedidos({ pasta: appPaths.agentRequests, agora: () => relogio.t })
  const pedir = (detalhes = {}) =>
    repositorio.registrar('github-comando', {
      conta: 'felipe-trabalho',
      motivo: 'teste',
      executavel: 'git',
      args: ['push', 'origin', 'main'],
      cwd: CWD,
      terminalId: 'term-1',
      ...detalhes,
    })
  return { controller, repositorio, pedir, execucoes }
}

test('aprovar roda só este pedido, no cwd, sem shell, com o env da sessão e sem o GH_TOKEN do ambiente', async () => {
  const { controller, repositorio, pedir, execucoes } = montar()
  const primeiro = pedir()
  const segundo = pedir()
  await controller.decide({ id: primeiro.id, decisao: 'aprovar' })

  assert.equal(execucoes.length, 1)
  assert.equal(execucoes[0].arquivo, 'git')
  assert.deepEqual(execucoes[0].args, ['push', 'origin', 'main'])
  assert.equal(execucoes[0].opcoes.cwd, CWD)
  assert.equal(execucoes[0].opcoes.env.GH_CONFIG_DIR, '/perfis/gh-1')
  assert.equal(execucoes[0].opcoes.env.GH_TOKEN, undefined)
  assert.equal(execucoes[0].opcoes.shell, undefined)
  assert.equal(repositorio.ler(primeiro.id).estado, 'aceito')
  assert.equal(repositorio.ler(segundo.id).estado, 'pendente')
  assert.deepEqual(controller.listRequests().map((p) => p.id), [segundo.id])
})

test('executável gh usa o caminho resolvido; código de saída do comando volta no resultado', async () => {
  const erro = Object.assign(new Error('falhou'), { code: 128 })
  const { controller, repositorio, pedir, execucoes } = montar({ erro, saida: { stdout: '', stderr: 'fatal' } })
  const pedido = pedir({ executavel: 'gh', args: ['pr', 'list'] })
  await controller.decide({ id: pedido.id, decisao: 'aprovar' })
  assert.equal(execucoes[0].arquivo, '/bin/gh')
  const resolvido = repositorio.ler(pedido.id)
  assert.equal(resolvido.estado, 'aceito')
  assert.deepEqual([resolvido.resultado.ok, resolvido.resultado.exitCode, resolvido.resultado.stderr], [false, 128, 'fatal'])
})

test('liberar executa o pedido e os próximos do mesmo terminal e conta, mas não os de outro terminal', async () => {
  const { controller, repositorio, pedir, execucoes } = montar()
  const primeiro = pedir()
  const outroTerminal = pedir({ terminalId: 'term-2' })
  const semTerminal = pedir({ terminalId: undefined })
  await controller.decide({ id: primeiro.id, decisao: 'liberar' })
  assert.equal(execucoes.length, 1)
  assert.equal(repositorio.ler(outroTerminal.id).estado, 'pendente')
  assert.equal(repositorio.ler(semTerminal.id).estado, 'pendente')

  const proximo = pedir()
  await controller.aoMudarAFila()
  assert.equal(repositorio.ler(proximo.id).estado, 'aceito')
  assert.equal(execucoes.length, 2)
  assert.equal(repositorio.ler(outroTerminal.id).estado, 'pendente')
  assert.equal(repositorio.ler(semTerminal.id).estado, 'pendente')
})

test('onSessionExit derruba a concessão do terminal', async () => {
  const { controller, repositorio, pedir, execucoes } = montar()
  await controller.decide({ id: pedir().id, decisao: 'liberar' })
  controller.onSessionExit('term-1')
  const depois = pedir()
  await controller.aoMudarAFila()
  assert.equal(repositorio.ler(depois.id).estado, 'pendente')
  assert.equal(execucoes.length, 1)
})

test('stdout com token sai redigido e cortado em 200 KB', async () => {
  const token = `ghp_${'a'.repeat(36)}`
  const { controller, repositorio, pedir } = montar({ saida: { stdout: `${token}\n${'x'.repeat(300 * 1024)}`, stderr: '' } })
  const pedido = pedir()
  await controller.decide({ id: pedido.id, decisao: 'aprovar' })
  const { stdout } = repositorio.ler(pedido.id).resultado
  assert.ok(!stdout.includes(token))
  assert.ok(stdout.length < 201 * 1024)
  assert.match(stdout, /cortada/)
})

test('conta inexistente ou deslogada recusa pelo app com o motivo, sem rodar nada', async () => {
  const { controller, repositorio, pedir, execucoes } = montar()
  for (const conta of ['ninguem', 'saiu']) {
    const pedido = pedir({ conta })
    await controller.decide({ id: pedido.id, decisao: 'aprovar' })
    const resolvido = repositorio.ler(pedido.id)
    assert.equal(resolvido.estado, 'recusado')
    assert.equal(resolvido.resultado.recusadoPor, 'app')
    assert.match(resolvido.resultado.message, new RegExp(conta))
  }
  assert.equal(execucoes.length, 0)
})

test('conta casa por id ou por login sem diferenciar maiúsculas; recusar vira recusa da pessoa', async () => {
  const { controller, repositorio, pedir, execucoes } = montar()
  await controller.decide({ id: pedir({ conta: 'GH-1' }).id, decisao: 'aprovar' })
  await controller.decide({ id: pedir({ conta: 'Felipe-Trabalho' }).id, decisao: 'aprovar' })
  assert.equal(execucoes.length, 2)
  const recusado = pedir()
  await controller.decide({ id: recusado.id, decisao: 'recusar' })
  assert.equal(repositorio.ler(recusado.id).resultado.recusadoPor, 'pessoa')
  assert.equal(execucoes.length, 2)
})

test('decisão inválida e pedido já resolvido não executam', async () => {
  const { controller, pedir, execucoes } = montar()
  const pedido = pedir()
  assert.match((await controller.decide({ id: pedido.id, decisao: 'talvez' })).message, /Decisão/)
  await controller.decide({ id: pedido.id, decisao: 'aprovar' })
  assert.match((await controller.decide({ id: pedido.id, decisao: 'aprovar' })).message, /não está mais pendente/)
  assert.equal(execucoes.length, 1)
})
