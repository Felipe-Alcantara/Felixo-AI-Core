require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  NOT_FOUND_MESSAGE,
  findIdeForFolder,
  findVsCode,
  openInVsCode,
  withoutVsCodeTerminalEnv,
} = require('./vscode-bridge.cjs')

const WINDOWS_ENV = { LOCALAPPDATA: 'C:\\Users\\pessoa\\AppData\\Local', ProgramFiles: 'C:\\Program Files' }
const VS_CODE = 'C:\\Program Files\\Microsoft VS Code\\Code.exe'

test('acha o VS Code pelo caminho de instalação, e não o code do Cursor no PATH', () => {
  const instalados = new Set([VS_CODE, 'C:\\Users\\pessoa\\AppData\\Local\\Programs\\cursor\\resources\\app\\bin\\code'])
  const achar = (existe) => findVsCode({ platform: 'win32', env: WINDOWS_ENV, exists: existe })
  assert.equal(achar((caminho) => instalados.has(caminho)), VS_CODE)
  assert.equal(achar((caminho) => caminho.includes('cursor')), null)
  assert.equal(
    findVsCode({ platform: 'darwin', home: '/Users/pessoa', exists: (caminho) => caminho.startsWith('/Users/pessoa') }),
    '/Users/pessoa/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
  )
})

function filhoFalso(evento) {
  const chamadas = []
  const spawnProcess = (command, args, options) => {
    chamadas.push({ command, args, options })
    const child = new EventEmitter()
    child.unref = () => {}
    setImmediate(() => child.emit(evento, new Error('ENOENT')))
    return child
  }
  return { chamadas, spawnProcess }
}

test('abre o arquivo na linha, sem shell, com espaço e acento no caminho', async () => {
  const { chamadas, spawnProcess } = filhoFalso('spawn')
  const alvo = 'C:\\Projetos\\Meu Código\\ação.ts'
  const env = { ELECTRON_RUN_AS_NODE: '1', TERM_PROGRAM: 'vscode', PATH: 'x' }

  assert.deepEqual(await openInVsCode({ target: alvo, line: 12 }, { editor: VS_CODE, spawnProcess, env }), { ok: true })
  await openInVsCode({ target: alvo, line: 0 }, { editor: VS_CODE, spawnProcess, env })
  await openInVsCode({ target: 'C:\\Projetos\\Meu Código', isDirectory: true }, { editor: VS_CODE, spawnProcess, env })

  assert.deepEqual(chamadas.map((chamada) => chamada.args), [
    ['--reuse-window', '--goto', `${alvo}:12`],
    ['--reuse-window', '--goto', alvo],
    ['C:\\Projetos\\Meu Código'],
  ])
  assert.equal(chamadas[0].command, VS_CODE)
  assert.equal(chamadas[0].options.shell, undefined)
  assert.deepEqual(chamadas[0].options.env, { PATH: 'x' })
})

test('sem VS Code, ou quando ele não abre, devolve mensagem clara', async () => {
  assert.deepEqual(await openInVsCode({ target: 'a' }, { editor: null }), { ok: false, message: NOT_FOUND_MESSAGE })
  const { spawnProcess } = filhoFalso('error')
  const falha = await openInVsCode({ target: 'a' }, { editor: VS_CODE, spawnProcess })
  assert.equal(falha.ok, false)
  assert.match(falha.message, /Não foi possível abrir o VS Code/)
})

test('tira do ambiente o que o terminal do VS Code pôs, e só isso', () => {
  const limpo = withoutVsCodeTerminalEnv({
    TERM_PROGRAM: 'vscode',
    TERM_PROGRAM_VERSION: '1.134.0',
    CLAUDE_CODE_SSE_PORT: '12345',
    ENABLE_IDE_INTEGRATION: 'true',
    GEMINI_CLI_IDE_SERVER_PORT: '1',
    GEMINI_CLI_IDE_AUTH_TOKEN: 'segredo',
    VSCODE_GIT_ASKPASS_NODE: 'code',
    VSCODE_GIT_ASKPASS_MAIN: 'askpass-main.js',
    VSCODE_GIT_IPC_HANDLE: 'pipe',
    VSCODE_INJECTION: '1',
    GIT_ASKPASS: 'askpass.sh',
    VSCODE_EXTENSIONS: 'D:\\extensoes',
    PATH: 'x',
  })
  assert.deepEqual(limpo, { VSCODE_EXTENSIONS: 'D:\\extensoes', PATH: 'x' })

  // Fora do VS Code, o askpass e o terminal da pessoa ficam como estão.
  const daPessoa = { TERM_PROGRAM: 'iTerm.app', GIT_ASKPASS: 'meu-askpass', PATH: 'x' }
  assert.deepEqual(withoutVsCodeTerminalEnv(daPessoa), daPessoa)
})

test('lê dos arquivos de conexão só o nome do editor, sem o token em retorno nem em log', (t) => {
  const lockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-'))
  t.after(() => fs.rmSync(lockDir, { recursive: true, force: true }))
  const projeto = path.resolve(lockDir, 'Meu Código')
  const lock = (nome, dados) => fs.writeFileSync(path.join(lockDir, nome), typeof dados === 'string' ? dados : JSON.stringify(dados))
  lock('1.lock', '{"authToken":"TOKEN-SECRETO", quebrado')
  lock('2.lock', { ideName: 'Visual Studio Code', workspaceFolders: [projeto], pid: 10, authToken: 'TOKEN-SECRETO' })
  lock('3.lock', { ideName: 'Fechado', workspaceFolders: [path.resolve(lockDir, 'outro')], pid: 11, authToken: 'TOKEN-SECRETO' })

  const logs = []
  for (const metodo of ['log', 'info', 'warn', 'error']) t.mock.method(console, metodo, (...args) => logs.push(args))
  const vivos = (pid) => pid === 10

  assert.equal(findIdeForFolder(path.join(projeto, 'src'), { lockDir, isAlive: vivos }), 'Visual Studio Code')
  assert.equal(findIdeForFolder(`${projeto}-vizinho`, { lockDir, isAlive: vivos }), null)
  assert.equal(findIdeForFolder(path.resolve(lockDir, 'outro'), { lockDir, isAlive: vivos }), null)
  assert.equal(findIdeForFolder('', { lockDir }), null)
  assert.equal(findIdeForFolder(projeto, { lockDir: path.join(lockDir, 'nao-existe') }), null)
  assert.deepEqual(logs, [])
})
