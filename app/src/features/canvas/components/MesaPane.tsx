/**
 * Os painéis da mesa que não são terminal: um bloco do canvas (o conteúdo chega
 * por `BlocoNaMesa`) ou um painel vazio. E o "+" que os três tipos usam.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Ellipsis, MonitorOff, SquarePlus, Unplug, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useAgentShortcuts } from '../hooks/useAgentShortcuts'
import { formatShortcutKeys } from '../services/canvas-shortcuts'
import { PANE_DRAG_TYPE } from './pane-drag'
import { EncaixarJanela, JanelaAoVivo, JanelaEncaixada } from './JanelaNaMesa'
import { soltar, useEncaixe } from './janelas-encaixadas'
import { useImagemAoVivo } from './useImagemAoVivo'
import { registrarLugarNaMesa } from './bloco-na-mesa'
import { HeaderMenu, HeaderMenuGroup, HeaderMenuItem } from './TerminalHeaderMenu'
import { MAX_DRAWER_PANES } from './terminal-drawer-panes'
import { useI18n } from '../../i18n/useI18n'

/** O que o "+" oferece; `kind` é o tipo do bloco (ausente nos agentes). */
export type AddablePane = { id: string; title: string; kind?: string }

/** Os controles da gaveta, que o único painel leva no próprio cabeçalho. */
export type SoloHeading = {
  id: string
  expand: ReactNode
  size: ReactNode
  /** Itens da gaveta que entram nos grupos Janela e Visualização do menu do painel. */
  windowItems: ReactNode
  viewItems: ReactNode
  close: ReactNode
}

/**
 * Botão de dividir (ou de encher o painel vazio): os blocos do canvas que ainda
 * não estão na mesa. O escolhido divide o painel de onde o menu saiu.
 */
export function AddBesideMenu({
  items,
  onPick,
  onPickEmpty,
  full,
  fill,
}: {
  items: AddablePane[]
  onPick: (id: string) => void
  /** Presente no "+" de dividir: oferece também um painel vazio. */
  onPickEmpty?: () => void
  /** A mesa está no teto: não cabe painel vazio novo. */
  full?: boolean
  /** O "+" de um painel vazio: o escolhido ocupa este painel, sem dividir. */
  fill?: boolean
}) {
  const { t } = useI18n()
  const sorted = [...items].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
  const groups = [
    { label: t('agentes.mesa.grupoAgentes'), items: sorted.filter((item) => !item.kind) },
    { label: t('agentes.mesa.grupoOutros'), items: sorted.filter((item) => item.kind) },
  ].filter((group) => group.items.length > 0)
  return (
    <HeaderMenu
      id={fill ? 'encher' : 'dividir'}
      label={fill ? t('agentes.mesa.porNeste') : t('agentes.mesa.abrirAoLado')}
      menuLabel={fill ? t('agentes.mesa.blocosPor') : t('agentes.mesa.blocosAbrir')}
      title={fill ? t('agentes.mesa.porDica') : t('agentes.mesa.dividirDica')}
      icon={<SquarePlus size={16} />}
    >
      {groups.length === 0 && (
        <p className="px-2 py-1.5 text-xs leading-relaxed text-zinc-400">
          {t('agentes.mesa.todosAqui')}
        </p>
      )}
      {groups.map((group) => (
        <HeaderMenuGroup key={group.label} label={group.label}>
          {group.items.map((item) => (
            <HeaderMenuItem
              key={item.id}
              data-felixo-add-beside-option
              label={item.title}
              title={t(fill ? 'agentes.mesa.porItem' : 'agentes.mesa.abrirItem', { titulo: item.title })}
              onSelect={() => onPick(item.id)}
            />
          ))}
        </HeaderMenuGroup>
      ))}
      {onPickEmpty && (
        <HeaderMenuGroup label={t('agentes.mesa.espaco')}>
          <HeaderMenuItem
            data-felixo-add-empty-option
            label={t('agentes.mesa.painelVazio')}
            title={t('agentes.mesa.reserva')}
            unavailable={full ? t('agentes.mesa.cheia', { total: MAX_DRAWER_PANES }) : undefined}
            onSelect={onPickEmpty}
          />
        </HeaderMenuGroup>
      )}
    </HeaderMenu>
  )
}

type MesaPaneProps = {
  id: string
  title: string
  empty: boolean
  /** Tipo do bloco, em palavras ("Nota"). */
  kind?: string
  /** Página Web: fica na camada do topo, e o aviso do painel aparece quando ela é escondida. */
  webPage?: boolean
  /** A mesa cobre a janela: só assim há "Encaixar janela", e a encaixada fica à vista. */
  telaCheia: boolean
  solo: boolean
  focused: boolean
  collapsed: boolean
  zoomed: boolean
  /** Um cabeçalho está sendo arrastado: o painel recebe o soltar, não o conteúdo. */
  dragging: boolean
  soloHeading: SoloHeading
  onFocus: () => void
  onClosePane: () => void
  onToggleZoom: () => void
  onDragPane: (arrastando: boolean) => void
  /** Atalhos da gaveta vindos de dentro do conteúdo do bloco. */
  onShortcut: (event: KeyboardEvent) => void
  onEscape: () => void
  addablePanes?: AddablePane[]
  full: boolean
  onAddBeside?: (id: string) => void
  onAddEmpty?: () => void
  onFill?: (id: string) => void
}

const EDITAVEL = 'input, textarea, select, [contenteditable=""], [contenteditable=true]'

export function MesaPane({
  id,
  title,
  empty,
  kind,
  webPage,
  telaCheia,
  solo,
  focused,
  collapsed,
  zoomed,
  dragging,
  soloHeading,
  onFocus,
  onClosePane,
  onToggleZoom,
  onDragPane,
  onShortcut,
  onEscape,
  addablePanes,
  full,
  onAddBeside,
  onAddEmpty,
  onFill,
}: MesaPaneProps) {
  const { t } = useI18n()
  const paneRef = useRef<HTMLDivElement>(null)
  const ownTitleId = useId()
  const titleId = solo ? soloHeading.id : ownTitleId
  const { shortcuts } = useAgentShortcuts()
  const zoomKeys = formatShortcutKeys(shortcuts['drawer-zoom'], window.felixo?.platform ?? 'linux')
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)

  // O conteúdo do bloco não é filho deste painel na árvore do React: o foco e o
  // teclado chegam por ouvintes no próprio elemento.
  const actions = useRef({ onFocus, onShortcut, onEscape })
  useEffect(() => {
    actions.current = { onFocus, onShortcut, onEscape }
  })
  useLayoutEffect(() => {
    if (!slot) return undefined
    return registrarLugarNaMesa(id, {
      elemento: slot,
      conectar: (conteudo) => {
        const focar = () => actions.current.onFocus()
        const antes = (event: KeyboardEvent) => actions.current.onShortcut(event)
        // No documento, depois dos manipuladores do bloco (que o React roda na raiz): quem já tratou o Esc o marcou.
        const documento = conteudo.ownerDocument
        const depois = (event: KeyboardEvent) => {
          // Esc num campo é do campo; fora dele, faz o que faz no resto da gaveta.
          if (event.key !== 'Escape' || event.defaultPrevented || !conteudo.contains(event.target as Node) || (event.target as Element).closest?.(EDITAVEL)) return
          event.preventDefault()
          actions.current.onEscape()
        }
        conteudo.addEventListener('focusin', focar)
        conteudo.addEventListener('pointerdown', focar, true)
        conteudo.addEventListener('keydown', antes, true)
        documento.addEventListener('keydown', depois)
        return () => {
          conteudo.removeEventListener('focusin', focar)
          conteudo.removeEventListener('pointerdown', focar, true)
          conteudo.removeEventListener('keydown', antes, true)
          documento.removeEventListener('keydown', depois)
        }
      },
    })
  }, [slot, id])

  // Janela de outro programa encaixada neste painel vazio: ela dá o nome ao cabeçalho.
  const encaixe = useEncaixe(id)
  const janela = empty ? encaixe?.janela : undefined
  // Onde não dá para encaixar: a imagem ao vivo, que para quando este painel sai de vista.
  const aoVivo = useImagemAoVivo(Boolean(empty) && telaCheia && !collapsed)
  const nome = janela?.title ?? aoVivo.imagem?.titulo ?? title

  // O painel em foco leva o teclado, como o terminal: senão as teclas seguiam no terminal anterior.
  useEffect(() => {
    if (!focused || collapsed) return
    const active = document.activeElement
    if (paneRef.current?.contains(active) || active?.closest('[data-felixo-mesa-bloco]')?.getAttribute('data-felixo-mesa-bloco') === id) return
    paneRef.current?.focus()
  }, [focused, collapsed, id])

  const heading = <span className="truncate">{nome}</span>

  return (
    <div
      ref={paneRef}
      role={solo ? undefined : 'group'}
      aria-label={solo ? undefined : janela ? t('agentes.mesa.janelaDe', { nome }) : aoVivo.imagem ? t('agentes.mesa.janelaAoVivo', { nome }) : empty ? title : `${kind ?? t('agentes.mesa.bloco')} ${title}`}
      tabIndex={-1}
      data-felixo-mesa-pane={id}
      data-felixo-pane-focused={focused ? 'true' : 'false'}
      onMouseDownCapture={solo ? undefined : onFocus}
      onFocusCapture={solo ? undefined : onFocus}
      className={`flex min-h-0 min-w-0 flex-1 flex-col outline-hidden ${!solo && focused ? 'ring-1 ring-inset ring-(--f-core-active)' : ''}`}
    >
      <div
        draggable={!collapsed}
        onDragStart={(event) => {
          event.dataTransfer.setData(PANE_DRAG_TYPE, id)
          event.dataTransfer.effectAllowed = 'move'
          onDragPane(true)
        }}
        onDragEnd={() => onDragPane(false)}
        data-felixo-pane-drag={id}
        className={`felixo-terminal-drawer-header flex items-center border-b border-white/10 py-2 text-sm text-zinc-200 ${
          solo && collapsed ? 'flex-col gap-2 px-1' : 'felixo-terminal-pane-header'
        }`}
      >
        {solo && soloHeading.expand}
        {solo && collapsed ? (
          <h2 id={titleId} className="min-h-0 flex-1 select-none truncate text-xs text-zinc-500" style={{ writingMode: 'vertical-rl' }} title={nome}>
            {nome}
          </h2>
        ) : (
          <div className="felixo-header-title">
            <h2 id={titleId} className="truncate font-medium" title={nome}>
              {heading}
            </h2>
            {kind && kind !== title && <span className="min-w-0 truncate text-xs text-zinc-400">{kind}</span>}
            {janela && encaixe?.naoCabe && (
              <span role="status" className="min-w-0 truncate text-xs text-amber-300" title={t('agentes.janela.maiorDica')}>
                {t('agentes.janela.maior')}
              </span>
            )}
          </div>
        )}
        <div className={`felixo-header-actions ${solo && collapsed ? 'flex-col' : ''}`}>
          {/* No painel vazio o "+" fica no meio dele, a menos que uma janela o cubra. */}
          {!collapsed && (!empty || janela || aoVivo.imagem) && onAddBeside && (
            <AddBesideMenu items={addablePanes ?? []} onPick={onAddBeside} onPickEmpty={onAddEmpty} full={full} />
          )}
          {solo && soloHeading.size}
          {!solo && zoomed && (
            <button
              type="button"
              onClick={onToggleZoom}
              className="felixo-btn-icon felixo-header-btn"
              data-destaque="true"
              aria-label={t('agentes.gaveta.voltarZoom')}
              title={t('agentes.gaveta.voltarArranjo', { teclas: zoomKeys })}
            >
              <ZoomOut size={16} />
            </button>
          )}
          {!collapsed && (solo || !zoomed) && (
            <HeaderMenu
              id="painel"
              label={t('agentes.mesa.maisOpcoes')}
              menuLabel={t('agentes.gaveta.opcoesDe', { titulo: title })}
              title={t('agentes.mesa.janelaDica')}
              icon={<Ellipsis size={16} />}
            >
              {solo && <HeaderMenuGroup label={t('agentes.gaveta.janela')}>{soloHeading.windowItems}</HeaderMenuGroup>}
              <HeaderMenuGroup label={t('agentes.gaveta.visualizacao')}>
                {solo ? (
                  soloHeading.viewItems
                ) : (
                  <HeaderMenuItem
                    icon={<ZoomIn size={16} />}
                    label={t('agentes.gaveta.zoom')}
                    title={t('agentes.mesa.zoomDica')}
                    shortcut={zoomKeys}
                    onSelect={onToggleZoom}
                  />
                )}
              </HeaderMenuGroup>
            </HeaderMenu>
          )}
          {janela && !collapsed && (
            <button
              type="button"
              onClick={() => soltar(id)}
              className="felixo-btn-icon felixo-header-btn"
              aria-label={t('agentes.janela.soltar')}
              title={t('agentes.janela.soltarDica')}
            >
              <Unplug size={16} />
            </button>
          )}
          {aoVivo.imagem && (
            <button
              type="button"
              onClick={aoVivo.parar}
              className="felixo-btn-icon felixo-header-btn"
              aria-label={t('agentes.janela.parar')}
              title={t('agentes.janela.pararDica')}
            >
              <MonitorOff size={16} />
            </button>
          )}
          {!solo && (
            <button
              type="button"
              onClick={onClosePane}
              className="felixo-btn-icon felixo-header-btn"
              aria-label={t('agentes.gaveta.fecharPainel')}
              title={empty ? t('agentes.mesa.fecharVazio') : t('agentes.mesa.tirar')}
            >
              <X size={16} />
            </button>
          )}
          {solo && soloHeading.close}
        </div>
      </div>
      {/* 1px de folga: o anel do painel em foco aparece em volta do conteúdo, que é opaco. */}
      <div className={`relative flex min-h-0 flex-1 flex-col p-px ${collapsed ? 'invisible w-0' : ''}`}>
        {janela ? (
          !collapsed && <JanelaEncaixada paneId={id} telaCheia={telaCheia} encaixe={encaixe!} />
        ) : aoVivo.imagem ? (
          <JanelaAoVivo imagem={aoVivo.imagem} />
        ) : empty ? (
          <div data-felixo-empty-pane className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-3 text-center text-xs text-zinc-400">
            <p>{t('agentes.mesa.painelVazio')}</p>
            {onFill && <AddBesideMenu fill items={addablePanes ?? []} onPick={onFill} />}
            {!collapsed && <EncaixarJanela paneId={id} telaCheia={telaCheia} erro={encaixe?.erro} aoVivo={aoVivo} />}
          </div>
        ) : (
          // Recolhida, o lugar some e o bloco espera no canvas.
          !collapsed && (
            <div ref={setSlot} data-felixo-mesa-slot={id} className="flex min-h-0 flex-1 flex-col">
              {webPage && (
                <p className="m-auto p-3 text-center text-xs text-zinc-400">
                  {t('agentes.mesa.paginaEscondida')}
                </p>
              )}
            </div>
          )
        )}
        {dragging && <div aria-hidden className="absolute inset-0 z-10" />}
      </div>
    </div>
  )
}
