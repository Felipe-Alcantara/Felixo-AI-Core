'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { parseAgentUsage } = require('./agent-usage-report.cjs')
const { findCodexRollout, findGeminiSession, readCodexSession, readGeminiSession } = require('./agent-usage-session-sources.cjs')

/**
 * Consumo de cada terminal de agente vivo, lido do que a própria CLI já grava.
 *
 * Claude: o script da status line do app (ligado por `--settings` no lançamento do terminal)
 * grava `sessions/<ptySessionId>.json` a cada resposta. Codex e Gemini: o arquivo da própria
 * conversa, achado pelo ID dela. O processo principal faz um `stat` por segundo por terminal
 * vivo (por `mtime`, sem `fs.watch`) e lê só quando o arquivo muda. Nada passa por `pty:data`.
 *
 * Cada leitura tem o formato `SessionReading`: o consumo da sessão e a janela da conta dela.
 * A chave é o ID do terminal, não o `session_id` do Claude, que muda no `/clear`. A janela vai
 * para a conta do terminal (`accountId` do PTY); o consumo fica só em memória.
 *
 * O arquivo é de um terminal vivo: terminal fechado sai da memória e o arquivo é apagado, e o
 * que sobrou de um app que caiu é apagado na partida.
 */

const POLL_MS = 1000
/** Procura de conversa que não achou o arquivo espera isto: varrer pastas a cada segundo pesa. */
const NOVA_PROCURA_MS = 5000
const FONTES = {
  codex: {
    source: 'codex-rollout',
    achar: (s, fileSystem) => findCodexRollout(s.codexHome || path.join(s.homeDir || os.homedir(), '.codex'), s.agentSessionId, fileSystem),
    ler: readCodexSession,
  },
  gemini: {
    source: 'gemini-session',
    achar: (s, fileSystem) => findGeminiSession(s.homeDir || os.homedir(), s.agentSessionId, fileSystem),
    ler: readGeminiSession,
  },
}
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/

/** O nome de arquivo de um terminal: o ID do bloco do canvas tem ':', que não pode num nome no Windows. */
function statuslineFileId(ptySessionId) {
  return String(ptySessionId).replace(/:/g, '_')
}

/**
 * @typedef {object} SessionReading
 * @property {string} ptySessionId
 * @property {string} providerId
 * @property {string | null} accountId
 * @property {string | null} agentSessionId
 * @property {'claude-statusline' | 'codex-rollout' | 'gemini-session'} source
 * @property {string} measuredAt
 * @property {{ tokens: { input: number | null, output: number | null, cacheRead: number | null, cacheWrite: number | null, reasoning: number | null, total: number | null } | null, contextTokens: number | null, contextUsedPercent: number | null, contextWindowTokens: number | null, costUsdEquivalent: number | null, model: string | null, effort: string | null, fastMode: boolean }} session
 * @property {Array<object>} accountWindows
 */

function createAgentUsageSessionCapture({
  sessionsDir,
  listSessions,
  recordWindows = async () => {},
  onChanged = () => {},
  fileSystem = fs,
  pollMs = POLL_MS,
  now = Date.now,
} = {}) {
  /** @type {Map<string, SessionReading>} */
  const readings = new Map()
  /** `mtime:tamanho` do arquivo na última leitura, por terminal. */
  const fingerprints = new Map()
  /** Arquivo da conversa de cada terminal do Codex e do Gemini. */
  const procuras = new Map()
  let timer = null

  function fileOf(ptySessionId) {
    return path.join(sessionsDir, `${statuslineFileId(ptySessionId)}.json`)
  }

  function fingerprint(filePath) {
    try {
      const stats = fileSystem.statSync(filePath)
      return `${stats.mtimeMs}:${stats.size}`
    } catch {
      return null
    }
  }

  function removeFile(ptySessionId) {
    for (const filePath of [fileOf(ptySessionId), fileOf(ptySessionId).replace(/\.json$/, '.zapier')]) {
      try {
        fileSystem.unlinkSync(filePath)
      } catch {
        // Já não existia.
      }
    }
  }

  function liveClaudeSessions() {
    let sessions = []
    try {
      sessions = listSessions() ?? []
    } catch {
      sessions = []
    }
    return sessions.filter(
      (session) =>
        session?.providerId === 'claude' && SESSION_ID_PATTERN.test(statuslineFileId(session.sessionId)),
    )
  }

  function otherSessions() {
    let sessions = []
    try {
      sessions = listSessions() ?? []
    } catch {
      sessions = []
    }
    return sessions.filter((session) => FONTES[session?.providerId] && session.agentSessionId && session.sessionId)
  }

  function conversationFile(session) {
    const id = session.sessionId
    let procura = procuras.get(id)
    // Conversa nova no mesmo terminal (`/clear`, retomada) tem outro arquivo.
    if (procura?.agentSessionId !== session.agentSessionId) {
      procura = { agentSessionId: session.agentSessionId, arquivo: null, depoisDe: 0 }
      procuras.set(id, procura)
      fingerprints.delete(id)
    }
    if (!procura.arquivo && now() >= procura.depoisDe) {
      try {
        procura.arquivo = FONTES[session.providerId].achar(session, fileSystem)
      } catch {
        procura.arquivo = null
      }
      procura.depoisDe = now() + NOVA_PROCURA_MS
    }
    return procura.arquivo
  }

  function readConversation(session, arquivo) {
    const { source, ler } = FONTES[session.providerId]
    try {
      const lido = ler(arquivo, readings.get(session.sessionId) ?? null, fileSystem)
      if (!lido) return null
      return {
        ptySessionId: session.sessionId,
        providerId: session.providerId,
        accountId: session.accountId ?? null,
        agentSessionId: session.agentSessionId,
        source,
        ...lido,
      }
    } catch {
      return null
    }
  }

  function tick() {
    const claude = liveClaudeSessions()
    const live = [...claude, ...otherSessions()]
    const liveIds = new Set(live.map((session) => session.sessionId))
    const changed = []
    const removed = []

    for (const session of live) {
      const id = session.sessionId
      const isClaude = session.providerId === 'claude'
      const arquivo = isClaude ? fileOf(id) : conversationFile(session)
      const current = arquivo ? fingerprint(arquivo) : null

      if (current === null || fingerprints.get(id) === current) {
        continue
      }

      fingerprints.set(id, current)
      const reading = isClaude ? readSessionFile(fileSystem, arquivo, session) : readConversation(session, arquivo)

      if (!reading) {
        continue
      }

      readings.set(id, reading)
      changed.push(reading)
      deliverWindows(reading)
    }

    for (const id of [...readings.keys(), ...fingerprints.keys()]) {
      if (liveIds.has(id)) {
        continue
      }
      if (readings.delete(id)) {
        removed.push(id)
      }
      fingerprints.delete(id)
      procuras.delete(id)
      // Só o arquivo da pasta do app; o da conversa é da CLI e nunca é apagado.
      removeFile(id)
    }

    if (changed.length || removed.length) {
      onChanged({ changed, removed })
    }
  }

  function deliverWindows(reading) {
    if (!reading.accountWindows.length) {
      return
    }

    // O serviço decide: número novo grava amostra, o mesmo número só confirma (avança o `measuredAt`).
    Promise.resolve(recordWindows(reading)).catch(() => {
      // Uma leitura que falhou não derruba a captura: a próxima resposta tenta de novo.
    })
  }

  function purgeLeftovers() {
    try {
      const live = new Set(liveClaudeSessions().map((session) => statuslineFileId(session.sessionId)))
      for (const name of fileSystem.readdirSync(sessionsDir)) {
        const id = /^(.*)\.(?:json|zapier)$/.exec(name)?.[1] ?? null
        // `.tmp` de uma gravação interrompida também sai.
        if ((id && !live.has(id)) || name.endsWith('.tmp')) {
          fileSystem.unlinkSync(path.join(sessionsDir, name))
        }
      }
    } catch {
      // Pasta ainda não existe: nada a limpar.
    }
  }

  function start() {
    purgeLeftovers()
    timer = setInterval(tick, pollMs)
    timer.unref?.()
  }

  function stop() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    readings.clear()
    fingerprints.clear()
    procuras.clear()
  }

  return {
    start,
    stop,
    tick,
    list: () => [...readings.values()],
  }
}

/**
 * Lê e valida o arquivo gravado pelo script. É dado de fora do processo: só passa o que é número
 * finito ou texto curto, o resto vira `null`.
 */
function readSessionFile(fileSystem, filePath, liveSession) {
  let raw
  try {
    raw = JSON.parse(fileSystem.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }

  if (!raw || typeof raw !== 'object') {
    return null
  }

  const measuredAt = isoOrNull(raw.measuredAt)

  if (!measuredAt) {
    return null
  }

  // Um byte por ação do Zapier que deu certo, gravado pelo gancho do app.
  let zapierAcoes = null
  try {
    zapierAcoes = fileSystem.statSync(filePath.replace(/\.json$/, '.zapier')).size
  } catch {
    // Sem Zapier neste terminal.
  }

  return {
    ptySessionId: liveSession.sessionId,
    providerId: 'claude',
    accountId: liveSession.accountId ?? null,
    agentSessionId: textOrNull(raw.agentSessionId),
    source: 'claude-statusline',
    measuredAt,
    session: {
      // Os totais da status line são o que está no contexto agora (caem no `/compact`), não o
      // gasto da sessão: quem acumula é o custo.
      tokens: null,
      contextTokens: finiteOrNull(raw.inputTokens),
      contextUsedPercent: finiteOrNull(raw.contextUsedPercent),
      contextWindowTokens: finiteOrNull(raw.contextWindowTokens),
      costUsdEquivalent: finiteOrNull(raw.costUsd),
      model: textOrNull(raw.model),
      effort: textOrNull(raw.effort),
      fastMode: raw.fastMode === true,
      zapierAcoes,
    },
    accountWindows: raw.rateLimits && typeof raw.rateLimits === 'object'
      ? parseAgentUsage('claude', JSON.stringify({ rate_limits: raw.rateLimits })).metrics
      : [],
  }
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function textOrNull(value) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 100) : null
}

function isoOrNull(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null
}

module.exports = {
  POLL_MS,
  statuslineFileId,
  createAgentUsageSessionCapture,
}
