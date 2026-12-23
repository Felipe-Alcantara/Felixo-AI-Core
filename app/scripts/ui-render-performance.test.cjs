'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const bench = require('./ui-render-performance.cjs')

test('argumentos padrão medem a GPU padrão com três rodadas', () => {
  const options = bench.parseArgs([])
  assert.equal(options.gpu, 'padrao')
  assert.equal(options.render, 'gpu')
  assert.equal(options.rounds, 3)
  assert.equal(options.warmup, 1)
  assert.equal(options.cpuThrottle, 1)
  assert.equal(bench.parseArgs(['--cpu-throttle=4']).cpuThrottle, 4)
  assert.equal(bench.parseArgs(['--warmup=0']).warmup, 0)
  assert.equal(bench.parseArgs(['--legacy-baseline=44f8cec']).legacyBaseline, '44f8cec')
  assert.equal(options.appDir, path.resolve(__dirname, '..'))
})

test('argumentos inválidos falham com mensagem que diz o formato certo', () => {
  assert.throws(() => bench.parseArgs(['--gpu=nvidia']), /padrao, integrada ou dedicada/)
  assert.throws(() => bench.parseArgs(['--render=cpu']), /gpu ou software/)
  assert.throws(() => bench.parseArgs(['--rounds=0']), /entre 1 e 10/)
  assert.throws(() => bench.parseArgs(['--warmup=6']), /entre 0 e 5/)
  assert.throws(() => bench.parseArgs(['--nodes=1001']), /entre 4 e 1000/)
  assert.throws(() => bench.parseArgs(['--cpu-throttle=0']), /entre 1 e 16/)
  assert.throws(() => bench.parseArgs(['--cpu-throttle=17']), /entre 1 e 16/)
  assert.throws(() => bench.parseArgs(['--legacy-baseline=main']), /hash Git/)
  assert.equal(bench.parseArgs(['--nodes=1000']).nodes, 1000)
  assert.throws(() => bench.parseArgs(['--desconhecido']), /Argumento desconhecido/)
  assert.throws(() => bench.parseArgs(['--onboarding=sim']), /não recebe valor/)
})

test('GPU dedicada pede offload PRIME no GLX; integrada limpa o offload herdado', () => {
  const herdado = { __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia', PATH: '/bin' }
  const integrada = bench.gpuEnvironment('integrada', 'linux', herdado)
  assert.equal(integrada.__NV_PRIME_RENDER_OFFLOAD, undefined)
  assert.equal(integrada.__GLX_VENDOR_LIBRARY_NAME, undefined)
  assert.equal(integrada.PATH, '/bin')

  const dedicada = bench.gpuEnvironment('dedicada', 'linux', { PATH: '/bin' })
  assert.equal(dedicada.__NV_PRIME_RENDER_OFFLOAD, '1')
  assert.equal(dedicada.__VK_LAYER_NV_optimus, 'NVIDIA_only')
  // O offload pelo GLX derruba o GL do Chromium no X11 ("Invalid visual ID").
  assert.equal(dedicada.__GLX_VENDOR_LIBRARY_NAME, undefined)

  assert.deepEqual(bench.gpuEnvironment('padrao', 'win32', herdado), herdado)
  assert.throws(() => bench.gpuEnvironment('dedicada', 'win32', {}), /só é suportado no Linux/)
})

test('estatística de frames conta quadros lentos e ignora intervalos inválidos', () => {
  const stats = bench.frameStats([16, 17, 40, Number.NaN, -1, 100], 1_000)
  assert.equal(stats.frames, 4)
  assert.equal(stats.fps, 4)
  assert.equal(stats.acimaDe25Ms, 2)
  assert.equal(stats.p50Ms, 28.5)
})

test('parar o app derruba a árvore inteira e apaga o perfil que ela segurava', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-ui-render-teste-'))
  // O principal abre um neto solto, como a GPU e o renderer do Electron; os dois seguram o perfil.
  const principal = [
    "require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { detached: process.platform === 'win32', stdio: 'ignore' })",
    "process.stdout.write('pronto')",
    'setTimeout(() => {}, 20000)',
  ].join(';')
  const child = spawn(process.execPath, ['-e', principal], {
    cwd: userData,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  await once(child.stdout, 'data')

  bench.stopApp({ child, userData })

  assert.equal(fs.existsSync(userData), false)
})

test('o tracing soma só eventos completos do renderer medido, por categoria', () => {
  const events = [
    { name: 'UpdateLayoutTree', ph: 'X', dur: 2_000, pid: 7 },
    { name: 'Layout', ph: 'X', dur: 1_000, pid: 7 },
    { name: 'Paint', ph: 'X', dur: 3_000, pid: 7 },
    { name: 'Paint', ph: 'X', dur: 9_000, pid: 99 },
    { name: 'Paint', ph: 'B', pid: 7 },
    { name: 'Desconhecido', ph: 'X', dur: 5_000, pid: 7 },
  ]
  const summary = bench.summarizeTrace(events, 7)
  assert.equal(summary.estiloMs, 2)
  assert.equal(summary.layoutMs, 1)
  assert.equal(summary.paintMs, 3)
  assert.equal(summary.paintEventos, 1)
})

test('o pid do renderer vem do quadro principal do TracingStartedInBrowser', () => {
  const events = [
    { name: 'TracingStartedInBrowser', args: { data: { frames: [{ processId: 11, parent: 'x' }, { processId: 42 }] } } },
    { name: 'SetLayerTreeId', pid: 5 },
  ]
  assert.equal(bench.rendererPidFromTrace(events), 42)
  assert.equal(bench.rendererPidFromTrace([{ name: 'SetLayerTreeId', pid: 5 }]), 5)
  assert.equal(bench.rendererPidFromTrace([]), null)
})

test('o fixture tem IDs únicos, os três tipos de bloco e conexões entre notas', () => {
  const nodes = bench.buildFixtureNodes(24)
  assert.equal(nodes.length, 24)
  assert.equal(new Set(nodes.map((node) => node.id)).size, 24)
  assert.deepEqual([...new Set(nodes.map((node) => node.type))].sort(), ['file', 'group', 'note'])
  const edges = bench.buildFixtureEdges(nodes)
  const noteIds = new Set(nodes.filter((node) => node.type === 'note').map((node) => node.id))
  assert.ok(edges.length > 0)
  assert.ok(edges.every((edge) => noteIds.has(edge.source) && noteIds.has(edge.target)))
})

test('as rodadas alternam qual modo vai primeiro', () => {
  assert.deepEqual(bench.roundOrder(2), [
    { round: 1, mode: 'off' },
    { round: 1, mode: 'on' },
    { round: 2, mode: 'on' },
    { round: 2, mode: 'off' },
  ])
  assert.deepEqual(bench.roundOrder(2, true), [
    { round: 1, mode: 'baseline' },
    { round: 2, mode: 'baseline' },
  ])
})

test('o benchmark exige exatamente dois toggles de estado concluídos por rodada', () => {
  assert.doesNotThrow(() => bench.assertInteractionProfile({ sidebarToggleCount: 2 }))
  assert.throws(() => bench.assertInteractionProfile({ sidebarToggleCount: 0 }), /perfil incompleto/)
  assert.throws(() => bench.assertInteractionProfile({ sidebarToggleCount: 1 }), /perfil incompleto/)
  assert.throws(() => bench.assertInteractionProfile({ sidebarToggleCount: 3 }), /perfil incompleto/)
})

test('o resumo usa a mediana por modo e o custo por quadro', () => {
  const run = (mode, fps, estilo, frames) => ({
    mode,
    frames: { fps, p95Ms: 1, p99Ms: 1, acimaDe25Ms: 0, frames },
    trace: { estiloMs: estilo, layoutMs: 0, paintMs: 0, composicaoMs: 0, scriptMs: 0 },
    porQuadro: bench.perFrame({ estiloMs: estilo, layoutMs: 0, paintMs: 0, composicaoMs: 0 }, frames),
    longTasks: { count: 0, totalMs: 0 },
  })
  const summary = bench.summarizeRuns([run('baseline', 8, 120, 40), run('off', 10, 100, 50), run('off', 30, 300, 150), run('off', 20, 200, 100), run('on', 50, 60, 300)])
  assert.equal(summary.baseline.fps, 8)
  assert.equal(summary.off.fps, 20)
  assert.equal(summary.off.estiloMs, 200)
  assert.equal(summary.off.estiloPorQuadroMs, 2)
  assert.equal(summary.on.rodadas, 1)
  assert.equal(bench.perFrame({ estiloMs: 1, layoutMs: 1, paintMs: 1, composicaoMs: 1 }, 0).estiloMs, null)
})

test('backend do ANGLE: dedicada só com Vulkan, integrada só com GL', () => {
  assert.deepEqual(bench.chromiumArgs({ gpu: 'integrada', angle: 'gl' }), [])
  assert.deepEqual(bench.chromiumArgs({ gpu: 'dedicada', angle: 'vulkan' })[0], '--use-angle=vulkan')
  assert.throws(() => bench.chromiumArgs({ gpu: 'dedicada', angle: 'gl' }), /exige --angle=vulkan/)
  assert.throws(() => bench.chromiumArgs({ gpu: 'integrada', angle: 'vulkan' }), /escolhe a GPU dedicada/)
})

test('a medição falha se a GPU que renderizou não é a pedida', () => {
  const intel = { renderer: 'ANGLE (Intel)', ativa: { vendorId: 0x8086 } }
  const nvidia = { renderer: 'ANGLE (NVIDIA)', ativa: { vendorId: 0x10de } }
  const semGpu = { renderer: 'Disabled', ativa: { vendorId: 0 } }
  assert.doesNotThrow(() => bench.assertRequestedGpu('integrada', intel))
  assert.doesNotThrow(() => bench.assertRequestedGpu('dedicada', nvidia))
  assert.throws(() => bench.assertRequestedGpu('integrada', nvidia), /pedida a GPU integrada/)
  assert.throws(() => bench.assertRequestedGpu('dedicada', intel), /pedida a GPU dedicada/)
  assert.throws(() => bench.assertRequestedGpu('dedicada', semGpu), /não subiu/)
  assert.doesNotThrow(() => bench.assertRequestedGpu('padrao', semGpu))
})

test('--onboarding abre o tutorial antes das rodadas; sem a flag o tour fica fechado', () => {
  assert.equal(bench.parseArgs([]).onboarding, false)
  assert.equal(bench.parseArgs(['--onboarding']).onboarding, true)
})

test('o app real mantém minimapa, céu, grade e observadores do tutorial de acordo com o modo', () => {
  const surfaces = (mode, onboarding) => ({
    performanceMode: mode,
    minimapVisible: mode === 'off',
    ambientStarfieldVisible: mode === 'off',
    backgroundGridVisible: mode === 'off',
    onboardingVisible: onboarding,
    onboardingRingVisible: onboarding,
  })

  assert.doesNotThrow(() => bench.assertPerformanceModeSurfaces(surfaces('off', true), 'off', true))
  assert.doesNotThrow(() => bench.assertPerformanceModeSurfaces(surfaces('on', true), 'on', true))
  assert.throws(
    () => bench.assertPerformanceModeSurfaces({ ...surfaces('on', true), minimapVisible: true }, 'on', true),
    /minimapa incorreto/,
  )
  assert.throws(
    () => bench.assertPerformanceModeSurfaces({ ...surfaces('on', true), backgroundGridVisible: true }, 'on', true),
    /grade pontilhada incorreta/,
  )
  assert.throws(
    () => bench.assertPerformanceModeSurfaces(surfaces('on', false), 'on', true),
    /superfícies do tutorial incorretas/,
  )
})

test('o resumo que a bancada procura nas Configurações ainda é o que a tela diz', () => {
  const ler = (arquivo) => fs.readFileSync(path.join(__dirname, '../src/features', arquivo), 'utf8')
  const portugues = ler('i18n/areas/chat.ts').split('} as const')[0].split(/\r?\n/)
  const chave = portugues.find((linha) => bench.PERFORMANCE_MODE_SUMMARY.test(linha))?.match(/^ {2}'([^']+)'/)?.[1]
  assert.ok(chave, 'o resumo não está mais no catálogo em português')
  assert.ok(ler('shared/performance/PerformanceModeSection.tsx').includes(`'${chave}'`))
})

test('o baseline histórico é reconhecido sem exigir o modo Performance', () => {
  assert.doesNotThrow(() => bench.assertLegacyBaselineSurfaces({
    performanceMode: null,
    backgroundGridVisible: true,
    minimapVisible: false,
    ambientStarfieldVisible: false,
    onboardingVisible: false,
    onboardingRingVisible: false,
  }))
  assert.throws(() => bench.assertLegacyBaselineSurfaces({
    performanceMode: 'off',
    backgroundGridVisible: true,
    minimapVisible: true,
    ambientStarfieldVisible: false,
    onboardingVisible: false,
    onboardingRingVisible: false,
  }), /anteceder o atributo/)
  assert.throws(() => bench.assertLegacyBaselineSurfaces({
    performanceMode: null,
    backgroundGridVisible: false,
    onboardingVisible: false,
    onboardingRingVisible: false,
  }), /grade pontilhada deveria estar visível/)
})

test('a interação só alterna grupos da sidebar: o botão Ajuda fica de fora', () => {
  assert.match(bench.SIDEBAR_GROUPS_SELECTOR, /button\[aria-expanded\]/)
  assert.match(bench.SIDEBAR_GROUPS_SELECTOR, /:not\(\[data-felixo-help-trigger\]\)/)
  assert.match(bench.LEGACY_TOOLBAR_TOGGLE_SELECTOR, /Recolher funções auxiliares/)
  assert.match(bench.LEGACY_TOOLBAR_TOGGLE_SELECTOR, /Expandir funções auxiliares/)
})

test('um grupo debaixo do card do tutorial conta como coberto; sem o tour, nunca', () => {
  const card = { closest: (selector) => (selector === '[data-felixo-onboarding]' ? card : null) }
  const outro = { closest: () => null }
  const filho = { closest: () => null }
  const heading = () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }), contains: (node) => node === filho })
  const withHit = (hit, run) => {
    const previous = globalThis.document
    globalThis.document = { elementFromPoint: () => hit }
    try {
      return run()
    } finally {
      globalThis.document = previous
    }
  }
  assert.equal(withHit(card, () => bench.isCoveredByTour(heading())), true)
  assert.equal(withHit(outro, () => bench.isCoveredByTour(heading())), false)
  assert.equal(withHit(null, () => bench.isCoveredByTour(heading())), false)
  // O próprio grupo (ou um filho dele) no centro: não está coberto.
  assert.equal(withHit(filho, () => bench.isCoveredByTour(heading())), false)
})
