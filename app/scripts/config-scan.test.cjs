'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { stripComments, firstArg, resolveArg, scan } = require('./config-scan.cjs')

/** App de mentira com um achado de cada tipo, um comentado e um arquivo de teste. */
function criarApp() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-config-scan-'))
  const arquivos = {
    'src/tema.ts': [
      "const CHAVE = 'felixo.tema'",
      "// localStorage.getItem('felixo.comentada')",
      "localStorage.setItem(CHAVE, 'escuro')",
      'export const ler = () => localStorage.getItem(CHAVE)',
      'window.felixo.config.ler()',
      "window.dispatchEvent(new CustomEvent('felixo:tema'))",
      'location.reload()',
    ],
    'src/tema.test.ts': ["localStorage.getItem('felixo.so-do-teste')"],
    'electron/ipc.cjs': [
      "const { ipcMain } = require('electron')",
      'const registrar = (canal, fn) => ipcMain.handle(canal, fn)',
      "registrar('config:ler', () => {})",
      "registrar('config:gravar', () => {})",
    ],
  }
  for (const [nome, linhas] of Object.entries(arquivos)) {
    const destino = path.join(raiz, nome)
    fs.mkdirSync(path.dirname(destino), { recursive: true })
    fs.writeFileSync(destino, `${linhas.join('\n')}\n`)
  }
  return raiz
}

const rodar = (...args) => spawnSync(process.execPath, [path.join(__dirname, 'config-scan.cjs'), ...args], { encoding: 'utf8' })

test('apaga comentários sem mexer em strings nem em linhas, e resolve o argumento', () => {
  const fonte = "const a = 'x // y'\n// localStorage.getItem('c')\nlocalStorage.setItem(K, `a${b}`) /* d */\nconst r = /['\"]/g; localStorage.getItem('z')\nconst t = `${'}'}` // f\n"
  const codigo = stripComments(fonte)

  assert.equal(codigo.length, fonte.length)
  assert.equal(codigo.split('\n').length, fonte.split('\n').length)
  assert.ok(!codigo.includes("'c'") && !codigo.includes('/* d */'))
  assert.ok(codigo.includes("'x // y'") && codigo.includes("'z'"))
  assert.equal(firstArg(codigo, codigo.indexOf('setItem(') + 8), 'K')
  assert.equal(firstArg("f(a(1,2), 'b,c')", 2), 'a(1,2)')
  assert.equal(resolveArg('K', new Map([['K', 'felixo.k']]), new Map()).value, 'felixo.k')
  assert.equal(resolveArg('`a${b}`', new Map(), new Map()).kind, 'dynamic')
  assert.equal(resolveArg('"q"', new Map(), new Map()).value, 'q')
})

test('conta chaves, canais, eventos e recargas, e a conferência não acha linha de fora', () => {
  const { varridos, sm, conferencia } = scan(criarApp())

  assert.equal(varridos, 2)
  assert.deepEqual(sm.localStorageKeys.map((k) => [k.key, k.leem, k.gravam, k.flag]), [
    ['felixo.tema', ['app/src/tema.ts'], ['app/src/tema.ts'], ''],
  ])
  assert.deepEqual(sm.ipcChannels.map((c) => [c.channel, c.handle]), [
    ['config:gravar', ['app/electron/ipc.cjs']],
    ['config:ler', ['app/electron/ipc.cjs']],
  ])
  assert.deepEqual(sm.eventos.map((e) => [e.evento, e.flag]), [['felixo:tema', 'só disparado']])
  assert.deepEqual(sm.reload.filter((r) => r.hard).map((r) => r.kind), ['location.reload'])
  assert.deepEqual(conferencia.map((c) => [c.categoria, c.cruas, c.fora]), [
    ['localStorage', 2, []],
    ['ipc', 1, []],
    ['reload', 1, []],
    ['window.felixo', 1, []],
  ])
})

test('na linha de comando só grava com pasta de saída, e recusa pasta sem código', () => {
  const app = criarApp()
  const saida = path.join(app, 'relatorio')

  const resumo = rodar(app)
  assert.equal(resumo.status, 0, resumo.stderr)
  assert.match(resumo.stdout, /^varridos 2;/)
  assert.ok(!fs.existsSync(saida))

  assert.equal(rodar(app, saida).status, 0)
  assert.deepEqual(fs.readdirSync(saida).sort(), ['config-scan.json', 'config-scan.md'])

  const errada = rodar(saida)
  assert.equal(errada.status, 1)
  assert.match(errada.stderr, /passe a pasta do app/)
})
