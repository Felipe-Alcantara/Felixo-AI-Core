import { useI18n } from '../../i18n/useI18n'
import { useEffect, useRef } from 'react'
import { Check, Palette } from 'lucide-react'
import {
  FRAME_COLORS,
  FRAME_COLOR_LABELS,
  FRAME_COLOR_SWATCHES,
  readFrameColor,
} from './frame-colors'
import type { FrameColor } from '../types'
import { proximoItemDoMenu } from '../services/menu-keyboard'
import { useDismissOnOutside } from '../../shared/focus/useDismissOnOutside'
import { documentoDe, janelaDe } from '../../shared/janelas/multijanela'
import { dicaDeDestacar } from '../../shared/janelas/atalhos-de-janela'
import { formatShortcutKeys } from '../services/canvas-shortcuts'

/** Itens do menu que o teclado percorre, na ordem do DOM (o "Sem cor" some do percurso quando desabilitado). */
const ITENS = '[role^=menuitem]:not(:disabled)'

type NodeColorMenuProps = {
  x: number
  y: number
  current: unknown
  onSelect: (color: FrameColor | undefined) => void
  onClose: () => void
  /** Presente só nos blocos que têm janela própria. */
  onOpenWindow?: () => void
  /** Presente só com outra tela do canvas aberta: manda o bloco para o centro da vista dela. */
  onMoveToScreen?: () => void
  /** Presente só em bloco de dentro de um grupo, com o canvas destravado. */
  onUngroup?: () => void
}

/**
 * Menu de clique direito num bloco: escolhe a cor da moldura. Um só menu para
 * todos os tipos de nó — terminal, nota, arquivo, página, Notion, desenho e
 * grupo — em vez de um seletor em cada componente.
 */
export function NodeColorMenu({ x, y, current, onSelect, onClose, onOpenWindow, onMoveToScreen, onUngroup }: NodeColorMenuProps) {
  const { t } = useI18n()
  const active = readFrameColor(current)

  const menuRef = useRef<HTMLDivElement>(null)
  // Fecha ao clicar em qualquer lugar fora — inclusive dentro de outro bloco,
  // que antes não contava porque só o fundo vazio do canvas fechava o menu.
  useDismissOnOutside(true, menuRef, onClose)

  // O menu abre no ponteiro e não pertence ao fluxo do DOM: o foco entra nele (na cor atual, ou na primeira) e volta
  // para onde estava ao fechar, em vez de cair no body, onde Delete/Backspace são teclas do canvas.
  useEffect(() => {
    const menu = menuRef.current
    // O menu também abre nas telas extras: foco e roda são os da janela onde ele está.
    const documento = documentoDe(menu)
    const anterior = documento.activeElement as HTMLElement | null
    const itens = [...(menu?.querySelectorAll<HTMLElement>(ITENS) ?? [])]
    ;(itens.find((item) => item.getAttribute('aria-checked') === 'true') ?? itens[0])?.focus()
    return () => {
      const ativo = documento.activeElement
      const foiParar = !ativo || ativo === documento.body || menu?.contains(ativo)
      if (anterior && anterior.isConnected && foiParar) anterior.focus()
    }
  }, [])

  // Rolar ou dar zoom no canvas move os blocos e deixaria o menu no lugar antigo: fecha (a roda sobre o próprio menu não).
  useEffect(() => {
    const janela = janelaDe(menuRef.current)
    const aoRolar = (event: WheelEvent) => {
      // Sem `instanceof`: cada janela tem as suas classes. O alvo pode ser a própria janela, que não é um nó.
      const alvo = event.target as Node | null
      if (!alvo?.nodeType || !menuRef.current?.contains(alvo)) onClose()
    }
    janela.addEventListener('wheel', aoRolar, { capture: true, passive: true })
    return () => janela.removeEventListener('wheel', aoRolar, true)
  }, [onClose])

  const aoTeclar = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      // Sair do menu pelo Tab o fecha: um menu fixo não tem para onde o foco seguir.
      onClose()
      return
    }
    const itens = [...event.currentTarget.querySelectorAll<HTMLElement>(ITENS)]
    const proximo = proximoItemDoMenu(event.key, itens.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement), itens.length)
    if (proximo === null) return
    event.preventDefault()
    itens[proximo]?.focus()
  }

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={t('blocos.menuBloco.corMoldura')}
      className="felixo-anim-menu-in felixo-flyout fixed z-70 w-48 rounded-lg border border-white/10 bg-(--f-surface-panel) p-2 text-[13px] classico:w-44 classico:text-xs text-(--f-core-white-soft) shadow-2xl"
      // Perto da borda o menu recua até caber, com 8 px de folga; em `translate`, 100% é o próprio menu, cuja altura muda com os itens.
      style={{ left: x, top: y, translate: `min(0px, calc(100vw - ${x + 8}px - 100%)) min(0px, calc(100vh - ${y + 8}px - 100%))` }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={aoTeclar}
    >
      <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] opacity-70">
        <Palette size={12} aria-hidden /> {t('blocos.menuBloco.cor')}
      </p>
      <div className="grid grid-cols-3 gap-1.5">
        {FRAME_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="menuitemradio"
            aria-checked={active === color}
            aria-label={FRAME_COLOR_LABELS[color]}
            title={FRAME_COLOR_LABELS[color]}
            onClick={() => onSelect(color)}
            className="flex h-8 items-center justify-center rounded-md classico:h-7 classico:rounded-sm border border-white/10 hover:border-white/40 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
            style={{ backgroundColor: FRAME_COLOR_SWATCHES[color] }}
          >
            {active === color && <Check size={13} className="text-black/70" aria-hidden />}
          </button>
        ))}
      </div>
      <button
        type="button"
        role="menuitem"
        onClick={() => onSelect(undefined)}
        disabled={!active}
        className="mt-2 w-full rounded-md px-2 py-1.5 classico:rounded-sm classico:py-1 text-left hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden disabled:opacity-40"
      >
        {t('blocos.menuBloco.semCor')}
      </button>
      {onOpenWindow && (
        <button
          type="button"
          role="menuitem"
          onClick={onOpenWindow}
          title={dicaDeDestacar()}
          className="mt-0.5 w-full rounded-md px-2 py-1.5 classico:mt-1 classico:rounded-sm classico:border-t classico:border-white/10 classico:py-1 text-left hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
        >
          {t('blocos.menuBloco.abrirJanela')}
        </button>
      )}
      {onMoveToScreen && (
        <button
          type="button"
          role="menuitem"
          onClick={onMoveToScreen}
          title={t('blocos.menuBloco.atalhoMover', { atalho: formatShortcutKeys('Mod+Alt+M', window.felixo?.platform ?? 'linux') })}
          className="mt-0.5 w-full rounded-md px-2 py-1.5 classico:mt-1 classico:rounded-sm classico:border-t classico:border-white/10 classico:py-1 text-left hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
        >
          {t('blocos.menuBloco.moverTela')}
        </button>
      )}
      {onUngroup && (
        <button
          type="button"
          role="menuitem"
          onClick={onUngroup}
          className="mt-0.5 w-full rounded-md px-2 py-1.5 classico:mt-1 classico:rounded-sm classico:border-t classico:border-white/10 classico:py-1 text-left hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
        >
          {t('blocos.menuBloco.tirarGrupo')}
        </button>
      )}
    </div>
  )
}
