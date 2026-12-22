'use strict'
const { pasta: raiz } = require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const {
  BILHETE_NA_ANTIGA,
  BILHETE_NA_NOVA,
  abrirInstalacaoNova,
  concluirMudancaDePasta,
  pastaParaApagar,
} = require('./mudanca-de-pasta.cjs')

const EXE = 'Felixo AI Core.exe'

/** Uma máquina de mentira: %TEMP% com a instalação antiga, a nova ao lado e um atalho para a antiga. */
function montar({ antigaEm = ['felixo-release-smoke-Ab12', 'installed'] } = {}) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(raiz, 'máquina-')))
  const temp = path.join(base, 'Temp')
  const antiga = path.join(temp, ...antigaEm)
  const nova = path.join(base, 'Program Files', 'Felixo AI Core')
  const atalhos = path.join(base, 'TaskBar')
  for (const pasta of [path.join(antiga, 'resources'), nova, atalhos, path.join(temp, 'vizinha')]) fs.mkdirSync(pasta, { recursive: true })
  for (const pasta of [antiga, nova]) fs.writeFileSync(path.join(pasta, EXE), 'exe')
  fs.writeFileSync(path.join(antiga, 'resources', 'app.asar'), 'asar')
  fs.writeFileSync(path.join(antiga, BILHETE_NA_ANTIGA), path.join(nova, EXE), 'utf16le')
  fs.writeFileSync(path.join(nova, BILHETE_NA_NOVA), antiga, 'utf16le')
  fs.writeFileSync(path.join(atalhos, 'Felixo.lnk'), JSON.stringify({ target: path.join(antiga, EXE), icon: path.join(antiga, EXE) }))
  fs.writeFileSync(path.join(atalhos, 'Outro.lnk'), JSON.stringify({ target: path.join(base, 'outro', EXE), icon: '' }))
  const login = [{ name: 'electron.app.Felixo AI Core', scope: 'user', enabled: false, path: path.join(antiga, EXE) }]
  const app = {
    isPackaged: true,
    saidas: [],
    exit: (codigo) => app.saidas.push(codigo),
    getLoginItemSettings: ({ path: alvo }) => ({ launchItems: login.filter((item) => item.path === alvo) }),
    setLoginItemSettings: (pedido) => Object.assign(login.find((item) => item.name === pedido.name), pedido, { path: path.join(nova, EXE) }),
  }
  const shell = {
    readShortcutLink: (atalho) => JSON.parse(fs.readFileSync(atalho, 'utf8')),
    writeShortcutLink: (atalho, _operacao, campos) => {
      fs.writeFileSync(atalho, JSON.stringify({ ...shell.readShortcutLink(atalho), ...campos }))
      return true
    },
  }
  const concluir = (outros = {}) =>
    concluirMudancaDePasta({
      app, shell, fileSystem: fs, execPath: path.join(nova, EXE), pastas: [atalhos, path.join(base, 'nao-existe')], temporarias: [temp], esperar: async () => {}, ...outros,
    })
  return { base, temp, antiga, nova, atalhos, login, app, shell, concluir }
}

test('a pasta antiga abre a nova com os mesmos argumentos e sai', () => {
  const { app, antiga, nova } = montar()
  const abertos = []
  const spawnProcess = (...pedido) => {
    abertos.push(pedido)
    return { pid: 7, on: () => {}, unref: () => {} }
  }
  assert.equal(abrirInstalacaoNova({ app, execPath: path.join(antiga, EXE), argv: ['exe', 'C:\\x.fxai'], spawnProcess }), true)
  assert.deepEqual(abertos, [[path.join(nova, EXE), ['C:\\x.fxai'], { cwd: nova, detached: true, stdio: 'ignore' }]])
  assert.deepEqual(app.saidas, [0])

  // Sem bilhete (instalação comum) ou sem a nova no lugar, o app abre aqui mesmo.
  assert.equal(abrirInstalacaoNova({ app, execPath: path.join(nova, EXE), spawnProcess }), false)
  fs.unlinkSync(path.join(nova, EXE))
  assert.equal(abrirInstalacaoNova({ app, execPath: path.join(antiga, EXE), spawnProcess }), false)
  assert.equal(abertos.length, 1)
})

test('na pasta nova, corrige login e atalhos e apaga só a pasta do release smoke, sem seguir junção', async () => {
  const { base, temp, antiga, nova, atalhos, login, shell, concluir } = montar()
  const canario = path.join(base, 'canario')
  fs.mkdirSync(canario)
  fs.writeFileSync(path.join(canario, 'fica.txt'), 'x')
  fs.symlinkSync(canario, path.join(antiga, 'juncao'), 'junction')

  assert.equal(await concluir(), 'apagada')
  assert.deepEqual(fs.readdirSync(temp), ['vizinha'])
  assert.equal(fs.existsSync(path.join(canario, 'fica.txt')), true)
  const exeNovo = path.join(nova, EXE)
  assert.deepEqual(shell.readShortcutLink(path.join(atalhos, 'Felixo.lnk')), { target: exeNovo, icon: exeNovo, cwd: nova, iconIndex: 0 })
  assert.equal(shell.readShortcutLink(path.join(atalhos, 'Outro.lnk')).target, path.join(base, 'outro', EXE))
  // Quem desligou o item no Gerenciador de Tarefas continua com ele desligado.
  assert.deepEqual(login.map(({ path: alvo, enabled, openAtLogin }) => [alvo, enabled, openAtLogin]), [[exeNovo, false, true]])
  assert.equal(await concluir(), 'nada')
})

test('pasta que ganhou a subpasta do assistente na atualização: o que apontava para o exe de fora também é corrigido', async () => {
  const { temp, antiga, nova, atalhos, login, shell, concluir } = montar()
  fs.mkdirSync(path.join(antiga, 'Felixo AI Core'))
  fs.renameSync(path.join(antiga, EXE), path.join(antiga, 'Felixo AI Core', EXE))

  assert.equal(await concluir(), 'apagada')
  assert.deepEqual(fs.readdirSync(temp), ['vizinha'])
  assert.equal(shell.readShortcutLink(path.join(atalhos, 'Felixo.lnk')).target, path.join(nova, EXE))
  assert.equal(login[0].path, path.join(nova, EXE))
})

test('sessão remota, com %TEMP% numa subpasta (Temp\\2), ainda reconhece a pasta temporária padrão', () => {
  const { base, temp, antiga } = montar()
  const daSessao = path.join(temp, '2')
  const sessao = { TEMP: daSessao, TMP: daSessao, TMPDIR: daSessao, LOCALAPPDATA: base }
  const antes = Object.keys(sessao).map((nome) => [nome, process.env[nome]])
  Object.assign(process.env, sessao)
  try {
    assert.equal(pastaParaApagar(antiga), path.join(temp, 'felixo-release-smoke-Ab12'))
  } finally {
    for (const [nome, valor] of antes) {
      if (valor === undefined) delete process.env[nome]
      else process.env[nome] = valor
    }
  }
})

test('atalho que não pôde ser corrigido segura a pasta antiga', async () => {
  const { antiga, shell, concluir } = montar()
  assert.equal(await concluir({ shell: { ...shell, writeShortcutLink: () => false } }), 'atalho-preso')
  assert.equal(fs.existsSync(path.join(antiga, EXE)), true)
})

test('com a versão antiga em execução nada é apagado; na próxima abertura, sim', { skip: process.platform !== 'win32' }, async () => {
  const { antiga, temp, concluir } = montar()
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), path.join(antiga, EXE))
  const rodando = spawn(path.join(antiga, EXE), ['-n', '60', '127.0.0.1'], { stdio: 'ignore' })
  await new Promise((resolve) => rodando.once('spawn', resolve))
  try {
    assert.equal(await concluir(), 'em-uso')
    assert.equal(fs.existsSync(path.join(antiga, 'resources', 'app.asar')), true)
  } finally {
    rodando.kill()
    await new Promise((resolve) => rodando.once('exit', resolve))
  }
  assert.equal(await concluir({ esperar: () => new Promise((resolve) => setTimeout(resolve, 200)) }), 'apagada')
  assert.deepEqual(fs.readdirSync(temp), ['vizinha'])
})

test('pasta temporária com outro nome: sai só a do app; fora do %TEMP% da pessoa, nada', async () => {
  const { temp, concluir } = montar({ antigaEm: ['ferramentas', 'Felixo AI Core'] })
  assert.equal(await concluir(), 'apagada')
  assert.deepEqual(fs.readdirSync(temp).sort(), ['ferramentas', 'vizinha'])

  const outra = montar()
  assert.equal(await outra.concluir({ temporarias: [path.join(outra.base, 'canto')] }), 'mantida')
  assert.equal(fs.existsSync(outra.antiga), true)
  assert.equal(pastaParaApagar(outra.temp, [outra.temp]), null)
})
