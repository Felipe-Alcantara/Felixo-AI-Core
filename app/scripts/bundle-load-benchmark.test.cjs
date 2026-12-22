'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { esperarAte } = require('./test-support/esperar-ate.cjs')

const {
  collectBundleAssets,
  parseArgs,
  percentile,
  removeBenchmarkUserData,
  apagarDepoisDeSair,
  summarize,
  validateReport,
} = require('./bundle-load-benchmark.cjs')

test('bundle benchmark limits iteration count and accepts report aliases', () => {
  assert.deepEqual(parseArgs(['--iterations=3', '--timeout-ms=5000', '--dist=../baseline/dist', '--out=report.json', '--check']), {
    iterations: 3,
    timeoutMs: 5000,
    distPath: '../baseline/dist',
    reportPath: 'report.json',
    check: true,
  })
  assert.equal(parseArgs(['--report=report.json']).reportPath, 'report.json')
  assert.throws(() => parseArgs(['--iterations=11']), /iterations/)
})

test('bundle benchmark calculates percentiles without mutating the input', () => {
  const values = [40, 10, 30, 20]
  assert.equal(percentile(values, 0.5), 25)
  assert.equal(percentile(values, 0.95), 38.5)
  assert.deepEqual(values, [40, 10, 30, 20])
  assert.deepEqual(summarize(values), { count: 4, p50: 25, p95: 38.5, max: 40 })
})

test('bundle inventory separates initial entry from lazy chunks and records gzip', () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-bundle-test-'))
  const assetsDirectory = path.join(temporaryDirectory, 'assets')
  fs.mkdirSync(assetsDirectory)
  fs.writeFileSync(path.join(assetsDirectory, 'index-abc.js'), 'entry; import("./feature-def.js")')
  fs.writeFileSync(path.join(assetsDirectory, 'feature-def.js'), 'feature')
  fs.writeFileSync(path.join(assetsDirectory, 'index-abc.css'), 'body {}')
  fs.writeFileSync(
    path.join(temporaryDirectory, 'index.html'),
    '<script type="module" src="./assets/index-abc.js"></script>',
  )

  const inventory = collectBundleAssets(temporaryDirectory)
  assert.equal(inventory.initialJavaScript.name, 'index-abc.js')
  assert.equal(inventory.javascript.length, 2)
  assert.equal(inventory.css.length, 1)
  assert.ok(inventory.javascript.every((asset) => asset.gzipBytes > 0))
  assert.deepEqual(inventory.assetReferences.missing, [])
  assert.equal(inventory.assetReferences.count, 2)

  fs.rmSync(temporaryDirectory, { recursive: true, force: true })
})

test('referência a asset que falta aparece; módulo embutido do elkjs, não', () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-bundle-referencias-'))
  fs.mkdirSync(path.join(dist, 'assets'))
  fs.writeFileSync(path.join(dist, 'index.html'), '<script src="./assets/index-a.js"></script>')
  fs.writeFileSync(path.join(dist, 'assets', 'index-a.js'), 'import("./sumiu-b.js")')
  fs.writeFileSync(path.join(dist, 'assets', 'diagrama.worker-c.js'), 'e("./elk-api.js").default;({"./elk-api.js":1})')

  const { missing } = collectBundleAssets(dist).assetReferences
  assert.deepEqual(missing.map((item) => item.reference), ['./sumiu-b.js'])
})

test('bundle check requires a lazy JavaScript asset and complete samples', () => {
  const valid = {
    assets: {
      initialJavaScript: { name: 'index.js' },
      javascript: [{ name: 'index.js' }, { name: 'feature.js' }],
      assetReferences: { missing: [] },
    },
    results: [{
      startupMs: 10,
      firstInteractionMs: 20,
      onDemandFetchAllMs: 30,
      initialFetchAllChunkMarks: 0,
      interactionFetchAllChunkMarks: 1,
    }],
  }
  assert.deepEqual(validateReport(valid, 1), [])
  assert.match(
    validateReport({
      assets: { initialJavaScript: null, javascript: [] },
      results: [],
    }, 1).join('\n'),
    /entry JavaScript.*chunk.*amostras/s,
  )

  assert.match(
    validateReport({
      assets: {
        initialJavaScript: { name: 'index.js' },
        javascript: [{ name: 'index.js' }, { name: 'feature.js' }],
        assetReferences: { missing: [{ source: 'index.html', reference: './missing.js' }] },
      },
      results: [],
    }, 0).join('\n'),
    /referência.*asset.*não encontrada/s,
  )
})

test('limpeza do userData temporário não lança: EPERM do Windows vira aviso', () => {
  // Regressão: o rmSync dentro do `finally` lançava EPERM em toda run do
  // Windows e trocava o erro real da bancada por ele.
  const avisos = []
  const eperm = Object.assign(new Error('EPERM, Permission denied'), { code: 'EPERM' })
  assert.doesNotThrow(() => removeBenchmarkUserData('C:\\Temp\\felixo-bundle-benchmark-x', {
    fileSystem: { lstatSync: () => { throw eperm } },
    log: (linha) => avisos.push(linha),
  }))
  assert.equal(avisos.length, 1)
  assert.match(avisos[0], /^\[bundle\] pasta temporária não removida \(EPERM\)/)
})

test('limpeza do userData temporário apaga a pasta quando o SO permite', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-bundle-benchmark-test-'))
  fs.writeFileSync(path.join(directory, 'Local State'), '{}')
  const avisos = []
  removeBenchmarkUserData(directory, { log: (linha) => avisos.push(linha) })
  assert.equal(fs.existsSync(directory), false)
  assert.deepEqual(avisos, [])
})

test('o que o Chromium grava ao encerrar some depois que o processo sai', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-bundle-depois-'))
  const modulo = JSON.stringify(path.join(__dirname, 'bundle-load-benchmark.cjs'))
  const tardio = JSON.stringify(path.join(userData, 'Local State'))

  // O processo pede a limpeza e ainda grava no perfil antes de sair.
  execFileSync(process.execPath, ['-e', `
    require(${modulo}).apagarDepoisDeSair(${JSON.stringify(userData)})
    require('node:fs').writeFileSync(${tardio}, '{}')
  `])

  await esperarAte(() => !fs.existsSync(userData), 'o userData ser apagado', { passoMs: 100 })
})
