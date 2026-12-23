'use strict'

/**
 * @module supervised-process
 * O ciclo de vida de um comando filho, num lugar só: nasce, junta o fim da saída, vence o
 * prazo, aceita cancelamento, mata a árvore e resolve uma vez. Cada chamador só traduz o
 * resultado bruto para o formato dele.
 *
 * Quem mata a árvore é quem resolve: o `close` do filho morto chega enquanto a graça do
 * SIGKILL ainda corre, e resolver por ele devolveria "código null", antes de a árvore
 * morrer (visto no npm, no macOS e no Ubuntu do CI, em 21/10/2026).
 *
 * A árvore, e não só o filho direto: o `py` lança o `python`, o pip lança o compilador do
 * pacote, um `.cmd` lança o `node`. No POSIX isso exige nascer `detached`, para o processo
 * liderar um grupo próprio que `killProcessTree` alcança; no Windows o `taskkill /T` desce
 * a árvore e dispensa isso.
 */

const spawnChildProcess = require('cross-spawn')
const { killProcessTree } = require('./process-tree.cjs')

/**
 * @param {object} options
 * @param {string} options.command
 * @param {string[]} [options.args]
 * @param {string} [options.cwd]
 * @param {object} [options.env]
 * @param {Array<string>} [options.stdio]
 * @param {string} [options.input] - Escrito no stdin do filho, que é fechado em seguida.
 * @param {boolean} [options.shell]
 * @param {number} [options.timeoutMs] - Sem ele, o prazo é de quem chama (via `signal`).
 * @param {AbortSignal} [options.signal] - Cancelamento pedido de fora.
 * @param {number} [options.outputLimit] - Caracteres guardados de stdout e de stderr (o fim).
 * @param {(pedaco: string) => void} [options.onOutput] - Cada pedaço de stdout e de stderr, na
 *   ordem em que chega: é o log ao vivo, e a única forma de ver os dois misturados.
 * @param {string} [options.platformName]
 * @param {{ ask: () => void, graceMs: number }} [options.cooperative] - Antes de matar, pede
 *   ao filho para sair sozinho e espera `graceMs`. Quem pede isso ganha também a garantia
 *   mais forte: mesmo quando é preciso matar, só resolve depois que o filho saiu de verdade.
 * @param {number} [options.killGraceMs] - Espera entre SIGTERM e SIGKILL.
 * @param {typeof spawnChildProcess} [options.spawn] - Injetável nos testes.
 * @param {typeof killProcessTree} [options.killTree] - Injetável nos testes.
 * @returns {Promise<{ code: number|null, signal: string|null, stdout: string, stderr: string,
 *   timedOut: boolean, cancelled: boolean, skipped: boolean, error?: Error, errorCode?: string }>}
 *   `skipped` é o cancelamento que chegou antes de o processo nascer; `error` é o evento
 *   `error` do filho. Só rejeita se o `spawn` lançar na hora.
 */
function runSupervisedProcess({
  command,
  args = [],
  cwd,
  env,
  input,
  stdio = [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  shell,
  timeoutMs,
  signal,
  outputLimit = 12000,
  onOutput,
  platformName = process.platform,
  cooperative,
  killGraceMs,
  spawn = spawnChildProcess,
  killTree = killProcessTree,
}) {
  const outcome = {
    code: null,
    signal: null,
    stdout: '',
    stderr: '',
    timedOut: false,
    cancelled: false,
    skipped: false,
  }

  if (signal?.aborted) {
    return Promise.resolve({ ...outcome, cancelled: true, skipped: true })
  }

  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio,
      windowsHide: true,
      detached: platformName !== 'win32',
      ...(shell ? { shell } : {}),
    })
    if (input !== undefined) {
      // Quem sai sem ler o pedido não pode derrubar o app com um EPIPE sem dono.
      child.stdin?.on('error', () => {})
      child.stdin?.end(input)
    }
    let settled = false
    let closed = false
    let killing = false
    let killed = false
    let timer
    let graceTimer

    const settle = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(graceTimer)
      signal?.removeEventListener('abort', onAbort)
      resolve({ ...outcome })
    }

    const stopTree = async () => {
      if (settled || killing) return
      killing = true
      try {
        await killTree({
          pid: child.pid,
          platformName,
          ...(killGraceMs === undefined ? {} : { graceMs: killGraceMs }),
        })
      } catch {
        // Melhor esforço: um kill que falha não pode deixar a chamada pendurada.
      }
      killed = true
      if (!cooperative || closed) settle()
    }

    // O primeiro motivo vale: um cancelamento depois do prazo não vira "cancelado".
    const interrupt = (reason) => {
      if (settled || outcome.timedOut || outcome.cancelled) return
      outcome[reason] = true
      if (!cooperative) {
        void stopTree()
        return
      }
      cooperative.ask()
      graceTimer = setTimeout(() => void stopTree(), cooperative.graceMs)
    }

    const onAbort = () => interrupt('cancelled')
    signal?.addEventListener('abort', onAbort, { once: true })
    if (timeoutMs !== undefined) timer = setTimeout(() => interrupt('timedOut'), timeoutMs)

    const keep = (current, chunk) => `${current}${chunk}`.slice(-outputLimit)
    for (const name of ['stdout', 'stderr']) {
      // Os filhos de mentira dos testes não têm `setEncoding`.
      child[name]?.setEncoding?.('utf8')
      child[name]?.on('data', (chunk) => {
        outcome[name] = keep(outcome[name], chunk)
        onOutput?.(String(chunk))
      })
    }
    if (input !== undefined) {
      // Filho que sai sem ler devolve EPIPE aqui; quem decide o resultado é o código de saída.
      child.stdin?.on('error', () => {})
      child.stdin?.end(input)
    }

    child.on('error', (error) => {
      outcome.error = error
      if (typeof error?.code === 'string') outcome.errorCode = error.code
      settle()
    })

    child.on('close', (code, closeSignal) => {
      closed = true
      outcome.code = code
      outcome.signal = closeSignal
      if (!killing || killed) settle()
    })
  })
}

module.exports = {
  runSupervisedProcess,
}
