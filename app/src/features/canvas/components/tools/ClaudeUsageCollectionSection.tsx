import { useEffect, useState } from 'react'
import type { ClaudeStatuslineState } from '../../../shared/agent-usage/agent-usage'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'

/**
 * Coleta do rate limit do Claude fora do app: registra uma status line no `~/.claude/settings.json`.
 * Dentro do app a medição já acontece; isto só cobre os terminais abertos por fora.
 */
export function ClaudeUsageCollectionSection() {
  const [state, setState] = useState<ClaudeStatuslineState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(
      () => window.felixo?.agentUsage?.claudeStatuslineStatus(),
      'Não foi possível consultar a coleta do rate limit.',
    ).then((outcome) => {
      if (cancelled) return
      if (outcome.ok) setState(outcome.value)
      else setError(outcome.message)
    })
    return () => {
      cancelled = true
    }
  }, [])

  async function toggle(enable: boolean) {
    setBusy(true)
    setError(null)
    const api = window.felixo?.agentUsage
    // Na falha o estado anterior fica: o resultado de erro não traz `settingsReadable`.
    const outcome = await resultadoDeIpc(
      () => (enable ? api?.enableClaudeStatusline() : api?.disableClaudeStatusline()),
      'Não foi possível alterar a coleta do rate limit.',
    )
    if (outcome.ok) setState(outcome.value)
    else setError(outcome.message)
    setBusy(false)
  }

  return (
    <section aria-label="Coletar também de terminais fora do app">
      <h3 className="text-xs font-medium text-zinc-200">Coletar também de terminais fora do app</h3>
      <p className="mt-1 text-xs leading-relaxed text-zinc-500">
        Registra uma status line no seu ~/.claude/settings.json, para o uso do Claude fora do app também aparecer em
        Limites e uso.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-xs text-theme-error">
          {error}
        </p>
      )}
      {state && !state.settingsReadable && (
        <p className="mt-2 text-xs text-zinc-500">
          Não foi possível ler ~/.claude/settings.json, então a coleta não pode ser ligada daqui.
        </p>
      )}
      {state?.settingsReadable && state.conflictingStatusLine && (
        <p className="mt-2 text-xs text-(--color-warning)">
          Você já tem uma status line configurada no Claude Code. O app não sobrescreve a sua: remova-a para poder ligar a
          coleta aqui.
        </p>
      )}
      {state?.settingsReadable && !state.conflictingStatusLine && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggle(!state.installed)}
          className="felixo-btn mt-2 rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50"
        >
          {state.installed ? 'Desligar coleta' : 'Ligar coleta'}
        </button>
      )}
    </section>
  )
}
