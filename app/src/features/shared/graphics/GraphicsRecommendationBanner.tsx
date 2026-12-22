import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { RelaunchButton } from './RelaunchButton'
import { announceGraphicsConfigChanged, useGraphicsConfig } from './use-graphics-config'

const BUTTON_CLASS =
  'felixo-btn flex h-8 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-3 text-[11px] font-medium text-white hover:bg-[color-mix(in_srgb,var(--color-warning)_24%,transparent)] disabled:cursor-not-allowed disabled:opacity-50'

/**
 * Recomendação de modo compatível, detectada num boot anterior por sinal real
 * de GPU (driver recusou recurso ou o processo de vídeo caiu). Fica no topo do
 * tópico Desempenho: quem aceita já sai com o botão de reiniciar na mão, mesmo
 * com as opções avançadas fechadas.
 */
export function GraphicsRecommendationBanner() {
  const { t } = useI18n()
  const { config } = useGraphicsConfig()
  const [busy, setBusy] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [message, setMessage] = useState('')
  const recommendation = config?.recommendation

  async function choose(accept: boolean) {
    const bridge = window.felixo?.graphics
    if (!bridge) {
      setMessage(t('gpu.soElectron'))
      return
    }
    setBusy(true)
    try {
      // Aceitar grava o modo compatível; manter só descarta a recomendação. Nos dois casos ela deixa de ficar pendente.
      const result = accept ? await bridge.setMode('software') : await bridge.dismissRecommendation()
      if (!result.ok) {
        setMessage((result as { message?: string }).message || t('gpu.falhaCompativel'))
        return
      }
      setMessage('')
      setAccepted(accept)
      announceGraphicsConfigChanged()
    } catch {
      setMessage(t('gpu.falhaCompativel'))
    } finally {
      setBusy(false)
    }
  }

  if (accepted) {
    return (
      <div role="status" className="rounded-xl border border-white/10 bg-black/10 p-2.5">
        <p className="text-xs font-medium text-zinc-200">{t('gpu.compativelSalvo')}</p>
        <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{t('gpu.proximaAbertura')}</p>
        <RelaunchButton />
      </div>
    )
  }
  if (!recommendation) return null

  return (
    <div
      role="region"
      aria-label={t('gpu.compativelRecomendado')}
      className="rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_8%,transparent)] p-2.5"
    >
      <div className="flex items-center gap-2 text-xs font-medium text-(--color-warning)">
        <AlertTriangle size={14} aria-hidden="true" />
        {t('gpu.compativelRecomendado')}
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-(--color-warning)">
        {recommendation.reason === 'gpu-process-crashed'
          ? t('gpu.caiu')
          : t('gpu.recusou', { recursos: recommendation.disabledFeatures.join(', ') })}{' '}
        {t('gpu.recomendamos')}
      </p>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => void choose(true)} disabled={busy} className={BUTTON_CLASS}>
          {t('gpu.usarCompativel')}
        </button>
        <button
          type="button"
          onClick={() => void choose(false)}
          disabled={busy}
          className="felixo-btn flex h-8 items-center justify-center rounded-lg border border-white/10 px-3 text-[11px] text-zinc-300 hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t('gpu.manterNormal')}
        </button>
      </div>
      {message && (
        <p role="alert" className="mt-2 text-[11px] leading-relaxed text-(--color-warning)">
          {message}
        </p>
      )}
    </div>
  )
}
