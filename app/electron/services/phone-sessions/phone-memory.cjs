'use strict'

const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

const execFileAsync = promisify(execFile)

/** Memória residente de um processo, em MB inteiros; `null` quando não dá para medir. */
async function measureMemory(pid, { run = execFileAsync, platformName = process.platform } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null
  const windows = platformName === 'win32'
  const [file, args] = windows
    ? ['tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']]
    : ['ps', ['-o', 'rss=', '-p', String(pid)]]
  try {
    const { stdout } = await run(file, args, { timeout: 10_000, windowsHide: true })
    // Pelo atalho do npm sem o executável, o PID é do cmd.exe, e não do Claude.
    if (windows && /^\s*"cmd\.exe"/i.test(stdout)) return null
    // No Windows a memória é a última coluna, com o separador de milhar do idioma do sistema.
    const column = windows ? (/"([^"]*)"\s*$/.exec(stdout)?.[1] ?? '') : stdout
    const kilobytes = Number(column.replace(/\D/g, ''))
    return kilobytes > 0 ? Math.round(kilobytes / 1024) : null
  } catch {
    return null
  }
}

module.exports = { measureMemory }
