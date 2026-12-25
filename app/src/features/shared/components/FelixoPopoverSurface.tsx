import { createPortal } from 'react-dom'
import type { CSSProperties, PropsWithChildren, Ref } from 'react'
import { useSuperficie } from '../janelas/superficie-contexto'
import { useClosing } from './closing-context'

type Props = PropsWithChildren<{
  surfaceRef?: Ref<HTMLDivElement>
  className?: string
  style?: CSSProperties
  role?: string
  id?: string
  ariaLabel?: string
  /** Idioma do conteúdo, quando difere do documento (menu Ajuda do tutorial). */
  lang?: string
  placement?: 'top' | 'bottom'
}>

/** Shared surface for Felixo menus. Portaling keeps compact panels from being clipped by the sidebar. */
export function FelixoPopoverSurface({
  children,
  surfaceRef,
  className = '',
  style,
  role,
  id,
  ariaLabel,
  lang,
  placement = 'bottom',
}: Props) {
  // Numa janela destacada o menu abre nela, e não na principal.
  const documentoDaSuperficie = useSuperficie()?.documento
  const closing = useClosing()
  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={surfaceRef}
      id={id}
      role={role}
      aria-label={ariaLabel}
      lang={lang}
      data-placement={placement}
      data-felixo-popover-surface="true"
      data-felixo-closing={closing ? '' : undefined}
      inert={closing}
      className={`felixo-popover-surface ${className}`.trim()}
      style={style}
      // A portaled surface is logically inside the menu that opened it, even
      // though it lives under document.body. Stop the event at this boundary
      // so an ancestor's "click outside" handler cannot close the parent
      // panel after an option has already unmounted this surface.
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </div>,
    (documentoDaSuperficie ?? document).body,
  )
}
