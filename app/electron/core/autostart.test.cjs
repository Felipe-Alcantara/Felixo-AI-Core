'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const test = require('node:test')

const {
  buildDesktopFileContent,
  getAutoStartStatus,
  getLinuxAutostartDesktopPath,
  refreshLinuxAutostart,
  setAutoStartEnabled,
} = require('./autostart.cjs')

/** Fake filesystem em memória, isolado por teste. */
function fakeFileSystem() {
  const files = new Map()
  return {
    files,
    mkdirSync: () => {},
    writeFileSync: (filePath, content) => files.set(filePath, content),
    accessSync: (filePath) => {
      if (!files.has(filePath)) {
        const error = new Error('ENOENT')
        error.code = 'ENOENT'
        throw error
      }
    },
    rmSync: (filePath) => {
      files.delete(filePath)
    },
    existsSync: (filePath) => files.has(filePath),
    readFileSync: (filePath) => {
      if (!files.has(filePath)) throw new Error('ENOENT')
      return files.get(filePath)
    },
    realpathSync: (filePath) => filePath,
    statSync: (filePath) => ({ isFile: () => files.has(filePath) }),
  }
}

/** O app rodando de um AppImage montado em /tmp, como o runtime o entrega. */
function fromAppImage(name = 'Felixo-AI-Core-1.0.0.AppImage') {
  const fileSystem = fakeFileSystem()
  const appImage = `/home/pessoa/Apps/${name}`
  fileSystem.files.set(appImage, 'binário')
  return {
    appImage,
    options: {
      platformName: 'linux',
      homeDir: '/home/pessoa',
      environment: { APPIMAGE: appImage, APPDIR: '/tmp/.mount_Felixo' },
      execPath: '/tmp/.mount_Felixo/felixo-ai-core',
      temporaryDirs: ['/tmp'],
      realpath: (value) => value,
      fileSystem,
    },
  }
}

const AUTOSTART_FILE = '/home/pessoa/.config/autostart/felixo-ai-core.desktop'

test('getAutoStartStatus: Windows/macOS refletem o que a API do Electron devolve', () => {
  const win32Ligado = getAutoStartStatus({ platformName: 'win32', getLoginItemSettings: () => ({ openAtLogin: true }) })
  assert.deepEqual(win32Ligado, { supported: true, enabled: true })

  const darwinDesligado = getAutoStartStatus({ platformName: 'darwin', getLoginItemSettings: () => ({ openAtLogin: false }) })
  assert.deepEqual(darwinDesligado, { supported: true, enabled: false })
})

test('getAutoStartStatus: sem getLoginItemSettings injetada, devolve suportado mas desligado (não quebra)', () => {
  const resultado = getAutoStartStatus({ platformName: 'win32' })
  assert.deepEqual(resultado, { supported: true, enabled: false })
})

test('setAutoStartEnabled: Windows/macOS chamam a API real com o valor certo', () => {
  const chamadas = []
  const resultadoLigar = setAutoStartEnabled({
    enabled: true,
    platformName: 'win32',
    setLoginItemSettings: (settings) => chamadas.push(settings),
  })
  assert.deepEqual(resultadoLigar, { ok: true, supported: true, enabled: true })
  assert.deepEqual(chamadas, [{ openAtLogin: true }])

  const resultadoDesligar = setAutoStartEnabled({
    enabled: false,
    platformName: 'darwin',
    setLoginItemSettings: (settings) => chamadas.push(settings),
  })
  assert.deepEqual(resultadoDesligar, { ok: true, supported: true, enabled: false })
  assert.deepEqual(chamadas[1], { openAtLogin: false })
})

test('setAutoStartEnabled: erro da API do Electron não derruba o app, devolve mensagem', () => {
  const resultado = setAutoStartEnabled({
    enabled: true,
    platformName: 'win32',
    setLoginItemSettings: () => {
      throw new Error('permissão negada pelo SO')
    },
  })
  assert.equal(resultado.ok, false)
  assert.equal(resultado.supported, true)
  assert.match(resultado.message, /permissão negada/)
})

test('setAutoStartEnabled: sem setLoginItemSettings injetada, devolve erro claro em vez de lançar', () => {
  const resultado = setAutoStartEnabled({ enabled: true, platformName: 'win32' })
  assert.equal(resultado.ok, false)
  assert.equal(resultado.supported, true)
})

test('plataforma desconhecida (nem darwin/win32/linux): não suportado, sem quebrar', () => {
  assert.deepEqual(getAutoStartStatus({ platformName: 'freebsd' }), { supported: false, enabled: false })
  const resultado = setAutoStartEnabled({ enabled: true, platformName: 'freebsd' })
  assert.equal(resultado.ok, false)
  assert.equal(resultado.supported, false)
})

test('getLinuxAutostartDesktopPath respeita XDG_CONFIG_HOME, cai pra ~/.config sem ele', () => {
  const comXdg = getLinuxAutostartDesktopPath({ homeDir: '/home/pessoa', environment: { XDG_CONFIG_HOME: '/dados/config' } })
  assert.equal(comXdg, '/dados/config/autostart/felixo-ai-core.desktop')

  const semXdg = getLinuxAutostartDesktopPath({ homeDir: '/home/pessoa', environment: {} })
  assert.equal(semXdg, '/home/pessoa/.config/autostart/felixo-ai-core.desktop')
})

test('buildDesktopFileContent gera um Desktop Entry válido, com o Exec entre aspas', () => {
  const conteudo = buildDesktopFileContent('/opt/Felixo AI Core/felixo-ai-core')
  assert.match(conteudo, /^\[Desktop Entry\]/)
  assert.match(conteudo, /Type=Application/)
  assert.match(conteudo, /Name=Felixo AI Core/)
  assert.match(conteudo, /Exec="\/opt\/Felixo AI Core\/felixo-ai-core"/)
  assert.match(conteudo, /Terminal=false/)
})

test('Linux: getAutoStartStatus lê se o .desktop existe, sem tocar na API do Electron', () => {
  const fileSystem = fakeFileSystem()
  const desligado = getAutoStartStatus({ platformName: 'linux', homeDir: '/home/pessoa', environment: {}, fileSystem })
  assert.deepEqual(desligado, { supported: true, enabled: false })

  fileSystem.files.set('/home/pessoa/.config/autostart/felixo-ai-core.desktop', 'conteudo qualquer')
  const ligado = getAutoStartStatus({ platformName: 'linux', homeDir: '/home/pessoa', environment: {}, fileSystem })
  assert.deepEqual(ligado, { supported: true, enabled: true })
})

test('Linux: setAutoStartEnabled(true) escreve o .desktop com o Exec certo; (false) apaga', () => {
  const fileSystem = fakeFileSystem()

  const ligar = setAutoStartEnabled({
    enabled: true,
    platformName: 'linux',
    execPath: '/opt/Felixo AI Core/felixo-ai-core',
    homeDir: '/home/pessoa',
    environment: {},
    fileSystem,
  })
  assert.deepEqual(ligar, { ok: true, supported: true, enabled: true })
  const caminho = '/home/pessoa/.config/autostart/felixo-ai-core.desktop'
  assert.equal(fileSystem.files.has(caminho), true)
  assert.match(fileSystem.files.get(caminho), /Exec="\/opt\/Felixo AI Core\/felixo-ai-core"/)

  const desligar = setAutoStartEnabled({
    enabled: false,
    platformName: 'linux',
    homeDir: '/home/pessoa',
    environment: {},
    fileSystem,
  })
  assert.deepEqual(desligar, { ok: true, supported: true, enabled: false })
  assert.equal(fileSystem.files.has(caminho), false)
})

test('Linux: ligar sem execPath recusa com mensagem clara, não escreve arquivo nenhum', () => {
  const fileSystem = fakeFileSystem()
  const resultado = setAutoStartEnabled({
    enabled: true,
    platformName: 'linux',
    homeDir: '/home/pessoa',
    environment: {},
    fileSystem,
  })
  assert.equal(resultado.ok, false)
  assert.equal(resultado.supported, true)
  assert.equal(fileSystem.files.size, 0)
})

test('Linux: erro de I/O (ex.: permissão) não derruba o app, devolve mensagem', () => {
  const fileSystem = fakeFileSystem()
  fileSystem.writeFileSync = () => {
    throw new Error('EACCES: permissão negada')
  }
  const resultado = setAutoStartEnabled({
    enabled: true,
    platformName: 'linux',
    execPath: '/opt/felixo-ai-core',
    homeDir: '/home/pessoa',
    environment: {},
    fileSystem,
  })
  assert.equal(resultado.ok, false)
  assert.match(resultado.message, /EACCES/)
})

test('Linux, AppImage: o login abre o arquivo .AppImage, não a montagem que some, e sem aviso de pasta temporária', () => {
  const { appImage, options } = fromAppImage()

  assert.equal(setAutoStartEnabled({ ...options, enabled: true }).ok, true)
  assert.equal(options.fileSystem.files.get(AUTOSTART_FILE), buildDesktopFileContent(appImage))
  assert.deepEqual(getAutoStartStatus(options), { supported: true, enabled: true })
})

test('Linux: um APPIMAGE herdado de outro programa não vira o Exec do Felixo instalado', () => {
  const { options } = fromAppImage('Outro-Editor.AppImage')
  const execPath = '/opt/Felixo AI Core/felixo-ai-core'

  setAutoStartEnabled({ ...options, execPath, enabled: true })

  assert.equal(options.fileSystem.files.get(AUTOSTART_FILE), buildDesktopFileContent(execPath))
})

test('Linux: depois de o AppImage mudar de nome na atualização, o login é regravado; arquivo alheio fica', () => {
  const { appImage, options } = fromAppImage('Felixo-AI-Core-1.0.1.AppImage')
  const { files } = options.fileSystem
  const old = '/home/pessoa/Apps/Felixo-AI-Core-1.0.0.AppImage'

  assert.equal(refreshLinuxAutostart(options), false, 'sem login ligado, nada é criado')
  assert.equal(files.has(AUTOSTART_FILE), false)

  files.set(AUTOSTART_FILE, buildDesktopFileContent(old))
  assert.equal(refreshLinuxAutostart(options), true)
  assert.equal(files.get(AUTOSTART_FILE), buildDesktopFileContent(appImage))
  assert.equal(refreshLinuxAutostart(options), false, 'o alvo existe: nada a fazer')

  const handmade = `[Desktop Entry]\nExec="${old}"\nX-Meu=1\n`
  files.set(AUTOSTART_FILE, handmade)
  assert.equal(refreshLinuxAutostart(options), false)
  assert.equal(files.get(AUTOSTART_FILE), handmade)
})

const { isInsideTemporaryDirectory } = require('./autostart.cjs')
// Caso real do Windows: os.tmpdir() vem com nome curto 8.3 e o exe com o
// nome longo. O realpath falso faz o papel do realpathSync.native.
const realpath = (value) => value.replace('PESSOA~1', 'Pessoa Exemplo')
const temporaryDirs = [String.raw`C:\Users\PESSOA~1\AppData\Local\Temp`]
const smokeExe = String.raw`C:\Users\Pessoa Exemplo\AppData\Local\Temp\felixo-release-smoke-4pap4S\installed\Felixo AI Core\Felixo AI Core.exe`
const installedExe = String.raw`C:\Users\Pessoa Exemplo\AppData\Local\Programs\Felixo AI Core\Felixo AI Core.exe`
const win = { platformName: 'win32', temporaryDirs, realpath }

test('pasta temporária: reconhece a cópia de smoke em %TEMP% mesmo com nome curto 8.3 e caixa diferente', () => {
  assert.equal(isInsideTemporaryDirectory(smokeExe, win), true)
  assert.equal(isInsideTemporaryDirectory(smokeExe.toUpperCase(), win), true)
  assert.equal(isInsideTemporaryDirectory(installedExe, win), false)
})

test('pasta temporária: não confunde uma pasta irmã que só começa com o mesmo nome', () => {
  assert.equal(
    isInsideTemporaryDirectory(String.raw`C:\Users\Pessoa Exemplo\AppData\Local\TempoReal\app.exe`, win),
    false,
  )
})

test('pasta temporária: recusa ligar o autostart a partir da pasta temporária, sem chamar a API do sistema', () => {
  let called = false
  const result = setAutoStartEnabled({
    enabled: true,
    execPath: smokeExe,
    setLoginItemSettings: () => { called = true },
    ...win,
  })
  assert.equal(result.ok, false)
  assert.equal(called, false)
  assert.match(result.message, /pasta temporária/)
})

test('pasta temporária: desligar continua permitido, para limpar um item de login antigo', () => {
  let received = null
  const result = setAutoStartEnabled({
    enabled: false,
    execPath: smokeExe,
    setLoginItemSettings: (settings) => { received = settings },
    ...win,
  })
  assert.equal(result.ok, true)
  assert.deepEqual(received, { openAtLogin: false })
})

test('pasta temporária: o status avisa quando o app atual roda de pasta temporária', () => {
  const status = getAutoStartStatus({ ...win, execPath: smokeExe, getLoginItemSettings: () => ({ openAtLogin: true }) })
  assert.equal(status.enabled, true)
  assert.match(status.warning, /pasta temporária/)
  const installed = getAutoStartStatus({ ...win, execPath: installedExe, getLoginItemSettings: () => ({ openAtLogin: true }) })
  assert.equal(installed.warning, undefined)
})
