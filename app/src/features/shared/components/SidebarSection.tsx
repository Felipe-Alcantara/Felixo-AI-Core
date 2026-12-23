import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

type SidebarSectionProps = {
  title: string
  children: ReactNode
  defaultOpen?: boolean
  /**
   * Com uma chave, o aberto/fechado sobrevive ao reload. Um grupo que a pessoa
   * abriu de propósito não deve voltar fechado a cada sessão — mas o padrão de
   * fábrica continua sendo o `defaultOpen`, para quem nunca mexeu nele.
   */
  storageKey?: string
  /** Quantidade mostrada ao lado do título, útil com o grupo fechado. */
  count?: number
  /**
   * Ação do cabeçalho que não abre nem fecha o grupo (ex.: configurar).
   * Fica fora do botão de título, senão abrir o modal também alternaria o grupo.
   */
  action?: ReactNode
  /**
   * Âncora estável do tutorial do canvas, aplicada como `data-felixo-tour-anchor`
   * no botão de título. Só marca o cabeçalho: o tutorial nunca abre nem fecha o
   * grupo. A sidebar do chat não passa esta prop.
   */
  anchorId?: string
}

/**
 * Grupo recolhível de sidebar — o mesmo bloco nas sidebars do canvas e do
 * chat, para as duas telas lerem com um ritmo só: título em caixa alta, seta à
 * direita, conteúdo em coluna. Os estilos são os `felixo-sidebar-section*`.
 */
export function SidebarSection({
  title,
  children,
  defaultOpen = true,
  storageKey,
  count,
  action,
  anchorId,
}: SidebarSectionProps) {
  const [open, setOpen] = usePersistedFlag(storageKey, defaultOpen)
  const content = useRef<HTMLDivElement>(null)
  const closing = useRef(false)
  const opening = useRef(false)

  // Só o que a pessoa abriu anima: a seção que já nasce aberta aparece pronta.
  useLayoutEffect(() => {
    if (open && opening.current && content.current) unfold(content.current, 'open')
    opening.current = false
  }, [open])

  const toggle = () => {
    if (closing.current) return
    if (!open) {
      opening.current = true
      setOpen(true)
      return
    }
    const done = () => {
      closing.current = false
      setOpen(false)
    }
    closing.current = true
    if (!content.current || !unfold(content.current, 'close', done)) done()
  }

  return (
    <section className="felixo-sidebar-section">
      <div className="felixo-sidebar-section-head">
        <button
          type="button"
          onClick={toggle}
          className="felixo-sidebar-section-heading"
          aria-expanded={open}
          data-felixo-tour-anchor={anchorId}
        >
          <span>
            {title}
            {typeof count === 'number' && (
              <span className="felixo-sidebar-section-count">{count}</span>
            )}
          </span>
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        {action}
      </div>
      {open && <div ref={content} className="felixo-sidebar-section-content">{children}</div>}
    </section>
  )
}

/** Desdobra ou recolhe pela altura; `false` quando não há o que animar (sem suporte, menos movimento ou Modo Performance). */
function unfold(element: HTMLElement, direction: 'open' | 'close', onDone?: () => void): boolean {
  const still =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.performanceMode === 'on'
  if (still || typeof element.animate !== 'function') return false
  const frames = [
    { height: '0px', opacity: 0, overflow: 'hidden' },
    { height: `${element.offsetHeight}px`, opacity: 1, overflow: 'hidden' },
  ]
  const animation = element.animate(direction === 'open' ? frames : frames.reverse(), {
    duration: 240,
    easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
    // O recolhido fica fechado até o React tirar o conteúdo, sem piscar aberto.
    fill: direction === 'close' ? 'forwards' : 'none',
  })
  if (onDone) animation.onfinish = onDone
  return true
}

function usePersistedFlag(key: string | undefined, fallback: boolean) {
  const [value, setValue] = useState<boolean>(() => {
    if (!key) return fallback
    try {
      const stored = window.localStorage.getItem(key)
      return stored === null ? fallback : stored === '1'
    } catch {
      return fallback
    }
  })

  useEffect(() => {
    if (!key) return
    try {
      window.localStorage.setItem(key, value ? '1' : '0')
    } catch {
      // Sem storage (modo privado, quota): o estado só vive na sessão.
    }
  }, [key, value])

  return [value, setValue] as const
}
