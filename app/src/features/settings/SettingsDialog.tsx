import { Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Bell,
  Bot,
  Gauge,
  Globe,
  GitBranch,
  Keyboard,
  Mic,
  Network,
  Palette,
  Plug,
  Search,
  Settings2,
  ShieldCheck,
  SquareTerminal,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useExitAnimation } from '../canvas/hooks/useExitAnimation'
import { useI18n } from '../i18n/useI18n'
import { PANEL_EXIT_MS } from '../canvas/services/animation-timing'
import { getFocusableElements, tabTrapTarget } from '../canvas/services/keyboard-focus'
import {
  SETTINGS_TOPIC_DESCRIPTIONS,
  SETTINGS_TOPIC_LABELS,
  SETTINGS_WHEN_LABELS,
  listSettingsTopics,
  searchSettings,
  type SettingsEntry,
  type SettingsTopicId,
} from './settings-registry'
import { TOPIC_VIEWS } from './topicos'

const TOPIC_ICONS: Record<SettingsTopicId, LucideIcon> = {
  geral: Settings2,
  aparencia: Palette,
  desempenho: Gauge,
  notificacoes: Bell,
  atalhos: Keyboard,
  voz: Mic,
  agentes: Bot,
  orquestrador: Network,
  'terminal-claude': SquareTerminal,
  'contas-e-limites': Users,
  integracoes: Plug,
  github: GitBranch,
  navegador: Globe,
  privacidade: ShieldCheck,
}

/**
 * Conteúdo do tópico ativo. Tópico já visitado fica montado e só escondido: trocar de
 * tópico não perde um texto em edição (prompt, padrão de qualidade).
 */
function TopicView({ topic }: { topic: SettingsTopicId }) {
  const [visited, setVisited] = useState<readonly SettingsTopicId[]>([topic])
  if (!visited.includes(topic)) setVisited([...visited, topic])
  return (
    <>
      {visited.map((id) => {
        const View = TOPIC_VIEWS[id]
        return (
          // A animação recomeça a cada volta: sair de `hidden` é sair de `display: none`.
          <div key={id} hidden={id !== topic} data-settings-topic={id} className="felixo-anim-settings-in">
            {View && <View />}
          </div>
        )
      })}
    </>
  )
}

function resolveTopic(topico: string | undefined, topics: readonly SettingsTopicId[]): SettingsTopicId {
  return topics.find((id) => id === topico) ?? topics[0]
}

type SettingsDialogProps = {
  /** Tópico pedido por `openSettings`; sem pedido ou desconhecido, o primeiro da lateral. */
  topico?: string
  /** Seção a levar à vista ao abrir. */
  configuracao?: string
  onClose: () => void
}

/**
 * Configurações em diálogo modal por cima do app inteiro (canvas e chat): lateral
 * de tópicos, busca e conteúdo. É um modal do renderer principal, não uma janela:
 * abrir, usar e fechar não recarrega nem desmonta o canvas. Esc fecha (menus e
 * capturas de atalho que usam o Esc ficam com ele primeiro), o foco fica preso
 * no diálogo e quem chama devolve o foco a quem abriu. Clicar fora não fecha:
 * há textos longos com edição pendente.
 */
export function SettingsDialog({ topico, configuracao, onClose }: SettingsDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const titleId = useId()
  const topics = useMemo(() => listSettingsTopics(), [])
  const [activeTopic, setActiveTopic] = useState<SettingsTopicId>(() => resolveTopic(topico, topics))
  const [query, setQuery] = useState('')
  const [pendingSection, setPendingSection] = useState<string | null>(configuracao ?? null)
  const { t, locale } = useI18n()
  // O idioma entra na conta: a busca compara com os textos do idioma ligado.
  const results = useMemo(() => (locale ? searchSettings(query) : []), [query, locale])
  const searching = query.trim() !== ''
  // Esc e o X esperam a animação de saída. `closeSettings()` continua imediato: quem o chama já está abrindo outra tela.
  const { closing, close } = useExitAnimation(PANEL_EXIT_MS, onClose)

  // Foco inicial no campo de busca; só na abertura.
  useEffect(() => {
    searchRef.current?.focus()
  }, [])

  // Na faixa da janela estreita, o tópico ativo pode estar fora da vista (busca ou `openSettings`).
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [activeTopic])

  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return undefined
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Menu aberto ou captura de atalho já tratou o Esc: só fecha o que sobrou.
        if (event.defaultPrevented) return
        if (event.target instanceof Element && event.target.closest('[role="alertdialog"], [role="menu"], [role="listbox"]')) return
        event.preventDefault()
        event.stopPropagation()
        close()
        return
      }
      if (event.key !== 'Tab') return
      const elements = getFocusableElements(panel)
      if (elements.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }
      const active = document.activeElement
      const target = tabTrapTarget(
        elements,
        active instanceof HTMLElement ? active : null,
        event.shiftKey,
        active instanceof Node && panel.contains(active),
      )
      if (target) {
        event.preventDefault()
        target.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [close])

  // Leva à seção pedida (por `openSettings` ou pela busca) assim que o conteúdo
  // lazy existir; tenta por alguns quadros e desiste sem erro se ela não vier.
  useEffect(() => {
    if (!pendingSection || searching) return undefined
    let frame = 0
    let attempts = 0
    const reveal = () => {
      const section = Array.from(contentRef.current?.querySelectorAll<HTMLElement>('[data-settings-id]') ?? []).find(
        (element) => element.dataset.settingsId === pendingSection,
      )
      // Seção em "opções avançadas" recolhidas ou numa aba escondida: abre pelo botão que a controla e tenta de novo no próximo quadro.
      const collapsed = section?.closest<HTMLElement>('[data-settings-advanced][hidden], [role="tabpanel"][hidden]')
      if (collapsed) {
        contentRef.current?.querySelector<HTMLButtonElement>(`[aria-controls="${collapsed.id}"]`)?.click()
      } else if (section) {
        section.scrollIntoView({ block: 'start' })
        section.focus({ preventScroll: true })
        setPendingSection(null)
        return
      }
      attempts += 1
      if (attempts > 60) {
        setPendingSection(null)
        return
      }
      frame = window.requestAnimationFrame(reveal)
    }
    frame = window.requestAnimationFrame(reveal)
    return () => window.cancelAnimationFrame(frame)
  }, [pendingSection, searching])

  const goToSection = (entry: SettingsEntry) => {
    setQuery('')
    setActiveTopic(entry.topico)
    setPendingSection(entry.id)
  }

  return (
    // `nokey`: Delete/Backspace com o foco no diálogo não chegam ao React Flow,
    // que apagaria o bloco selecionado atrás do modal.
    <div
      className={`nokey fixed inset-0 z-60 flex items-center justify-center bg-black/55 p-4 max-md:p-2 ${closing ? 'felixo-anim-backdrop-out' : 'felixo-anim-backdrop-in'}`}
      data-felixo-settings-dialog
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`flex h-[min(86vh,760px)] w-full max-w-[min(960px,calc(100vw-2rem))] max-md:h-full max-md:max-w-full max-md:flex-col overflow-hidden rounded-2xl border border-white/15 bg-(--color-panel) text-zinc-100 shadow-shell focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400 ${closing ? 'felixo-anim-dialog-out' : 'felixo-anim-dialog-in'}`}
      >
        <aside className="flex w-56 shrink-0 flex-col gap-3 border-r border-white/10 bg-white/3 p-3 max-md:w-full max-md:gap-2 max-md:border-r-0 max-md:border-b">
          <h2 id={titleId} className="flex items-center gap-2 px-1 pt-1 text-sm font-semibold text-zinc-50 max-md:sr-only">
            <Settings2 size={16} aria-hidden="true" className="text-zinc-400" />
            {t('config.titulo')}
          </h2>
          <label className="relative block">
            <span className="sr-only">{t('config.buscar')}</span>
            <Search size={13} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-zinc-500" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('config.buscar')}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-white/10 bg-white/5 py-2 pr-2 pl-7 text-xs text-zinc-200 placeholder:text-zinc-500 outline-hidden hover:border-white/20 focus-visible:border-white/30"
            />
          </label>
          {/* Janela estreita: a lateral vira uma faixa de tópicos no topo, que rola de lado. */}
          <nav
            ref={navRef}
            aria-label={t('config.topicos')}
            className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1 py-0.5 max-md:flex-row max-md:gap-1 max-md:overflow-x-auto max-md:overflow-y-hidden max-md:[scrollbar-width:none]"
          >
            {topics.map((id) => {
              const Icon = TOPIC_ICONS[id]
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={!searching && activeTopic === id ? 'page' : undefined}
                  onClick={() => {
                    setQuery('')
                    setActiveTopic(id)
                    // Tópico novo começa do alto, e não na altura em que o anterior estava rolado.
                    if (contentRef.current) contentRef.current.scrollTop = 0
                  }}
                  className="felixo-btn relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-zinc-400 max-md:shrink-0 max-md:whitespace-nowrap before:absolute before:top-2 before:bottom-2 before:left-0 before:w-0.5 before:rounded-full before:bg-transparent max-md:before:hidden hover:bg-white/6 hover:text-zinc-100 aria-[current=page]:bg-white/10 aria-[current=page]:font-medium aria-[current=page]:text-zinc-50 aria-[current=page]:before:bg-white"
                >
                  <Icon size={15} aria-hidden="true" className="shrink-0" />
                  {SETTINGS_TOPIC_LABELS[id]}
                </button>
              )
            })}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-white/10 px-6 py-4 max-md:px-4 max-md:py-3">
            <div className="min-w-0">
              <p className="text-base font-semibold text-zinc-50">
                {searching ? t('config.resultados', { busca: query.trim() }) : SETTINGS_TOPIC_LABELS[activeTopic]}
              </p>
              {!searching && <p className="mt-0.5 text-xs text-zinc-400">{SETTINGS_TOPIC_DESCRIPTIONS[activeTopic]}</p>}
            </div>
            <button
              type="button"
              onClick={close}
              className="felixo-btn-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 text-zinc-400 hover:border-white/25 hover:bg-white/8 hover:text-zinc-100"
            >
              <X size={16} aria-hidden="true" />
              <span className="sr-only">{t('config.fechar')}</span>
            </button>
          </header>

          <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-5 max-md:px-3 max-md:py-3">
            {searching && <SearchResults results={results} onPick={goToSection} />}
            {/* Escondido (não desmontado) durante a busca: uma instrução em edição não se perde. */}
            <div hidden={searching}>
              <Suspense
                fallback={
                  <p role="status" className="text-xs text-zinc-500">
                    {t('config.carregando')}
                  </p>
                }
              >
                <TopicView topic={activeTopic} />
              </Suspense>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function SearchResults({ results, onPick }: { results: SettingsEntry[]; onPick: (entry: SettingsEntry) => void }) {
  const { t } = useI18n()
  if (results.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <span className="felixo-settings-icon" aria-hidden="true">
          <Search size={16} />
        </span>
        <p role="status" className="text-xs text-zinc-400">
          {t('config.semResultado')}
        </p>
      </div>
    )
  }
  return (
    <>
      <p role="status" className="sr-only">
        {results.length === 1 ? t('config.encontradas.um') : t('config.encontradas.varios', { total: results.length })}
      </p>
      <ul className="flex flex-col gap-2">
        {results.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => onPick(entry)}
              className="felixo-btn felixo-settings-item w-full text-left hover:bg-white/7"
            >
              <span className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-zinc-100">{entry.rotulo}</span>
                <span className="felixo-settings-pill">
                  {SETTINGS_TOPIC_LABELS[entry.topico]}
                </span>
              </span>
              <span className="mt-0.5 block text-xs text-zinc-400">{entry.descricao}</span>
              <span className="mt-1 block text-[11px] text-zinc-500">{SETTINGS_WHEN_LABELS[entry.quandoVale]}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
