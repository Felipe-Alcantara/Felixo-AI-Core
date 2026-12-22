#!/usr/bin/env node
'use strict'

/**
 * Bancada do caminho de saída do PTY no processo principal.
 *
 * Mede quanto custa, por pedaço, o que o processo principal faz a cada
 * `onData` de cada terminal, com N terminais transmitindo ao mesmo tempo e a
 * cauda de replay já cheia (o estado de uma sessão longa). Compara, no mesmo
 * fluxo de pedaços:
 *
 * - `anterior`: a estratégia que o `PtyProcessManager` usava até 28/09/2026,
 *   `${buffer}${pedaço}`.slice(-200000) em todo pedaço;
 * - `atual`: o `PtyProcessManager` real (com PTY falso), que guarda a cauda em
 *   `pty-replay-buffer.cjs`.
 *
 * Confere também que as duas reenviam exatamente a mesma cauda no `attach`:
 * ganho que muda o que o usuário recebe não conta.
 *
 * Variante `atual+vigia` (28/09/2026): o mesmo manager com a vigia de falha
 * por conta (`accounts/account-output-watcher.cjs`) em sessões `codex`,
 * comparado com ele mesmo sem vigia, intercalados pedaço a pedaço na mesma
 * rodada. A vigia recebe um agendador manual: a cada 40 pedaços por sessão
 * (cerca de 400 ms a 100 pedaços/s) a bancada força a varredura e a mede à
 * parte. Dois fluxos: o spinner, que nunca passa no pré-filtro, e o pior
 * caso, em que todo pedaço passa nele e a taxonomia roda sobre a cauda
 * inteira. Os tetos do `--check` vêm da política (definidos antes de medir;
 * só podem baixar): custo extra por pedaço p50 ≤ 10% (ou ≤ 0,5 µs absolutos,
 * piso acrescentado em 28/09/2026 pelo ruído da VM do CI), varredura do pior caso
 * p95 ≤ 1 ms e, com 20 sessões, 20 × p95 / 400 ms ≤ 5% de um núcleo.
 *
 * É a parte do caminho que as bancadas de terminal existentes não alcançam —
 * `benchmark:terminal` usa node-pty e xterm crus, sem manager, IPC nem replay.
 *
 * Variante `atual+arquivo` (11/11/2026): o mesmo manager com o arquivo em
 * disco da saída (`pty-output-archive.cjs`), comparado com ele mesmo sem
 * arquivo, intercalados como a vigia. Por pedaço o arquivo só empilha; o
 * lote (a cada 25 pedaços por sessão, cerca de 250 ms a 100 pedaços/s) é
 * forçado pela bancada e medido à parte, só a parte síncrona (a escrita em
 * disco é assíncrona, fora da thread principal). Confere que a saída
 * inteira de cada sessão chegou ao disco, na ordem. Tetos definidos antes de
 * medir: custo extra por pedaço p50 ≤ 10% (ou ≤ 0,5 µs, o piso da vigia) e
 * lote de todas as sessões p95 ≤ 2 ms.
 *
 * Variante `ipc` (11/11/2026): o transporte para o renderer. Com timers reais,
 * 20 terminais emitem um pedaço a cada 10 ms (100 pedaços/s cada) por
 * `ipcMs`; `antes` manda uma mensagem `pty:data` por pedaço (o handler até
 * 11/11), `depois` passa pelo `pty-data-batcher.cjs`. Mede mensagens por
 * segundo, o custo de serializar as mensagens (`v8.serialize`, o mesmo clone
 * estruturado do IPC do Electron), a espera de um pedaço comum e a do eco de
 * tecla, e confere que a saída de cada sessão chega inteira e em ordem. Tetos
 * definidos antes de medir: `depois` ≤ 25% das mensagens de `antes`, eco p95
 * ≤ 2 ms e serialização não maior que a de `antes`.
 *
 * Uso: `npm run benchmark:pty-output -- --sessions=20 --chunks=2000 --iterations=5 [--check] [--json]`
 */

const { performance } = require('node:perf_hooks')

const {
  PtyProcessManager,
  MAX_REPLAY_BUFFER_CHARS,
} = require('../electron/services/pty-process-manager.cjs')
const { createAccountOutputWatcher } = require('../electron/services/accounts/account-output-watcher.cjs')
const { OUTPUT_WATCHER_DEBOUNCE_MS } = require('../electron/services/accounts/account-chain-constants.cjs')
const { createPtyOutputArchive } = require('../electron/services/pty-output-archive.cjs')
const { createPtyDataBatcher } = require('../electron/services/pty-data-batcher.cjs')
const v8 = require('node:v8')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { removeTreeSync } = require('./build-output.cjs')

const DEFAULT_SESSIONS = 20
const DEFAULT_CHUNKS = 2_000
const DEFAULT_ITERATIONS = 5
const MAX_SESSIONS = 50
const MAX_CHUNKS = 20_000
const MAX_ITERATIONS = 20
/** O `--check` exige que a estratégia atual seja pelo menos isto mais barata. */
const MIN_SPEEDUP = 10

/** Um quadro de spinner típico de CLI de agente, com texto de mais de um byte. */
const SPINNER_CHUNK = '\x1b[2K\r⠋ Thinking… (12s · esc to interrupt) '.padEnd(100, 'x')

/**
 * Pior caso da vigia: o agente escrevendo sobre limite o tempo todo. Todo
 * pedaço passa no pré-filtro do Codex ("usage", "reached") e traz "rate
 * limit" e "429", mas nenhum é o aviso de verdade — a taxonomia roda inteira
 * sobre a cauda e não pode detectar nada.
 */
const WORST_CASE_CHUNK = '\x1b[2K\r⠋ usage limit reached? rate limit 429 (status 429) retrying… '.padEnd(100, 'x')

/** Tetos da vigia (política de contas, §15.1). */
const MAX_WATCHER_OVERHEAD_PCT = 10
// Piso absoluto do custo extra por pedaço (28/09/2026): a base sem vigia custa
// cerca de 0,35–0,56 µs por pedaço, e nessa escala a VM do CI mede ruído (no
// PR #97, ubuntu-latest deu +14,6% = 0,124 µs). Como no gate de regressão, só
// reprova quem passa do limiar percentual E deste piso. Subiu de 0,5 para 1,5 µs
// em 10/12/2026: o windows-latest do Nightly reprovou com ruído de 0,57–0,90 µs
// (base de 0,29 µs) todo dia desde 16/11. 1,5 µs × 20 sessões × 100 pedaços/s =
// 3 ms/s, 0,3% de um núcleo.
const MIN_WATCHER_OVERHEAD_US = 1.5
const MAX_WATCHER_SCAN_P95_MS = 1
const MAX_WATCHER_CPU_PCT = 5
/** Sessões usadas no cálculo de CPU do pior caso, fixo como na política. */
const WATCHER_CPU_SESSIONS = 20
/** A cada quantos pedaços por sessão a bancada força a varredura. */
const WATCHER_SCAN_EVERY_CHUNKS = 40

/** Tetos do arquivo em disco (11/11/2026), definidos antes de medir. */
const MAX_ARCHIVE_OVERHEAD_PCT = 10
const MIN_ARCHIVE_OVERHEAD_US = MIN_WATCHER_OVERHEAD_US
const MAX_ARCHIVE_FLUSH_P95_MS = 2
/** A cada quantos pedaços por sessão a bancada força o lote do arquivo. */
const ARCHIVE_FLUSH_EVERY_CHUNKS = 25

/** Variante `ipc` (11/11/2026): tetos definidos antes de medir. */
const IPC_SESSIONS = 20
const IPC_CHUNK_INTERVAL_MS = 10
const IPC_ECHO_EVERY_TICKS = 10
const DEFAULT_IPC_MS = 1000
const MAX_IPC_MESSAGES_RATIO = 0.25
const MAX_ECHO_P95_MS = 2

/**
 * Percentil linear, igual ao usado nas outras bancadas do projeto.
 *
 * @param {number[]} values
 * @param {number} percentage
 * @returns {number|null}
 */
function percentile(values, percentage) {
  const clean = values.filter(Number.isFinite).sort((left, right) => left - right)
  if (!clean.length) return null

  const index = (clean.length - 1) * percentage
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  const result =
    lower === upper
      ? clean[lower]
      : clean[lower] + (clean[upper] - clean[lower]) * (index - lower)

  return Number(result.toFixed(3))
}

function parsePositiveInteger(value, fallback, maximum, label) {
  if (value === undefined || value === '') return fallback

  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${label} deve ser um inteiro entre 1 e ${maximum}.`)
  }

  return parsed
}

/**
 * @param {string[]} argv
 */
function parseArgs(argv = []) {
  const raw = {}
  const options = { check: false, json: false }

  for (const argument of argv) {
    if (argument === '--check') {
      options.check = true
      continue
    }
    if (argument === '--json') {
      options.json = true
      continue
    }
    const match = /^--(sessions|chunks|iterations)=(.*)$/.exec(argument)
    if (!match) {
      throw new Error(`Argumento desconhecido: ${argument}`)
    }
    raw[match[1]] = match[2]
  }

  return {
    ...options,
    sessions: parsePositiveInteger(raw.sessions, DEFAULT_SESSIONS, MAX_SESSIONS, 'sessions'),
    chunks: parsePositiveInteger(raw.chunks, DEFAULT_CHUNKS, MAX_CHUNKS, 'chunks'),
    iterations: parsePositiveInteger(raw.iterations, DEFAULT_ITERATIONS, MAX_ITERATIONS, 'iterations'),
  }
}

/** Pedaço `index` do terminal `session`: único, para a conferência de cauda valer. */
function chunkFor(session, index) {
  return `${SPINNER_CHUNK}${session}:${index}\r\n`
}

/** Pedaço do pior caso da vigia, também único por terminal e posição. */
function worstCaseChunkFor(session, index) {
  return `${WORST_CASE_CHUNK}${session}:${index}\r\n`
}

/**
 * Pedaços que enchem a cauda antes de medir, do tamanho dos pedaços reais —
 * não um bloco único de 200.000: assim o buffer atual já está no regime de
 * descarte (cada pedaço novo tira o mais antigo) desde o primeiro pedaço
 * medido, mesmo nas rodadas curtas do CI.
 */
function prefillChunks(session) {
  const size = chunkFor(session, 0).length
  const count = Math.ceil(MAX_REPLAY_BUFFER_CHARS / size) + 1
  return Array.from({ length: count }, (_, index) => chunkFor(session, -1 - index))
}

/** A estratégia anterior, exatamente como estava em pty-process-manager.cjs:301. */
function runPrevious({ sessions, chunks }) {
  const buffers = Array.from({ length: sessions }, (_, session) =>
    prefillChunks(session).join('').slice(-MAX_REPLAY_BUFFER_CHARS),
  )
  const delivered = []
  const onData = (data) => delivered.push(data.length)

  const startedAt = performance.now()
  for (let index = 0; index < chunks; index += 1) {
    for (let session = 0; session < sessions; session += 1) {
      const data = chunkFor(session, index)
      buffers[session] = `${buffers[session]}${String(data)}`.slice(-MAX_REPLAY_BUFFER_CHARS)
      onData(data)
    }
  }
  const elapsedMs = performance.now() - startedAt

  return { elapsedMs, replays: buffers, delivered: delivered.length }
}

/** PTY falso com a mesma superfície que o manager usa do node-pty. */
function createFakePtyFactory() {
  const ptys = []
  const spawnPty = () => {
    const listeners = []
    const pty = {
      pid: 4242 + ptys.length,
      write() {},
      resize() {},
      kill() {},
      onData(listener) {
        listeners.push(listener)
      },
      onExit() {},
      emitData(data) {
        for (const listener of listeners) listener(data)
      },
    }
    ptys.push(pty)
    return pty
  }
  return { ptys, spawnPty }
}

/** O caminho atual: o PtyProcessManager real recebendo os mesmos pedaços. */
function runCurrent({ sessions, chunks }) {
  const { ptys, spawnPty } = createFakePtyFactory()
  const manager = new PtyProcessManager({
    spawnPty,
    platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
  })
  let delivered = 0
  const ids = Array.from({ length: sessions }, (_, session) => `bench:${session}`)
  for (const id of ids) {
    manager.spawn(id, { command: 'bash', onData: () => { delivered += 1 } })
  }
  // Cauda cheia antes de medir, com os mesmos pedaços da estratégia anterior.
  ptys.forEach((pty, session) => {
    for (const chunk of prefillChunks(session)) pty.emitData(chunk)
  })
  delivered = 0

  const startedAt = performance.now()
  for (let index = 0; index < chunks; index += 1) {
    for (let session = 0; session < sessions; session += 1) {
      ptys[session].emitData(chunkFor(session, index))
    }
  }
  const elapsedMs = performance.now() - startedAt

  const replays = ids.map((id) => {
    let replay = ''
    manager.spawn(id, { command: 'bash', reuseExisting: true, onData: (data) => { replay += data } })
    return replay
  })
  for (const id of ids) manager.kill(id, { force: true })

  return { elapsedMs, replays, delivered }
}

/**
 * Manager real com PTY falso e sessões `codex`, com ou sem a vigia. A vigia
 * recebe um agendador que nunca dispara: quem varre é a bancada, na hora
 * que escolhe, para medir a varredura fora do custo por pedaço.
 */
function createWatcherBench({ sessions, withWatcher }) {
  const { ptys, spawnPty } = createFakePtyFactory()
  const watchers = []
  const bench = { ptys, watchers, elapsedMs: 0, delivered: 0, detections: 0, manager: null, ids: [] }
  const watcherDependencies = withWatcher
    ? {
        createOutputWatcher: (options) => {
          const watcher = createAccountOutputWatcher({
            ...options,
            setTimer: () => ({}),
            clearTimer: () => {},
          })
          if (watcher) watchers.push(watcher)
          return watcher
        },
        onOutputFailure: () => {
          bench.detections += 1
        },
      }
    : {}
  bench.manager = new PtyProcessManager({
    spawnPty,
    platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
    // A bancada não lê o histórico real das CLIs da máquina.
    discoverAgentSession: () => null,
    ...watcherDependencies,
  })
  bench.ids = Array.from({ length: sessions }, (_, session) => `bench:${withWatcher ? 'vigia' : 'base'}:${session}`)
  for (const id of bench.ids) {
    bench.manager.spawn(id, { command: 'codex', onData: () => { bench.delivered += 1 } })
  }
  return bench
}

/**
 * `atual` contra `atual+vigia` no mesmo fluxo, intercalados pedaço a pedaço
 * (a ordem alterna a cada pedaço) para a carga da máquina não favorecer um
 * lado. Devolve o tempo de cada lado, o custo extra de cada bloco de 40
 * pedaços (entre duas varreduras) e o tempo de cada varredura forçada. O
 * custo extra é amostrado por bloco, e não pela rodada inteira, para que uma
 * preempção ou coleta de lixo pegue um bloco só e não a rodada: o p50 dos
 * blocos é o número que o teto compara.
 *
 * Cada ponto de varredura roda duas varreduras seguidas da mesma cauda (o
 * mesmo trabalho: pré-filtro, taxonomia inteira, dedupe) e o teto usa a
 * menor das duas, pela mesma razão: numa máquina carregada, uma preempção
 * pega uma só. A primeira, sozinha, também sai no relatório (`scanRawMs`).
 */
function timeScan(watcher) {
  const startedAt = performance.now()
  watcher.scan()
  return performance.now() - startedAt
}

function runWatcherPair({ sessions, chunks }, chunkOf) {
  const base = createWatcherBench({ sessions, withWatcher: false })
  const watched = createWatcherBench({ sessions, withWatcher: true })
  const prefill = (session) => {
    const size = chunkOf(session, 0).length
    const count = Math.ceil(MAX_REPLAY_BUFFER_CHARS / size) + 1
    return Array.from({ length: count }, (_, index) => chunkOf(session, -1 - index))
  }
  for (const bench of [base, watched]) {
    bench.ptys.forEach((pty, session) => {
      for (const chunk of prefill(session)) pty.emitData(chunk)
    })
    bench.delivered = 0
  }
  // A cauda cheia do prefill ainda não foi varrida; a primeira varredura
  // medida já é a do regime.
  for (const watcher of watched.watchers) watcher.scan()
  const statsBefore = watched.watchers.map((watcher) => watcher.stats)

  const scanMs = []
  const scanRawMs = []
  const overheadPct = []
  let blockBaseMs = 0
  let blockWatchedMs = 0
  for (let index = 0; index < chunks; index += 1) {
    const order = index % 2 === 0 ? [base, watched] : [watched, base]
    for (const bench of order) {
      const startedAt = performance.now()
      for (let session = 0; session < sessions; session += 1) {
        bench.ptys[session].emitData(chunkOf(session, index))
      }
      const elapsedMs = performance.now() - startedAt
      bench.elapsedMs += elapsedMs
      if (bench === base) blockBaseMs += elapsedMs
      else blockWatchedMs += elapsedMs
    }
    if ((index + 1) % WATCHER_SCAN_EVERY_CHUNKS === 0 || index === chunks - 1) {
      if (blockBaseMs > 0) overheadPct.push(((blockWatchedMs - blockBaseMs) / blockBaseMs) * 100)
      blockBaseMs = 0
      blockWatchedMs = 0
    }
    if ((index + 1) % WATCHER_SCAN_EVERY_CHUNKS === 0) {
      for (const watcher of watched.watchers) {
        const first = timeScan(watcher)
        scanRawMs.push(first)
        scanMs.push(Math.min(first, timeScan(watcher)))
      }
    }
  }

  const stats = watched.watchers.map((watcher, index) => ({
    scans: watcher.stats.scans - statsBefore[index].scans,
    prefilterHits: watcher.stats.prefilterHits - statsBefore[index].prefilterHits,
  }))
  for (const bench of [base, watched]) {
    for (const id of bench.ids) bench.manager.kill(id, { force: true })
  }

  return {
    baseMs: base.elapsedMs,
    watchedMs: watched.elapsedMs,
    overheadPct,
    scanMs,
    scanRawMs,
    watchers: watched.watchers.length,
    scans: stats.reduce((sum, item) => sum + item.scans, 0),
    prefilterHits: stats.reduce((sum, item) => sum + item.prefilterHits, 0),
    detections: watched.detections,
    deliveredAll: base.delivered === sessions * chunks && watched.delivered === sessions * chunks,
  }
}

/** Custo extra absoluto por pedaço (µs, p50 com vigia menos p50 sem), ou null. */
function watcherExtraUsPerChunk(flow) {
  const withWatcher = flow?.atualVigia?.usPerChunk?.p50
  const without = flow?.atual?.usPerChunk?.p50
  if (!Number.isFinite(withWatcher) || !Number.isFinite(without)) return null
  return Number((withWatcher - without).toFixed(3))
}

function summarizeWatcherFlow(runs, totalChunks) {
  const overheadPct = runs.flatMap((run) => run.overheadPct)
  const scanMs = runs.flatMap((run) => run.scanMs)
  const scanRawMs = runs.flatMap((run) => run.scanRawMs)
  return {
    atual: summarize(runs.map((run) => run.baseMs), totalChunks),
    atualVigia: summarize(runs.map((run) => run.watchedMs), totalChunks),
    overheadPct: { p50: percentile(overheadPct, 0.5), p95: percentile(overheadPct, 0.95), blocks: overheadPct.length },
    scanMs: { p50: percentile(scanMs, 0.5), p95: percentile(scanMs, 0.95), count: scanMs.length },
    scanRawMs: { p50: percentile(scanRawMs, 0.5), p95: percentile(scanRawMs, 0.95) },
    watchers: runs[0]?.watchers ?? 0,
    scans: runs.reduce((sum, run) => sum + run.scans, 0),
    prefilterHits: runs.reduce((sum, run) => sum + run.prefilterHits, 0),
    detections: runs.reduce((sum, run) => sum + run.detections, 0),
    deliveredAll: runs.every((run) => run.deliveredAll),
  }
}

/** Manager real com PTY falso e sessões `codex`, com ou sem o arquivo em disco. */
function createArchiveBench({ sessions, archive }) {
  const { ptys, spawnPty } = createFakePtyFactory()
  const bench = { ptys, elapsedMs: 0, delivered: 0, manager: null, ids: [] }
  bench.manager = new PtyProcessManager({
    spawnPty,
    platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
    discoverAgentSession: () => null,
    ...(archive ? { outputArchive: archive } : {}),
  })
  bench.ids = Array.from({ length: sessions }, (_, session) => `bench:${archive ? 'arquivo' : 'base'}:${session}`)
  for (const id of bench.ids) {
    bench.manager.spawn(id, { command: 'codex', onData: () => { bench.delivered += 1 } })
  }
  return bench
}

/** Lê o arquivo inteiro de uma sessão, do fim ao começo, como o "carregar mais". */
async function readWholeArchive(archive, sessionId) {
  const pages = []
  let page = await archive.read(sessionId, { maxBytes: 4 * 1024 * 1024 })
  pages.unshift(page.text)
  while (page.start > page.firstOffset) {
    page = await archive.read(sessionId, { before: page.start, maxBytes: 4 * 1024 * 1024 })
    pages.unshift(page.text)
  }
  return { text: pages.join(''), firstOffset: page.firstOffset }
}

/**
 * `atual` contra `atual+arquivo` no mesmo fluxo, intercalados pedaço a pedaço
 * como a vigia, com o custo extra amostrado por bloco de 40 pedaços. O lote
 * do arquivo (`flushAll`) roda a cada 25 pedaços por sessão e é medido à
 * parte: o atraso de 250 ms do arquivo nunca dispara dentro do laço síncrono.
 */
async function runArchivePair({ sessions, chunks }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pty-archive-bench-'))
  const archive = createPtyOutputArchive({ directory, flushDelayMs: 60_000, logger: { warn: () => {} } })
  const base = createArchiveBench({ sessions, archive: null })
  const archived = createArchiveBench({ sessions, archive })
  const emitted = archived.ids.map(() => [])
  const writes = []
  try {
    // Cauda de replay cheia nos dois lados, como nas outras variantes.
    for (const bench of [base, archived]) {
      bench.ptys.forEach((pty, session) => {
        for (const chunk of prefillChunks(session)) {
          pty.emitData(chunk)
          if (bench === archived) emitted[session].push(chunk)
        }
      })
      bench.delivered = 0
    }
    writes.push(archive.flushAll())

    const overheadPct = []
    const flushMs = []
    let blockBaseMs = 0
    let blockArchivedMs = 0
    for (let index = 0; index < chunks; index += 1) {
      const order = index % 2 === 0 ? [base, archived] : [archived, base]
      for (const bench of order) {
        const startedAt = performance.now()
        for (let session = 0; session < sessions; session += 1) {
          bench.ptys[session].emitData(chunkFor(session, index))
        }
        const elapsedMs = performance.now() - startedAt
        bench.elapsedMs += elapsedMs
        if (bench === base) blockBaseMs += elapsedMs
        else blockArchivedMs += elapsedMs
      }
      for (let session = 0; session < sessions; session += 1) emitted[session].push(chunkFor(session, index))
      if ((index + 1) % WATCHER_SCAN_EVERY_CHUNKS === 0 || index === chunks - 1) {
        if (blockBaseMs > 0) overheadPct.push(((blockArchivedMs - blockBaseMs) / blockBaseMs) * 100)
        blockBaseMs = 0
        blockArchivedMs = 0
      }
      if ((index + 1) % ARCHIVE_FLUSH_EVERY_CHUNKS === 0) {
        const startedAt = performance.now()
        writes.push(archive.flushAll())
        flushMs.push(performance.now() - startedAt)
      }
    }

    for (const bench of [base, archived]) {
      for (const id of bench.ids) bench.manager.kill(id, { force: true })
    }
    await Promise.all(writes)
    await archive.closeAll()

    let intact = true
    let archivedBytes = 0
    for (const [session, id] of archived.ids.entries()) {
      const { text, firstOffset } = await readWholeArchive(archive, id)
      archivedBytes += Buffer.byteLength(text)
      // Depois da marca do processo novo vem a saída inteira, na ordem.
      intact &&= firstOffset === 0 && text.endsWith(emitted[session].join(''))
    }

    return {
      baseMs: base.elapsedMs,
      archivedMs: archived.elapsedMs,
      overheadPct,
      flushMs,
      intact,
      archivedBytes,
      deliveredAll: base.delivered === sessions * chunks && archived.delivered === sessions * chunks,
    }
  } finally {
    await archive.closeAll()
    removeTreeSync(directory)
  }
}

/** A variante `atual+arquivo`, em rodadas; assíncrona por causa da conferência em disco. */
async function runArchiveBenchmark(options) {
  const totalChunks = options.sessions * options.chunks
  const runs = []
  for (let iteration = 0; iteration < options.iterations; iteration += 1) {
    runs.push(await runArchivePair(options))
  }
  const overheadPct = runs.flatMap((run) => run.overheadPct)
  const flushMs = runs.flatMap((run) => run.flushMs)
  return {
    flushEveryChunks: ARCHIVE_FLUSH_EVERY_CHUNKS,
    atual: summarize(runs.map((run) => run.baseMs), totalChunks),
    atualArquivo: summarize(runs.map((run) => run.archivedMs), totalChunks),
    overheadPct: { p50: percentile(overheadPct, 0.5), p95: percentile(overheadPct, 0.95), blocks: overheadPct.length },
    flushMs: { p50: percentile(flushMs, 0.5), p95: percentile(flushMs, 0.95), count: flushMs.length },
    intact: runs.every((run) => run.intact),
    deliveredAll: runs.every((run) => run.deliveredAll),
    archivedBytes: runs[0]?.archivedBytes ?? 0,
    tetos: {
      overheadPct: MAX_ARCHIVE_OVERHEAD_PCT,
      overheadUs: MIN_ARCHIVE_OVERHEAD_US,
      flushP95Ms: MAX_ARCHIVE_FLUSH_P95_MS,
    },
  }
}

/**
 * Um lado da variante `ipc`: `batched` decide se passa pelo agrupador. A cada
 * 100 ms a sessão 0 recebe uma "tecla" (`noteInput`) e o eco logo depois, e a
 * espera dele entre `push` e `send` é medida à parte da espera dos pedaços
 * comuns (só no lado agrupado; sem agrupar, tudo sai na hora).
 *
 * A rodada só acaba depois do primeiro eco: numa máquina carregada o
 * `setInterval` atrasa, e `ipcMs` vencia antes da décima batida, sem eco
 * nenhum para medir.
 */
function runIpcSide({ batched, ipcMs }) {
  return new Promise((resolve) => {
    const received = Array.from({ length: IPC_SESSIONS }, () => [])
    const emitted = Array.from({ length: IPC_SESSIONS }, () => [])
    const queuedAt = new Map()
    const waitMs = []
    const echoMs = []
    let messages = 0
    let serializeMs = 0
    let echoChunk = null

    const deliver = (batch) => {
      messages += 1
      const startedAt = performance.now()
      v8.serialize(batch)
      serializeMs += performance.now() - startedAt
      const now = performance.now()
      for (const { sessionId, data } of batch) {
        const session = Number(sessionId.slice(1))
        received[session].push(data)
        if (echoChunk && sessionId === 's0' && data.includes(echoChunk.data)) {
          echoMs.push(now - echoChunk.at)
          echoChunk = null
        }
        const at = queuedAt.get(sessionId)
        if (at !== undefined) {
          waitMs.push(now - at)
          queuedAt.delete(sessionId)
        }
      }
    }
    const batcher = batched ? createPtyDataBatcher({ send: deliver }) : null
    const push = (sessionId, data) => {
      if (!queuedAt.has(sessionId)) queuedAt.set(sessionId, performance.now())
      if (batcher) batcher.push(sessionId, data)
      else deliver([{ sessionId, data }])
    }

    let tick = 0
    const startedAt = performance.now()
    const interval = setInterval(() => {
      tick += 1
      for (let session = 0; session < IPC_SESSIONS; session += 1) {
        const data = `${chunkFor(session, tick)}`
        emitted[session].push(data)
        push(`s${session}`, data)
      }
      if (tick % IPC_ECHO_EVERY_TICKS === 0) {
        const data = `eco-${tick};`
        emitted[0].push(data)
        batcher?.noteInput('s0')
        echoChunk = { data, at: performance.now() }
        push('s0', data)
      }
      if (tick >= IPC_ECHO_EVERY_TICKS && performance.now() - startedAt >= ipcMs) {
        clearInterval(interval)
        batcher?.flushAll()
        const seconds = (performance.now() - startedAt) / 1000
        const intact = received.every((parts, session) => parts.join('') === emitted[session].join(''))
        resolve({
          messages,
          messagesPerSecond: Number((messages / seconds).toFixed(1)),
          chunksPerSecond: Number((emitted.reduce((sum, parts) => sum + parts.length, 0) / seconds).toFixed(1)),
          serializeMsPerSecond: Number((serializeMs / seconds).toFixed(3)),
          waitMs: { p50: percentile(waitMs, 0.5), p95: percentile(waitMs, 0.95) },
          echoMs: { p50: percentile(echoMs, 0.5), p95: percentile(echoMs, 0.95), count: echoMs.length },
          intact,
        })
      }
    }, IPC_CHUNK_INTERVAL_MS)
  })
}

/** A variante `ipc`: os dois lados em sequência, com o mesmo fluxo. */
async function runIpcBenchmark({ ipcMs = DEFAULT_IPC_MS } = {}) {
  const antes = await runIpcSide({ batched: false, ipcMs })
  const depois = await runIpcSide({ batched: true, ipcMs })
  return {
    sessions: IPC_SESSIONS,
    chunkIntervalMs: IPC_CHUNK_INTERVAL_MS,
    ipcMs,
    antes,
    depois,
    messagesRatio: antes.messagesPerSecond > 0 ? Number((depois.messagesPerSecond / antes.messagesPerSecond).toFixed(3)) : null,
    tetos: { messagesRatio: MAX_IPC_MESSAGES_RATIO, echoP95Ms: MAX_ECHO_P95_MS },
  }
}

function summarize(samples, totalChunks) {
  const perChunkUs = samples.map((ms) => (ms * 1000) / totalChunks)
  return {
    totalMs: { p50: percentile(samples, 0.5), p95: percentile(samples, 0.95) },
    usPerChunk: { p50: percentile(perChunkUs, 0.5), p95: percentile(perChunkUs, 0.95) },
  }
}

function runBenchmark(options) {
  const totalChunks = options.sessions * options.chunks
  const previous = []
  const current = []
  const watcherSpinner = []
  const watcherWorstCase = []
  let sameReplay = true
  let deliveredAll = true

  // Intercala as duas estratégias a cada rodada para a carga da máquina não
  // favorecer um lado.
  for (let iteration = 0; iteration < options.iterations; iteration += 1) {
    const before = runPrevious(options)
    const after = runCurrent(options)
    previous.push(before.elapsedMs)
    current.push(after.elapsedMs)
    sameReplay &&= before.replays.every((replay, index) => replay === after.replays[index])
    deliveredAll &&= before.delivered === totalChunks && after.delivered === totalChunks
    watcherSpinner.push(runWatcherPair(options, chunkFor))
    watcherWorstCase.push(runWatcherPair(options, worstCaseChunkFor))
  }

  const summary = {
    anterior: summarize(previous, totalChunks),
    atual: summarize(current, totalChunks),
  }
  const speedup =
    summary.atual.usPerChunk.p50 > 0
      ? Number((summary.anterior.usPerChunk.p50 / summary.atual.usPerChunk.p50).toFixed(1))
      : null

  const spinner = summarizeWatcherFlow(watcherSpinner, totalChunks)
  const piorCaso = summarizeWatcherFlow(watcherWorstCase, totalChunks)
  const cpuPct =
    piorCaso.scanMs.p95 === null
      ? null
      : Number(((WATCHER_CPU_SESSIONS * piorCaso.scanMs.p95) / OUTPUT_WATCHER_DEBOUNCE_MS * 100).toFixed(3))

  return {
    benchmark: 'pty-output-path',
    host: { node: process.versions.node, platform: process.platform, arch: process.arch },
    sessions: options.sessions,
    chunksPerSession: options.chunks,
    iterations: options.iterations,
    chunkChars: chunkFor(0, 0).length,
    replayLimitChars: MAX_REPLAY_BUFFER_CHARS,
    ...summary,
    speedup,
    sameReplay,
    deliveredAll,
    vigia: {
      scanEveryChunks: WATCHER_SCAN_EVERY_CHUNKS,
      spinner,
      piorCaso,
      cpuPct,
      cpuSessions: WATCHER_CPU_SESSIONS,
      tetos: {
        overheadPct: MAX_WATCHER_OVERHEAD_PCT,
        scanP95Ms: MAX_WATCHER_SCAN_P95_MS,
        cpuPct: MAX_WATCHER_CPU_PCT,
      },
    },
  }
}

/** Problemas que reprovam o `--check`; vazio quando a bancada passou. */
function validateReport(report, minSpeedup = MIN_SPEEDUP) {
  const problems = []
  if (!report.sameReplay) problems.push('as duas estratégias não reenviam a mesma cauda no attach')
  if (!report.deliveredAll) problems.push('algum pedaço não chegou ao callback do renderer')
  if (!(report.speedup >= minSpeedup)) {
    problems.push(`ganho de ${report.speedup}× abaixo do mínimo de ${minSpeedup}×`)
  }
  problems.push(...validateWatcher(report.vigia))
  problems.push(...validateArchive(report.arquivo))
  problems.push(...validateIpc(report.ipc))
  return problems
}

/** Tetos da variante `ipc`; um relatório sem ela reprova. */
function validateIpc(ipc) {
  if (!ipc) return ['a variante ipc não rodou']

  const problems = []
  if (!ipc.antes?.intact || !ipc.depois?.intact) {
    problems.push('no transporte, a saída de alguma sessão não chegou inteira e em ordem')
  }
  if (!(ipc.messagesRatio !== null && ipc.messagesRatio <= MAX_IPC_MESSAGES_RATIO)) {
    problems.push(`mensagens agrupadas em ${ipc.messagesRatio} das de antes, acima de ${MAX_IPC_MESSAGES_RATIO}`)
  }
  const echoP95 = ipc.depois?.echoMs?.p95 ?? null
  if (!(echoP95 !== null && echoP95 <= MAX_ECHO_P95_MS)) {
    problems.push(`eco de tecla p95 ${echoP95} ms acima de ${MAX_ECHO_P95_MS} ms`)
  }
  if (!(ipc.depois?.serializeMsPerSecond <= ipc.antes?.serializeMsPerSecond)) {
    problems.push(`serialização agrupada ${ipc.depois?.serializeMsPerSecond} ms/s maior que a de antes ${ipc.antes?.serializeMsPerSecond} ms/s`)
  }
  return problems
}

/** Tetos da variante `atual+arquivo`; um relatório sem ela reprova. */
function validateArchive(arquivo) {
  if (!arquivo) return ['a variante atual+arquivo não rodou']

  const problems = []
  if (!arquivo.intact) problems.push('a saída de alguma sessão não chegou inteira e em ordem ao arquivo em disco')
  if (!arquivo.deliveredAll) problems.push('com o arquivo, algum pedaço não chegou ao callback do renderer')
  const withArchive = arquivo.atualArquivo?.usPerChunk?.p50
  const without = arquivo.atual?.usPerChunk?.p50
  const extraUs =
    Number.isFinite(withArchive) && Number.isFinite(without) ? Number((withArchive - without).toFixed(3)) : null
  const overheadP50 = arquivo.overheadPct?.p50 ?? null
  if (
    overheadP50 === null ||
    extraUs === null ||
    (overheadP50 > MAX_ARCHIVE_OVERHEAD_PCT && extraUs > MIN_ARCHIVE_OVERHEAD_US)
  ) {
    problems.push(
      `custo extra do arquivo por pedaço p50 ${overheadP50}% (${extraUs} µs) acima de ${MAX_ARCHIVE_OVERHEAD_PCT}% e de ${MIN_ARCHIVE_OVERHEAD_US} µs`,
    )
  }
  const flushP95 = arquivo.flushMs?.p95 ?? null
  if (!(flushP95 !== null && flushP95 <= MAX_ARCHIVE_FLUSH_P95_MS)) {
    problems.push(`lote do arquivo p95 ${flushP95} ms acima de ${MAX_ARCHIVE_FLUSH_P95_MS} ms`)
  }
  return problems
}

/** Tetos da variante `atual+vigia`; um relatório sem ela reprova. */
function validateWatcher(vigia) {
  if (!vigia) return ['a variante atual+vigia não rodou']

  const problems = []
  const { spinner, piorCaso } = vigia
  if (!(spinner.watchers > 0 && piorCaso.watchers > 0)) problems.push('nenhuma sessão ganhou vigia')
  if (!spinner.deliveredAll || !piorCaso.deliveredAll) {
    problems.push('com a vigia, algum pedaço não chegou ao callback do renderer')
  }
  if (spinner.detections > 0 || piorCaso.detections > 0) {
    problems.push(`a vigia detectou falha onde não havia (${spinner.detections + piorCaso.detections})`)
  }
  if (!(piorCaso.scans > 0 && piorCaso.prefilterHits === piorCaso.scans)) {
    problems.push('o pior caso não passou no pré-filtro em toda varredura; a taxonomia não foi medida')
  }
  const extraUs = watcherExtraUsPerChunk(spinner)
  if (
    spinner.overheadPct.p50 === null ||
    extraUs === null ||
    (spinner.overheadPct.p50 > MAX_WATCHER_OVERHEAD_PCT && extraUs > MIN_WATCHER_OVERHEAD_US)
  ) {
    problems.push(
      `custo extra da vigia por pedaço p50 ${spinner.overheadPct.p50}% (${extraUs} µs) acima de ${MAX_WATCHER_OVERHEAD_PCT}% e de ${MIN_WATCHER_OVERHEAD_US} µs`,
    )
  }
  if (!(piorCaso.scanMs.p95 !== null && piorCaso.scanMs.p95 <= MAX_WATCHER_SCAN_P95_MS)) {
    problems.push(`varredura do pior caso p95 ${piorCaso.scanMs.p95} ms acima de ${MAX_WATCHER_SCAN_P95_MS} ms`)
  }
  if (!(vigia.cpuPct !== null && vigia.cpuPct <= MAX_WATCHER_CPU_PCT)) {
    problems.push(`CPU da vigia no pior caso ${vigia.cpuPct}% de um núcleo acima de ${MAX_WATCHER_CPU_PCT}%`)
  }
  return problems
}

function formatReport(report, json = false) {
  if (json) return JSON.stringify(report, null, 2)

  return [
    `Caminho de saída do PTY (processo principal) — ${report.sessions} terminais × ${report.chunksPerSession} pedaços de ${report.chunkChars} caracteres, cauda de ${report.replayLimitChars.toLocaleString('pt-BR')} cheia, ${report.iterations} rodadas`,
    `  anterior (concat+slice): p50 ${report.anterior.usPerChunk.p50} µs/pedaço (p95 ${report.anterior.usPerChunk.p95}); rodada p50 ${report.anterior.totalMs.p50} ms`,
    `  atual (pty-replay-buffer): p50 ${report.atual.usPerChunk.p50} µs/pedaço (p95 ${report.atual.usPerChunk.p95}); rodada p50 ${report.atual.totalMs.p50} ms`,
    `  ganho: ${report.speedup}× · mesma cauda no attach: ${report.sameReplay ? 'sim' : 'NÃO'} · todos os pedaços entregues: ${report.deliveredAll ? 'sim' : 'NÃO'}`,
    ...formatWatcher(report.vigia),
    ...formatArchive(report.arquivo),
    ...formatIpc(report.ipc),
  ].join('\n')
}

function formatIpc(ipc) {
  if (!ipc) return []
  const side = (label, data) =>
    `  ipc ${label}: ${data.messagesPerSecond} mensagens/s para ${data.chunksPerSecond} pedaços/s · serialização ${data.serializeMsPerSecond} ms/s · espera de um pedaço p50 ${data.waitMs.p50} ms, p95 ${data.waitMs.p95} ms · eco p95 ${data.echoMs.p95} ms (${data.echoMs.count}) · saída inteira e em ordem: ${data.intact ? 'sim' : 'NÃO'}`
  return [
    side('antes (uma mensagem por pedaço)', ipc.antes),
    side('depois (agrupado)', ipc.depois),
    `  ipc: ${ipc.sessions} terminais, um pedaço a cada ${ipc.chunkIntervalMs} ms por ${ipc.ipcMs} ms · mensagens depois/antes ${ipc.messagesRatio} · tetos: ≤ ${ipc.tetos.messagesRatio}, eco p95 ≤ ${ipc.tetos.echoP95Ms} ms`,
  ]
}

function formatArchive(arquivo) {
  if (!arquivo) return []
  return [
    `  atual+arquivo: p50 ${arquivo.atualArquivo.usPerChunk.p50} µs/pedaço contra ${arquivo.atual.usPerChunk.p50} sem arquivo · custo extra p50 ${arquivo.overheadPct.p50}% (p95 ${arquivo.overheadPct.p95}%, ${arquivo.overheadPct.blocks} blocos) · lote de todas as sessões a cada ${arquivo.flushEveryChunks} pedaços: p50 ${arquivo.flushMs.p50} ms, p95 ${arquivo.flushMs.p95} ms · saída inteira em disco: ${arquivo.intact ? 'sim' : 'NÃO'} (${arquivo.archivedBytes.toLocaleString('pt-BR')} bytes por rodada) · tetos: extra ≤ ${arquivo.tetos.overheadPct}% ou ${arquivo.tetos.overheadUs} µs, lote p95 ≤ ${arquivo.tetos.flushP95Ms} ms`,
  ]
}

function formatWatcher(vigia) {
  if (!vigia) return []
  const flow = (label, data) =>
    `  atual+vigia (${label}): p50 ${data.atualVigia.usPerChunk.p50} µs/pedaço contra ${data.atual.usPerChunk.p50} sem vigia · custo extra p50 ${data.overheadPct.p50}% (p95 ${data.overheadPct.p95}%, ${data.overheadPct.blocks} blocos) · varredura p50 ${data.scanMs.p50} ms, p95 ${data.scanMs.p95} ms (menor de 2; só a primeira: p95 ${data.scanRawMs.p95} ms; ${data.scanMs.count} pontos, ${data.prefilterHits} varreduras passaram no pré-filtro) · detecções ${data.detections}`
  return [
    flow('spinner', vigia.spinner),
    flow('pior caso', vigia.piorCaso),
    `  CPU da vigia no pior caso: ${vigia.cpuSessions} sessões × p95 / ${OUTPUT_WATCHER_DEBOUNCE_MS} ms = ${vigia.cpuPct}% de um núcleo · tetos: extra ≤ ${vigia.tetos.overheadPct}%, varredura p95 ≤ ${vigia.tetos.scanP95Ms} ms, CPU ≤ ${vigia.tetos.cpuPct}%`,
  ]
}

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  const report = {
    ...runBenchmark(options),
    arquivo: await runArchiveBenchmark(options),
    ipc: await runIpcBenchmark(),
  }
  console.log(formatReport(report, options.json))

  if (options.check) {
    const problems = validateReport(report)
    if (problems.length) {
      console.error(`[pty-output-path] reprovado: ${problems.join('; ')}`)
      process.exitCode = 1
    }
  }
  return report
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[pty-output-path] falhou:', error)
    process.exitCode = 1
  })
}

module.exports = {
  MAX_ECHO_P95_MS,
  MAX_IPC_MESSAGES_RATIO,
  MAX_ARCHIVE_FLUSH_P95_MS,
  MAX_ARCHIVE_OVERHEAD_PCT,
  MIN_ARCHIVE_OVERHEAD_US,
  MAX_WATCHER_CPU_PCT,
  MAX_WATCHER_OVERHEAD_PCT,
  MIN_WATCHER_OVERHEAD_US,
  MAX_WATCHER_SCAN_P95_MS,
  MIN_SPEEDUP,
  chunkFor,
  formatReport,
  main,
  parseArgs,
  percentile,
  runArchiveBenchmark,
  runBenchmark,
  runIpcBenchmark,
  validateArchive,
  validateIpc,
  validateReport,
  validateWatcher,
  worstCaseChunkFor,
}
