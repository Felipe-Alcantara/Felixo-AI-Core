/**
 * Windows kill path for node-pty sessions.
 *
 * On Windows, `WindowsPtyAgent.kill()` forks `conpty_console_list_agent.js` to
 * list the processes attached to the console and, in the same tick, closes the
 * pseudo console. The helper needs tens of milliseconds to boot; by then the
 * console and its shell are gone, so `AttachConsole(shellPid)` fails every
 * time: the helper dies printing "Error: AttachConsole failed", and `kill()`
 * only gets an answer from node-pty's own 5 s timer. That timer keeps the event
 * loop busy for 5 s after every kill and then calls `process.kill(shellPid)`
 * on a PID that may have been reused by then.
 *
 * That is node-pty 1.1.0, the latest stable. The helper of the 1.2 betas catches
 * the error: measured on 1.2.0-beta.15 and beta.19 (22/12/2026), no stderr and
 * no 5 s wait, though the list is still asked for after the console is gone
 * (https://github.com/microsoft/node-pty/issues/952). Delete this module once a
 * stable 1.2 is installed and the `repro:pty-kill` control stops reproducing.
 *
 * Closing the pseudo console already ends every process attached to it, so the
 * list never added anything. This module answers the helper's question locally:
 * the shell PID while the session is alive, and nothing once it has exited.
 *
 * `kill()` also ends the shell before returning. node-pty 1.1.0 keeps the ConPTY
 * sessions in a native list that the watcher thread of each shell edits with no
 * lock (`remove_pty_baton` in `conpty.cc`): two shells ending together corrupt it
 * and the whole process dies (segfault), which closing several terminals at once
 * did. node-pty 1.2.0-beta.13 added the lock; drop the wait after upgrading.
 * shortcut: shells that end on their own at the same instant are not covered,
 * only the upgrade covers them.
 *
 * With `useConptyDll` (the Claude terminals) node-pty never closes the output
 * reader when the shell ends: it only disposes its worker thread on a later chunk
 * of output, which a dead shell never sends, so the worker kept the process alive
 * forever (the hang that got the DLL reverted in 09/2026). The session now closes
 * it as the path without the DLL does: once the shell exits, after a quiet second.
 */

const { readPausedOutputBeforeClose } = require('./node-pty-unix-exit.cjs')

const WINDOWS = 'win32'
const SHELL_END_LIMIT_MS = 500
// Once the shell is dead, its watcher thread still has to take it off the list.
const WATCHER_SETTLE_MS = 10

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** Terminate the shell and block until it is gone. @returns {boolean} Whether it is. */
function endShellNow(pid, { killProcess, sleep }) {
  const deadline = Date.now() + SHELL_END_LIMIT_MS
  try {
    killProcess(pid)
    while (Date.now() < deadline) {
      killProcess(pid, 0)
      sleep(1)
    }
    return false
  } catch (error) {
    if (error?.code !== 'ESRCH') return false
    sleep(WATCHER_SETTLE_MS)
    return true
  }
}

/**
 * Replace the console-list helper of one Windows session. The method is a
 * private node-pty detail, so a missing one is reported, not thrown: the
 * session then keeps node-pty's own (slow, noisy, but working) behaviour. A
 * test pins the shape in the installed node-pty so an upgrade cannot change it
 * silently.
 *
 * @param {object} session A node-pty `IPty`.
 * @param {{ platformName?: string, killProcess?: Function, sleep?: Function }} [options]
 * @returns {boolean} Whether the session was changed.
 */
function answerConsoleListLocally(
  session,
  { platformName = process.platform, killProcess = process.kill, sleep = sleepSync } = {},
) {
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

  // Read one tick later: by then `kill()` has ended the shell, whose pid must not be killed again.
  agent._getConsoleProcessList = () => Promise.resolve().then(() => (livePid() ? [livePid()] : []))

  // The agent's `kill()`, not the session's: node-pty defers the latter until the first output, and a
  // shell ended before the pseudo console closes would leave the console open. winpty has no watcher.
  if (agent._useConpty && typeof agent.kill === 'function') {
    const kill = agent.kill.bind(agent)
    agent.kill = () => {
      const pid = livePid()
      kill()
      if (pid && endShellNow(pid, { killProcess, sleep })) exited = true
    }
  }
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
    readPausedOutputBeforeClose(session, { platformName })
    return session
  }
}

module.exports = { answerConsoleListLocally, createNodePtySpawn }
