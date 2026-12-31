'use strict'

/**
 * @module phone-orphans
 * Encerra o servidor do celular que ficou no ar porque o app caiu: sem o app ele continuaria aceitando
 * conversas, e um segundo servidor na mesma pasta atrapalha a volta das que estavam abertas.
 */

const { execFile } = require('node:child_process')
const path = require('node:path')
const { promisify } = require('node:util')
const { killProcessTree } = require('../../core/process-tree.cjs')

const execFileAsync = promisify(execFile)

/** @param {Array<{ pid: number, settings: string }>} records - O que o app anotou ao subir cada servidor. */
async function endOrphans(records, { run = execFileAsync, killTree = killProcessTree, platformName = process.platform } = {}) {
  const valid = (Array.isArray(records) ? records : []).filter((item) => Number.isInteger(item?.pid) && item.pid > 0 && typeof item.settings === 'string')
  await Promise.all(
    valid.map(async ({ pid, settings }) => {
      const [file, args] =
        platformName === 'win32'
          ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`]]
          : ['ps', ['-ww', '-o', 'command=', '-p', String(pid)]]
      try {
        const { stdout } = await run(file, args, { timeout: 15_000, windowsHide: true })
        // O PID pode ter virado outro programa: só o nosso arquivo na linha de comando prova que é o servidor.
        if (stdout.includes('remote-control') && stdout.includes(path.basename(settings))) await killTree({ pid })
      } catch {
        // O processo já saiu.
      }
    }),
  )
}

module.exports = { endOrphans }
