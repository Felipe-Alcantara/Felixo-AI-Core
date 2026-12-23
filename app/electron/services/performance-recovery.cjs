'use strict'

const fs = require('node:fs')
const path = require('node:path')

// Só roda em quem tem a trava de instância única da pasta (`core/single-instance.cjs`):
// marcador encontrado aqui é de sessão interrompida. Não consultar o PID, que o
// sistema reutiliza para outro processo.
//
// Marcador de outra versão é do app que o instalador fechou para atualizar (ele mata o processo), e não de uma queda.
function startPerformanceRecovery({ userData, version, pid = process.pid }) {
  const directory = path.join(userData, 'performance-recovery')
  const ownFile = path.join(directory, `${pid}.json`)
  let pending = false
  let available = false
  try {
    fs.mkdirSync(directory, { recursive: true })
    const stale = fs.readdirSync(directory).filter((name) => /^\d+\.json$/.test(name))
    pending = stale.some((name) => {
      try {
        const marker = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'))
        return marker.pending === true || marker.version === version
      } catch {
        return true
      }
    })
    // Escreve primeiro: se o app cair ao remover os antigos, o sinal sobrevive.
    fs.writeFileSync(ownFile, JSON.stringify({ pending, version }), { mode: 0o600 })
    available = true
    for (const name of stale) {
      if (path.join(directory, name) !== ownFile) fs.rmSync(path.join(directory, name), { force: true })
    }
  } catch (error) {
    console.error('[felixo] não foi possível registrar a sessão para recuperação:', error.message)
  }
  const persist = () => {
    if (!available) return
    try { fs.writeFileSync(ownFile, JSON.stringify({ pending, version }), { mode: 0o600 }) } catch (error) {
      console.error('[felixo] não foi possível atualizar a recuperação:', error.message)
    }
  }
  return {
    needsRecovery: () => pending,
    acknowledge: () => { pending = false; persist() },
    rendererCrashed: () => { pending = true; persist() },
    close: () => {
      if (!available || pending) return
      try { fs.rmSync(ownFile, { force: true }) } catch (error) {
        console.error('[felixo] não foi possível encerrar o registro da sessão:', error.message)
      }
    },
  }
}

module.exports = { startPerformanceRecovery }
