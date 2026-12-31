'use strict'

/**
 * @module phone-orphans
 * Encerra o servidor do celular que ficou no ar porque o app caiu: sem o app ele continuaria aceitando
 * conversas, e um segundo servidor na mesma pasta atrapalha a volta das que estavam abertas.
 */

const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { killProcessTree } = require('../../core/process-tree.cjs')

const execFileAsync = promisify(execFile)

// Em UTF-8: na página de código do console, o caminho com acento não casaria.
const WINDOWS_PROCESSES =
  "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"CommandLine LIKE '%remote-control%'\" | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }"

/**
 * @param {Array<{ pid: number, settings: string }>} records - O que o app anotou ao subir cada servidor. Quem
 *   diz qual é o processo é o caminho do nosso `--settings` na linha de comando, e não o PID: ele pode ter
 *   virado outro programa, e pelo atalho `.cmd` do Windows o servidor é neto do app, com outro PID.
 */
async function endOrphans(records, { run = execFileAsync, killTree = killProcessTree, platformName = process.platform } = {}) {
  const files = (Array.isArray(records) ? records : []).map((item) => item?.settings).filter((file) => typeof file === 'string' && file !== '')
  if (files.length === 0) return
  const [command, args] =
    platformName === 'win32' ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PROCESSES]] : ['ps', ['-axww', '-o', 'pid=,command=']]
  let lines
  try {
    // App aberto pelo Finder não tem idioma no ambiente, e o `ps` trocaria os acentos do caminho.
    const env = { ...process.env, LC_ALL: platformName === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' }
    const { stdout } = await run(command, args, { env, timeout: 15_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
    lines = stdout.split('\n')
  } catch {
    return // sem a lista não há como saber qual encerrar
  }
  const pids = lines.filter((line) => line.includes('remote-control') && files.some((file) => line.includes(file))).map((line) => Number.parseInt(line, 10))
  await Promise.all(pids.filter((pid) => pid > 0).map((pid) => killTree({ pid })))
}

module.exports = { endOrphans }
