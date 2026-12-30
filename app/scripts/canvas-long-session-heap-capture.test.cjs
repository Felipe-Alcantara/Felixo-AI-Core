'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { formatSummary, parseArgs, runLongSession, trend } = require('./canvas-long-session-heap-capture.cjs')

test('parseArgs aplica os padrões e aceita cada opção no formato --chave=valor', () => {
  assert.deepEqual(parseArgs(['--out-dir=/tmp/x']), {
    terminals: 6, webviews: 2, durationMinutes: 30, sampleIntervalMs: 60_000, outDir: '/tmp/x', packaged: '',
  })
  assert.deepEqual(
    parseArgs(['--terminals=10', '--webviews=3', '--duration-minutes=60', '--sample-interval-ms=15000', '--out-dir=/tmp/y', '--packaged=/tmp/felixo']),
    { terminals: 10, webviews: 3, durationMinutes: 60, sampleIntervalMs: 15000, outDir: '/tmp/y', packaged: '/tmp/felixo' },
  )
})

test('parseArgs exige --out-dir', () => {
  assert.throws(() => parseArgs(['--terminals=1']), /--out-dir/)
})

test('parseArgs rejeita --terminals/--webviews negativos ou não inteiros', () => {
  assert.throws(() => parseArgs(['--out-dir=/tmp/x', '--terminals=-1']), /--terminals/)
  assert.throws(() => parseArgs(['--out-dir=/tmp/x', '--webviews=1.5']), /--webviews/)
})

test('parseArgs rejeita opção desconhecida', () => {
  assert.throws(() => parseArgs(['--out-dir=/tmp/x', '--bogus=1']), /Opção desconhecida/)
})

test('no Windows a tabela de processos vem do CIM pelo PowerShell, no mesmo formato do ps', () => {
  const { readProcessTable } = require('./canvas-long-session-heap-capture.cjs')
  const calls = []
  const execFileSync = (file, args) => {
    calls.push({ file, args })
    return '4000 1200 81234 electron.exe\r\n4010 4000 302000 electron.exe\r\n4020 4010 9000 pwsh.exe\r\n88 4 512 Memory Compression\r\n'
  }

  const table = readProcessTable({ platform: 'win32', execFileSync })

  assert.equal(calls[0].file, 'powershell.exe')
  assert.match(calls[0].args.join(' '), /Win32_Process/)
  assert.deepEqual(table[1], { pid: 4010, ppid: 4000, rssKb: 302000, comm: 'electron.exe' })
  assert.equal(table[3].comm, 'Memory Compression')
})

test('fora do Windows a tabela segue vindo do ps', () => {
  const { readProcessTable } = require('./canvas-long-session-heap-capture.cjs')
  const calls = []
  const table = readProcessTable({
    platform: 'linux',
    execFileSync: (file, args) => {
      calls.push({ file, args })
      return '  10     1  2048 electron\n'
    },
  })

  assert.equal(calls[0].file, 'ps')
  assert.deepEqual(table, [{ pid: 10, ppid: 1, rssKb: 2048, comm: 'electron' }])
})

const amostra = (minuto, heapMiB) => ({
  at: new Date(minuto * 60_000).toISOString(),
  metrics: { JSHeapUsedSize: heapMiB * 1024 * 1024, Nodes: 2000, JSEventListeners: 900, V8PerContextDatas: 7 },
  rss: { totalMiB: 1500, processCount: 30 },
})

test('trend dá a variação por hora da reta das amostras, e null sem duas amostras em tempos diferentes', () => {
  const heap = (sample) => sample.metrics.JSHeapUsedSize / 1024 / 1024
  const subindo = trend([amostra(0, 100), amostra(30, 105), amostra(60, 110), amostra(120, 120)], heap)
  assert.equal(Math.round(subindo.first), 100)
  assert.equal(Math.round(subindo.last), 120)
  assert.equal(Math.round(subindo.percentPerHour), 10)
  assert.equal(Math.round(trend([amostra(0, 100), amostra(60, 100)], heap).percentPerHour), 0)
  assert.equal(trend([amostra(0, 100)], heap), null)
  assert.equal(trend([], heap), null)
})

test('formatSummary põe checkpoints e tendência em tabelas', () => {
  const samples = [amostra(0, 100), amostra(60, 104)]
  const trends = { 'Heap JS (MiB)': trend(samples, (sample) => sample.metrics.JSHeapUsedSize / 1024 / 1024) }
  const texto = formatSummary([{ name: '01-baseline', ...samples[0] }], trends)
  assert.match(texto, /\| 01-baseline \| 100\.0 \| 2000 \| 900 \| 7 \| 1500 \| 30 \|/)
  assert.match(texto, /\| Heap JS \(MiB\) \| 100\.0 \| 104\.0 \| 4\.00 \| 4\.0% \|/)
})

// Cada conexão do Playwright deixa um contexto V8 no renderer: abrir uma por ação fazia o medidor inchar o heap medido.
test('a sessão inteira usa uma conexão CDP só, e o app só recebe launch e quit por comando', async (t) => {
  t.mock.method(globalThis, 'setTimeout', (fn) => setImmediate(fn))
  const comandos = []
  let conexoes = 0
  const locator = new Proxy({}, { get: (_, nome) => (['first', 'locator'].includes(nome) ? () => locator : async () => {}) })
  const session = {
    on() {},
    detach: async () => {},
    send: async (metodo) => (metodo === 'Performance.getMetrics'
      ? { metrics: [['JSHeapUsedSize', 1], ['Nodes', 1], ['JSEventListeners', 1], ['V8PerContextDatas', 1]].map(([name, value]) => ({ name, value })) }
      : {}),
  }
  const page = {
    on() {},
    context: () => ({ newCDPSession: async () => session }),
    evaluate: async () => [],
    getByRole: () => locator,
    getByText: () => locator,
    keyboard: { press: async () => {}, type: async () => {} },
    locator: () => locator,
  }
  const devtools = {
    connect: async () => { conexoes += 1; return { browser: { close: async () => {} }, page } },
    executarDevtools: async ([comando]) => { comandos.push(comando); return { codigo: 0, saida: '' } },
    readState: () => ({ pid: 10 }),
  }
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heap-sessao-'))
  const options = { terminals: 0, webviews: 0, durationMinutes: 0.002, sampleIntervalMs: 20, outDir }
  // O snapshot falso sai vazio: a sessão termina, e só a análise dos arquivos reprova.
  await assert.rejects(
    runLongSession(options, { devtools, platform: 'linux', execFileSync: () => '10 1 2048 electron\n' }),
    SyntaxError,
  )
  assert.equal(conexoes, 1)
  assert.deepEqual(comandos, ['launch', 'quit'])
  assert.ok(fs.readFileSync(path.join(outDir, 'samples.jsonl'), 'utf8').includes('JSHeapUsedSize'))
  assert.ok(fs.existsSync(path.join(outDir, 'checkpoints', '06-apos-limpar-canvas.json')))
})
