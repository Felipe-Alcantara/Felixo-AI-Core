import { useI18n } from '../../i18n/useI18n'
import { Lock, Maximize, Minus, Plus, Unlock } from 'lucide-react'
import { Panel, useReactFlow } from '@xyflow/react'

type CanvasZoomPillProps = {
  /** Zoom real, já em porcentagem (mesma fonte da topbar e da status bar). */
  zoomPercent: number
  /** Trava/destrava arrastar e conectar — o antigo botão de interatividade. */
  locked: boolean
  onLockedChange: (locked: boolean) => void
  /** Enquadra todos os blocos dentro da área útil (descontando sidebar, painéis e inspector). */
  onFit: () => void
  /** Modo Performance ou reduced-motion do sistema: zoom sem animação. */
  reduceMotion: boolean
}

/**
 * Controle de zoom no formato da prancha da marca: uma pílula horizontal
 * `− 100% +`, ancorada no canto inferior esquerdo, em vez da pilha vertical
 * padrão do React Flow.
 *
 * Enquadrar e travar continuam aqui, do lado direito da pílula: a prancha só
 * desenha o zoom, mas remover as outras duas ações seria perder função para
 * ganhar semelhança — o controle nativo que isto substitui tinha as quatro.
 */
export function CanvasZoomPill({ zoomPercent, locked, onLockedChange, onFit, reduceMotion }: CanvasZoomPillProps) {
  const { t } = useI18n()
  const { zoomIn, zoomOut } = useReactFlow()
  const duration = reduceMotion ? 0 : 180

  return (
    <Panel position="bottom-left" className="felixo-zoom-pill-panel">
      <div className="felixo-zoom-pill" role="group" aria-label="Zoom" data-felixo-tour-anchor="canvas-zoom">
        <button
          type="button"
          className="felixo-btn-icon felixo-zoom-pill-button"
          onClick={() => zoomOut({ duration })}
          title={t('blocos.zoom.reduzir')}
          aria-label={t('blocos.zoom.reduzir')}
        >
          <Minus size={15} />
        </button>
        <span className="felixo-zoom-pill-value" aria-live="polite">
          {zoomPercent}%
        </span>
        <button
          type="button"
          className="felixo-btn-icon felixo-zoom-pill-button"
          onClick={() => zoomIn({ duration })}
          title={t('blocos.zoom.aumentar')}
          aria-label={t('blocos.zoom.aumentar')}
        >
          <Plus size={15} />
        </button>

        <span className="felixo-zoom-pill-divider" aria-hidden />

        <button
          type="button"
          className="felixo-btn-icon felixo-zoom-pill-button"
          onClick={onFit}
          title={t('blocos.zoom.enquadrar')}
          aria-label={t('blocos.zoom.enquadrar')}
        >
          <Maximize size={14} />
        </button>
        <button
          type="button"
          className={`felixo-btn-icon felixo-zoom-pill-button ${locked ? 'is-active' : ''}`}
          onClick={() => onLockedChange(!locked)}
          title={locked ? t('blocos.zoom.destravar') : t('blocos.zoom.travar')}
          aria-label={locked ? t('blocos.zoom.destravar') : t('blocos.zoom.travar')}
          aria-pressed={locked}
        >
          {locked ? <Lock size={14} /> : <Unlock size={14} />}
        </button>
      </div>
    </Panel>
  )
}
