import { useEffect, useRef, useState, type ComponentType } from 'react'
import { MiniMap, Panel, type MiniMapNodeProps } from '@xyflow/react'
import { AppWindow } from 'lucide-react'
import { DICA_DE_DESTACAR } from '../../shared/janelas/atalhos-de-janela'
import { useSuperficie } from '../../shared/janelas/superficie-contexto'

type Props = {
  /** Tamanho no canvas; `null` quando não há espaço para ele lá. */
  tamanho: { width: number; height: number } | null
  nodeComponent: ComponentType<MiniMapNodeProps>
}

// Cores por token: o minimapa acompanha o tema (index.css).
const CORES = {
  bgColor: 'var(--f-minimap-bg)',
  maskColor: 'var(--f-minimap-mask)',
  nodeColor: 'var(--f-minimap-node)',
  nodeStrokeColor: 'var(--f-minimap-node-stroke)',
} as const

/** Margem de baixo do mapa no canvas (a classe `mb-10`). */
const MARGEM_DE_BAIXO = 40

/** O Mini Map no canto do canvas ou ocupando a própria janela, navegando o canvas principal. */
export function MiniMapaDestacavel({ tamanho, nodeComponent }: Props) {
  const superficie = useSuperficie()
  const caixaRef = useRef<HTMLDivElement>(null)
  const [medida, setMedida] = useState<{ width: number; height: number }>()
  const documento = superficie?.documento

  useEffect(() => {
    const caixa = caixaRef.current
    const janela = documento?.defaultView as (Window & { ResizeObserver: typeof ResizeObserver }) | null | undefined
    if (!caixa || !janela) return undefined
    // O observador é o da janela onde o mapa está.
    const observador = new janela.ResizeObserver(([entrada]) => {
      const { width, height } = entrada.contentRect
      setMedida({ width: Math.floor(width), height: Math.floor(height) })
    })
    observador.observe(caixa)
    return () => observador.disconnect()
  }, [documento])

  if (superficie?.destacada) {
    return (
      <div ref={caixaRef} className="relative min-h-0 flex-1 overflow-hidden">
        {medida && <MiniMap pannable zoomable position="top-left" style={{ ...medida, margin: 0 }} nodeComponent={nodeComponent} {...CORES} />}
      </div>
    )
  }
  if (!tamanho) return null
  return (
    <>
      <MiniMap
        pannable
        zoomable
        position="bottom-right"
        className="felixo-canvas-minimap mb-10!"
        style={{ transition: 'width 160ms ease, height 160ms ease', width: tamanho.width, height: tamanho.height }}
        nodeComponent={nodeComponent}
        {...CORES}
      />
      {superficie && (
        // Mesma classe do mapa: acompanha o recuo dele e some junto.
        <Panel position="bottom-right" className="felixo-canvas-minimap" style={{ marginBottom: MARGEM_DE_BAIXO + tamanho.height - 26 }}>
          <button
            type="button"
            onClick={superficie.destacar}
            className="felixo-btn-icon rounded-sm bg-zinc-900/80 p-1 text-zinc-300 hover:bg-zinc-800"
            aria-label="Abrir Mini Map em janela"
            title={DICA_DE_DESTACAR}
            data-felixo-abrir-em-janela
          >
            <AppWindow size={13} />
          </button>
        </Panel>
      )}
    </>
  )
}
