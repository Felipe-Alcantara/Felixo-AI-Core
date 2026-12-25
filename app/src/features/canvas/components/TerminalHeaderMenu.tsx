import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { proximoItemDoMenu } from '../services/menu-keyboard'
import { useDismissOnOutside } from '../../shared/focus/useDismissOnOutside'
import { ExitPresence } from '../../shared/components/ExitPresence'
import { useClosing } from '../../shared/components/closing-context'

/** O item desligado continua no percurso das setas: quem usa leitor de tela precisa ouvir o motivo. */
const ITENS = '[role^=menuitem]'
const MARGEM = 8

type HeaderMenuProps = {
  /** Marca estável do botão (`data-felixo-header-menu`): `painel`, `gaveta` ou `dividir`. */
  id: string
  /** Nome do botão que abre o menu. */
  label: string
  menuLabel: string
  title: string
  icon: ReactNode
  children: ReactNode
}

/**
 * Botão de menu do cabeçalho do terminal: o "⋯" e o "dividir". O menu sai num
 * portal (como o do perfil da Página Web) porque a gaveta e o painel cortam o
 * que passa da borda. Setas, Home e End andam; Esc e Tab fecham; clicar fora
 * fecha. Escolher um item age e fecha.
 *
 * O clique do mouse não tira o foco do terminal: ao fechar, o foco volta para
 * onde estava (o terminal, ou o próprio botão quando se veio pelo teclado), e a
 * digitação segue sem outro clique.
 */
export function HeaderMenu({ id, label, menuLabel, title, icon, children }: HeaderMenuProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Estável: refazer o ouvinte do Esc a cada render o poria atrás do useDismissOnOutside (ver Menu).
  const fechar = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-felixo-header-menu={id}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        className="felixo-btn-icon felixo-header-btn"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((atual) => !atual)}
      >
        {icon}
      </button>
      <ExitPresence>
        {open && (
          <Menu label={menuLabel} triggerRef={triggerRef} onClose={fechar}>
            {children}
          </Menu>
        )}
      </ExitPresence>
    </>
  )
}

function Menu({
  label,
  triggerRef,
  onClose,
  children,
}: {
  label: string
  triggerRef: React.RefObject<HTMLButtonElement | null>
  onClose: () => void
  children: ReactNode
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const closing = useClosing()

  // Direto no elemento, antes da pintura: escondê-lo até um segundo render impediria o foco de entrar nele.
  useLayoutEffect(() => {
    const botao = triggerRef.current?.getBoundingClientRect()
    const menu = menuRef.current
    if (!botao || !menu) return
    const abaixo = window.innerHeight - botao.bottom - 4 - MARGEM
    const acima = botao.top - 4 - MARGEM
    // Abre para baixo; só sobe quando não cabe embaixo e em cima há mais espaço (painel do fim do mosaico).
    const sobe = menu.offsetHeight > abaixo && acima > abaixo
    menu.style.left = `${Math.max(MARGEM, Math.min(botao.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - MARGEM))}px`
    if (sobe) menu.style.bottom = `${window.innerHeight - botao.top + 4}px`
    else menu.style.top = `${botao.bottom + 4}px`
    menu.style.maxHeight = `${sobe ? acima : abaixo}px`
  }, [triggerRef])

  // Antes do useDismissOnOutside, que também ouve o Esc na captura: quem para a tecla tem de ser o primeiro,
  // senão ela chega à gaveta e fecha o terminal junto com o menu.
  useEffect(() => {
    if (closing) return
    const aoTeclar = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', aoTeclar, true)
    return () => document.removeEventListener('keydown', aoTeclar, true)
  }, [onClose, closing])
  useDismissOnOutside(true, [menuRef, triggerRef], onClose)

  useEffect(() => {
    const menu = menuRef.current
    const botao = triggerRef.current
    const anterior = document.activeElement as HTMLElement | null
    menu?.querySelector<HTMLElement>(ITENS)?.focus()
    return () => {
      const ativo = document.activeElement
      // A escolha pode já ter levado o foco a outro lugar (um diálogo, a faixa de retomada): fica lá.
      if (ativo && ativo !== document.body && !menu?.contains(ativo)) return
      if (anterior !== document.body) anterior?.focus()
      if (document.activeElement !== anterior || anterior === document.body) botao?.focus()
    }
  }, [triggerRef])

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      data-felixo-floating-layer
      data-felixo-closing={closing ? '' : undefined}
      inert={closing}
      className="felixo-anim-menu-in felixo-header-menu"
      onClick={(event) => {
        const item = (event.target as Element).closest(ITENS)
        if (item && item.getAttribute('aria-disabled') !== 'true') onClose()
      }}
      onKeyDown={(event) => {
        // Delete, Backspace e as letras são teclas do canvas: não saem do menu.
        event.stopPropagation()
        if (event.key === 'Tab') {
          onClose()
          return
        }
        const itens = [...event.currentTarget.querySelectorAll<HTMLElement>(ITENS)]
        const proximo = proximoItemDoMenu(event.key, itens.indexOf(document.activeElement as HTMLElement), itens.length)
        if (proximo === null) return
        event.preventDefault()
        itens[proximo]?.focus()
      }}
    >
      {children}
    </div>,
    document.body,
  )
}

export function HeaderMenuGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="felixo-header-menu-group">
      <p aria-hidden="true">{label}</p>
      {children}
    </div>
  )
}

type HeaderMenuItemProps = {
  icon?: ReactNode
  label: string
  /** O que a opção faz, na dica. */
  title?: string
  shortcut?: string
  /** Presente nas opções que ligam e desligam (ou se escolhem entre si, com `radio`). */
  checked?: boolean
  radio?: boolean
  /** Por que a opção não vale agora: ela aparece desligada, com o motivo escrito. */
  unavailable?: string
  onSelect: () => void
} & { [marca: `data-${string}`]: string | boolean | undefined }

export function HeaderMenuItem({ icon, label, title, shortcut, checked, radio, unavailable, onSelect, ...marcas }: HeaderMenuItemProps) {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : radio ? 'menuitemradio' : 'menuitemcheckbox'}
      aria-checked={checked}
      aria-disabled={unavailable ? true : undefined}
      aria-label={label}
      aria-description={unavailable}
      tabIndex={-1}
      title={title}
      className="felixo-header-menu-item"
      onClick={unavailable ? undefined : onSelect}
      {...marcas}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {unavailable && <span className="block text-[11px] leading-snug text-zinc-400">{unavailable}</span>}
      </span>
      {shortcut && <kbd className="felixo-settings-key">{shortcut}</kbd>}
      {checked && <Check size={14} aria-hidden />}
    </button>
  )
}
