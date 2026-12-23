/**
 * What the app still fixes on Windows node-pty sessions (measured on 1.2.0-beta.19).
 *
 * `WindowsPtyAgent.kill()` forks `conpty_console_list_agent.js` to list the
 * processes attached to the console and, in the same tick, closes the pseudo
 * console, so the helper only boots after the console is gone
 * (https://github.com/microsoft/node-pty/issues/952). It now answers an empty
 * list without noise, but it is still one Node process per closed terminal, and
 * when it takes more than 5 s node-pty kills the shell PID, which may have been
 * reused by then (https://github.com/microsoft/node-pty/issues/967). Closing the
 * pseudo console already ends every process attached to it, so this module
 * answers the helper's question locally: the shell PID while the session is
 * alive, and nothing once it has exited.
 *
 * With `useConptyDll` (the Claude terminals) node-pty never closes the output
 * reader when the shell ends: it only disposes its worker thread on a later chunk
 * of output, which a dead shell never sends, so the worker kept the process alive
 * forever (the hang that got the DLL reverted in 09/2026). The session now closes
 * it as the path without the DLL does: once the shell exits, after a quiet second.
 *
 * A program that ends on its own (no `kill()`) leaves its input pipe, its worker thread
 * and one conhost.exe behind for as long as the app runs, about 9 MB per terminal. The
 * native side has already forgotten the session, so closing our two ends of the pipes is
 * what makes conhost.exe leave: 10 of 10 stayed before, none after, on Windows 11.
 *
 * Since 1.2.0-beta.15 node-pty gives a terminal up when its output reader takes more
 * than 5 s to answer (https://github.com/microsoft/node-pty/issues/955). The timer runs
 * before the answer is read, so an app busy for 6 s (many agents opening, a loaded
 * computer) lost a terminal that was fine: 2 of 2 on Windows 11. It gets 60 s here.
 *
 * The end of a shell reaches JS from a native thread. When Electron is already taking Node
 * down, that call throws a C++ exception nobody catches and the app aborts (0xC0000409)
 * instead of exiting: quitting v0.1.714 with a Claude terminal plus another one open did it
 * in 7 of 12. `holdQuitForShells` keeps the app up until every shell has reported its end.
 */

const { holdTerminalUntilRead, readPausedOutputBeforeClose } = require('./node-pty-unix-exit.cjs')

const WINDOWS = 'win32'
const CONNECTION_LIMIT_MS = 60_000
// A killed shell reports in tens of ms; past this the app quits anyway.
const SHELL_END_LIMIT_MS = 3_000

/** Agents of the Windows sessions whose end has not reached JS yet. */
const openAgents = new Set()

/**
 * Replace the console-list helper of one Windows session. The method is a
 * private node-pty detail, so a missing one is reported, not thrown: the
 * session then keeps node-pty's own (slow, noisy, but working) behaviour. A
 * test pins the shape in the installed node-pty so an upgrade cannot change it
 * silently.
 *
 * @param {object} session A node-pty `IPty`.
 * @param {{ platformName?: string }} [options]
 * @returns {boolean} Whether the session was changed.
 */
function answerConsoleListLocally(session, { platformName = process.platform } = {}) {
  if (platformName !== WINDOWS) {
    return false
  }

  const agent = session?._agent
  if (!agent || typeof agent._getConsoleProcessList !== 'function') {
    return false
  }

  let exited = false
  if (typeof session.onExit === 'function') {
    session.onExit(() => {
      exited = true
    })
  }

  const livePid = () => {
    const shellPid = agent.innerPid ?? session.pid
    return !exited && Number.isInteger(shellPid) && shellPid > 0 ? shellPid : 0
  }

  // The native watcher calls this on the instance when the shell ends, killed or on its own.
  if (agent._useConptyDll && agent._conoutSocketWorker && typeof agent._$onProcessExit === 'function') {
    const onProcessExit = agent._$onProcessExit.bind(agent)
    agent._$onProcessExit = (exitCode) => {
      onProcessExit(exitCode)
      const close = () => agent._conoutSocketWorker.dispose()
      close()
      agent._outSocket?.on('data', close) // more output restarts the quiet second
    }
  }

  // node-pty destroys this socket once the last output was read, whatever ended the session.
  agent._outSocket?.once?.('close', () => {
    agent._inSocket?.destroy()
    agent._conoutSocketWorker?.dispose()
  })

  // Read one tick later, after `kill()` has closed the pseudo console; the pid is 0 until it connects.
  agent._getConsoleProcessList = () => Promise.resolve().then(() => (livePid() ? [livePid()] : []))
  return true
}

/** `spawn()` offers no way to pass the limit; the agent clears this same field when it connects. */
function waitLongerForConnection(session, { platformName = process.platform } = {}) {
  const agent = session?._agent
  if (platformName !== WINDOWS || !agent?._connectionTimeout || typeof agent._failPtyConnection !== 'function') return
  clearTimeout(agent._connectionTimeout)
  agent._connectionTimeout = setTimeout(() => agent._failPtyConnection(new Error('Timed out waiting for ConPTY output worker')), CONNECTION_LIMIT_MS)
}

/** `_$onProcessExit` is what the native thread calls; the public `onExit` may come before it. */
function trackShellEnd(session, { platformName = process.platform } = {}) {
  const agent = session?._agent
  if (platformName !== WINDOWS || typeof agent?._$onProcessExit !== 'function') return
  const onProcessExit = agent._$onProcessExit.bind(agent)
  openAgents.add(agent)
  agent._$onProcessExit = (exitCode) => {
    openAgents.delete(agent)
    onProcessExit(exitCode)
  }
  // Closed before the shell was created: no thread is waiting, so no call will come.
  session.onExit?.(() => {
    if (!(agent.innerPid > 0)) openAgents.delete(agent)
  })
}

/**
 * For `will-quit`, after the terminals were killed: with a shell still to report its end,
 * holds the quit until it does and then asks to quit again.
 *
 * @param {{ preventDefault: () => void }} event
 * @param {{ quit: () => void }} app
 * @param {{ limitMs?: number }} [options]
 * @returns {boolean} Whether the quit was held.
 */
function holdQuitForShells(event, app, { limitMs = SHELL_END_LIMIT_MS } = {}) {
  const waiting = () => [...openAgents].some((agent) => agent.innerPid > 0)
  if (!waiting()) return false
  event.preventDefault()
  const deadline = Date.now() + limitMs
  const timer = setInterval(() => {
    if (waiting() && Date.now() < deadline) return
    clearInterval(timer)
    openAgents.clear() // past the limit, the next `will-quit` must not hold again
    app.quit()
  }, 10)
  return true
}

/**
 * node-pty's `spawn` with the Windows kill path and the Unix paused exit fixed
 * on every session it returns. `nodePty.spawn` is read on each call, so a test that swaps it keeps
 * working.
 *
 * @param {{ spawn: Function }} nodePty The loaded `node-pty` module.
 * @param {{ platformName?: string }} [options]
 * @returns {(file: string, args: string[] | string, options: object) => object}
 */
function createNodePtySpawn(nodePty, { platformName = process.platform } = {}) {
  return (file, args, options) => {
    const session = nodePty.spawn(file, args, options)
    answerConsoleListLocally(session, { platformName })
    trackShellEnd(session, { platformName })
    waitLongerForConnection(session, { platformName })
    readPausedOutputBeforeClose(session, { platformName })
    holdTerminalUntilRead(session, { platformName })
    return session
  }
}

module.exports = { answerConsoleListLocally, createNodePtySpawn, holdQuitForShells }
