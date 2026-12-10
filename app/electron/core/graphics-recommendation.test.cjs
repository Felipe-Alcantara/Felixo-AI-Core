'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')

const { createGpuInfoWatcher } = require('./gpu-info-watcher.cjs')

const {
  clearGraphicsRecommendation,
  createGpuCrashRecorder,
  dismissGraphicsRecommendation,
  evaluateGpuAfterReady,
  persistGraphicsRecommendation,
  readDismissedSignal,
  readGraphicsRecommendation,
} = require('./graphics-recommendation.cjs')

/** SQLite-free fake filesystem, isolado em memória por teste. */
function fakeFileSystem() {
  const files = new Map()
  return {
    files,
    mkdirSync: () => {},
    writeFileSync: (filePath, content) => files.set(filePath, content),
    readFileSync: (filePath) => {
      if (!files.has(filePath)) {
        const error = new Error('ENOENT')
        error.code = 'ENOENT'
        throw error
      }
      return files.get(filePath)
    },
    rmSync: (filePath) => {
      files.delete(filePath)
    },
    // persistGraphicsMode grava por temporário + rename (core/atomic-write.cjs).
    renameSync: (from, to) => {
      files.set(to, files.get(from))
      files.delete(from)
    },
    unlinkSync: (filePath) => {
      files.delete(filePath)
    },
  }
}

test('persistGraphicsRecommendation grava e readGraphicsRecommendation lê de volta', () => {
  const fileSystem = fakeFileSystem()
  persistGraphicsRecommendation({
    userDataPath: '/perfil',
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['webgl'],
    detectedAt: '2026-09-10T12:00:00.000Z',
    fileSystem,
  })

  const lida = readGraphicsRecommendation('/perfil', fileSystem)
  assert.deepEqual(lida, {
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['webgl'],
    detectedAt: '2026-09-10T12:00:00.000Z',
  })
})

test('sem recomendação persistida, ou userDataPath vazio: devolve null', () => {
  const fileSystem = fakeFileSystem()
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
  assert.equal(readGraphicsRecommendation('', fileSystem), null)
  assert.equal(readGraphicsRecommendation(undefined, fileSystem), null)
})

test('clearGraphicsRecommendation apaga sem lançar mesmo sem nada salvo', () => {
  const fileSystem = fakeFileSystem()
  assert.doesNotThrow(() => clearGraphicsRecommendation('/perfil', fileSystem))
  persistGraphicsRecommendation({
    userDataPath: '/perfil',
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['webgl'],
    detectedAt: '2026-09-10T12:00:00.000Z',
    fileSystem,
  })
  clearGraphicsRecommendation('/perfil', fileSystem)
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('evaluateGpuAfterReady: GPU saudável não persiste nada e limpa recomendação velha', async () => {
  const fileSystem = fakeFileSystem()
  persistGraphicsRecommendation({
    userDataPath: '/perfil',
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['webgl'],
    detectedAt: '2026-09-09T00:00:00.000Z',
    fileSystem,
  })

  const resultado = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: () => ({ gpu_compositing: 'enabled', webgl: 'enabled', rasterization: 'enabled' }),
    fileSystem,
  })

  assert.deepEqual(resultado, { evaluated: true, recommended: false })
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('evaluateGpuAfterReady: GPU incompatível persiste a recomendação com motivo e timestamp', async () => {
  const fileSystem = fakeFileSystem()

  const resultado = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: () => ({ gpu_compositing: 'blocklisted', webgl: 'enabled', rasterization: 'enabled' }),
    now: () => '2026-09-10T15:00:00.000Z',
    fileSystem,
  })

  assert.equal(resultado.evaluated, true)
  assert.equal(resultado.recommended, true)
  assert.deepEqual(resultado.recommendation, {
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['gpu_compositing'],
    detectedAt: '2026-09-10T15:00:00.000Z',
  })
  assert.deepEqual(readGraphicsRecommendation('/perfil', fileSystem), resultado.recommendation)
})

test('evaluateGpuAfterReady: getGPUFeatureStatus assíncrona (Promise) também funciona', async () => {
  const fileSystem = fakeFileSystem()
  const resultado = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: async () => ({ webgl: 'disabled_off' }),
    fileSystem,
  })
  assert.equal(resultado.recommended, true)
})

test('evaluateGpuAfterReady: sessão já em software rendering não avalia nada e limpa recomendação velha', async () => {
  const fileSystem = fakeFileSystem()
  persistGraphicsRecommendation({
    userDataPath: '/perfil',
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['webgl'],
    detectedAt: '2026-09-09T00:00:00.000Z',
    fileSystem,
  })
  let chamou = false

  const resultado = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: () => {
      chamou = true
      return {}
    },
    alreadyUsingSoftwareRendering: true,
    fileSystem,
  })

  assert.deepEqual(resultado, { evaluated: false, recommended: false })
  assert.equal(chamou, false, 'não deveria nem consultar a GPU quando já está em software')
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('evaluateGpuAfterReady: getGPUFeatureStatus indisponível (não é função) não quebra o boot', async () => {
  const fileSystem = fakeFileSystem()
  const resultado = await evaluateGpuAfterReady({ userDataPath: '/perfil', fileSystem })
  assert.deepEqual(resultado, { evaluated: false, recommended: false })
})

test('evaluateGpuAfterReady: getGPUFeatureStatus que lança não derruba o app nem mexe na recomendação existente', async () => {
  const fileSystem = fakeFileSystem()
  persistGraphicsRecommendation({
    userDataPath: '/perfil',
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['webgl'],
    detectedAt: '2026-09-09T00:00:00.000Z',
    fileSystem,
  })

  const resultado = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: () => {
      throw new Error('API indisponível nesta build')
    },
    fileSystem,
  })

  assert.deepEqual(resultado, { evaluated: false, recommended: false })
  // Recomendação de um boot anterior continua valendo — uma falha de
  // consulta não é evidência de que o problema sumiu.
  assert.notEqual(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('evaluateGpuAfterReady: espera a GPU responder antes de ler o status (sem falsa recomendação)', async () => {
  // Medido em 26/09/2026 (Electron 41.10.7): no whenReady o status é sempre o
  // padrão `disabled_software`, e só depois do `gpu-info-update` vira o real.
  const fileSystem = fakeFileSystem()
  let gpuResponded = false
  const resultado = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    waitForGpuInfo: async () => {
      gpuResponded = true
      return true
    },
    getGPUFeatureStatus: () =>
      gpuResponded
        ? { gpu_compositing: 'enabled', webgl: 'enabled', rasterization: 'enabled' }
        : { gpu_compositing: 'disabled_software', webgl: 'disabled_off', rasterization: 'disabled_software' },
    fileSystem,
  })

  assert.equal(resultado.recommended, false)
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('evaluateGpuAfterReady: GPU que não responde no prazo não vira recomendação', async () => {
  const fileSystem = fakeFileSystem()
  const resultado = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    waitForGpuInfo: async () => false,
    getGPUFeatureStatus: () => ({ gpu_compositing: 'disabled_software' }),
    fileSystem,
  })
  assert.deepEqual(resultado, { evaluated: false, recommended: false })
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

const HEALTHY = Object.freeze({ gpu_compositing: 'enabled', webgl: 'enabled', rasterization: 'enabled' })
const SOFTWARE = Object.freeze({ gpu_compositing: 'disabled_software', webgl: 'enabled', rasterization: 'disabled_software' })

/**
 * O `app` do Electron só com o evento e o status, e o observador real criado
 * antes do "whenReady", como no main.cjs. `sequence` são os eventos, cada um
 * com o status que passa a valer e o atraso desde o anterior.
 */
function gpuEvents(sequence) {
  const app = new EventEmitter()
  app.status = SOFTWARE // O padrão antes de a GPU responder.
  const watcher = createGpuInfoWatcher(app)
  const play = async () => {
    for (const { status, afterMs } of sequence) {
      await new Promise((resolve) => setTimeout(resolve, afterMs))
      app.status = status
      app.emit('gpu-info-update')
    }
  }
  return {
    app,
    options: {
      getGPUFeatureStatus: () => app.status,
      waitForGpuInfo: () => watcher.wait(1_000),
      onGpuInfoUpdate: (listener) => watcher.onUpdate(listener),
      settleMs: 250,
    },
    play,
  }
}

test('evaluateGpuAfterReady: GPU que cai logo depois do primeiro evento ainda recomenda (sequência medida)', async () => {
  // Medido em 26/09/2026 (Electron 41.10.7, --use-angle=d3d11): dois
  // gpu-info-update com 41 ms de diferença; o primeiro com a composição
  // ligada, o segundo (e o status final) com disabled_software.
  const fileSystem = fakeFileSystem()
  const { options, play } = gpuEvents([
    { status: HEALTHY, afterMs: 5 },
    { status: SOFTWARE, afterMs: 41 },
  ])
  const evaluation = evaluateGpuAfterReady({ userDataPath: '/perfil', fileSystem, ...options })
  await play()
  const resultado = await evaluation

  assert.equal(resultado.recommended, true)
  assert.deepEqual(readGraphicsRecommendation('/perfil', fileSystem).disabledFeatures, ['gpu_compositing', 'rasterization'])
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

test('evaluateGpuAfterReady: GPU que cai bem depois da janela ainda gera a recomendação para a próxima abertura', async () => {
  // A janela (settleMs) acaba aos ~255 ms; o status só cai aos ~405 ms.
  const fileSystem = fakeFileSystem()
  const { options, play } = gpuEvents([
    { status: HEALTHY, afterMs: 5 },
    { status: SOFTWARE, afterMs: 400 },
  ])
  const evaluation = evaluateGpuAfterReady({ userDataPath: '/perfil', fileSystem, keepWatching: true, ...options })
  const playing = play()
  const resultado = await evaluation
  assert.deepEqual({ ...resultado, stopWatching: typeof resultado.stopWatching }, { evaluated: true, recommended: false, stopWatching: 'function' })
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)

  await playing
  await tick()
  assert.deepEqual(readGraphicsRecommendation('/perfil', fileSystem).disabledFeatures, ['gpu_compositing', 'rasterization'])
  resultado.stopWatching()
})

test('evaluateGpuAfterReady: sem keepWatching o evento tardio continua sem efeito (comportamento de antes)', async () => {
  const fileSystem = fakeFileSystem()
  const { options, play } = gpuEvents([
    { status: HEALTHY, afterMs: 5 },
    { status: SOFTWARE, afterMs: 400 },
  ])
  const evaluation = evaluateGpuAfterReady({ userDataPath: '/perfil', fileSystem, ...options })
  const playing = play()
  assert.deepEqual(await evaluation, { evaluated: true, recommended: false })
  await playing
  await tick()
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('evaluateGpuAfterReady: evento tardio saudável não apaga a recomendação, e parar de observar encerra', async () => {
  const fileSystem = fakeFileSystem()
  const { app, options, play } = gpuEvents([
    { status: SOFTWARE, afterMs: 5 },
    { status: HEALTHY, afterMs: 400 },
  ])
  // Quantas assinaturas de gpu-info-update estão de pé: a da janela e a tardia.
  let subscribers = 0
  const onGpuInfoUpdate = (listener) => {
    subscribers += 1
    const stop = options.onGpuInfoUpdate(listener)
    return () => {
      subscribers -= 1
      stop()
    }
  }
  const evaluation = evaluateGpuAfterReady({ userDataPath: '/perfil', fileSystem, keepWatching: true, ...options, onGpuInfoUpdate })
  const playing = play()
  const resultado = await evaluation
  assert.equal(resultado.recommended, true)
  assert.equal(subscribers, 1, 'só a assinatura tardia fica de pé depois da janela')
  await playing
  await tick()
  // O evento tardio saudável não desfaz a recomendação que a janela gravou.
  assert.notEqual(readGraphicsRecommendation('/perfil', fileSystem), null)

  // Depois de parar, um evento tardio ruim não grava nada.
  clearGraphicsRecommendation('/perfil', fileSystem)
  resultado.stopWatching()
  assert.equal(subscribers, 0)
  app.status = SOFTWARE
  app.emit('gpu-info-update')
  await tick()
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('evaluateGpuAfterReady: um evento saudável depois, dentro da janela, não apaga o aviso já salvo', async () => {
  const fileSystem = fakeFileSystem()
  const { options, play } = gpuEvents([
    { status: SOFTWARE, afterMs: 5 },
    { status: HEALTHY, afterMs: 41 },
  ])
  const evaluation = evaluateGpuAfterReady({ userDataPath: '/perfil', fileSystem, ...options })
  await play()
  const resultado = await evaluation

  assert.equal(resultado.recommended, true)
  assert.notEqual(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('evaluateGpuAfterReady: janela inteira saudável limpa a recomendação antiga só no fim', async () => {
  const fileSystem = fakeFileSystem()
  persistGraphicsRecommendation({
    userDataPath: '/perfil',
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['gpu_compositing'],
    detectedAt: '2026-09-10T12:00:00.000Z',
    fileSystem,
  })
  const { options, play } = gpuEvents([
    { status: HEALTHY, afterMs: 5 },
    { status: HEALTHY, afterMs: 41 },
  ])
  const evaluation = evaluateGpuAfterReady({ userDataPath: '/perfil', fileSystem, ...options })
  await play()
  // Ainda dentro da janela: nada decidido.
  assert.notEqual(readGraphicsRecommendation('/perfil', fileSystem), null)

  assert.deepEqual(await evaluation, { evaluated: true, recommended: false })
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('recomendação recusada: o MESMO sinal não volta a incomodar no próximo boot', async () => {
  const fileSystem = fakeFileSystem()
  const featureStatus = { gpu_compositing: 'blocklisted', webgl: 'enabled', rasterization: 'enabled' }

  // Boot 1: detecta e persiste.
  const boot1 = await evaluateGpuAfterReady({ userDataPath: '/perfil', getGPUFeatureStatus: () => featureStatus, fileSystem })
  assert.equal(boot1.recommended, true)

  // A pessoa recusa (equivalente ao IPC graphics:dismiss-recommendation).
  dismissGraphicsRecommendation('/perfil', fileSystem)
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
  assert.deepEqual(readDismissedSignal('/perfil', fileSystem), {
    reason: 'gpu-feature-disabled',
    disabledFeatures: ['gpu_compositing'],
  })

  // Boot 2: MESMO sinal (o driver continua exatamente igual) — fica quieto,
  // não persiste recomendação nova nenhuma.
  const boot2 = await evaluateGpuAfterReady({ userDataPath: '/perfil', getGPUFeatureStatus: () => featureStatus, fileSystem })
  assert.equal(boot2.recommended, false)
  assert.equal(boot2.dismissed, true)
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('recomendação recusada: um sinal DIFERENTE volta a perguntar', async () => {
  const fileSystem = fakeFileSystem()

  const boot1 = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: () => ({ gpu_compositing: 'blocklisted', webgl: 'enabled', rasterization: 'enabled' }),
    fileSystem,
  })
  assert.equal(boot1.recommended, true)
  dismissGraphicsRecommendation('/perfil', fileSystem)

  // Boot 2: agora é o webgl que quebrou também — sinal diferente do que foi
  // recusado (['gpu_compositing'] !== ['gpu_compositing','webgl']).
  const boot2 = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: () => ({ gpu_compositing: 'blocklisted', webgl: 'disabled_off', rasterization: 'enabled' }),
    fileSystem,
  })
  assert.equal(boot2.recommended, true)
  assert.deepEqual(readGraphicsRecommendation('/perfil', fileSystem).disabledFeatures, ['gpu_compositing', 'webgl'])
})

test('sinal de GPU incompatível NUNCA sobrescreve a escolha manual da pessoa (só sugere)', async () => {
  const fileSystem = fakeFileSystem()
  const { resolveGraphicsProfile } = require('./graphics-mode.cjs')

  // A pessoa escolheu manualmente "GPU normal" (hardware) mesmo sabendo do
  // risco — o modo persistido continua sendo exatamente esse, mesmo depois
  // de detectar e recomendar o compatível.
  const perfilAntes = resolveGraphicsProfile({
    argv: [], environment: {}, userDataPath: '', platformName: 'linux',
    totalMemoryBytes: 16 * 1024 * 1024 * 1024, cpuCount: 8,
  })
  assert.equal(perfilAntes.mode, 'auto') // sem persisted mode ainda, é o baseline

  const resultado = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: () => ({ gpu_compositing: 'blocklisted' }),
    alreadyUsingSoftwareRendering: false, // ex.: modo manual 'hardware', GPU ligada nesta sessão
    fileSystem,
  })

  // Recomenda — mas isso é só um arquivo de sugestão separado. O modo
  // gráfico em si (o que resolveGraphicsProfile realmente aplicaria) nunca
  // é tocado por evaluateGpuAfterReady — só persistGraphicsMode() (chamado
  // manualmente via graphics:set-mode) muda isso.
  assert.equal(resultado.recommended, true)
  assert.equal(fileSystem.files.has('graphics-mode.json'), false)
})

test('precedência de graphics-mode.cjs (CLI > env > persisted > default) continua intacta', () => {
  const { resolveGraphicsProfile } = require('./graphics-mode.cjs')

  const porCli = resolveGraphicsProfile({
    argv: ['--felixo-graphics-mode=software'],
    environment: { FELIXO_GRAPHICS_MODE: 'hardware' },
    userDataPath: '',
    platformName: 'linux',
    totalMemoryBytes: 16 * 1024 * 1024 * 1024,
  })
  assert.equal(porCli.mode, 'software')
  assert.equal(porCli.source, 'cli')
})

test('recomendação aceita: persistGraphicsMode grava o que o próximo boot vai ler', () => {
  const { persistGraphicsMode, resolveGraphicsProfile } = require('./graphics-mode.cjs')
  const fileSystem = fakeFileSystem()

  // Equivalente ao clique em "Usar modo compatível": graphics:set-mode('software').
  persistGraphicsMode({ userDataPath: '/perfil', mode: 'software', fileSystem })

  // Próximo boot: resolveGraphicsProfile lê exatamente esse modo persistido.
  const proximoBoot = resolveGraphicsProfile({
    argv: [], environment: {}, userDataPath: '/perfil', platformName: 'win32',
    totalMemoryBytes: 16 * 1024 * 1024 * 1024, fileSystem,
  })
  assert.equal(proximoBoot.mode, 'software')
  assert.equal(proximoBoot.useSoftwareRendering, true)
  assert.equal(proximoBoot.source, 'profile')
})

const gpuGone = (reason = 'killed') => ({ type: 'GPU', reason })

test('createGpuCrashRecorder: uma queda isolada não recomenda; a segunda grava gpu-process-crashed', () => {
  const fileSystem = fakeFileSystem()
  const recorder = createGpuCrashRecorder({ userDataPath: '/perfil', now: () => 'T', fileSystem })

  assert.equal(recorder.record(gpuGone()), false)
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)

  assert.equal(recorder.record(gpuGone('crashed')), true)
  assert.deepEqual(readGraphicsRecommendation('/perfil', fileSystem), {
    reason: 'gpu-process-crashed',
    disabledFeatures: [],
    detectedAt: 'T',
  })
  assert.equal(recorder.count(), 2)
})

test('createGpuCrashRecorder: ignora outros processos e saída limpa', () => {
  const fileSystem = fakeFileSystem()
  const recorder = createGpuCrashRecorder({ userDataPath: '/perfil', fileSystem })
  recorder.record({ type: 'Utility', reason: 'crashed' })
  recorder.record({ type: 'GPU', reason: 'clean-exit' })
  recorder.record({ type: 'GPU', reason: 'clean-exit' })
  assert.equal(recorder.count(), 0)
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('createGpuCrashRecorder: recusa anterior da recomendação por queda mantém silêncio', () => {
  const fileSystem = fakeFileSystem()
  const first = createGpuCrashRecorder({ userDataPath: '/perfil', fileSystem })
  first.record(gpuGone())
  first.record(gpuGone())
  dismissGraphicsRecommendation('/perfil', fileSystem)

  const second = createGpuCrashRecorder({ userDataPath: '/perfil', fileSystem })
  second.record(gpuGone())
  assert.equal(second.record(gpuGone()), false)
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem), null)
})

test('abertura saudável seguinte não apaga a recomendação por queda do processo de GPU', async () => {
  const fileSystem = fakeFileSystem()
  const recorder = createGpuCrashRecorder({ userDataPath: '/perfil', fileSystem })
  recorder.record(gpuGone())
  recorder.record(gpuGone())

  const verdict = await evaluateGpuAfterReady({
    userDataPath: '/perfil',
    getGPUFeatureStatus: () => HEALTHY,
    fileSystem,
  })
  assert.equal(verdict.recommended, false)
  assert.equal(readGraphicsRecommendation('/perfil', fileSystem)?.reason, 'gpu-process-crashed')
})
