'use strict'

/**
 * @module phone-server
 * O `claude remote-control` de uma pasta: sobe, religa com espera crescente, reconhece o que só a
 * pessoa resolve (confiar na pasta, ligar o Remote Control, entrar na conta) e encerra a árvore inteira.
 *
 * O servidor religado traz de volta as conversas que atendia, por cerca de 4 horas: o Claude guarda isso
 * na própria pasta, desde que ele não tenha subido com `--no-create-session-in-dir`.
 */

const fs = require('node:fs')
const spawnChildProcess = require('cross-spawn')
const { stripVTControlCharacters } = require('node:util')
const { appText } = require('../../core/app-locale.cjs')
const { killProcessTree } = require('../../core/process-tree.cjs')
const { runSupervisedProcess } = require('../../core/supervised-process.cjs')

// O servidor não avisa que está pronto; as recusas saem em menos que isto.
const READY_MS = 4_000
const STABLE_MS = 60_000
const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000]
const ANSWER_DELAY_MS = 15_000
const ANSWER_TRIES = 40

const FAILURES = [
  ['trust', /Workspace not trusted/i],
  ['consent', /"Enable Remote Control\?" got no answer/i],
  ['settings', /did not start, because sessions would skip/i],
  ['login', /must be logged in|requires (?:a )?claude\.ai subscription|full-scope login token|Authentication failed \(401\)/i],
]

/** @returns {'trust' | 'consent' | 'settings' | 'login' | null} `null`: falha que pode passar sozinha. */
function classifyFailure(output) {
  return FAILURES.find(([, pattern]) => pattern.test(output))?.[0] ?? null
}

/**
 * @param {object} options
 * @param {string} options.folder
 * @param {() => { command: string, args: string[], env: object }} options.prepare - Montado a cada subida.
 * @param {() => void} options.onChange - O `status()` mudou.
 */
function createPhoneServer({
  folder,
  prepare,
  onChange,
  spawn = spawnChildProcess,
  killTree = killProcessTree,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  now = Date.now,
}) {
  let status = { state: 'off', reason: null, message: '', pid: null }
  let wanted = false
  let failures = 0
  let answerTries = 0
  let timer = null
  let abort = null
  let running = null

  const set = (state, extra = {}) => {
    status = { state, reason: null, message: '', pid: null, ...extra }
    onChange()
  }
  const later = (ms, run) => {
    clearTimeoutFn(timer)
    timer = setTimeoutFn(run, ms)
  }

  function failed(reason, message) {
    if (reason === 'trust' || reason === 'consent') {
      // A pessoa responde num terminal: a tentativa seguinte já encontra a resposta gravada pelo Claude.
      if (answerTries < ANSWER_TRIES) later(ANSWER_DELAY_MS, () => launch({ quiet: true }))
      answerTries += 1
      set('blocked', { reason })
      return
    }
    if (reason === 'login' || reason === 'settings') {
      set('blocked', { reason, message })
      return
    }
    later(RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)], launch)
    failures += 1
    set('retrying', { reason, message })
  }

  function launch({ quiet = false } = {}) {
    timer = null
    if (!wanted) return
    if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
      failed('folder', appText('A pasta não foi encontrada.', 'The folder was not found.'))
      return
    }
    abort = new AbortController()
    const { signal } = abort
    const startedAt = now()
    let pid = null
    later(READY_MS, () => set('running', { pid }))
    // À espera da pessoa, a pergunta continua na tela enquanto o app confere de novo.
    const { state, reason, message } = quiet ? status : { state: 'starting' }
    set(state, { reason: reason ?? null, message: message ?? '' })
    const onChild = (child) => {
      pid = child.pid ?? null
      set(state, { ...status, pid })
    }
    running = run(signal, onChild).then((result) => {
      clearTimeoutFn(timer)
      if (!wanted || signal.aborted) return
      if (now() - startedAt >= STABLE_MS) failures = 0
      const output = stripVTControlCharacters(`${result.stdout ?? ''}\n${result.stderr ?? ''}`)
      const lastLine = output.split('\n').map((line) => line.trim()).filter(Boolean).at(-1) ?? ''
      failed(classifyFailure(output), result.error?.message ?? lastLine.slice(0, 200))
    })
  }

  async function run(signal, onChild) {
    try {
      const { command, args, env } = prepare()
      return await runSupervisedProcess({
        command,
        args,
        cwd: folder,
        env,
        signal,
        outputLimit: 4_000,
        killTree,
        spawn: (...call) => {
          const child = spawn(...call)
          onChild(child)
          return child
        },
      })
    } catch (error) {
      return { error }
    }
  }

  return {
    status: () => status,
    start() {
      wanted = true
      failures = 0
      answerTries = 0
      launch()
    },
    /** A pessoa pediu para tentar agora, sem esperar o relógio. */
    retry() {
      if (!wanted || !['blocked', 'retrying'].includes(status.state)) return
      clearTimeoutFn(timer)
      this.start()
    },
    /** Resolve com o processo (e as conversas dele) encerrado. */
    async stop() {
      wanted = false
      clearTimeoutFn(timer)
      timer = null
      abort?.abort()
      await running
      if (!wanted && status.state !== 'off') set('off')
    },
  }
}

module.exports = { classifyFailure, createPhoneServer }
