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
  const snapshots = useSessionSnapshots()
  const { performanceMode, setPerformanceMode } = usePerformanceMode()
  const answered = useSuggestionAnswered()
  const hardwareShowing = useHardwareSuggestionShowing()
  const terminalCount = contarTerminaisAtivos(snapshots)
  if (!hydrated || answered || hardwareShowing || performanceMode || classifyPerformanceScenario(terminalCount, nodeCount) !== 'carregado') return null

  const responder = (ligar: boolean) => answerPerformanceSuggestion(ligar, { saveAnswered: saveSuggestionAnswered, setPerformanceMode })
  return <NoticeToast
    icon={<Gauge size={18} aria-hidden="true" />}
    title="Ligar o Modo Performance?"
    description={`O canvas está carregado (${terminalCount} terminais ativos e ${nodeCount} blocos). O modo reduz efeitos visuais e esconde o Mini Map; o histórico menor dos terminais vale só para os abertos depois. Dá para desligar em Configurações.`}
    primaryLabel="Ligar Modo Performance"
    onPrimary={() => responder(true)}
    secondaryLabel="Agora não"
    onSecondary={() => responder(false)}
    dismissLabel="Dispensar sugestão de performance por carga"
  />
}
