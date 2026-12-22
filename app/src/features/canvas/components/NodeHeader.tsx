import { useI18n } from '../../i18n/useI18n'
import { useRef, type ReactNode } from 'react'
import { AppWindow, GripVertical, X } from 'lucide-react'
import { DICA_DE_DESTACAR } from '../../shared/janelas/atalhos-de-janela'
import { useSuperficie } from '../../shared/janelas/superficie-contexto'
import { useCanvasLocked } from '../hooks/canvas-lock-context'
import { lockedRemoveMessage } from '../services/canvas-removal-guard'

/** CSS class React Flow uses as the node's drag handle (see NODE_DRAG_HANDLE). */
export const NODE_DRAG_HANDLE_CLASS = 'canvas-node-drag'

type NodeHeaderProps = {
  /** Static title — used when the header is not editable. */
  title?: ReactNode
  /** Optional leading icon. */
  icon?: ReactNode
  /** When provided, the title becomes an editable input seeded with this value. */
  editableValue?: string
  placeholder?: string
  onTitleChange?: (value: string) => void
  /** Fired once editing settles (blur or Enter), not per keystroke like `onTitleChange`. */
  onTitleCommit?: (value: string) => void
  /** Tailwind classes for the header background/text, per node type. */
  className?: string
  onRemove?: () => void
  children?: ReactNode
}

/**
 * The grab bar at the top of every canvas node. Only this element is draggable
 * (via NODE_DRAG_HANDLE_CLASS), so the node body stays free to interact with —
 * you can type in a terminal or edit a note without moving the node. When
 * `editableValue`/`onTitleChange` are given, the title is a rename input.
 */
export function NodeHeader({
  title,
  icon,
  editableValue,
  placeholder,
  onTitleChange,
  onTitleCommit,
  className,
  onRemove,
  children,
}: NodeHeaderProps) {
  const { t } = useI18n()
  const editable = onTitleChange != null && editableValue != null
  // Só os blocos que sabem ir para uma janela própria têm superfície em volta.
  const superficie = useSuperficie()
  const locked = useCanvasLocked()

  return (
    <div
      className={`felixo-node-header ${NODE_DRAG_HANDLE_CLASS} flex cursor-grab items-center gap-1.5 px-2 py-1 text-xs active:cursor-grabbing ${className ?? ''}`}
    >
      <span className="flex shrink-0" title={superficie?.destacada ? undefined : t('blocos.cabecalho.arrastar')}>
        <GripVertical size={12} className="felixo-node-grip" aria-hidden />
      </span>
      {icon && <span className="felixo-node-identity shrink-0">{icon}</span>}
      {editable ? (
        <TitleInput
          value={editableValue}
          placeholder={placeholder}
          onChange={onTitleChange}
          onCommit={onTitleCommit}
        />
      ) : (
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
      )}
      <div className="felixo-node-actions nodrag">
      {children}
      {superficie && !superficie.destacada && (
        <button
          type="button"
          className="felixo-btn-icon nodrag rounded-sm p-0.5 opacity-70 hover:bg-black/20 hover:opacity-100"
          onClick={superficie.destacar}
          aria-label={t('blocos.cabecalho.abrirJanela')}
          title={DICA_DE_DESTACAR}
          data-felixo-abrir-em-janela
        >
          <AppWindow size={13} />
        </button>
      )}
      {/* Na janela própria um X ao lado do título pareceria "fechar a janela" e apagaria o bloco. */}
      {onRemove && !superficie?.destacada && (
        <button
          type="button"
          // nodrag so clicking the close button never starts a drag.
          // Com a trava, o React Flow tira o ponteiro do bloco inteiro: sem devolvê-lo aqui a dica não aparece.
          className="felixo-btn-icon nodrag rounded-sm p-0.5 opacity-60 hover:bg-black/20 hover:opacity-100 disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:opacity-30"
          onClick={onRemove}
          disabled={locked}
          // Na mesa ele some: ao lado do X do painel, pareceria "tirar da mesa" e apagaria o bloco.
          data-felixo-remover-bloco
          aria-label={t(locked ? 'blocos.cabecalho.removerNoTravado' : 'blocos.cabecalho.removerNo')}
          title={locked ? lockedRemoveMessage() : t('blocos.cabecalho.removerBloco')}
        >
          <X size={13} />
        </button>
      )}
      </div>
    </div>
  )
}

function TitleInput({
  value,
  placeholder,
  onChange,
  onCommit,
}: {
  value: string
  placeholder?: string
  onChange: (value: string) => void
  onCommit?: (value: string) => void
}) {
  const { t } = useI18n()
  // Value when the field was focused, so onCommit only fires on an actual
  // edit — not on every click-in/click-out of an untouched title.
  const valueAtFocusRef = useRef(value)

  // Controlled directly by the persisted value — onChange updates it upstream,
  // which flows back as the new value, so no local draft state is needed.
  return (
    <input
      value={value}
      aria-label={t('blocos.cabecalho.nomeBloco')}
      placeholder={placeholder}
      onFocus={(event) => {
        valueAtFocusRef.current = event.target.value
      }}
      onChange={(event) => onChange(event.target.value)}
      onBlur={(event) => {
        if (event.target.value !== valueAtFocusRef.current) {
          onCommit?.(event.target.value)
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          if (event.currentTarget.value !== valueAtFocusRef.current) {
            onCommit?.(event.currentTarget.value)
          }
          valueAtFocusRef.current = event.currentTarget.value
          event.currentTarget.blur()
        }
      }}
      // nodrag so editing the title doesn't drag the node.
      className="nodrag min-w-0 flex-1 bg-transparent font-medium outline-hidden placeholder:opacity-50"
    />
  )
}
