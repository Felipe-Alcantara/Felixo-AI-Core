require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const os = require('node:os')
const path = require('node:path')

const pkg = require('../package.json')

/**
 * node-pty precisa do binário `spawn-helper` (macOS/Linux) como arquivo real
 * em disco: node-pty o invoca via posix_spawnp, e um arquivo dentro do
 * app.asar não é um executável válido para essa chamada. Sem `asarUnpack`
 * cobrindo node-pty, todo terminal do app empacotado falha ao abrir com
 * "posix_spawnp failed" — só aparece no build, não no `npm run dev`.
 */
test('build.asarUnpack mantém node-pty fora do app.asar', () => {
  const unpack = pkg.build?.asarUnpack ?? []
  const coversNodePty = unpack.some((pattern) => /node[-_]?pty/i.test(pattern))

  assert.ok(
    coversNodePty,
    'build.asarUnpack deve incluir um padrão que desempacote node_modules/node-pty (ex.: "**/node_modules/node-pty/**")',
  )
})

/**
 * O addon do cofre (`native/felixo-vault/*.node`) entra no pacote só como
 * binário (nada do crate Rust: fontes, `target/`) e fica fora do asar, porque o
 * `dlopen` precisa de um arquivo real. O `native-loader` o procura em
 * `app.asar.unpacked`.
 */
test('build empacota o addon do cofre fora do asar, sem as fontes do crate', () => {
  assert.ok(pkg.build.files.includes('native/felixo-vault/*.node'))
  assert.ok(pkg.build.asarUnpack.includes('native/felixo-vault/*.node'))
  assert.ok(!pkg.build.files.some((pattern) => /^native\/(\*\*|felixo-vault\/\*\*)/.test(pattern)))
})

/** O PowerShell e o osascript não leem de dentro do asar: sem isto o encaixe de janelas some do app empacotado. */
test('build mantém os ajudantes do encaixe de janelas fora do asar', () => {
  for (const pattern of ['electron/services/window-dock/*.ps1', 'electron/services/window-dock/*.jxa', 'electron/services/window-dock/linux/*.py']) {
    assert.ok(pkg.build.asarUnpack.includes(pattern), pattern)
  }
})

test('o pacote leva o prebuild do node-pty, sem recompilar na máquina do release', () => {
  // Recompilado, o arm64 montado no runner x64 saía com binário x64 e o x64 pedia a glibc do runner.
  assert.equal(pkg.build.npmRebuild, false)
})

test('build.afterPack restaura execução do helper POSIX do node-pty', () => {
  assert.equal(
    pkg.build?.afterPack,
    'scripts/fix-native-pty-permissions.cjs',
    'build.afterPack deve preparar a permissão do spawn-helper do node-pty',
  )
})

test('build.mac sela o pacote sem certificado, com requisito que aceita a versão seguinte', () => {
  assert.equal(pkg.build.mac.identity, '-')
  assert.equal(pkg.build.mac.sign, 'scripts/sign-mac.cjs')

  const { adHocOptions } = require('./sign-mac.cjs')
  const { optionsForFile } = adHocOptions({ app: '/x/A.app', optionsForFile: () => ({ entitlements: 'e.plist' }) })
  assert.deepEqual(optionsForFile('/x/A.app'), {
    entitlements: 'e.plist',
    hardenedRuntime: false,
    requirements: `=designated => identifier "${pkg.build.appId}"`,
  })
  assert.equal(optionsForFile('/x/A.app/Contents/Frameworks/B.framework').requirements, undefined)
})

/**
 * O cofre é compilado na máquina do release e só carrega em glibc igual ou mais
 * nova. Quando o módulo do terminal também era compilado ali, no `ubuntu-latest`
 * (26.04, glibc 2.42), o pacote publicado não abria terminal no Ubuntu 24.04.
 */
test('o release constrói o pacote Linux numa base antiga, nunca no ubuntu-latest', () => {
  const workflow = require('node:fs').readFileSync(path.join(__dirname, '../../.github/workflows/release.yml'), 'utf8')
  // As linhas da matriz, sem os comentários (o arquivo pode estar em CRLF no Windows).
  const matriz = workflow.split(/\r?\n/).map((linha) => linha.trim()).filter((linha) => /^- [a-z]+-[\w.]+$/.test(linha))

  assert.ok(matriz.includes('- ubuntu-22.04'), `matriz do release: ${matriz.join(', ')}`)
  assert.ok(!matriz.includes('- ubuntu-latest'))
})

/**
 * Com um PNG só, o electron-builder instala só aquele tamanho no Linux: o `.deb`
 * saía apenas com `hicolor/4096x4096`, pasta que o `index.theme` do hicolor não
 * declara, e o lançador mostrava o ícone genérico.
 */
test('build.linux leva um PNG de cada tamanho que o lançador procura', async () => {
  const { convertIcon, getPngSize } = require('app-builder-lib/out/util/iconConverter')
  const appDir = path.join(__dirname, '..')
  // A mesma ordem de fontes do LinuxTargetHelper.
  const { icons } = await convertIcon({
    sources: [pkg.build.linux.icon, pkg.build.mac.icon ?? pkg.build.icon].filter(Boolean),
    fallbackSources: [],
    roots: [appDir],
    format: 'set',
    outDir: path.join(os.tmpdir(), 'icones-linux'),
  })
  assert.deepEqual(icons.map((icone) => icone.size), [16, 32, 48, 64, 128, 256, 512])
  for (const { file, size } of icons) {
    assert.deepEqual(await getPngSize(file), { width: size, height: size }, path.basename(file))
  }
})

/**
 * O electron-builder 26 monta a linha `MimeType` do `.desktop` com
 * `asArray(linux.mimeTypes)`, que devolve o próprio array da configuração, e
 * empurra nele os tipos das `fileAssociations`. Cada alvo Linux (AppImage x64,
 * AppImage arm64, deb) repetia os três tipos mais uma vez: o `.desktop`
 * instalado pelo `.deb` saía com eles repetidos (relato de 25/09/2026). As
 * `fileAssociations` já declaram os tipos; `linux.mimeTypes` fica de fora.
 */
test('o .desktop de cada alvo Linux lista cada MimeType uma vez só', async () => {
  const { LinuxTargetHelper } = require('app-builder-lib/out/targets/LinuxTargetHelper')
  const linux = pkg.build.linux
  const helper = new LinuxTargetHelper({
    appInfo: { productName: pkg.build.productName, productFilename: pkg.build.productName, sanitizedName: pkg.name, description: pkg.description, version: pkg.version },
    executableName: pkg.name,
    info: { metadata: { desktopName: `${pkg.name}.desktop` } },
    fileAssociations: pkg.build.fileAssociations,
    config: { protocols: [] },
    platformSpecificBuildOptions: linux,
  })
  const esperados = pkg.build.fileAssociations.map((associacao) => associacao.mimeType)
  // Um `.desktop` por alvo e arquitetura, como no `electron-builder --linux`.
  for (const _alvo of linux.target.flatMap((alvo) => alvo.arch)) {
    const entrada = await helper.computeDesktopEntry(linux, pkg.name, {})
    const tipos = (entrada.match(/^MimeType=(.*)$/m)?.[1] ?? '').split(';').filter(Boolean)
    assert.deepEqual(tipos, esperados)
  }
})
