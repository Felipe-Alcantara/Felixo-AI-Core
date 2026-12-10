import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { getFocusableElements, tabTrapTarget } from '../canvas/services/keyboard-focus'
import {
  ALL_TOPIC,
  SETTINGS_TOPIC_LABELS,
  SETTINGS_WHEN_LABELS,
  listSettingsTopics,
  searchSettings,
  type SettingsEntry,
  type SettingsTopicKey,
} from './settings-registry'
import { TOPIC_VIEWS } from './topicos'

// O conteúdo (todas as seções) é pesado: só carrega quando o diálogo abre.
const SettingsPanel = lazy(() => import('./SettingsPanel').then(({ SettingsPanel: component }) => ({ default: component })))

/**
 * Conteúdo do tópico ativo. Tópico já visitado fica montado e só escondido: trocar de
 * tópico não perde um texto em edição (prompt, padrão de qualidade).
 */
function TopicView({ topic }: { topic: SettingsTopicKey }) {
  const [visited, setVisited] = useState<readonly SettingsTopicKey[]>([topic])
  if (!visited.includes(topic)) setVisited([...visited, topic])
  return (
    <>
      {visited.map((id) => {
        const View = id === ALL_TOPIC ? SettingsPanel : (TOPIC_VIEWS[id] ?? SettingsPanel)
        return (
          <div key={id} hidden={id !== topic} data-settings-topic={id}>
            <View />
          </div>
        )
      })}
    </>
  )
}

function resolveTopic(topico: string | undefined, topics: readonly SettingsTopicKey[]): SettingsTopicKey {
  return topics.find((id) => id === topico) ?? ALL_TOPIC
}

type SettingsDialogProps = {
  /** Tópico pedido por `openSettings`; desconhecido cai em "Todas". */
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
  const titleId = useId()
  const topics = useMemo(() => listSettingsTopics(), [])
  const [activeTopic, setActiveTopic] = useState<SettingsTopicKey>(() => resolveTopic(topico, topics))
  const [query, setQuery] = useState('')
  const [pendingSection, setPendingSection] = useState<string | null>(configuracao ?? null)
  const results = useMemo(() => searchSettings(query), [query])
  const searching = query.trim() !== ''

  // Foco inicial no campo de busca; só na abertura.
  useEffect(() => {
    searchRef.current?.focus()
  }, [])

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
        onClose()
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
  }, [onClose])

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
    // A seção vive no tópico dela depois de migrar; antes disso, em "Todas".
    setActiveTopic(TOPIC_VIEWS[entry.topico] ? entry.topico : ALL_TOPIC)
    setPendingSection(entry.id)
  }

  return (
    // `nokey`: Delete/Backspace com o foco no diálogo não chegam ao React Flow,
    // que apagaria o bloco selecionado atrás do modal.
    <div
      className="nokey fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      data-felixo-settings-dialog
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        // A animação cresce o `max-height` até a variável: ela repete a altura do diálogo.
        className="felixo-anim-sequential-panel flex h-[min(86vh,760px)] w-full max-w-[min(960px,calc(100vw-2rem))] [--felixo-panel-max-height:min(86vh,760px)] overflow-hidden rounded-2xlborder border-white/10 bg-(--color-panel) text-zinc-100 shadow-shell focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        <aside className="flex w-52 shrink-0 flex-col gap-3 border-r border-white/8 bg-black/10 p-3">
          <h2 id={titleId} className="px-1 text-sm font-semibold text-zinc-100">
            Configurações
          </h2>
          <label className="relative block">
            <span className="sr-only">Buscar configurações</span>
            <Search size={13} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-zinc-500" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar configurações"
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-sm bg-zinc-800/60 py-1.5 pr-2 pl-7 text-xs text-zinc-200 placeholder:text-zinc-500 outline-hidden focus-visible:ring-2 focus-visible:ring-sky-400"
            />
          </label>
          <nav aria-label="Tópicos de configurações" className="flex flex-col gap-0.5">
            {topics.map((id) => (
              <button
                key={id}
                type="button"
                aria-current={!searching && activeTopic === id ? 'page' : undefined}
                onClick={() => {
                  setQuery('')
                  setActiveTopic(id)
                }}
                className="felixo-btn rounded-sm px-2 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/6 aria-[current=page]:bg-white/10 aria-[current=page]:text-zinc-50"
              >
                {SETTINGS_TOPIC_LABELS[id]}
              </button>
            ))}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-white/8 px-5 py-3">
            <p className="text-xs font-medium text-zinc-300">
              {searching ? `Resultados para "${query.trim()}"` : SETTINGS_TOPIC_LABELS[activeTopic]}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
            >
              <X size={16} aria-hidden="true" />
              <span className="sr-only">Fechar configurações</span>
            </button>
          </header>

          <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {searching && <SearchResults results={results} onPick={goToSection} />}
            {/* Escondido (não desmontado) durante a busca: uma instrução em edição não se perde. */}
            <div hidden={searching}>
              <Suspense
                fallback={
                  <p role="status" className="text-xs text-zinc-500">
                    Carregando configurações…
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
  if (results.length === 0) {
    return (
      <p role="status" className="text-xs text-zinc-500">
        Nenhuma configuração encontrada. Tente outra palavra.
      </p>
    )
  }
  return (
    <>
      <p role="status" className="sr-only">
        {results.length === 1 ? '1 configuração encontrada' : `${results.length} configurações encontradas`}
      </p>
      <ul className="flex flex-col gap-2">
        {results.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => onPick(entry)}
              className="felixo-btn w-full rounded-sm border border-white/8 bg-black/10 px-3 py-2 text-left hover:border-white/25 hover:bg-white/6"
            >
              <span className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-zinc-100">{entry.rotulo}</span>
                <span className="shrink-0 text-[10px] uppercase tracking-wide text-zinc-500">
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
