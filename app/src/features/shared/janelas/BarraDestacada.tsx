import { useEffect, useState } from 'react'
import { CornerDownLeft, Pin } from 'lucide-react'

type Props = {
  /** Id da janela auxiliar, para o "Manter por cima". */
  auxId: string
  porCima: boolean
  onPorCima: (porCima: boolean) => void
  onVoltar: () => void
  atalho?: string
}

const BOTAO = 'felixo-btn flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs text-zinc-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50'

/** Barra mínima de toda janela destacada: voltar ao canvas e manter por cima. */
export function BarraDestacada({ auxId, porCima, onPorCima, onVoltar, atalho = 'Ctrl/⌘+W' }: Props) {
  const [suporte, setSuporte] = useState({ onTop: true, motivo: '' })

  useEffect(() => {
    void window.felixo?.auxWindows?.capabilities().then(setSuporte)
  }, [])

  // Também reaplica ao reabrir: a janela nova nasce sem o "por cima".
  useEffect(() => {
    void window.felixo?.auxWindows?.setOnTop(auxId, porCima)
  }, [auxId, porCima])

  return (
    <div role="toolbar" aria-label="Janela destacada" className="nokey flex shrink-0 flex-wrap items-center gap-1 border-b border-white/10 bg-zinc-900 px-2 py-1">
      <button type="button" onClick={onVoltar} className={BOTAO} title={`Voltar ao canvas (${atalho})`}>
        <CornerDownLeft size={13} aria-hidden /> Voltar ao canvas
      </button>
      <button type="button" aria-pressed={porCima && suporte.onTop} disabled={!suporte.onTop} onClick={() => onPorCima(!porCima)} className={`${BOTAO} ${porCima && suporte.onTop ? 'bg-sky-600/30' : ''}`} title={suporte.motivo || 'Deixa esta janela acima das outras'}>
        <Pin size={13} aria-hidden /> Manter por cima
      </button>
      {!suporte.onTop && <span className="text-[11px] text-zinc-400">{suporte.motivo}</span>}
    </div>
  )
}
