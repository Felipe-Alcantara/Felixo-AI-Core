'use strict'

/**
 * Validate a release artifact on the OS that built it.
 *
 * The script installs/extracts the real artifact into a disposable directory,
 * starts the packaged executable in `--release-smoke` mode, and then uses the
 * npm runtime shipped in that same artifact to install and update a local CLI
 * fixture. No system-wide package or user profile is touched.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { ensureManagedCliRuntime } = require('../electron/services/managed-cli-runtime.cjs')
const { findPackagedElectronDir, runInstallerKillSmoke } = require('./installer-kill-smoke.cjs')
const { nativeAddonFileName } = require('../electron/core/native-loader.cjs')
const { removeTreeSync } = require('./build-output.cjs')

const CLI_PACKAGE_NAME = 'felixo-release-smoke-cli'
const CLI_COMMAND_NAME = 'felixo-release-smoke-cli'
const SMOKE_TIMEOUT_MS = 120_000
const PTY_MARKER = 'FELIXO_RELEASE_PTY_OK'

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  const releaseDir = path.resolve(options.releaseDir)
  const reportPath = path.resolve(
    options.report || path.join(releaseDir, `release-smoke-${process.platform}.json`),
  )
  const report = createEmptyReport()
  let temporaryRoot = null

  try {
    const allowSystemInstall = options.allowSystemInstall || isDisposableRunner()
    const artifactPath = resolveReleaseArtifact({
      releaseDir,
      explicitArtifact: options.artifact,
      allowSystemInstall,
    })
    report.artifact = {
      name: path.basename(artifactPath),
      kind: getArtifactKind(artifactPath),
      bytes: measurePath(artifactPath),
    }

    temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-release-smoke-'))
    const prepared = prepareArtifact({ artifactPath, temporaryRoot, allowSystemInstall })
    report.installMode = prepared.installMode
    report.installed = {
      name: path.basename(prepared.appRoot),
      bytes: measurePath(prepared.appRoot),
    }
    assertLinksInsidePackage(prepared.appRoot)

    // Antes de qualquer passo que mexa no pacote: o smoke do cofre apaga o addon.
    if (process.platform === 'darwin') {
      report.signature = verifyMacSignatures({ releaseDir, artifactPath, prepared, temporaryRoot })
    }

    if (options.simulateQuarantine) {
      report.gatekeeper = simulateQuarantine(prepared.appRoot)
    }

    if (process.platform === 'win32') {
      report.acl = captureWindowsAcl(prepared.resourcesPath, prepared.executable)
    }

    const appResult = await runPackagedApp({
      appRoot: prepared.appRoot,
      executable: prepared.executable,
      temporaryRoot,
      timeoutMs: options.timeoutMs,
    })
    report.startupMs = appResult.startupMs
    report.pty = appResult.status.pty
    report.contextDelivery = appResult.status.contextDelivery
    report.rendererCsp = appResult.status.rendererCsp
    report.nativeErrors = appResult.nativeErrors
    report.appVersion = appResult.status.appVersion
    report.nativeVault = { comAddon: appResult.status.nativeVault ?? null, semAddon: null }

    if (options.requireNative) {
      // Release: o addon veio no pacote e carregou com a ABI certa...
      assertNativeVaultLoaded(appResult.status.nativeVault)
      // ...e o app ainda sobe (PTY, contexto, CSP) com o addon apagado do pacote.
      removePackagedNativeAddons(prepared.resourcesPath)
      let semAddon
      try {
        semAddon = await runPackagedApp({
          appRoot: prepared.appRoot,
          executable: prepared.executable,
          temporaryRoot,
          timeoutMs: options.timeoutMs,
        })
      } catch (error) {
        report.nativeVault.semAddon = error?.status?.nativeVault ?? null
        throw error
      }
      report.nativeVault.semAddon = semAddon.status.nativeVault ?? null
      assertNativeVaultAbsent(semAddon.status.nativeVault)
    }

    report.npmRuntime = await runBundledNpmSmoke({
      appRoot: prepared.appRoot,
      executable: prepared.executable,
      resourcesPath: prepared.resourcesPath,
      temporaryRoot,
      timeoutMs: options.timeoutMs,
    })

    // Cancelar e expirar a instalação pelo app empacotado não pode deixar processo
    // para trás (PR #84, `core/process-tree.cjs`): é o único lugar onde isso é
    // exercitado contra o `app.asar` e o npm do pacote, nos três sistemas.
    const installerKillTarget = {
      executable: prepared.executable,
      electronDir: findPackagedElectronDir(prepared.resourcesPath),
      npmCliPath: path.join(prepared.resourcesPath, 'npm-runtime', 'npm', 'bin', 'npm-cli.js'),
      temporaryRoot,
      timeoutMs: options.timeoutMs,
    }
    report.installerKill = await runInstallerKillSmoke(installerKillTarget)
    // Controle negativo: matar só o npm TEM de deixar órfão, senão o "0 sobreviventes"
    // acima pode ser a sonda cega neste sistema.
    report.installerKillControl = await runInstallerKillSmoke({
      ...installerKillTarget,
      control: true,
      scenarios: ['cancel'],
    })
    report.result = 'passed'
  } catch (error) {
    report.result = 'failed'
    report.error = sanitizeDiagnostic(error, temporaryRoot)
    report.nativeErrors = uniqueStrings([
      ...report.nativeErrors,
      ...(Array.isArray(error?.nativeErrors) ? error.nativeErrors : []),
    ])
    // O app pode ter escrito pty/contextDelivery no arquivo de status antes
    // de sair com falha — sem isto, um diagnóstico como o
    // `rawOutputPreview` da entrega de catálogo nunca chega ao relatório
    // publicado quando é justamente uma falha que precisamos investigar.
    if (error?.status?.pty) report.pty = error.status.pty
    if (error?.status?.contextDelivery) report.contextDelivery = error.status.contextDelivery
    if (error?.status?.rendererCsp) report.rendererCsp = error.status.rendererCsp
    if (error?.status?.nativeVault && !report.nativeVault) {
      report.nativeVault = { comAddon: error.status.nativeVault, semAddon: null }
    }
    if (error?.status?.appVersion) report.appVersion = error.status.appVersion
    // Mesma razão: o veredito por cenário (quem sobrou, em quanto tempo) é o que
    // diz se o kill falhou ou se a árvore nem foi observada.
    if (error?.installerKill) {
      report[error.installerKill.control ? 'installerKillControl' : 'installerKill'] = error.installerKill
    }
  } finally {
    if (temporaryRoot && !options.keepTemp) {
      removeTemporaryDirectory(temporaryRoot)
    }
  }

  writeReport(reportPath, report)
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)

  if (report.result !== 'passed') {
    process.exitCode = 1
  }

  return report
}

function parseArgs(argv) {
  const options = {
    releaseDir: 'release',
    artifact: null,
    report: null,
    keepTemp: false,
    timeoutMs: SMOKE_TIMEOUT_MS,
    simulateQuarantine: false,
    allowSystemInstall: false,
    requireNative: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]

    if (argument === '--require-native') {
      options.requireNative = true
      continue
    }

    if (argument === '--keep-temp') {
      options.keepTemp = true
      continue
    }

    if (argument === '--allow-system-install') {
      options.allowSystemInstall = true
      continue
    }

    if (argument === '--simulate-quarantine') {
      options.simulateQuarantine = true
      continue
    }

    if (['--release-dir', '--artifact', '--report', '--timeout-ms'].includes(argument)) {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        throw new Error(`${argument} exige um valor.`)
      }

      index += 1
      if (argument === '--release-dir') options.releaseDir = value
      if (argument === '--artifact') options.artifact = value
      if (argument === '--report') options.report = value
      if (argument === '--timeout-ms') {
        const timeoutMs = Number(value)
        if (!Number.isFinite(timeoutMs) || timeoutMs < 1_000) {
          throw new Error('--timeout-ms precisa ser um numero >= 1000.')
        }
        options.timeoutMs = Math.floor(timeoutMs)
      }
      continue
    }

    throw new Error(`Argumento desconhecido: ${argument}`)
  }

  return options
}

function createEmptyReport() {
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    appVersion: null,
    installMode: null,
    artifact: null,
    installed: null,
    signature: null,
    gatekeeper: null,
    acl: null,
    startupMs: null,
    pty: null,
    contextDelivery: null,
    rendererCsp: null,
    nativeVault: null,
    npmRuntime: null,
    installerKill: null,
    installerKillControl: null,
    nativeErrors: [],
    result: 'failed',
    error: null,
  }
}

/**
 * Runner descartável do GitHub: instalar de verdade (registro do sistema,
 * atalhos) não tem custo, porque a máquina é jogada fora depois. `CI=true` não
 * serve de prova: é comum exportá-lo no PC de uso para calar ferramentas, e um
 * runner próprio (self-hosted) também não é jogado fora.
 */
function isDisposableRunner(environment = process.env) {
  return environment.GITHUB_ACTIONS === 'true' && environment.RUNNER_ENVIRONMENT === 'github-hosted'
}

/**
 * No Windows o instalador NSIS não é "só extrair": com o mesmo appId do app
 * real ele grava a desinstalação e o InstallLocation no registro (em HKLM se o
 * shell estiver elevado), cria atalhos no Menu Iniciar e na Área de Trabalho e
 * passa a ser A instalação que o auto-update atualiza. Foi assim que um smoke
 * local de 02/09/2026 virou o app de uso diário rodando de %TEMP%, com o
 * "iniciar com o sistema" apontando para lá. Fora do CI, só com pedido
 * explícito; o caminho local é a pasta `win-unpacked`.
 */
function assertSystemInstallAllowed(kind, allowSystemInstall) {
  if (kind === 'nsis' && !allowSystemInstall) {
    throw new Error(
      'O instalador NSIS registraria esta cópia de teste como a instalação do Felixo nesta máquina (registro, atalhos e auto-update). Fora do CI, rode o smoke contra a pasta win-unpacked (--artifact release/win-unpacked) ou passe --allow-system-install numa máquina descartável.',
    )
  }
}

function resolveReleaseArtifact({ releaseDir, explicitArtifact, allowSystemInstall = isDisposableRunner() }) {
  if (explicitArtifact) {
    const candidate = path.resolve(explicitArtifact)
    if (!pathExists(candidate)) {
      throw new Error(`Artefato nao encontrado: ${path.basename(candidate)}`)
    }
    return candidate
  }

  if (!fs.existsSync(releaseDir)) {
    throw new Error(`Diretorio de release nao encontrado: ${path.basename(releaseDir)}`)
  }

  const entries = fs.readdirSync(releaseDir, { withFileTypes: true })
  const installer = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(releaseDir, entry.name))
    .filter(isPlatformInstaller)
    // Sem permissão para instalar no sistema, o NSIS nem entra na escolha
    // automática: a pasta desempacotada vence.
    .filter((candidate) => allowSystemInstall || getArtifactKind(candidate) !== 'nsis')
    .sort(compareArtifacts)[0]

  if (installer) return installer

  const unpacked = findPackagedAppRoot(releaseDir)
  if (unpacked) return unpacked

  throw new Error(`Nenhum artefato empacotado encontrado em ${path.basename(releaseDir)}.`)
}

function isPlatformInstaller(candidate) {
  const name = path.basename(candidate).toLowerCase()
  if (name.includes('uninstaller')) return false

  if (process.platform === 'win32') return name.endsWith('.exe')
  if (process.platform === 'darwin') return name.endsWith('.dmg') || name.endsWith('.zip')
  return name.endsWith('.appimage')
}

function compareArtifacts(left, right) {
  const preferredArch = process.arch === 'arm64' ? 'arm64' : 'x64'
  const leftPreferred = hasArchitecture(left, preferredArch)
  const rightPreferred = hasArchitecture(right, preferredArch)

  if (leftPreferred !== rightPreferred) return leftPreferred ? -1 : 1
  return left.localeCompare(right)
}

function hasArchitecture(candidate, architecture) {
  const name = path.basename(candidate).toLowerCase()
  const aliases = architecture === 'arm64'
    ? ['arm64']
    : ['x64', 'x86_64', 'amd64']
  return aliases.some((alias) => new RegExp(`(?:^|[-_.])${alias}(?:[-_.]|$)`).test(name))
}

function getArtifactKind(candidate) {
  if (fs.statSync(candidate).isDirectory()) return 'unpacked'

  const extension = path.extname(candidate).toLowerCase()
  return extension === '.appimage'
    ? 'appimage'
    : extension === '.dmg'
      ? 'dmg'
      : extension === '.zip'
        ? 'zip'
        : extension === '.exe'
          ? 'nsis'
          : extension.slice(1) || 'file'
}

function prepareArtifact({ artifactPath, temporaryRoot, allowSystemInstall = isDisposableRunner() }) {
  if (fs.statSync(artifactPath).isDirectory()) {
    return createPreparedArtifact(findPackagedAppRoot(artifactPath) || artifactPath, 'unpacked')
  }

  const kind = getArtifactKind(artifactPath)

  if (kind === 'appimage') {
    makeExecutable(artifactPath)
    runChecked(artifactPath, ['--appimage-extract'], { cwd: temporaryRoot })
    const appRoot = findPackagedAppRoot(path.join(temporaryRoot, 'squashfs-root'))
    if (!appRoot) {
      throw new Error('O AppImage nao produziu uma arvore empacotada reconhecivel.')
    }
    return createPreparedArtifact(appRoot, 'appimage')
  }

  if (kind === 'dmg') {
    return prepareDmgArtifact({ artifactPath, temporaryRoot })
  }

  if (kind === 'zip') {
    runChecked('ditto', ['-x', '-k', artifactPath, temporaryRoot], { cwd: temporaryRoot })
    const appRoot = findPackagedAppRoot(temporaryRoot)
    if (!appRoot) throw new Error('O ZIP do macOS nao produziu um .app reconhecivel.')
    return createPreparedArtifact(appRoot, 'zip')
  }

  if (kind === 'nsis') {
    assertSystemInstallAllowed(kind, allowSystemInstall)
    const installRoot = path.join(temporaryRoot, 'installed')
    fs.mkdirSync(installRoot, { recursive: true })
    runChecked(artifactPath, ['/S', `/D=${installRoot}`], {
      cwd: temporaryRoot,
      windowsHide: true,
    })
    const appRoot = findPackagedAppRoot(installRoot)
    if (!appRoot) throw new Error('O instalador NSIS nao produziu um app reconhecivel.')
    return createPreparedArtifact(appRoot, 'nsis')
  }

  throw new Error(`Tipo de artefato nao suportado: ${kind}`)
}

function prepareDmgArtifact({ artifactPath, temporaryRoot }) {
  const mountPoint = path.join(temporaryRoot, 'dmg-mount')
  fs.mkdirSync(mountPoint, { recursive: true })

  runChecked('hdiutil', ['attach', artifactPath, '-nobrowse', '-readonly', '-mountpoint', mountPoint], {
    cwd: temporaryRoot,
  })

  try {
    const mountedApp = findPackagedAppRoot(mountPoint)
    if (!mountedApp) throw new Error('O DMG nao contem um .app reconhecivel.')

    const copiedApp = path.join(temporaryRoot, path.basename(mountedApp))
    runChecked('ditto', [mountedApp, copiedApp], { cwd: temporaryRoot })
    return createPreparedArtifact(copiedApp, 'dmg')
  } finally {
    runBestEffort('hdiutil', ['detach', mountPoint], { cwd: temporaryRoot })
  }
}

/**
 * O `.app` publicado tem de sair com o pacote inteiro selado: sem isso o macOS
 * diz que o app baixado está danificado e não oferece "Abrir Mesmo Assim". O
 * requisito também não pode fixar o hash da versão, senão o Squirrel recusa a
 * atualização seguinte.
 */
function assertMacSignature(appRoot, { run = spawnSync } = {}) {
  const codesign = (args) => run('codesign', args, { encoding: 'utf8', timeout: 300_000 })

  const verify = codesign(['--verify', '--deep', '--strict', appRoot])
  if (verify.status !== 0) {
    throw new Error(`Assinatura inválida no .app: ${sanitizeDiagnostic(verify.stderr || verify.error)}`)
  }

  const shown = codesign(['-d', '-r-', appRoot])
  const requirement = /designated => .*/.exec(`${shown.stdout}\n${shown.stderr}`)?.[0]
  if (!requirement || requirement.includes('cdhash')) {
    throw new Error(`O requisito da assinatura fixa o hash desta versão: ${requirement || 'ausente'}`)
  }

  return { verified: true, requirement }
}

/** Confere o `.dmg` (baixar e arrastar) e o `.zip` (atualização pelo app). */
function verifyMacSignatures({ releaseDir, artifactPath, prepared, temporaryRoot }) {
  const others = fs.existsSync(releaseDir)
    ? fs.readdirSync(releaseDir)
      .map((name) => path.join(releaseDir, name))
      .filter((candidate) => candidate !== artifactPath && isPlatformInstaller(candidate))
    : []

  return [
    { artifact: path.basename(artifactPath), ...assertMacSignature(prepared.appRoot) },
    ...others.map((other) => {
      const folder = fs.mkdtempSync(path.join(temporaryRoot, 'signature-'))
      const { appRoot } = prepareArtifact({ artifactPath: other, temporaryRoot: folder })
      return { artifact: path.basename(other), ...assertMacSignature(appRoot) }
    }),
  ]
}

/**
 * Marca a árvore empacotada com o atributo estendido que o macOS grava de
 * verdade em todo arquivo baixado por um app quarantine-aware (Safari,
 * curl com --xattr, Finder AirDrop). Um build do CI nunca ganha esse
 * atributo sozinho — sem simular, o smoke test nunca passa pelo mesmo
 * caminho que o usuário final passa na primeira abertura.
 *
 * `spctl`/`codesign` são a fonte de verdade do veredito do Gatekeeper —
 * são a MESMA checagem que o Finder roda ao dar duplo clique, então o
 * resultado é real, não uma aproximação. Um app não assinado/não
 * notarizado (como o nosso hoje — ver aviso já publicado em release.yml)
 * é esperado ser REJEITADO aqui; isso não falha o smoke test — falharia
 * silenciosamente esconder essa realidade fingindo que passou.
 *
 * O spawn direto do executável (como `runPackagedApp` já faz) roda por
 * fora do LaunchServices, então não é bloqueado por Gatekeeper mesmo com
 * quarentena presente — é o comportamento real de rodar o binário depois
 * que o usuário já passou pelo aviso (ou rodou o `xattr -dr` documentado).
 * O relatório registra os dois fatos lado a lado, sem confundir um com o
 * outro.
 */
function simulateQuarantine(appRoot) {
  if (process.platform !== 'darwin') {
    return { simulated: false, reason: 'plataforma nao e macOS' }
  }

  const quarantineValue = '0083;00000000;Google Chrome;|com.google.Chrome'
  const result = {
    simulated: false,
    xattrApplied: false,
    spctl: null,
    codesign: null,
  }

  try {
    runChecked('xattr', ['-w', 'com.apple.quarantine', quarantineValue, appRoot])
    result.xattrApplied = true
    result.simulated = true
  } catch (error) {
    result.xattrError = sanitizeDiagnostic(error)
    return result
  }

  const spctl = spawnSync('spctl', ['-a', '-vv', '--type', 'execute', appRoot], {
    encoding: 'utf8',
    timeout: 30_000,
  })
  result.spctl = {
    exitCode: spctl.status,
    accepted: spctl.status === 0,
    detail: sanitizeDiagnostic([spctl.stdout, spctl.stderr].filter(Boolean).join('\n')),
  }

  const codesignResult = spawnSync('codesign', ['-dv', '--verbose=4', appRoot], {
    encoding: 'utf8',
    timeout: 30_000,
  })
  result.codesign = {
    exitCode: codesignResult.status,
    signed: codesignResult.status === 0,
    detail: sanitizeDiagnostic([codesignResult.stdout, codesignResult.stderr].filter(Boolean).join('\n')),
  }

  return result
}

/**
 * Captura a ACL real (`icacls`) do executável do app e dos binários nativos do
 * node-pty dentro do artefato instalado — task "validar node-pty empacotado
 * no Windows (ACL/path longo/shell)" pede confirmação de que a ACL do
 * instalador não bloqueia o binário. Não é gate: registra a ACL real como
 * evidência (o smoke de PTY logo depois já prova funcionalmente se ela
 * bloqueia ou não).
 *
 * São dois binários porque o node-pty 1.1.0 escolhe em runtime: no Windows 10
 * build 18309+ carrega o `conpty.node` (`lib/windowsPtyAgent.js`), e o
 * `pty.node` (winpty) só entra no fallback `useConpty: false`.
 */
function captureWindowsAcl(resourcesPath, executablePath) {
  const conptyNode = findPackagedPtyNode(resourcesPath, { filename: 'conpty.node' })
  const ptyNode = findPackagedPtyNode(resourcesPath)
  const targets = [
    { label: 'executavel', path: executablePath },
    { label: 'conpty.node', path: conptyNode },
    { label: 'pty.node', path: ptyNode },
  ].filter((target) => target.path)

  const entries = targets.map((target) => {
    const result = spawnSync('icacls', [target.path], { encoding: 'utf8', timeout: 15_000 })
    return {
      label: target.label,
      path: target.path,
      exitCode: result.status,
      detail: sanitizeDiagnostic([result.stdout, result.stderr].filter(Boolean).join('\n')),
    }
  })

  return {
    conptyNodeFound: Boolean(conptyNode),
    ptyNodeFound: Boolean(ptyNode),
    entries,
  }
}

/**
 * Pastas do pacote node-pty onde o `pty.node` pode estar, na ordem em que o
 * próprio node-pty tenta carregá-lo (`loadNativeModule` em `lib/utils.js` do
 * node-pty 1.1.0): `build/Release`, `build/Debug` e só então
 * `prebuilds/<platform>-<arch>`.
 */
function nativePtyLoadOrder(platform, arch) {
  return [
    path.join('build', 'Release'),
    path.join('build', 'Debug'),
    path.join('prebuilds', `${platform}-${arch}`),
  ]
}

/**
 * O binário nativo do node-pty (`pty.node` por padrão, ou `conpty.node`) que o
 * app empacotado realmente carrega neste SO.
 *
 * O pacote traz prebuilds de vários SOs (`prebuilds/darwin-arm64`,
 * `prebuilds/win32-x64`...). Sem `build/Release` — caso do Windows, que usa o
 * prebuild —, pegar o primeiro binário da árvore registraria a ACL do binário
 * do macOS. Por isso a escolha segue a ordem de carga do node-pty e ignora
 * prebuilds de outro SO/arquitetura; sem candidato válido, `null`.
 */
function findPackagedPtyNode(resourcesPath, {
  platform = process.platform,
  arch = process.arch,
  maxDepth = 8,
  filename = 'pty.node',
} = {}) {
  const found = findFilesRecursive(resourcesPath, filename, maxDepth)
  for (const directory of nativePtyLoadOrder(platform, arch)) {
    const match = found.find((file) => path.dirname(file).endsWith(`${path.sep}${directory}`))
    if (match) return match
  }
  return null
}

/** O addon do cofre (`native/felixo-vault/felixo-vault.<so>-<arch>.node`) do SO atual dentro do pacote, fora do asar. */
function findPackagedNativeAddons(resourcesPath, { platform = process.platform, arch = process.arch } = {}) {
  return findFilesRecursive(path.join(resourcesPath, 'app.asar.unpacked'), nativeAddonFileName(platform, arch), 4)
}

function removePackagedNativeAddons(resourcesPath, options) {
  const found = findPackagedNativeAddons(resourcesPath, options)
  if (found.length === 0) {
    throw new Error('O addon nativo do cofre nao esta no pacote (app.asar.unpacked/native/felixo-vault).')
  }
  for (const file of found) fs.unlinkSync(file)
  return found
}

/** Com o addon no pacote: tem de ter carregado, e com a ABI que o app espera. */
function assertNativeVaultLoaded(nativeVault) {
  if (!nativeVault?.carregado || nativeVault.abiVersion !== nativeVault.abiEsperada) {
    throw new Error(
      `O addon nativo do cofre nao carregou no app empacotado (motivo: ${nativeVault?.motivo ?? 'sem relatorio'}).`,
    )
  }
}

/** Com o addon apagado: o app subiu pela reserva em JS e disse que ele esta ausente. */
function assertNativeVaultAbsent(nativeVault) {
  if (nativeVault?.carregado !== false || nativeVault.motivo !== 'ausente') {
    throw new Error(
      `Com o addon apagado do pacote, o app devia usar a reserva em JS (motivo "ausente"); veio: ${nativeVault?.motivo ?? 'sem relatorio'}.`,
    )
  }
}

/** Todas as ocorrências de `filename` até `maxDepth` níveis — o binário nativo pode estar fundo dentro de app.asar.unpacked. */
function findFilesRecursive(root, filename, maxDepth) {
  if (maxDepth < 0) return []
  let entries
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }

  return entries.flatMap((entry) => {
    const child = path.join(root, entry.name)
    if (entry.isFile() && entry.name === filename) return [child]
    if (entry.isDirectory()) return findFilesRecursive(child, filename, maxDepth - 1)
    return []
  })
}

/**
 * Atalho que sai do pacote, ou que não leva a lugar nenhum, só funcionava na
 * máquina que o montou; no macOS ainda faz o `xattr -cr` falhar.
 */
function assertLinksInsidePackage(appRoot) {
  const bad = []
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name)
      if (entry.isDirectory()) walk(entryPath)
      if (!entry.isSymbolicLink()) continue
      const target = fs.readlinkSync(entryPath)
      const inside = path.relative(appRoot, path.resolve(directory, target))
      const outside = inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)
      if (outside || !fs.existsSync(entryPath)) {
        bad.push(`${path.relative(appRoot, entryPath)} -> ${target}`)
      }
    }
  }
  walk(appRoot)
  if (bad.length > 0) {
    throw new Error(`${bad.length} atalho(s) quebrado(s) ou para fora do pacote:\n${bad.join('\n')}`)
  }
}

function createPreparedArtifact(appRoot, installMode) {
  const resourcesPath = getPackagedResourcesPath(appRoot)
  const executable = findPackagedExecutable(appRoot)

  if (!pathExists(path.join(resourcesPath, 'npm-runtime', 'npm', 'bin', 'npm-cli.js'))) {
    throw new Error('O npm-runtime nao foi encontrado no artefato empacotado.')
  }

  if (!pathExists(executable)) {
    throw new Error('O executavel do app nao foi encontrado no artefato empacotado.')
  }

  return { appRoot, resourcesPath, executable, installMode }
}

async function runPackagedApp({ appRoot, executable, temporaryRoot, timeoutMs }) {
  const statusFile = path.join(temporaryRoot, 'app-status.json')
  const userData = path.join(temporaryRoot, 'user-data')
  fs.mkdirSync(userData, { recursive: true })

  const args = []
  // O smoke roda em um runner descartável e não abre conteúdo externo. O
  // helper SUID do Chromium pode não sobreviver à extração do AppImage, e
  // nesse caso o Electron encerra por sinal antes de executar o teste real.
  if (process.platform === 'linux') {
    args.push('--no-sandbox')
  }
  args.push('--release-smoke')

  const startedAt = Date.now()
  const result = await runChild(executable, args, {
    cwd: appRoot,
    env: {
      ...process.env,
      FELIXO_RELEASE_SMOKE: '1',
      FELIXO_RELEASE_SMOKE_USER_DATA: userData,
      FELIXO_RELEASE_SMOKE_STATUS_FILE: statusFile,
      FELIXO_DISABLE_AUTO_UPDATE: '1',
    },
    timeoutMs,
    windowsHide: true,
  })
  const status = readJson(statusFile)
  const nativeErrors = extractNativeErrors(
    [result.stderr, status?.error].filter(Boolean).join('\n'),
  )

  if (result.error) {
    throw createSmokeError(`O app empacotado nao iniciou: ${result.error}`, nativeErrors, status)
  }

  if (result.code !== 0 || result.signal || result.timedOut) {
    const outcome = result.timedOut
      ? 'atingiu o timeout'
      : `encerrou com codigo ${result.code ?? 'null'}${result.signal ? ` e sinal ${result.signal}` : ''}`
    const diagnostics = [result.stderr, result.stdout]
      .filter(Boolean)
      .map((value) => sanitizeDiagnostic(value, temporaryRoot))
      .join('\n')
    // O processo saiu com falha antes de devolver o controle aqui — o `status`
    // já lido do arquivo (inclusive um `contextDelivery.rawOutputPreview` de
    // diagnóstico) precisa viajar com o erro, ou o relatório final publicado
    // como artefato de CI fica com "contextDelivery": null mesmo quando o app
    // já tinha escrito a evidência real antes de sair. Foi exatamente isso
    // que aconteceu na primeira tentativa desta correção (run 34435106910).
    throw createSmokeError(
      `O app empacotado ${outcome}.${diagnostics ? ` Diagnostico: ${diagnostics}` : ''}`,
      nativeErrors,
      status,
    )
  }

  if (!status?.pty?.ok || !status.userDataWritable || !status?.contextDelivery?.ok || !status?.rendererCsp?.ok) {
    throw createSmokeError(
      'O app empacotado encerrou sem validar PTY, userData, a entrega de contexto e a CSP do renderer.',
      nativeErrors,
      status,
    )
  }

  return {
    status,
    startupMs: status.readyAt ? Math.max(0, status.readyAt - startedAt) : null,
    nativeErrors,
  }
}

async function runBundledNpmSmoke({ executable, resourcesPath, temporaryRoot, timeoutMs }) {
  const runtimeRoot = path.join(resourcesPath, 'npm-runtime', 'npm')
  const npmCliPath = path.join(resourcesPath, 'npm-runtime', 'npm', 'bin', 'npm-cli.js')
  const sourceDir = path.join(temporaryRoot, 'cli-source')
  const installRoot = path.join(temporaryRoot, 'cli-install')
  const userConfig = path.join(temporaryRoot, 'npmrc')
  const npmCache = path.join(temporaryRoot, 'npm-cache')
  fs.mkdirSync(sourceDir, { recursive: true })
  fs.mkdirSync(installRoot, { recursive: true })
  fs.writeFileSync(userConfig, '', 'utf8')

  const layout = createCliLayout(installRoot, process.platform)
  const npmEnv = createNpmSmokeEnv({ installRoot, userConfig, npmCache })
  const npmArgs = (extra) => [
    npmCliPath,
    ...extra,
    '--no-audit',
    '--no-fund',
    '--ignore-scripts',
    '--loglevel=error',
  ]

  const startupStartedAt = Date.now()
  const versionResult = await runPackagedNode({
    executable,
    args: [npmCliPath, '--version'],
    cwd: temporaryRoot,
    env: npmEnv,
    timeoutMs,
  })
  assertCommandSuccess(versionResult, 'O npm empacotado nao respondeu.')
  const startupMs = Date.now() - startupStartedAt
  const npmVersion = findVersion(`${versionResult.stdout}\n${versionResult.stderr}`)
  if (!npmVersion) throw new Error('A versao do npm empacotado nao foi identificada.')

  writeCliFixture(sourceDir, '1.0.0')
  const firstInstallStartedAt = Date.now()
  const firstInstall = await runPackagedNode({
    executable,
    args: npmArgs(['install', '--global', '--prefix', installRoot, sourceDir]),
    cwd: temporaryRoot,
    env: npmEnv,
    timeoutMs,
  })
  assertCommandSuccess(firstInstall, 'A instalacao da CLI pelo npm empacotado falhou.')
  const firstInstallMs = Date.now() - firstInstallStartedAt

  const runtime = ensureManagedCliRuntime({
    layout,
    nodeExecutable: executable,
    npmCliPath,
    platformName: process.platform,
  })
  const firstPackage = readInstalledPackage(layout)
  const firstBin = findInstalledBin(layout)
  const pathEnvironment = createCliPathEnv({ layout, baseEnv: process.env })
  const firstRun = await runInstalledCli({
    layout,
    env: pathEnvironment,
    cwd: installRoot,
    timeoutMs,
  })
  assertCommandSuccess(firstRun, 'A CLI instalada nao foi encontrada pelo PATH.')
  assertOutput(firstRun, 'FELIXO_RELEASE_CLI_1.0.0', 'A CLI instalada nao executou pelo runtime.')

  writeCliFixture(sourceDir, '2.0.0')
  const updateStartedAt = Date.now()
  const update = await runPackagedNode({
    executable,
    args: npmArgs(['install', '--global', '--prefix', installRoot, '--force', sourceDir]),
    cwd: temporaryRoot,
    env: npmEnv,
    timeoutMs,
  })
  assertCommandSuccess(update, 'A atualizacao da CLI pelo npm empacotado falhou.')
  const updateMs = Date.now() - updateStartedAt

  const secondPackage = readInstalledPackage(layout)
  const secondBin = findInstalledBin(layout)
  const secondRun = await runInstalledCli({
    layout,
    env: pathEnvironment,
    cwd: installRoot,
    timeoutMs,
  })
  assertCommandSuccess(secondRun, 'A CLI atualizada nao persistiu entre processos.')
  assertOutput(secondRun, 'FELIXO_RELEASE_CLI_2.0.0', 'A CLI atualizada nao foi executada.')

  const prefix = await runPackagedNode({
    executable,
    args: [npmCliPath, 'prefix', '--global'],
    cwd: temporaryRoot,
    env: npmEnv,
    timeoutMs,
  })
  assertCommandSuccess(prefix, 'O npm empacotado nao preservou o prefixo privado.')
  if (!normalizesToPath(`${prefix.stdout}\n${prefix.stderr}`, installRoot)) {
    throw new Error('O npm empacotado ignorou o prefixo privado da CLI.')
  }

  const permissions = {
    installedBinExecutable: isExecutableFile(firstBin),
    updatedBinExecutable: isExecutableFile(secondBin),
    nodeShimExecutable: isExecutableFile(runtime.node),
    npmShimExecutable: Boolean(runtime.npm) && isExecutableFile(runtime.npm),
  }

  if (Object.values(permissions).some((value) => !value)) {
    throw new Error('A instalacao nao deixou os executaveis com permissao utilizavel.')
  }

  return {
    ok: true,
    npmVersion,
    runtime: {
      files: countFiles(runtimeRoot),
      unpackedBytes: measurePath(runtimeRoot),
    },
    timings: {
      startupMs,
      firstInstallMs,
      updateMs,
    },
    packageName: CLI_PACKAGE_NAME,
    installedVersion: firstPackage.version,
    updatedVersion: secondPackage.version,
    path: {
      packagesBin: path.basename(layout.packagesBin),
      runtimeBin: path.basename(layout.runtimeBin),
      command: process.platform === 'win32' ? `${CLI_COMMAND_NAME}.cmd` : CLI_COMMAND_NAME,
    },
    permissions,
    persistence: secondRun.code === 0 && secondPackage.version === '2.0.0',
  }
}

function createCliLayout(installRoot, platformName = process.platform) {
  const packagesRoot = platformName === 'win32'
    ? installRoot
    : path.join(installRoot, 'lib')
  const packagesBin = platformName === 'win32'
    ? installRoot
    : path.join(installRoot, 'bin')
  const runtimeBin = path.join(installRoot, 'runtime-bin')

  return { root: installRoot, packagesRoot, packagesBin, runtimeBin, platformName }
}

function createNpmSmokeEnv({ installRoot, userConfig, npmCache }) {
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    npm_config_prefix: installRoot,
    npm_config_global: 'true',
    npm_config_update_notifier: 'false',
    npm_config_userconfig: userConfig,
    npm_config_cache: npmCache,
  }
  delete env.ELECTRON_NO_ATTACH_CONSOLE
  delete env.ELECTRON_FORCE_WINDOW_MENU_BAR
  return env
}

function createCliPathEnv({ layout, baseEnv }) {
  const env = { ...baseEnv }
  delete env.ELECTRON_RUN_AS_NODE
  const pathKey = findPathKey(env)
  const originalPath = env[pathKey] || env.PATH || ''
  const nextPath = [layout.packagesBin, layout.runtimeBin, originalPath]
    .filter(Boolean)
    .join(path.delimiter)
  env[pathKey] = nextPath
  if (pathKey !== 'PATH') env.PATH = nextPath
  return env
}

async function runInstalledCli({ layout, env, cwd, timeoutMs }) {
  const command = layout.platformName === 'win32' ? `${CLI_COMMAND_NAME}.cmd` : CLI_COMMAND_NAME
  return runChild(command, [], {
    cwd,
    env,
    shell: layout.platformName === 'win32',
    timeoutMs,
    windowsHide: true,
  })
}

async function runPackagedNode({ executable, args, cwd, env, timeoutMs }) {
  return runChild(executable, args, {
    cwd,
    env,
    timeoutMs,
    windowsHide: true,
  })
}

function runChild(command, args, options = {}) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer = null
    let timedOut = false
    let child

    const finish = (result) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve({
        code: result.code ?? null,
        signal: result.signal ?? null,
        error: result.error ?? null,
        timedOut,
        stdout: stdout.slice(-12_000),
        stderr: stderr.slice(-12_000),
      })
    }

    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env,
        shell: Boolean(options.shell),
        windowsHide: Boolean(options.windowsHide),
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      finish({ error })
      return
    }

    child.stdout?.on('data', (chunk) => {
      stdout = `${stdout}${String(chunk)}`
    })
    child.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${String(chunk)}`
    })
    child.once('error', (error) => finish({ error }))
    child.once('close', (code, signal) => finish({ code, signal }))

    timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill()
      } catch {
        // The timeout is reported by the caller.
      }
      setTimeout(() => {
        try {
          if (!settled) child.kill('SIGKILL')
        } catch {
          // Best effort for a stuck installer/process.
        }
      }, 2_000).unref?.()
    }, options.timeoutMs ?? SMOKE_TIMEOUT_MS)
  })
}

function writeCliFixture(sourceDir, version) {
  fs.writeFileSync(
    path.join(sourceDir, 'package.json'),
    `${JSON.stringify({
      name: CLI_PACKAGE_NAME,
      version,
      bin: { [CLI_COMMAND_NAME]: 'cli.cjs' },
    }, null, 2)}\n`,
    'utf8',
  )
  fs.writeFileSync(
    path.join(sourceDir, 'cli.cjs'),
    [
      '#!/usr/bin/env node',
      "const packageJson = require('./package.json')",
      "process.stdout.write(`FELIXO_RELEASE_CLI_${packageJson.version}\\n`)",
      '',
    ].join('\n'),
    'utf8',
  )
  if (process.platform !== 'win32') {
    fs.chmodSync(path.join(sourceDir, 'cli.cjs'), 0o755)
  }
}

function readInstalledPackage(layout) {
  const packagePath = path.join(layout.packagesRoot, 'node_modules', CLI_PACKAGE_NAME, 'package.json')
  if (!pathExists(packagePath)) throw new Error('O pacote da CLI nao foi persistido no prefixo.')
  return JSON.parse(fs.readFileSync(packagePath, 'utf8'))
}

function findInstalledBin(layout) {
  const candidates = process.platform === 'win32'
    ? [
      path.join(layout.packagesBin, `${CLI_COMMAND_NAME}.cmd`),
      path.join(layout.packagesBin, `${CLI_COMMAND_NAME}.exe`),
      path.join(layout.packagesBin, CLI_COMMAND_NAME),
    ]
    : [path.join(layout.packagesBin, CLI_COMMAND_NAME)]
  const candidate = candidates.find(pathExists)
  if (!candidate) throw new Error('O npm nao criou o executavel da CLI no prefixo.')
  return candidate
}

function assertCommandSuccess(result, message) {
  if (result.error || result.timedOut || result.code !== 0) {
    const details = [result.error?.message, result.stderr, result.stdout]
      .filter(Boolean)
      .join('\n')
    const error = new Error(`${message} ${sanitizeDiagnostic(details)}`.trim())
    error.nativeErrors = extractNativeErrors(details)
    throw error
  }
}

function assertOutput(result, expected, message) {
  if (!`${result.stdout}\n${result.stderr}`.includes(expected)) {
    throw new Error(`${message} Marcador ausente: ${expected}`)
  }
}

function findVersion(value) {
  return String(value).match(/\b\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?\b/)?.[0] || null
}

function normalizesToPath(value, expected) {
  const normalizedExpected = normalizePath(expected)
  return String(value)
    .split(/\r?\n/)
    .map((line) => normalizePath(line.trim()))
    .some((line) => line === normalizedExpected)
}

function normalizePath(value) {
  return path.normalize(String(value)).replace(/[\\/]$/, '').toLowerCase()
}

function findPathKey(env) {
  return Object.keys(env).find((key) => key.toLowerCase() === 'path') || 'PATH'
}

function getPackagedResourcesPath(appRoot) {
  if (appRoot.toLowerCase().endsWith('.app')) {
    return path.join(appRoot, 'Contents', 'Resources')
  }
  return path.join(appRoot, 'resources')
}

function findPackagedExecutable(appRoot) {
  if (process.platform === 'darwin') {
    return path.join(appRoot, 'Contents', 'MacOS', 'Felixo AI Core')
  }

  const candidates = process.platform === 'win32'
    ? ['Felixo AI Core.exe', 'felixo-ai-core.exe']
    : ['felixo-ai-core', 'Felixo AI Core']
  const candidate = candidates
    .map((name) => path.join(appRoot, name))
    .find(pathExists)
  if (candidate) return candidate

  const files = safeReadDirectory(appRoot)
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(appRoot, entry.name))
  return files.find((candidatePath) => {
    const name = path.basename(candidatePath).toLowerCase()
    return process.platform === 'win32'
      ? name.endsWith('.exe') && !name.includes('uninstall')
      : isExecutableFile(candidatePath) && !name.includes('chrome') && !name.includes('crashpad')
  }) || path.join(appRoot, candidates[0])
}

function findPackagedAppRoot(start, maxDepth = 7) {
  if (!pathExists(start) || maxDepth < 0) return null
  if (isPackagedAppRoot(start)) return start

  if (!fs.statSync(start).isDirectory()) return null
  for (const entry of safeReadDirectory(start)) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const candidate = findPackagedAppRoot(path.join(start, entry.name), maxDepth - 1)
    if (candidate) return candidate
  }
  return null
}

function isPackagedAppRoot(candidate) {
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isDirectory()) return false
  const resourcesPath = getPackagedResourcesPath(candidate)
  return pathExists(path.join(resourcesPath, 'npm-runtime', 'npm', 'bin', 'npm-cli.js'))
}

function safeReadDirectory(directory) {
  try {
    return fs.readdirSync(directory, { withFileTypes: true })
  } catch {
    return []
  }
}

function measurePath(candidate) {
  if (!pathExists(candidate)) return 0
  const stat = fs.lstatSync(candidate)
  if (!stat.isDirectory() || stat.isSymbolicLink()) return stat.size
  return safeReadDirectory(candidate).reduce(
    (total, entry) => total + measurePath(path.join(candidate, entry.name)),
    0,
  )
}

function countFiles(candidate) {
  if (!pathExists(candidate)) return 0
  const stat = fs.lstatSync(candidate)
  if (!stat.isDirectory() || stat.isSymbolicLink()) return stat.isFile() ? 1 : 0
  return safeReadDirectory(candidate).reduce(
    (total, entry) => total + countFiles(path.join(candidate, entry.name)),
    0,
  )
}

function isExecutableFile(candidate) {
  try {
    const stat = fs.statSync(candidate)
    if (!stat.isFile()) return false
    return process.platform === 'win32' || Boolean(stat.mode & 0o111)
  } catch {
    return false
  }
}

function makeExecutable(candidate) {
  if (process.platform === 'win32') return
  try {
    fs.chmodSync(candidate, fs.statSync(candidate).mode | 0o111)
  } catch {
    // The subsequent launch reports a useful failure if chmod is impossible.
  }
}

function runChecked(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    windowsHide: Boolean(options.windowsHide),
    encoding: 'utf8',
    timeout: options.timeoutMs ?? SMOKE_TIMEOUT_MS,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error || result.status !== 0) {
    const details = [result.error?.message, result.stderr, result.stdout]
      .filter(Boolean)
      .join('\n')
    throw new Error(`Comando de instalacao falhou: ${sanitizeDiagnostic(details)}`.trim())
  }
  return result
}

function runBestEffort(command, args, options = {}) {
  try {
    spawnSync(command, args, {
      cwd: options.cwd,
      windowsHide: Boolean(options.windowsHide),
      stdio: 'ignore',
      timeout: 15_000,
    })
  } catch {
    // Cleanup must not hide the validation result.
  }
}

function extractNativeErrors(value) {
  const patterns = [
    /node-pty/i,
    /native addon/i,
    /module did not self-register/i,
    /dlopen/i,
    /conpty/i,
    /winpty/i,
    /invalid elf/i,
    /bad cpu type/i,
    /not a valid win32 application/i,
    /cannot find module/i,
  ]

  return uniqueStrings(
    String(value || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && patterns.some((pattern) => pattern.test(line)))
      .map((line) => sanitizeDiagnostic(line))
      .slice(0, 20),
  )
}

function createSmokeError(message, nativeErrors, status = null) {
  const error = new Error(message)
  error.nativeErrors = nativeErrors
  error.status = status
  return error
}

function sanitizeDiagnostic(value, temporaryRoot = null) {
  let text = value?.message ? String(value.message) : String(value || '')
  for (const [source, replacement] of [
    [temporaryRoot, '<temp>'],
    [process.cwd(), '<workspace>'],
  ]) {
    if (source) text = text.split(source).join(replacement)
  }
  return text.replace(/[A-Za-z]:\\[^\r\n]+/g, '<local-path>').slice(0, 2_000)
}

function uniqueStrings(values) {
  return [...new Set(values.filter(Boolean))]
}

function pathExists(candidate) {
  try {
    fs.lstatSync(candidate)
    return true
  } catch {
    return false
  }
}

function readJson(candidate) {
  try {
    return JSON.parse(fs.readFileSync(candidate, 'utf8'))
  } catch {
    return null
  }
}

function writeReport(reportPath, report) {
  fs.mkdirSync(path.dirname(reportPath), { recursive: true })
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
}

function removeTemporaryDirectory(directory) {
  try {
    removeTreeSync(directory)
  } catch {
    // CI runners are disposable; failure to remove a temp directory is not a
    // release validation failure.
  }
}

module.exports = {
  assertMacSignature,
  assertSystemInstallAllowed,
  isDisposableRunner,
  assertLinksInsidePackage,
  CLI_COMMAND_NAME,
  CLI_PACKAGE_NAME,
  PTY_MARKER,
  createCliLayout,
  createNpmSmokeEnv,
  extractNativeErrors,
  findPackagedAppRoot,
  getArtifactKind,
  getPackagedResourcesPath,
  captureWindowsAcl,
  assertNativeVaultAbsent,
  assertNativeVaultLoaded,
  findFilesRecursive,
  findPackagedNativeAddons,
  findPackagedPtyNode,
  parseArgs,
  prepareArtifact,
  removePackagedNativeAddons,
  resolveReleaseArtifact,
  runBundledNpmSmoke,
  sanitizeDiagnostic,
  simulateQuarantine,
}

if (require.main === module) {
  main().catch((error) => {
    process.exitCode = 1
    process.stderr.write(`${sanitizeDiagnostic(error)}\n`)
  })
}
