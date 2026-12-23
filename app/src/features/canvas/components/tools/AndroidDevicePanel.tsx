import { useEffect, useState } from 'react'
import { RefreshCw, Smartphone } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import type {
  AndroidActionResult,
  AndroidDeviceState,
  AndroidStatusResult,
} from '../../../shared/types/android-device'
import type { MessageKey } from '../../../i18n/messages.pt-BR'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

type Props = { onClose: () => void; toolsMenuOpen?: boolean }

const STATE_LABELS: Record<AndroidDeviceState, MessageKey> = {
  ready: 'android.pronto',
  unauthorized: 'android.naoAutorizado',
  offline: 'android.desconectado',
  'no-permissions': 'android.semPermissao',
  other: 'android.indisponivel',
}

const STATE_HINTS: Record<Exclude<AndroidDeviceState, 'ready'>, MessageKey> = {
  unauthorized: 'android.desbloqueie',
  offline: 'android.reconecte',
  'no-permissions':
    'android.udev',
  other: 'android.ligueNormal',
}

/** Passos de instalação da documentação oficial do scrcpy. O app não instala nada. */
const INSTALL_STEPS: Record<string, MessageKey[]> = {
  win32: ['android.winget'],
  darwin: ['android.brew', 'android.brewAdb'],
  linux: [
    'android.aptAdb',
    'android.scrcpyBaixe',
  ],
}

const USB_STEPS: MessageKey[] = [
  'android.passoSobre',
  'android.passoDev',
  'android.passoCabo',
]

const ACTION =
  'rounded-sm bg-white/10 px-2 py-1 text-xs text-zinc-100 hover:bg-white/16 disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400'
const BOX = 'rounded-sm bg-zinc-800/60 p-2 text-xs text-zinc-300'

const failure = (message: string) => ({ ok: false as const, message })

export function AndroidDevicePanel({ onClose, toolsMenuOpen }: Props) {
  const { t } = useI18n()
  const [reloadKey, setReloadKey] = useState(0)
  const [outcome, setOutcome] = useState<{ key: number; status: AndroidStatusResult } | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<AndroidActionResult | null>(null)
  const loading = outcome?.key !== reloadKey
  const status = outcome?.status

  useEffect(() => {
    let cancelled = false
    const bridge = window.felixo?.androidDevice
    void (bridge ? bridge.status() : Promise.resolve(failure(translate('android.soApp'))))
      .catch(() => failure(translate('android.falhaConsultar')))
      .then((result) => {
        if (!cancelled) setOutcome({ key: reloadKey, status: result })
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const act = async (action: 'mirror' | 'screenshot', serial: string) => {
    const bridge = window.felixo?.androidDevice
    if (!bridge) return
    setBusy(true)
    setNotice(null)
    try {
      setNotice(await bridge[action]({ serial }))
    } catch {
      setNotice(failure(translate('android.falhaConcluir')))
    } finally {
      setBusy(false)
      setReloadKey((key) => key + 1)
    }
  }

  const missing = status?.ok ? [!status.adb && 'adb', !status.scrcpy && 'scrcpy'].filter(Boolean) : []

  return (
    <CanvasPanel
      panelId="android-device"
      title={t('android.titulo')}
      icon={<Smartphone size={15} />}
      onClose={onClose}
      toolsMenuOpen={toolsMenuOpen}
      size="sm"
    >
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            setNotice(null)
            setReloadKey((key) => key + 1)
          }}
          disabled={loading || busy}
          className={`${ACTION} flex items-center gap-1 self-start`}
        >
          <RefreshCw size={12} aria-hidden className={loading ? 'animate-spin' : ''} />
          {t('android.atualizar')}
        </button>

        {notice && (
          <p
            role="status"
            className={`rounded-sm p-2 text-xs ${notice.ok ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}
          >
            {notice.message}
          </p>
        )}

        {!status && <p className="text-xs text-zinc-500">{t('android.procurando')}</p>}
        {status && !status.ok && (
          <p role="alert" className="rounded-sm bg-red-500/10 p-2 text-xs text-red-400">
            {status.message}
          </p>
        )}

        {status?.ok && missing.length > 0 && (
          <div className={BOX}>
            <p className="font-medium">{t('android.faltaInstalar')}{missing.join(' e ')}</p>
            <ul className="mt-1 list-disc pl-4">
              {(INSTALL_STEPS[status.platform] ?? INSTALL_STEPS.linux).map((step) => (
                <li key={step}>{t(step)}</li>
              ))}
            </ul>
            <p className="mt-1">{t('android.depois')}</p>
          </div>
        )}

        {status?.ok && status.adb && status.devices.length === 0 && (
          <div className={BOX}>
            <p className="font-medium">{t('android.nenhum')}</p>
            <ol className="mt-1 list-decimal pl-4">
              {USB_STEPS.map((step) => (
                <li key={step}>{t(step)}</li>
              ))}
            </ol>
          </div>
        )}

        {status?.ok && (
          <ul className="flex flex-col gap-1" aria-label={t('android.aparelhos')}>
            {status.devices.map((device) => {
              const name = device.model || device.serial
              return (
                <li key={device.serial} className={`${BOX} flex flex-col gap-1`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm text-zinc-100">{name}</span>
                    <span className={device.state === 'ready' ? 'text-emerald-400' : 'text-amber-400'}>
                      {t(STATE_LABELS[device.state])}
                    </span>
                  </div>
                  <span className="truncate text-zinc-500">{device.serial}</span>
                  {device.state === 'ready' ? (
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => void act('mirror', device.serial)}
                        disabled={busy || !status.scrcpy}
                        aria-label={t('android.espelharDe', { name })}
                        className={ACTION}
                      >
                        {t('android.espelhar')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void act('screenshot', device.serial)}
                        disabled={busy}
                        aria-label={t('android.capturarDe', { name })}
                        className={ACTION}
                      >
                        {t('android.capturar')}
                      </button>
                    </div>
                  ) : (
                    <p>{t(STATE_HINTS[device.state])}</p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </CanvasPanel>
  )
}
