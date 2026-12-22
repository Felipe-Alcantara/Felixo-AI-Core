// "Telas", na barra de cima do canvas: abre o MESMO canvas em outro monitor, uma
// janela por tela, cada uma com a própria vista. A principal segue sendo a tela 1.
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Monitor } from 'lucide-react'
import { useSuperficiesDestacadas } from '../../shared/janelas/superficie-contexto'
import { destacarSuperficie, devolverSuperficie } from '../../shared/janelas/superficies'
import {
  nextScreenNumber,
  planScreenTargets,
  readScreenDisplayId,
  rememberedScreenFor,
  requestPlacement,
  saveScreenDisplay,
  screenNumberOf,
  screenSurfaceId,
  type ScreenDisplay,
  type ScreenTarget,
} from '../services/canvas-screens'
import { restoreFocusIfLost } from '../services/restore-focus'

type Lista = { targets: ScreenTarget[]; placement: boolean; motivo: string }

const ACTION = 'felixo-btn inline-flex shrink-0 items-center rounded-sm px-2 py-1 text-xs text-zinc-200 ring-1 ring-white/15 hover:bg-white/6'

export function CanvasScreensButton() {
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  // A barra de cima recorta o que desce dela (overflow hidden): o painel vai para o body, ancorado no botão.
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  const [lista, setLista] = useState<Lista | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const abertas = useSuperficiesDestacadas().flatMap((item) => {
    const number = screenNumberOf(item.id)
    return number === null ? [] : [number]
  })

  // Cada abertura relê os monitores: o que foi ligado ou desligado enquanto o painel estava fechado conta.
  useEffect(() => {
    if (!open) return undefined
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect) setAnchor({ top: rect.bottom + 8, right: Math.max(8, window.innerWidth - rect.right) })
    let ativo = true
    void window.felixo?.auxWindows?.listScreens().then((resposta) => {
      if (!ativo) return
      const abertasNoMonitor = abertas.map((number) => ({ number, displayId: readScreenDisplayId(number) }))
      setLista({
        targets: planScreenTargets(resposta.displays, resposta.principalDisplayId, abertasNoMonitor),
        placement: resposta.placement,
        motivo: resposta.motivo,
      })
    })
    return () => {
      ativo = false
    }
    // `abertas` muda o que a lista mostra, mas não deve reler os monitores a cada clique.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const inside = (target: EventTarget | null) =>
      Boolean(target && (containerRef.current?.contains(target as Node) || panelRef.current?.contains(target as Node)))
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !inside(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      window.requestAnimationFrame(() => triggerRef.current?.focus())
    }
    const onOutsideClick = (event: MouseEvent) => {
      if (inside(event.target)) return
      setOpen(false)
      restoreFocusIfLost(triggerRef)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onOutsideClick)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onOutsideClick)
    }
  }, [open])

  const abrirEm = (display: ScreenDisplay) => {
    // O monitor que voltou recebe a tela que já era dele, com a vista que ela tinha.
    const number = rememberedScreenFor(display.id, abertas) ?? nextScreenNumber(abertas)
    if (number === null) {
      setAviso('Limite de telas atingido: feche uma para abrir outra.')
      return
    }
    setAviso(null)
    saveScreenDisplay(number, display.id)
    requestPlacement(number, display.id)
    destacarSuperficie(screenSurfaceId(number))
  }

  return (
    <div ref={containerRef} className="relative flex items-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((atual) => !atual)}
        aria-expanded={open}
        aria-controls={panelId}
        title="Abrir o canvas em outro monitor"
        className="felixo-btn-icon flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs text-(--f-core-white-soft) hover:bg-white/10"
        data-canvas-screens-trigger
      >
        <Monitor size={14} aria-hidden />
        Telas{abertas.length > 0 ? ` · ${abertas.length + 1}` : ''}
      </button>

      {open && anchor && createPortal(
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Canvas em várias telas"
          style={{ top: anchor.top, right: anchor.right }}
          className="felixo-anim-sequential-panel fixed z-50 flex max-h-[70vh] w-[26rem] max-w-[90vw] flex-col gap-2 felixo-flyout rounded-lg bg-zinc-800 p-3 classico:p-2 shadow-xl ring-1 ring-white/10"
        >
          <p className="px-1 text-xs text-zinc-400">
            Cada tela mostra o mesmo canvas e navega por conta própria. Para levar um bloco para outra tela, use o clique direito nele ou Ctrl+Alt+M.
          </p>
          {!lista ? (
            <p className="px-1 text-xs text-zinc-400">Lendo os monitores…</p>
          ) : lista.targets.length === 0 ? (
            <p className="px-1 text-xs text-zinc-400">Não consegui listar os monitores.</p>
          ) : (
            <ul className="flex flex-col gap-1" aria-label="Monitores">
              {lista.targets.map((target) => (
                <li key={target.display.id} className="flex items-center justify-between gap-2 rounded-sm px-1 py-1 text-xs text-zinc-200">
                  <span className="min-w-0">
                    {target.label}
                    {target.main && <span className="ml-1 text-zinc-400">(janela principal)</span>}
                    {target.openScreen !== null && <span className="ml-1 text-zinc-400">(tela {target.openScreen})</span>}
                  </span>
                  {target.openScreen !== null ? (
                    <button type="button" className={ACTION} onClick={() => devolverSuperficie(screenSurfaceId(target.openScreen ?? 0))}>
                      Fechar tela
                    </button>
                  ) : (
                    <button type="button" className={ACTION} onClick={() => abrirEm(target.display)}>
                      Abrir aqui
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {lista && !lista.placement && <p className="px-1 text-xs text-amber-300/90">{lista.motivo}</p>}
          {aviso && (
            <p role="status" className="px-1 text-xs text-amber-300/90">
              {aviso}
            </p>
          )}
          <p className="px-1 text-xs text-zinc-500">Modo contínuo (o canvas atravessando a borda entre os monitores): ainda não disponível.</p>
        </div>,
        document.body,
      )}
    </div>
  )
}
