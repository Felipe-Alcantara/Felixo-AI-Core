import { Power } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SettingsHeader } from '../../settings/SettingsSection'
import { FelixoToggle } from '../components/FelixoToggle'
import { useI18n } from '../../i18n/useI18n'
import { translateMain } from '../ipc/main-message'

type AutoStartConfig = {
  supported: boolean
  enabled: boolean
  /** O app atual roda de pasta temporária: o item de login sumiria com ela. */
  warning?: string
  warningCode?: string
}

export function AutoStartSection() {
  const { t } = useI18n()
  const [config, setConfig] = useState<AutoStartConfig | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    const bridge = window.felixo?.autostart
    if (!bridge) return

    void bridge
      .getConfig()
      .then((result) => {
        if (cancelled || !result.ok || !result.config) return
        setConfig(result.config)
      })
      .catch(() => {
        if (!cancelled) setMessage(t('autostart.erroLer'))
      })

    return () => {
      cancelled = true
    }
  }, [t])

  async function toggle() {
    const bridge = window.felixo?.autostart
    if (!bridge || !config) return
    setBusy(true)
    setMessage('')
    try {
      const result = await bridge.setEnabled(!config.enabled)
      if (result.ok) {
        setConfig({ supported: result.supported, enabled: result.enabled, warning: config.warning, warningCode: config.warningCode })
      } else {
        setMessage(result.message ? translateMain(result.message, result) : t('autostart.erroSalvar'))
      }
    } catch {
      setMessage(t('autostart.erroSalvar'))
    } finally {
      setBusy(false)
    }
  }

  // Sem a ponte (fora do Electron) ou ainda carregando: não renderiza nada
  // pra não piscar um estado incerto na tela de Configurações.
  if (!window.felixo?.autostart || !config) return null

  return (
    <section>
      <SettingsHeader
        icon={Power}
        title={t('autostart.titulo')}
        action={
          config.supported && (
            <FelixoToggle checked={config.enabled} onChange={() => void toggle()} disabled={busy} label={t('autostart.alternar')} />
          )
        }
      >
        {t(config.supported ? 'autostart.descricao' : 'autostart.indisponivel')}
      </SettingsHeader>
      {config.warning && (
        <p data-tone="warn" className="felixo-settings-notice mt-3">{translateMain(config.warning, { code: config.warningCode })}</p>
      )}
      {message && (
        <p data-tone="warn" className="felixo-settings-notice mt-3">{message}</p>
      )}
    </section>
  )
}
