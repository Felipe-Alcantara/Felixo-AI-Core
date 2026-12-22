import { useEffect, useState } from 'react'
import { Activity } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import type { ClaudeStatuslineState } from '../../../shared/agent-usage/agent-usage'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

/**
 * Coleta do rate limit do Claude fora do app: registra uma status line no `~/.claude/settings.json`.
 * Dentro do app a medição já acontece; isto só cobre os terminais abertos por fora.
 */
export function ClaudeUsageCollectionSection() {
  const { t } = useI18n()
  const [state, setState] = useState<ClaudeStatuslineState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(
      () => window.felixo?.agentUsage?.claudeStatuslineStatus(),
      translate('coleta.falhaConsultar'),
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
      translate('coleta.falhaAlterar'),
    )
    if (outcome.ok) setState(outcome.value)
    else setError(outcome.message)
    setBusy(false)
  }

  return (
    <section aria-label={t('coleta.titulo')}>
      <SettingsHeader
        icon={Activity}
        title={t('coleta.titulo')}
        action={
          state?.settingsReadable &&
          !state.conflictingStatusLine && (
            <button type="button" disabled={busy} onClick={() => void toggle(!state.installed)} className="felixo-btn felixo-settings-btn">
              {state.installed ? t('coleta.desligar') : t('coleta.ligar')}
            </button>
          )
        }
      >
        {t('coleta.ajuda')}
      </SettingsHeader>
      {error && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3">
          {error}
        </p>
      )}
      {state && !state.settingsReadable && (
        <p className="felixo-settings-notice mt-3">
          {t('coleta.falhaLer')}
        </p>
      )}
      {state?.settingsReadable && state.conflictingStatusLine && (
        <p data-tone="warn" className="felixo-settings-notice mt-3">
          {t('coleta.jaExiste')}
        </p>
      )}
    </section>
  )
}
