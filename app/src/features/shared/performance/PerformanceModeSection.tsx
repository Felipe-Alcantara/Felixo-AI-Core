import { Gauge } from 'lucide-react'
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

  return (
    <section>
      <SettingsHeader
        icon={Gauge}
        title="Modo Performance"
        action={<FelixoToggle checked={performanceMode} onChange={setPerformanceMode} label="Modo Performance" />}
      >
        Deixa o app mais leve em computador fraco. Nenhum processo, conversa ou bloco é fechado.
      </SettingsHeader>
      <div className="mt-3 grid gap-2 text-xs leading-relaxed text-zinc-400 md:grid-cols-2">
        <div className="felixo-settings-item">
          <p className="font-medium text-zinc-200">Na hora, sem reabrir nada</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>o céu animado, a grade pontilhada e o Mini Map somem do canvas;</li>
            <li>as transições de painéis, menus, docas e controles são cortadas;</li>
            <li>o selo de consumo muda no máximo a cada 10 s, e o painel de limites a cada 5 minutos (o botão Atualizar continua disponível).</li>
          </ul>
        </div>
        <div className="felixo-settings-item">
          <p className="font-medium text-zinc-200">Só em terminais novos</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>o histórico visual guarda até 5.000 linhas, em vez de 20.000 (o terminal avisa antes de chegar no limite).</li>
          </ul>
        </div>
      </div>
      {performanceMode && (
        <p data-tone="ok" className="felixo-settings-notice felixo-anim-settings-in mt-3">
          Ativado — já aplicado, sem reabrir o app. O histórico menor vale só para terminais novos.
        </p>
      )}
    </section>
  )
}
