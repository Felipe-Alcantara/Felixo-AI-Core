'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { countReceivedLines, measurementEnv, readOptions, summarize } = require('./pty-output-loss-benchmark.cjs')

test('conta cada linha da sessão uma vez, com sequências do ConPTY no meio', () => {
  const output = [
    '\x1b[2J\x1b]0;node\x07cpus=4\r\n',
    'session-1 output-0 xxx\r\n',
    '\x1b[32msession-1\x1b[1Coutput-1 xxx\r\n',
    'session-1 output-1 xxx\r\n',
    'session-11 output-2 xxx\r\n',
  ].join('')

  assert.equal(countReceivedLines(output, 1), 2)
})

test('resume as sessões incompletas por 100 rodadas, por condição', () => {
  const round = (condition, incomplete) => ({ condition, sessions: 20, spawnFailures: 0, incomplete: Array(incomplete).fill({}) })

  const crash = { condition: 'processos', crashed: true, sessions: 0, spawnFailures: 0, incomplete: [] }

  assert.deepEqual(summarize([round('processos', 3), crash, round('processos', 0), round('sem-carga', 0)]), [
    { condition: 'sem-carga', rounds: 1, appCrashes: 0, sessions: 20, incompleteSessions: 0, incompletePer100Rounds: 0, roundsWithLoss: 0, spawnFailures: 0 },
    { condition: 'processos', rounds: 2, appCrashes: 1, sessions: 40, incompleteSessions: 3, incompletePer100Rounds: 150, roundsWithLoss: 1, spawnFailures: 0 },
  ])
})

test('o app medido usa casa temporária e não enxerga as CLIs da pessoa', () => {
  // Sem letra de unidade: no POSIX o ':' separa as entradas do PATH.
  const home = path.join(path.sep, 'casa')
  const nodeDir = path.join(home, 'node')
  const system = path.join(path.sep, 'casarao')
  const env = measurementEnv({
    temp: 'temporaria',
    flagFile: 'sinal',
    install: false,
    home,
    nodeDir,
    baseEnv: { Path: [system, path.join(home, 'npm'), nodeDir].join(path.delimiter) },
  })

  assert.equal(env.Path, [system, nodeDir].join(path.delimiter))
  assert.equal(env.USERPROFILE, 'temporaria')
  assert.equal(env.FELIXO_DEVTOOLS_MOCK_PTY, '0')
  assert.equal(env.FELIXO_AUTO_INSTALL_CLIS, '0')
  assert.equal('FELIXO_DEVTOOLS_FAKE_CLI_PTY' in env, false)
})

test('recusa condição e número que não existem', () => {
  assert.throws(() => readOptions(['--conditions', 'outra']), /desconhecida/)
  assert.throws(() => readOptions(['--rounds', '0']), /inválido/)
  assert.deepEqual(readOptions([]).conditions, ['sem-carga', 'processos'])
})
