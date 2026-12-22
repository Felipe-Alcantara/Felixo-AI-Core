import { useEffect, useState } from 'react'
import { Activity } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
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
      <SettingsHeader
        icon={Activity}
        title="Coletar também de terminais fora do app"
        action={
          state?.settingsReadable &&
          !state.conflictingStatusLine && (
            <button type="button" disabled={busy} onClick={() => void toggle(!state.installed)} className="felixo-btn felixo-settings-btn">
              {state.installed ? 'Desligar coleta' : 'Ligar coleta'}
            </button>
          )
        }
      >
        Registra uma status line no seu ~/.claude/settings.json, para o uso do Claude fora do app também aparecer em
        Limites e uso.
      </SettingsHeader>
      {error && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3">
          {error}
        </p>
      )}
      {state && !state.settingsReadable && (
        <p className="felixo-settings-notice mt-3">
          Não foi possível ler ~/.claude/settings.json, então a coleta não pode ser ligada daqui.
        </p>
      )}
      {state?.settingsReadable && state.conflictingStatusLine && (
        <p data-tone="warn" className="felixo-settings-notice mt-3">
          Você já tem uma status line configurada no Claude Code. O app não sobrescreve a sua: remova-a para poder ligar a
          coleta aqui.
        </p>
      )}
    </section>
  )
}
