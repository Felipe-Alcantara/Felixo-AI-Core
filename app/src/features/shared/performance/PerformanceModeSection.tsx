import { Gauge } from 'lucide-react'
import { usePerformanceMode } from './performance-mode-context'
import { FelixoToggle } from '../components/FelixoToggle'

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
    <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
            <Gauge size={14} aria-hidden="true" />
            Modo Performance
          </div>
          <p className="mt-2 text-xs font-medium text-zinc-400">Na hora, sem reabrir nada:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-zinc-500">
            <li>o céu animado e a grade pontilhada do canvas somem;</li>
            <li>o Mini Map some (o mapa do canto do canvas);</li>
            <li>as transições de painéis, menus, docas e controles são cortadas;</li>
            <li>
              o selo de consumo dos blocos muda no máximo a cada 10 s e o painel de limites se atualiza a cada
              5 minutos (o botão Atualizar continua disponível).
            </li>
          </ul>
          <p className="mt-2 text-xs font-medium text-zinc-400">Só em terminais novos:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-zinc-500">
            <li>
              o histórico visual guarda até 5.000 linhas, em vez de 20.000 (o terminal avisa antes de chegar no
              limite); os terminais já abertos mantêm o limite que tinham.
            </li>
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-zinc-500">
            Nenhum processo, conversa ou bloco é fechado.
          </p>
        </div>
        <FelixoToggle
          checked={performanceMode}
          onChange={setPerformanceMode}
          label="Modo Performance"
        />
      </div>
      {performanceMode && (
        <p className="mt-2 text-[11px] leading-relaxed text-emerald-300/80">
          Ativado — já aplicado, sem reabrir o app. O histórico menor vale só para terminais novos.
        </p>
      )}
    </section>
  )
}
