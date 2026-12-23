'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const {
  assertLinksInsidePackage,
  assertMacSignature,
  captureWindowsAcl,
  assertNativeVaultAbsent,
  assertNativeVaultLoaded,
  assertSystemInstallAllowed,
  createCliLayout,
  isDisposableRunner,
  extractNativeErrors,
  findFilesRecursive,
  findPackagedAppRoot,
  findPackagedNativeAddons,
  findPackagedPtyNode,
  getArtifactKind,
  getPackagedResourcesPath,
  parseArgs,
  removePackagedNativeAddons,
  resolveReleaseArtifact,
  simulateQuarantine,
} = require('./release-smoke.cjs')
const { nativeAddonFileName } = require('../electron/core/native-loader.cjs')
const { runPackagedReleaseSmoke } = require('../electron/release-smoke.cjs')

test('parseArgs accepts an explicit release artifact and report', () => {
  assert.deepEqual(
    parseArgs([
      '--release-dir', 'out',
      '--artifact', 'out/Felixo-AI-Core.AppImage',
      '--report', 'out/smoke.json',
      '--timeout-ms', '5000',
      '--keep-temp',
    ]),
    {
      releaseDir: 'out',
      artifact: 'out/Felixo-AI-Core.AppImage',
      report: 'out/smoke.json',
      keepTemp: true,
      timeoutMs: 5000,
      simulateQuarantine: false,
      allowSystemInstall: false,
      requireNative: false,
    },
  )
})

test('assertMacSignature reprova pacote sem selo e requisito preso ao hash', () => {
  const codesign = (verify, requirement) => (_command, args) =>
    args[0] === '--verify'
      ? { status: verify, stdout: '', stderr: 'code has no resources but signature indicates they must be present' }
      : { status: 0, stdout: `${requirement}\n`, stderr: 'Executable=/x\n' }

  assert.throws(() => assertMacSignature('X.app', { run: codesign(1, '') }), /Assinatura inválida/)
  assert.throws(() => assertMacSignature('X.app', { run: codesign(0, '# designated => cdhash H"ab"') }), /hash desta versão/)
  assert.throws(() => assertMacSignature('X.app', { run: codesign(0, '') }), /ausente/)
  assert.deepEqual(assertMacSignature('X.app', { run: codesign(0, 'designated => identifier "a.b"') }), {
    verified: true,
    requirement: 'designated => identifier "a.b"',
  })
})

test('parseArgs aceita --require-native', () => {
  assert.equal(parseArgs(['--require-native']).requireNative, true)
})

test('acha e apaga o addon do cofre só em app.asar.unpacked, no nome do SO atual', () => {
  const resources = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-native-addon-'))
  try {
    const diretorio = path.join(resources, 'app.asar.unpacked', 'native', 'felixo-vault')
    const outroSo = path.join(diretorio, 'felixo-vault.plan9-mips.node')
    fs.mkdirSync(diretorio, { recursive: true })
    const daqui = path.join(diretorio, nativeAddonFileName())
    fs.writeFileSync(daqui, 'a')
    fs.writeFileSync(outroSo, 'b')

    assert.deepEqual(findPackagedNativeAddons(resources), [daqui])
    assert.deepEqual(removePackagedNativeAddons(resources), [daqui])
    assert.equal(fs.existsSync(daqui), false)
    assert.equal(fs.existsSync(outroSo), true)
    assert.throws(() => removePackagedNativeAddons(resources), /nao esta no pacote/)
  } finally {
    fs.rmSync(resources, { recursive: true, force: true })
  }
})

test('o gate do addon exige carregado com a ABI certa, e "ausente" quando ele foi apagado', () => {
  const ok = { carregado: true, motivo: 'carregado', abiVersion: 2, abiEsperada: 2 }
  assert.doesNotThrow(() => assertNativeVaultLoaded(ok))
  assert.throws(() => assertNativeVaultLoaded({ ...ok, carregado: false, motivo: 'ausente' }), /nao carregou.*ausente/)
  assert.throws(() => assertNativeVaultLoaded({ ...ok, abiVersion: 3 }), /nao carregou/)
  assert.throws(() => assertNativeVaultLoaded(undefined), /sem relatorio/)

  const ausente = { carregado: false, motivo: 'ausente', abiVersion: null, abiEsperada: 2 }
  assert.doesNotThrow(() => assertNativeVaultAbsent(ausente))
  assert.throws(() => assertNativeVaultAbsent(ok), /reserva em JS/)
  assert.throws(() => assertNativeVaultAbsent({ ...ausente, motivo: 'falha-ao-carregar: x' }), /reserva em JS/)
})

test('parseArgs aceita --simulate-quarantine', () => {
  const options = parseArgs(['--simulate-quarantine'])
  assert.equal(options.simulateQuarantine, true)
})

test('simulateQuarantine se declara não simulado fora do macOS', () => {
  if (process.platform === 'darwin') return
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-release-smoke-quarantine-'))
  try {
    const result = simulateQuarantine(temporaryRoot)
    assert.deepEqual(result, { simulated: false, reason: 'plataforma nao e macOS' })
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
})

test('findFilesRecursive acha todas as ocorrências aninhadas até o limite de profundidade', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-find-file-'))
  try {
    fs.mkdirSync(path.join(root, 'a', 'b'), { recursive: true })
    fs.mkdirSync(path.join(root, 'c'), { recursive: true })
    fs.writeFileSync(path.join(root, 'a', 'b', 'pty.node'), '')
    fs.writeFileSync(path.join(root, 'c', 'pty.node'), '')

    assert.deepEqual(
      findFilesRecursive(root, 'pty.node', 5).sort(),
      [path.join(root, 'a', 'b', 'pty.node'), path.join(root, 'c', 'pty.node')].sort(),
    )
    assert.deepEqual(findFilesRecursive(root, 'pty.node', 1), [path.join(root, 'c', 'pty.node')])
    assert.deepEqual(findFilesRecursive(root, 'nao-existe.node', 5), [])
    assert.deepEqual(findFilesRecursive(path.join(root, 'nao-existe'), 'pty.node', 5), [])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('o smoke reprova atalho que sai do pacote ou não leva a lugar nenhum', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-links-'))
  const app = path.join(base, 'App.app')
  // 'junction' dispensa privilégio no Windows; nos outros SOs o tipo é ignorado.
  const atalho = (alvo, nome) => fs.symlinkSync(alvo, path.join(app, nome), 'junction')
  try {
    fs.mkdirSync(path.join(app, 'Versions', 'A'), { recursive: true })
    fs.mkdirSync(path.join(base, 'maquina-da-build'))
    atalho(path.join(app, 'Versions', 'A'), path.join('Versions', 'Current'))
    assert.doesNotThrow(() => assertLinksInsidePackage(app))

    atalho(path.join(base, 'maquina-da-build'), 'fora')
    atalho(path.join(app, 'nao-existe'), 'quebrado')
    assert.throws(() => assertLinksInsidePackage(app), (error) => {
      assert.match(error.message, /^2 atalho/)
      assert.match(error.message, /fora -> /)
      assert.match(error.message, /quebrado -> /)
      return true
    })
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
})

/**
 * resources/ de um artefato com o node-pty desempacotado. `buildRelease`
 * simula o binário compilado localmente; sem ele, só existem os prebuilds que
 * o pacote npm do node-pty traz (o Windows passou a usar o prebuild).
 */
function criarResourcesComNodePty({ prebuilds, buildRelease = false }) {
  const resources = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pty-node-'))
  const nodePty = path.join(resources, 'app.asar.unpacked', 'node_modules', 'node-pty')
  for (const alvo of prebuilds) {
    fs.mkdirSync(path.join(nodePty, 'prebuilds', alvo), { recursive: true })
    fs.writeFileSync(path.join(nodePty, 'prebuilds', alvo, 'pty.node'), '')
    // Como no pacote real, só os prebuilds do Windows trazem o ConPTY.
    if (alvo.startsWith('win32-')) {
      fs.writeFileSync(path.join(nodePty, 'prebuilds', alvo, 'conpty.node'), '')
    }
  }
  if (buildRelease) {
    fs.mkdirSync(path.join(nodePty, 'build', 'Release'), { recursive: true })
    fs.writeFileSync(path.join(nodePty, 'build', 'Release', 'pty.node'), '')
  }
  return { resources, nodePty }
}

const PREBUILDS_DO_PACOTE = ['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64']

test('findPackagedPtyNode usa o prebuild do SO atual, não o primeiro da árvore', () => {
  // Regressão: a busca em profundidade/ordem alfabética achava
  // prebuilds/darwin-arm64/pty.node e registrava a ACL do binário do macOS.
  const { resources, nodePty } = criarResourcesComNodePty({ prebuilds: PREBUILDS_DO_PACOTE })
  try {
    assert.equal(
      findPackagedPtyNode(resources, { platform: 'win32', arch: 'x64' }),
      path.join(nodePty, 'prebuilds', 'win32-x64', 'pty.node'),
    )
    assert.equal(
      findPackagedPtyNode(resources, { platform: 'darwin', arch: 'arm64' }),
      path.join(nodePty, 'prebuilds', 'darwin-arm64', 'pty.node'),
    )
  } finally {
    fs.rmSync(resources, { recursive: true, force: true })
  }
})

test('findPackagedPtyNode prefere build/Release, como o carregador do node-pty', () => {
  const { resources, nodePty } = criarResourcesComNodePty({ prebuilds: PREBUILDS_DO_PACOTE, buildRelease: true })
  try {
    assert.equal(
      findPackagedPtyNode(resources, { platform: 'win32', arch: 'x64' }),
      path.join(nodePty, 'build', 'Release', 'pty.node'),
    )
  } finally {
    fs.rmSync(resources, { recursive: true, force: true })
  }
})

test('findPackagedPtyNode acha o conpty.node do SO atual — o binário que o Windows 10+ carrega por padrão', () => {
  const { resources, nodePty } = criarResourcesComNodePty({ prebuilds: PREBUILDS_DO_PACOTE })
  try {
    assert.equal(
      findPackagedPtyNode(resources, { platform: 'win32', arch: 'x64', filename: 'conpty.node' }),
      path.join(nodePty, 'prebuilds', 'win32-x64', 'conpty.node'),
    )
    // Não existe ConPTY fora do Windows: nada de pegar o de outro SO.
    assert.equal(findPackagedPtyNode(resources, { platform: 'darwin', arch: 'arm64', filename: 'conpty.node' }), null)
  } finally {
    fs.rmSync(resources, { recursive: true, force: true })
  }
})

test('findPackagedPtyNode não troca por binário de outro SO quando falta o do SO atual', () => {
  const { resources } = criarResourcesComNodePty({ prebuilds: ['darwin-arm64', 'darwin-x64', 'win32-arm64'] })
  try {
    assert.equal(findPackagedPtyNode(resources, { platform: 'win32', arch: 'x64' }), null)
    assert.equal(findPackagedPtyNode(resources, { platform: 'linux', arch: 'x64' }), null)
  } finally {
    fs.rmSync(resources, { recursive: true, force: true })
  }
})

test('captureWindowsAcl se ausente do resources não quebra fora do Windows', () => {
  if (process.platform === 'win32') return
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-acl-'))
  try {
    const result = captureWindowsAcl(root, path.join(root, 'app.exe'))
    // icacls não existe fora do Windows: entries fica vazio porque
    // executablePath não existe e conpty.node não foi encontrado — a função
    // não lança, só reporta o que achou.
    assert.equal(result.conptyNodeFound, false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('finds the packaged app root without depending on the host output folder name', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-release-smoke-test-'))
  try {
    const appRoot = path.join(temporaryRoot, 'linux-unpacked')
    const npmCli = path.join(
      appRoot,
      'resources',
      'npm-runtime',
      'npm',
      'bin',
      'npm-cli.js',
    )
    fs.mkdirSync(path.dirname(npmCli), { recursive: true })
    fs.writeFileSync(npmCli, '', 'utf8')

    assert.equal(findPackagedAppRoot(temporaryRoot), appRoot)
    assert.equal(resolveReleaseArtifact({ releaseDir: temporaryRoot }), appRoot)
    assert.equal(getArtifactKind(appRoot), 'unpacked')
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
})

test('resolves macOS resources below the .app bundle', () => {
  assert.equal(
    getPackagedResourcesPath('/tmp/Felixo AI Core.app'),
    path.join('/tmp/Felixo AI Core.app', 'Contents', 'Resources'),
  )
})

test('creates the platform-specific managed CLI layout', () => {
  const installRoot = path.resolve('felixo-cli-smoke')
  for (const [platformName, packagesRoot, packagesBin] of [
    ['win32', installRoot, installRoot],
    ['darwin', path.join(installRoot, 'lib'), path.join(installRoot, 'bin')],
  ]) {
    const layout = createCliLayout(installRoot, platformName)

    assert.equal(layout.root, installRoot)
    assert.equal(layout.packagesRoot, packagesRoot)
    assert.equal(layout.packagesBin, packagesBin)
    assert.equal(layout.runtimeBin, path.join(installRoot, 'runtime-bin'))
  }
})

test('prefers the host-compatible Linux x86_64 alias over arm64', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-release-artifact-test-'))
  try {
    const extension = process.platform === 'win32'
      ? '.exe'
      : process.platform === 'darwin'
        ? '.dmg'
        : '.AppImage'
    const hostArch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
    const hostArtifact = path.join(
      temporaryRoot,
      `Felixo-AI-Core-0.1.1-${process.platform}-${hostArch}${extension}`,
    )
    const foreignArtifact = path.join(
      temporaryRoot,
      `Felixo-AI-Core-0.1.1-${process.platform}-${hostArch === 'arm64' ? 'x86_64' : 'arm64'}${extension}`,
    )
    fs.writeFileSync(hostArtifact, '')
    fs.writeFileSync(foreignArtifact, '')

    assert.equal(
      path.basename(resolveReleaseArtifact({ releaseDir: temporaryRoot, allowSystemInstall: true })),
      path.basename(hostArtifact),
    )
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
})

test('records only native loading diagnostics', () => {
  assert.deepEqual(
    extractNativeErrors([
      'ordinary application output',
      'Error: The module did not self-register',
      'node-pty: failed to load native binding',
      'another ordinary line',
    ].join('\n')),
    [
      'Error: The module did not self-register',
      'node-pty: failed to load native binding',
    ],
  )
})

function simulateContextReads(script, contextFilesDir) {
  const readCalls = [...script.matchAll(/ context read "(.+)"/g)].map((match) => match[1])
  let output = ''
  for (const name of readCalls) {
    const filePath = path.join(contextFilesDir, name)
    if (fs.existsSync(filePath)) {
      output += fs.readFileSync(filePath, 'utf8')
    } else {
      output += `Artefato de contexto não encontrado: ${name}. Não substitua por outro artefato; informe este nome e o erro exato.\n`
    }
  }
  return `${output}FELIXO_RELEASE_CONTEXT_DONE\n`
}

test('packaged app smoke uses the real-process status contract', async () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-release-smoke-app-test-'))
  const statusFile = path.join(temporaryRoot, 'status.json')
  const userData = path.join(temporaryRoot, 'user-data')

  // `runPackagedReleaseSmoke` reusa o mesmo manager para duas fases — o PTY
  // cru e a entrega de contexto — cada uma com o seu próprio marcador de
  // conclusão. Para a fase de contexto, o fake lê os arquivos reais gravados
  // em `userData/context-deliveries` (o mesmo caminho que `writeContextFile`
  // usou) em vez de ecoar um texto fixo: prova que o teste de contrato segue
  // amarrado ao conteúdo real, e não a uma string fabricada de propósito. A
  // profundidade byte-a-byte plena mora em `electron/release-smoke.test.cjs`,
  // que roda o shim de verdade.
  class FakePtyManager {
    spawn(sessionId, options) {
      const isContextSession = sessionId.startsWith('release-smoke-context-')
      queueMicrotask(() => {
        if (isContextSession) {
          options.onData(this.contextOutput || '')
        } else {
          options.onData('FELIXO_RELEASE_PTY_OK\r\n')
        }
        options.onExit({ exitCode: 0 })
      })
    }

    write(sessionId, script) {
      if (sessionId.startsWith('release-smoke-context-')) {
        this.contextOutput = simulateContextReads(script, path.join(userData, 'context-deliveries'))
      }
      return true
    }

    aguardarEscritas() {
      return Promise.resolve()
    }

    killAll() {}
  }

  try {
    const status = await runPackagedReleaseSmoke({
      app: {
        isPackaged: true,
        getVersion: () => '0.1.999',
        getPath: () => userData,
      },
      statusFile,
      PtyManager: FakePtyManager,
      rendererSmoke: async () => ({ ok: true, violations: [] }),
      nativeVault: () => ({ carregado: false, motivo: 'ausente', abiVersion: null, abiEsperada: 2 }),
    })

    assert.equal(status.nativeVault.motivo, 'ausente')
    assert.equal(status.appVersion, '0.1.999')
    assert.equal(status.rendererCsp.ok, true)
    assert.equal(status.userDataWritable, true)
    assert.equal(status.pty.ok, true)
    assert.equal(status.contextDelivery.ok, true)
    assert.equal(status.contextDelivery.files.length, 2)
    assert.ok(status.contextDelivery.files.every((file) => file.readExactly === true))
    assert.equal(status.contextDelivery.missingArtifactReported, true)
    assert.equal(JSON.parse(fs.readFileSync(statusFile, 'utf8')).pty.marker, 'FELIXO_RELEASE_PTY_OK')
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
})

test('fora do CI o instalador NSIS é recusado: ele registraria a cópia de teste como a instalação real', () => {
  assert.throws(() => assertSystemInstallAllowed('nsis', false), /win-unpacked/)
  assert.doesNotThrow(() => assertSystemInstallAllowed('nsis', true))
  assert.doesNotThrow(() => assertSystemInstallAllowed('appimage', false))
  assert.equal(isDisposableRunner({ CI: 'true', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }), true)
  assert.equal(isDisposableRunner({ CI: 'true', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'self-hosted' }), false)
  assert.equal(isDisposableRunner({ CI: 'true' }), false, 'CI=true num PC de uso não autoriza instalar')
  assert.equal(isDisposableRunner({}), false)
})

test('sem permissão de instalar, a escolha automática pula o .exe NSIS e usa a pasta desempacotada', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-release-smoke-test-'))
  try {
    fs.writeFileSync(path.join(temporaryRoot, 'Felixo-AI-Core-0.1.1-win-x64.exe'), '')
    const appRoot = path.join(temporaryRoot, 'win-unpacked')
    const npmCli = path.join(appRoot, 'resources', 'npm-runtime', 'npm', 'bin', 'npm-cli.js')
    fs.mkdirSync(path.dirname(npmCli), { recursive: true })
    fs.writeFileSync(npmCli, '', 'utf8')

    if (process.platform === 'win32') {
      assert.equal(resolveReleaseArtifact({ releaseDir: temporaryRoot, allowSystemInstall: false }), appRoot)
      assert.equal(
        path.basename(resolveReleaseArtifact({ releaseDir: temporaryRoot, allowSystemInstall: true })),
        'Felixo-AI-Core-0.1.1-win-x64.exe',
      )
    } else {
      // Em Linux/macOS o .exe nem é instalador da plataforma: sempre a pasta.
      assert.equal(resolveReleaseArtifact({ releaseDir: temporaryRoot, allowSystemInstall: false }), appRoot)
    }
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
})
