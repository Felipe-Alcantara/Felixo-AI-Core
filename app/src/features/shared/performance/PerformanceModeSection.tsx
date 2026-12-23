import { Gauge } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import { usePerformanceMode } from './performance-mode-context'
import { FelixoToggle } from '../components/FelixoToggle'
import { SettingsHeader } from '../../settings/SettingsSection'

/**
 * Corta, de uma vez, a decoração e as transições que mais pesam em notebook
 * ou PC mais fraco: o céu animado, a grade pontilhada, o Mini Map e as
 * animações de painel/dock/toolbar/controles. Fica logo abaixo do tema para
 * ser o primeiro ajuste que quem sente o app pesado encontra.
 *
 * Aplica na hora, pelo `data-performance-mode` no elemento raiz (ver
 * PerformanceModeProvider): não precisa reabrir o app nem reiniciar terminal.
 */
export function PerformanceModeSection() {
  const { performanceMode, setPerformanceMode } = usePerformanceMode()
  const { t } = useI18n()

  return (
    <section>
      <SettingsHeader
        icon={Gauge}
        title={t('desempenho.titulo')}
        action={<FelixoToggle checked={performanceMode} onChange={setPerformanceMode} label={t('desempenho.titulo')} />}
      >
        {t('desempenho.ajuda')}
      </SettingsHeader>
      <div className="mt-3 grid gap-2 text-xs leading-relaxed text-zinc-400 md:grid-cols-2">
        <div className="felixo-settings-item">
          <p className="font-medium text-zinc-200">{t('desempenho.naHora')}</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>{t('desempenho.ceu')}</li>
            <li>{t('desempenho.transicoes')}</li>
            <li>{t('desempenho.selo')}</li>
          </ul>
        </div>
        <div className="felixo-settings-item">
          <p className="font-medium text-zinc-200">{t('desempenho.novos')}</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>{t('desempenho.historico')}</li>
          </ul>
        </div>
      </div>
      {performanceMode && (
        <p data-tone="ok" className="felixo-settings-notice felixo-anim-settings-in mt-3">
          {t('desempenho.ativado')}
        </p>
      )}
    </section>
  )
}
