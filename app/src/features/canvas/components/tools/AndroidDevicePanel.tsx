import { useEffect, useState } from 'react'
import { RefreshCw, Smartphone } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import type {
  AndroidActionResult,
  AndroidDeviceState,
  AndroidStatusResult,
} from '../../../shared/types/android-device'

type Props = { onClose: () => void; toolsMenuOpen?: boolean }

const STATE_LABELS: Record<AndroidDeviceState, string> = {
  ready: 'Pronto',
  unauthorized: 'Não autorizado',
  offline: 'Desconectado',
  'no-permissions': 'Sem permissão',
  other: 'Indisponível',
}

const STATE_HINTS: Record<Exclude<AndroidDeviceState, 'ready'>, string> = {
  unauthorized: 'Desbloqueie o celular e aceite "Permitir depuração USB". Depois atualize a lista.',
  offline: 'Reconecte o cabo e atualize a lista.',
  'no-permissions':
    'Falta liberar o aparelho no Linux (regras udev, pacote android-sdk-platform-tools-common). Reconecte o cabo depois.',
  other: 'Ligue o celular normalmente (fora do modo de recuperação ou bootloader).',
}

/** Passos de instalação da documentação oficial do scrcpy. O app não instala nada. */
const INSTALL_STEPS: Record<string, string[]> = {
  win32: ['No terminal: winget install --exact Genymobile.scrcpy (o adb vem junto).'],
  darwin: ['No terminal: brew install scrcpy', 'E o adb: brew install --cask android-platform-tools'],
  linux: [
    'O adb: sudo apt install adb (ou o pacote da sua distribuição).',
    'O scrcpy: baixe a versão oficial em github.com/Genymobile/scrcpy (a do apt é antiga).',
  ],
}

const USB_STEPS = [
  'No celular, abra Configurações, Sobre o telefone, e toque 7 vezes em "Número da versão".',
  'Em Opções do desenvolvedor, ligue "Depuração USB".',
  'Conecte o cabo, desbloqueie o celular e aceite "Permitir depuração USB".',
]

const ACTION =
  'rounded-sm bg-white/10 px-2 py-1 text-xs text-zinc-100 hover:bg-white/16 disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400'
const BOX = 'rounded-sm bg-zinc-800/60 p-2 text-xs text-zinc-300'

const failure = (message: string) => ({ ok: false as const, message })

export function AndroidDevicePanel({ onClose, toolsMenuOpen }: Props) {
  const [reloadKey, setReloadKey] = useState(0)
  const [outcome, setOutcome] = useState<{ key: number; status: AndroidStatusResult } | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<AndroidActionResult | null>(null)
  const loading = outcome?.key !== reloadKey
  const status = outcome?.status

  useEffect(() => {
    let cancelled = false
    const bridge = window.felixo?.androidDevice
    void (bridge ? bridge.status() : Promise.resolve(failure('Disponível só no app.')))
      .catch(() => failure('Não foi possível consultar os aparelhos.'))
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
      setNotice(failure('Não foi possível concluir.'))
    } finally {
      setBusy(false)
      setReloadKey((key) => key + 1)
    }
  }

  const missing = status?.ok ? [!status.adb && 'adb', !status.scrcpy && 'scrcpy'].filter(Boolean) : []

  return (
    <CanvasPanel
      panelId="android-device"
      title="Celular Android"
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
          Atualizar
        </button>

        {notice && (
          <p
            role="status"
            className={`rounded-sm p-2 text-xs ${notice.ok ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}
          >
            {notice.message}
          </p>
        )}

        {!status && <p className="text-xs text-zinc-500">Procurando aparelhos…</p>}
        {status && !status.ok && (
          <p role="alert" className="rounded-sm bg-red-500/10 p-2 text-xs text-red-400">
            {status.message}
          </p>
        )}

        {status?.ok && missing.length > 0 && (
          <div className={BOX}>
            <p className="font-medium">Falta instalar: {missing.join(' e ')}</p>
            <ul className="mt-1 list-disc pl-4">
              {(INSTALL_STEPS[status.platform] ?? INSTALL_STEPS.linux).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
            <p className="mt-1">Depois, atualize a lista. Se não aparecer, feche e abra o app.</p>
          </div>
        )}

        {status?.ok && status.adb && status.devices.length === 0 && (
          <div className={BOX}>
            <p className="font-medium">Nenhum aparelho encontrado</p>
            <ol className="mt-1 list-decimal pl-4">
              {USB_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        )}

        {status?.ok && (
          <ul className="flex flex-col gap-1" aria-label="Aparelhos">
            {status.devices.map((device) => {
              const name = device.model || device.serial
              return (
                <li key={device.serial} className={`${BOX} flex flex-col gap-1`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm text-zinc-100">{name}</span>
                    <span className={device.state === 'ready' ? 'text-emerald-400' : 'text-amber-400'}>
                      {STATE_LABELS[device.state]}
                    </span>
                  </div>
                  <span className="truncate text-zinc-500">{device.serial}</span>
                  {device.state === 'ready' ? (
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => void act('mirror', device.serial)}
                        disabled={busy || !status.scrcpy}
                        aria-label={`Espelhar a tela de ${name}`}
                        className={ACTION}
                      >
                        Espelhar tela
                      </button>
                      <button
                        type="button"
                        onClick={() => void act('screenshot', device.serial)}
                        disabled={busy}
                        aria-label={`Capturar a tela de ${name} para o canvas`}
                        className={ACTION}
                      >
                        Capturar tela
                      </button>
                    </div>
                  ) : (
                    <p>{STATE_HINTS[device.state]}</p>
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
