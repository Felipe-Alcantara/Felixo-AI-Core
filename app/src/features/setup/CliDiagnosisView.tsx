import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, CircleDashed, Copy } from 'lucide-react'
import {
  describeCliDiagnosis,
  describeCliPathOrigin,
  type CliDiagnosis,
  type CliDiagnosisTone,
  type CliEffectivePathEntry,
} from './cli-diagnosis'
import { useI18n } from '../i18n/useI18n'
import type { CliDiagnosisState } from './useCliDiagnosis'
import { areaDeTransferencia } from '../shared/janelas/multijanela'

const TONE_TEXT: Record<CliDiagnosisTone, string> = {
  ready: 'text-theme-success',
  missing: 'text-zinc-300',
  problem: 'text-theme-error',
}

const TONE_ICON: Record<CliDiagnosisTone, typeof CheckCircle2> = {
  ready: CheckCircle2,
  missing: CircleDashed,
  problem: AlertTriangle,
}

const COPY_FEEDBACK_MS = 2000

/**
 * O diagnóstico de UMA CLI: o que aconteceu (rótulo curto) e o que fazer
 * (texto escrito pelo processo principal). Vive dentro do cartão da CLI.
 */
export function CliDiagnosisLine({ diagnosis }: { diagnosis: CliDiagnosis }) {
  // Assina o idioma: o rótulo é montado fora do React.
  useI18n()
  const { label, tone, detail } = describeCliDiagnosis(diagnosis)
  const Icon = TONE_ICON[tone]

  return (
    <div className="mt-2 space-y-0.5 text-[11px] leading-relaxed" data-cli-diagnosis={diagnosis.id}>
      <p className={`flex items-center gap-1.5 font-medium ${TONE_TEXT[tone]}`}>
        <Icon size={12} aria-hidden="true" className="shrink-0" />
        {label}
      </p>
      <p className="text-zinc-400">{detail}</p>
    </div>
  )
}

/**
 * Lista compacta para quem não está no gerenciador de modelos (o aviso de
 * falha da instalação). Rola sozinha: o aviso é estreito e fica sobre o canvas.
 */
export function CliDiagnosisList({ diagnoses }: { diagnoses: CliDiagnosis[] }) {
  const { t } = useI18n()
  if (diagnoses.length === 0) {
    return <p className="text-[11px] text-zinc-400">{t('setup.diag.nenhuma')}</p>
  }

  return (
    <ul
      // Região rolável precisa ser alcançável pelo teclado.
      tabIndex={0}
      aria-label={t('setup.diag.lista')}
      className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-white/8 bg-black/20 p-2 outline-hidden focus-visible:ring-2 focus-visible:ring-white/25"
    >
      {diagnoses.map((diagnosis) => (
        <li key={diagnosis.id}>
          <p className="text-xs font-medium text-slate-100">{diagnosis.name}</p>
          <CliDiagnosisLine diagnosis={diagnosis} />
        </li>
      ))}
    </ul>
  )
}

/**
 * O PATH com que o app procurou as CLIs, na ordem de consulta. Recolhido: é
 * para quem investiga por que o terminal acha a CLI e o app não.
 */
export function CliEffectivePathDetails({ entries }: { entries: CliEffectivePathEntry[] }) {
  const { t } = useI18n()
  if (entries.length === 0) return null

  return (
    <details className="rounded-lg border border-white/8 bg-black/15 px-2 py-1.5" data-cli-effective-path="">
      <summary className="cursor-pointer text-[11px] font-medium text-zinc-400 hover:text-zinc-200">
        {t(entries.length === 1 ? 'setup.path.resumo.um' : 'setup.path.resumo.varios', { n: entries.length })}
      </summary>
      <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
        {t('setup.path.ordem')}
      </p>
      <ol
        // Região rolável precisa ser alcançável pelo teclado.
        tabIndex={0}
        aria-label={t('setup.path.lista')}
        className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-white/25"
      >
        {entries.map((entry) => (
          <li key={entry.position} className="flex min-w-0 gap-2 text-[11px] leading-relaxed">
            <span className="w-5 shrink-0 text-right text-zinc-500 tabular-nums">{entry.position}.</span>
            {/* Origem no fluxo do texto: o aviso das CLIs tem 320 px, e uma coluna fixa espremeria o caminho. */}
            <span className="min-w-0 flex-1">
              <span className="font-mono break-all text-zinc-300">{entry.path}</span>
              <span className="text-zinc-500"> · {describeCliPathOrigin(entry.origin)}</span>
            </span>
          </li>
        ))}
      </ol>
    </details>
  )
}

/**
 * Fecho do diagnóstico: andamento, erro, o PATH consultado e o texto pronto
 * para o suporte. Não mostra nada enquanto o diagnóstico não foi pedido.
 */
export function CliDiagnosisFooter({ state }: { state: CliDiagnosisState }) {
  const { t } = useI18n()
  const supportText = state.report?.supportText ?? ''

  return (
    <>
      {state.running && !state.report && (
        <p role="status" className="text-[11px] text-zinc-400">
          {t('setup.diag.andamento')}
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-[11px] text-theme-error">
          {state.error}
        </p>
      )}
      <CliEffectivePathDetails entries={state.report?.effectivePath ?? []} />
      {supportText && <CopySupportTextButton text={supportText} />}
    </>
  )
}

/**
 * Copia o texto do diagnóstico para colar num pedido de suporte. O texto já
 * sai minimizado do processo principal (sem nome de usuário, URL ou segredo),
 * então nada é filtrado aqui.
 */
export function CopySupportTextButton({ text }: { text: string }) {
  const { t } = useI18n()
  const [feedback, setFeedback] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timerRef = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  async function copy() {
    let next: 'copied' | 'failed' = 'copied'

    try {
      await areaDeTransferencia()!.writeText(text)
    } catch {
      next = 'failed'
    }

    setFeedback(next)
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setFeedback('idle'), COPY_FEEDBACK_MS)
  }

  const label =
    feedback === 'copied'
      ? t('setup.diag.textoCopiado')
      : feedback === 'failed'
        ? t('setup.diag.naoCopiou')
        : t('setup.diag.copiar')

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => void copy()}
        title={t('setup.diag.copiarTitulo')}
        className="felixo-btn inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/8 px-3 text-xs text-zinc-300 hover:bg-white/8 hover:text-zinc-100"
      >
        {feedback === 'copied' ? (
          <Check size={13} aria-hidden="true" className="text-(--f-core-white-soft)" />
        ) : (
          <Copy size={13} aria-hidden="true" />
        )}
        {label}
      </button>
      {/* O rótulo do botão muda, mas leitor de tela não anuncia isso sozinho. */}
      <span role="status" className="sr-only">
        {feedback === 'idle' ? '' : label}
      </span>
    </div>
  )
}
