import { AlertTriangle, Gauge, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { describeGpuFallback } from '../graphics/gpu-preference'
import { acknowledgeGpuFallback, useGpuStatus } from '../graphics/gpu-status-store'
import { NoticeStackItem } from '../notices/NoticeStack'
import { usePerformanceMode } from '../performance/performance-mode-context'
import { ExitPresence } from '../components/ExitPresence'
import {
  describeLowCpuSuggestion,
  answerPerformanceSuggestion,
  saveSuggestionAnswered,
  setHardwareSuggestionShowing,
  shouldSuggestPerformanceMode,
  useSuggestionAnswered,
  type HardwareProfile,
} from '../performance/performance-suggestion'

type NoticeToastProps = {
  icon: ReactNode
  title: string
  description: string
  /** Conteúdo a mais, entre a descrição e os botões. */
  children?: ReactNode
  /** Ação principal; o aviso sem ela só tem o "dispensar". */
  primaryLabel?: string
  onPrimary?: () => void
  secondaryLabel: string
  onSecondary: () => void
  dismissLabel: string
}

/** Aviso flutuante do app, na pilha única de baixo (`NoticeStackItem`). */
export function NoticeToast({
  icon,
  title,
  description,
  children,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
  dismissLabel,
}: NoticeToastProps) {
  return (
    <NoticeStackItem>
      <div
        role="status"
        aria-live="polite"
        data-felixo-tour-avoid
        className="felixo-flyout rounded-xl border border-white/10 bg-slate-900/95 p-4 shadow-xl backdrop-blur-sm"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0" aria-hidden="true">
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-100">{title}</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">{description}</p>
            {children}
            <div className="mt-3 flex flex-wrap gap-2">
              {primaryLabel && onPrimary && (
                <button
                  type="button"
                  onClick={onPrimary}
                  className="felixo-btn felixo-notice-action rounded-md bg-(--f-core-white)/90 px-3 py-1.5 text-xs font-medium text-slate-950 transition hover:bg-(--f-core-active)"
                >
                  {primaryLabel}
                </button>
              )}
              <button
                type="button"
                onClick={onSecondary}
                className="felixo-btn rounded-md px-3 py-1.5 text-xs text-slate-300 transition hover:bg-white/10"
              >
                {secondaryLabel}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onSecondary}
            className="felixo-btn-icon -mr-1 -mt-1 rounded-md p-1 text-slate-500 transition hover:bg-white/10 hover:text-slate-300"
            aria-label={dismissLabel}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </NoticeStackItem>
  )
}

/**
 * Avisos que dependem do hardware, um de cada vez: a volta automática da
 * placa de vídeo (mais importante: algo mudou sem a pessoa pedir) e a
 * sugestão de Modo Performance em máquina com poucas CPUs.
 */
export function HardwareNotices() {
  const notice = useHardwareNotice()
  return <ExitPresence>{notice}</ExitPresence>
}

function useHardwareNotice() {
  const { t } = useI18n()
  const gpu = useGpuStatus()
  const { performanceMode, setPerformanceMode, recoveryNotice, dismissRecoveryNotice } = usePerformanceMode()
  const [profile, setProfile] = useState<HardwareProfile | null>(null)
  const answered = useSuggestionAnswered()
  // A IPC que dispensa o aviso da placa de vídeo rejeitou: o aviso continua e diz por quê (volta na próxima abertura).
  const [gpuAckFailed, setGpuAckFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    window.felixo?.hardware
      ?.getProfile()
      .then((result) => {
        if (!cancelled) setProfile(result)
      })
      .catch(() => {
        // Sem o perfil, não há sugestão; nada a avisar.
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Recuperação e placa de vídeo têm prioridade: enquanto um deles está na tela, esta sugestão não está.
  const suggesting =
    !recoveryNotice && !gpu?.fallback && profile !== null && shouldSuggestPerformanceMode({ profile, performanceMode, answered })
  useEffect(() => {
    setHardwareSuggestionShowing(suggesting)
    return () => setHardwareSuggestionShowing(false)
  }, [suggesting])

  if (recoveryNotice) {
    return (
      <NoticeToast
        icon={<AlertTriangle size={18} className="text-(--color-warning)" />}
        title={t('hardware.modoAtivado')}
        description={t('hardware.recuperacao')}
        secondaryLabel={t('hardware.entendi')}
        onSecondary={dismissRecoveryNotice}
        dismissLabel={t('hardware.dispensarRecuperacao')}
      />
    )
  }

  if (gpu?.fallback) {
    return (
      <NoticeToast
        icon={<AlertTriangle size={18} className="text-(--color-warning)" />}
        title={t('hardware.gpuTitulo')}
        description={`${describeGpuFallback(gpu.fallback)}${t('hardware.gpuEscolher')}${gpuAckFailed ? t('hardware.gpuFalhou') : ''}`}
        secondaryLabel={t('hardware.entendi')}
        onSecondary={() => {
          setGpuAckFailed(false)
          acknowledgeGpuFallback().catch(() => setGpuAckFailed(true))
        }}
        dismissLabel={t('hardware.dispensarGpu')}
      />
    )
  }

  if (suggesting) {
    const answer = (enable: boolean) =>
      answerPerformanceSuggestion(enable, { saveAnswered: saveSuggestionAnswered, setPerformanceMode })
    return (
      <NoticeToast
        icon={<Gauge size={18} className="text-(--f-core-white-soft)" />}
        title={t('hardware.ligarPergunta')}
        description={describeLowCpuSuggestion(profile)}
        primaryLabel={t('hardware.ligar')}
        onPrimary={() => answer(true)}
        secondaryLabel={t('hardware.agoraNao')}
        onSecondary={() => answer(false)}
        dismissLabel={t('hardware.dispensarSugestao')}
      />
    )
  }

  return null
}
