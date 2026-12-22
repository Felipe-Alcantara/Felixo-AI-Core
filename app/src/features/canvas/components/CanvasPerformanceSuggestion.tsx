import { useI18n } from '../../i18n/useI18n'
import { Gauge } from 'lucide-react'
import { NoticeToast } from '../../shared/hardware/HardwareNotices'
import { usePerformanceMode } from '../../shared/performance/performance-mode-context'
import { classifyPerformanceScenario } from '../../shared/performance/performance-budget'
import {
  answerPerformanceSuggestion,
  saveSuggestionAnswered,
  useHardwareSuggestionShowing,
  useSuggestionAnswered,
} from '../../shared/performance/performance-suggestion'
import { useSessionSnapshots } from '../terminal/terminal-session-context'

function contarTerminaisAtivos(snapshots: Record<string, { activity: string }>): number {
  return Object.values(snapshots).filter(({ activity }) => activity !== 'exited' && activity !== 'error').length
}

/** Sugestão explícita: uma resposta (aqui ou no aviso de hardware) não volta a interromper a pessoa. */
export function CanvasPerformanceSuggestion({ nodeCount, hydrated }: { nodeCount: number; hydrated: boolean }) {
  const { t } = useI18n()
  const snapshots = useSessionSnapshots()
  const { performanceMode, setPerformanceMode } = usePerformanceMode()
  const answered = useSuggestionAnswered()
  const hardwareShowing = useHardwareSuggestionShowing()
  const terminalCount = contarTerminaisAtivos(snapshots)
  if (!hydrated || answered || hardwareShowing || performanceMode || classifyPerformanceScenario(terminalCount, nodeCount) !== 'carregado') return null

  const responder = (ligar: boolean) => answerPerformanceSuggestion(ligar, { saveAnswered: saveSuggestionAnswered, setPerformanceMode })
  return <NoticeToast
    icon={<Gauge size={18} aria-hidden="true" />}
    title={t('blocos.desempenho.titulo')}
    description={t('blocos.desempenho.descricao', { terminais: terminalCount, blocos: nodeCount })}
    primaryLabel={t('blocos.desempenho.ligar')}
    onPrimary={() => responder(true)}
    secondaryLabel={t('blocos.agoraNao')}
    onSecondary={() => responder(false)}
    dismissLabel={t('blocos.desempenho.dispensar')}
  />
}
