import { RotateCw } from 'lucide-react'
import { useRef, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { restoreFocusIfLost } from '../../canvas/services/restore-focus'

const BUTTON_CLASS =
  'felixo-btn flex h-9 items-center justify-center gap-2 rounded-2xl border border-white/10 px-3 text-xs font-medium text-zinc-200 hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-50'

/**
 * "Reiniciar agora" para as configurações que só valem ao reabrir o app. Sem
 * terminal vivo reinicia direto; com algum, o processo principal diz quantos e
 * a tela só reinicia depois de a pessoa confirmar.
 */
export function RelaunchButton() {
  const [liveTerminals, setLiveTerminals] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const buttonRef = useRef<HTMLButtonElement>(null)
  const { t } = useI18n()
  if (typeof window === 'undefined' || !window.felixo?.relaunch) return null

  // O botão focado fica desabilitado ou some: sem isto o foco cai no `body`.
  function backToButton() {
    setLiveTerminals(null)
    restoreFocusIfLost(buttonRef)
  }

  async function run(confirmed: boolean) {
    setBusy(true)
    setMessage('')
    try {
      const result = await window.felixo!.relaunch!({ confirmed })
      if (result.needsConfirmation) {
        setLiveTerminals(result.liveTerminals ?? 0)
        setBusy(false)
      } else if (!result.ok) {
        backToButton()
        setMessage(result.message ?? t('reiniciar.falha'))
        setBusy(false)
      }
      // Com sucesso o app se encerra: o botão fica ocupado até a janela fechar.
    } catch {
      backToButton()
      setMessage(t('reiniciar.falha'))
      setBusy(false)
    }
  }

  return (
    <div className="mt-3">
      {liveTerminals === null ? (
        <button ref={buttonRef} type="button" onClick={() => void run(false)} disabled={busy} className={BUTTON_CLASS}>
          <RotateCw size={14} aria-hidden="true" />
          {t('reiniciar.agora')}
        </button>
      ) : (
        <div
          role="alertdialog"
          aria-label={t('reiniciar.confirmar')}
          // O diálogo de Configurações deixa o Esc daqui com a confirmação.
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            backToButton()
          }}
          className="rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_8%,transparent)] p-2.5"
        >
          <p className="text-[11px] leading-relaxed text-(--color-warning)">
            {t(liveTerminals === 1 ? 'reiniciar.aviso.um' : 'reiniciar.aviso.varios', { total: liveTerminals })}
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => void run(true)} disabled={busy} className={BUTTON_CLASS}>
              {t('reiniciar.mesmoAssim')}
            </button>
            <button type="button" autoFocus onClick={backToButton} disabled={busy} className={BUTTON_CLASS}>
              {t('config.cancelar')}
            </button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" className="mt-2 text-[11px] leading-relaxed text-(--color-warning)">
          {message}
        </p>
      )}
    </div>
  )
}
