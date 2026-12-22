'use strict'

/**
 * Sessões do Claude abertas fora do app: gastam a mesma janela da conta e o painel não as via.
 * Lê `<pasta do Claude>/sessions/<pid>.json`, registro do Claude Code **não documentado**: se o
 * formato mudar, a sessão só deixa de aparecer. Os `.key` ao lado nunca são lidos, e daqui saem
 * apenas o PID, o nome e se está parada.
 */
const { execFile } = require('node:child_process')
const fs = require('node:fs/promises')
const path = require('node:path')
const { promisify } = require('node:util')

const execFileAsync = promisify(execFile)
/** O processo nasce antes de a sessão se registrar; nascido depois, o PID já é de outro. */
const PID_REUSE_SLACK_MS = 60_000
const WINDOWS_PROCESSES =
  "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate | ForEach-Object { if ($_.CreationDate) { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } }"

/** `[[dd-]hh:]mm:ss` do `ps`, em milissegundos. */
function parseElapsed(text) {
  const [days, clock] = text.includes('-') ? text.split('-') : ['0', text]
  const seconds = clock.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  return (Number(days) * 86_400 + seconds) * 1000
}

/** Cada processo da máquina com o pai e a hora em que nasceu. */
async function listProcesses({ platform = process.platform, run = execFileAsync, now = Date.now } = {}) {
  const windows = platform === 'win32'
  const [file, args] = windows
    ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PROCESSES]]
    : ['ps', ['-A', '-o', 'pid=,ppid=,etime=']]
  const { stdout } = await run(file, args, { timeout: 15_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
  const readAt = now()
  const processes = new Map()
  for (const line of String(stdout).split('\n')) {
    const [pid, ppid, born] = line.trim().split(/\s+/)
    if (!born) continue
    processes.set(Number(pid), { ppid: Number(ppid), startedMs: windows ? Number(born) : readAt - parseElapsed(born) })
  }
  return processes
}

function descendsFrom(processes, pid, ancestor) {
  const seen = new Set()
  let current = pid
  while (current && !seen.has(current)) {
    if (current === ancestor) return true
    seen.add(current)
    const child = processes.get(current)
    const parent = child && processes.get(child.ppid)
    // Pai "mais novo" que o filho é PID reaproveitado, não parente.
    if (!parent || parent.startedMs > child.startedMs) return false
    current = child.ppid
  }
  return false
}

async function readRecords(dir) {
  const folder = path.join(dir, 'sessions')
  const names = await fs.readdir(folder).catch(() => [])
  const records = await Promise.all(
    names
      .filter((name) => /^\d+\.json$/.test(name))
      .map(async (name) => {
        try {
          const record = JSON.parse(await fs.readFile(path.join(folder, name), 'utf8'))
          return record?.pid === Number.parseInt(name, 10) && Number.isFinite(record.startedAt) ? record : null
        } catch {
          // Encerrada no meio da leitura, ou pela metade.
          return null
        }
      }),
  )
  return records.filter(Boolean)
}

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * @param {{ roots: { dir: string, accountId: string | null }[], appPid?: number,
 *   readProcesses?: typeof listProcesses, alive?: (pid: number) => boolean }} options
 */
async function listExternalClaudeSessions({ roots, appPid = process.pid, readProcesses = listProcesses, alive = isAlive }) {
  const open = []
  for (const { dir, accountId } of roots) {
    for (const record of await readRecords(dir)) {
      if (alive(record.pid)) open.push({ record, accountId })
    }
  }
  // Sem sessão aberta, não há por que listar os processos da máquina.
  if (open.length === 0) return []

  const processes = await readProcesses()
  return open
    .filter(({ record }) => {
      const found = processes.get(record.pid)
      return found && found.startedMs <= record.startedAt + PID_REUSE_SLACK_MS && !descendsFrom(processes, record.pid, appPid)
    })
    .map(({ record, accountId }) => ({
      pid: record.pid,
      accountId,
      name: String(record.name || path.basename(String(record.cwd ?? ''))).slice(0, 80),
      idle: record.status === 'idle',
    }))
}

module.exports = { listExternalClaudeSessions, listProcesses }
