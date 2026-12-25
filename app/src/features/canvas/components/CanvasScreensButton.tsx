// "Telas", na barra de cima do canvas: abre o MESMO canvas em outro monitor, uma
// janela por tela, cada uma com a própria vista. A principal segue sendo a tela 1.
import { useI18n } from '../../i18n/useI18n'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Monitor } from 'lucide-react'
import { FelixoToggle } from '../../shared/components/FelixoToggle'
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
import { isContinuousEnabled, setContinuousEnabled, subscribeContinuous } from '../services/canvas-continuous'
import { restoreFocusIfLost } from '../services/restore-focus'
import { ExitPresence } from '../../shared/components/ExitPresence'

type Lista = { targets: ScreenTarget[]; placement: boolean; motivo: string }

const ACTION = 'felixo-btn inline-flex shrink-0 items-center rounded-sm px-2 py-1 text-xs text-zinc-200 ring-1 ring-white/15 hover:bg-white/6'

export function CanvasScreensButton() {
  const { t } = useI18n()
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  // A barra de cima recorta o que desce dela (overflow hidden): o painel vai para o body, ancorado no botão.
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  const [lista, setLista] = useState<Lista | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const continuo = useSyncExternalStore(subscribeContinuous, isContinuousEnabled)
  // O modo contínuo precisa saber onde cada monitor está, o mesmo que escolher o monitor (falta no Wayland).
  const semPosicao = lista !== null && !lista.placement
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
      setAviso(t('blocos.telas.limite'))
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
        title={t('blocos.telas.abrirOutro')}
        className="felixo-btn-icon flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs text-(--f-core-white-soft) hover:bg-white/10"
        data-canvas-screens-trigger
        data-felixo-tour-anchor="topo-telas"
      >
        <Monitor size={14} aria-hidden />
        {t('blocos.telas.telas')}{abertas.length > 0 ? ` · ${abertas.length + 1}` : ''}
      </button>

      {anchor && createPortal(
        <ExitPresence>
          {open && (
            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              data-felixo-tour-avoid
              aria-label={t('blocos.telas.variasTelas')}
              style={{ top: anchor.top, right: anchor.right }}
              className="felixo-anim-sequential-panel fixed z-50 flex max-h-[70vh] w-[26rem] max-w-[90vw] flex-col gap-2 felixo-flyout rounded-lg bg-zinc-800 p-3 classico:p-2 shadow-xl ring-1 ring-white/10"
            >
              <p className="px-1 text-xs text-zinc-400">
                {continuo && !semPosicao ? t('blocos.telas.formamUm') : t('blocos.telas.cadaTela')}{' '}
                {t('blocos.telas.paraLevar')}
              </p>
              {!lista ? (
                <p className="px-1 text-xs text-zinc-400">{t('blocos.telas.lendo')}</p>
              ) : lista.targets.length === 0 ? (
                <p className="px-1 text-xs text-zinc-400">{t('blocos.telas.semMonitores')}</p>
              ) : (
                <ul className="flex flex-col gap-1" aria-label={t('blocos.telas.monitores')}>
                  {lista.targets.map((target) => (
                    <li key={target.display.id} className="flex items-center justify-between gap-2 rounded-sm px-1 py-1 text-xs text-zinc-200">
                      <span className="min-w-0">
                        {target.label}
                        {target.main && <span className="ml-1 text-zinc-400">{t('blocos.telas.principal')}</span>}
                        {target.openScreen !== null && <span className="ml-1 text-zinc-400">{t('blocos.telas.telaN', { n: target.openScreen })}</span>}
                      </span>
                      {target.openScreen !== null ? (
                        <button type="button" className={ACTION} onClick={() => devolverSuperficie(screenSurfaceId(target.openScreen ?? 0))}>
                          {t('blocos.telas.fechar')}
                        </button>
                      ) : (
                        <button type="button" className={ACTION} onClick={() => abrirEm(target.display)}>
                          {t('blocos.telas.abrirAqui')}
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
              <div className="flex items-start justify-between gap-2 px-1 text-xs text-zinc-200">
                <span>
                  {t('blocos.telas.modoContinuo')}
                  <span className="block text-zinc-400">
                    {semPosicao ? t('blocos.telas.continuoWayland') : t('blocos.telas.continuoAjuda')}
                  </span>
                </span>
                <FelixoToggle checked={continuo && !semPosicao} disabled={semPosicao} onChange={setContinuousEnabled} label={t('blocos.telas.modoContinuo')} />
              </div>
            </div>
          )}
        </ExitPresence>,
        document.body,
      )}
    </div>
  )
}
