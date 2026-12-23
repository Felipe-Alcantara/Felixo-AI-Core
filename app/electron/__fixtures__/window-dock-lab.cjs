'use strict'

/** Janelas de verdade para provar o encaixe no Windows e no macOS (teste de integração e smoke). */

const { spawn } = require('node:child_process')
const path = require('node:path')

function createWindowLab() {
  // No macOS o outro programa é um Electron à parte; no Windows, um PowerShell.
  const child =
    process.platform === 'darwin'
      ? spawn(require('electron'), [path.join(__dirname, 'window-dock-lab-mac.cjs')])
      : spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'window-dock-lab.ps1')], {
          windowsHide: true,
        })
  const pending = new Map()
  let buffer = ''
  let seq = 0
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    const lines = (buffer + chunk).split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      // O Electron pode escrever avisos próprios no mesmo cano.
      if (!line.startsWith('{')) continue
      const { id, result } = JSON.parse(line)
      pending.get(id)?.(result)
      pending.delete(id)
    }
  })
  child.stderr.on('data', (chunk) => process.stderr.write(chunk))

  const call = (cmd, fields = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(() => reject(new Error(`laboratório de janelas sem resposta: ${cmd}`)), 60_000)
      pending.set(id, (result) => {
        clearTimeout(timer)
        resolve(result)
      })
      child.stdin.write(`${JSON.stringify({ id, cmd, hwnd: '0', ...fields })}\n`)
    })

  return { call, pid: child.pid, close: () => child.kill() }
}

/** O retângulo visível é o pedido, com a tolerância de 1 pixel físico. */
const sameRect = (state, rect) => ['x', 'y', 'width', 'height'].every((key) => Math.abs(state[key] - rect[key]) <= 1)

module.exports = { createWindowLab, sameRect }
