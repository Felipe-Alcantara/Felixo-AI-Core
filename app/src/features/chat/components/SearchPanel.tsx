import { useEffect, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { ChatSession } from '../types'
import { highlight, useSearchInputFocus, useSearchQuery } from '../../search/SearchControls'
import { CHAT_SEARCH_LIMIT, searchChatSessionsInBackend } from '../services/chat-history-storage'
import { DeleteSessionButton } from './DeleteSessionButton'

type SearchPanelProps = {
  sessions: ChatSession[]
  isOpen: boolean
  onClose: () => void
  onSelectSession: (session: ChatSession) => void
  /**
   * A busca é onde aparecem as conversas além das cinco de "Recentes"; ao
   * digitar, também as que não foram carregadas e as arquivadas.
   */
  onDeleteSession: (session: ChatSession) => void
}

export function SearchPanel({
  sessions,
  isOpen,
  onClose,
  onSelectSession,
  onDeleteSession,
}: SearchPanelProps) {
  const [query, setQuery] = useSearchQuery()
  const inputRef = useSearchInputFocus()

  useEffect(() => {
    if (!isOpen) return undefined

    // O timer não era cancelado: fechar e reabrir a busca em menos de 50ms — ou
    // desmontar nesse intervalo — deixava um foco pendente disparando sobre um
    // input que podia não estar mais montado.
    const timer = window.setTimeout(() => inputRef.current?.focus(), 50)
    return () => window.clearTimeout(timer)
    // `inputRef` é identidade estável (`useRef`), então declará-la não muda
    // quando o efeito roda — a regra só não consegue provar isso através do
    // custom hook. Declarar é mais honesto que silenciar com disable.
  }, [isOpen, inputRef])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setQuery('')
        onClose()
      }
    }
    if (isOpen) document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [isOpen, onClose, setQuery])

  function closePanel() {
    setQuery('')
    onClose()
  }

  const term = query.trim()
  // A resposta do banco para o termo; `sessions: null` = sem backend ou falhou.
  const [search, setSearch] = useState<{
    term: string
    sessions: ChatSession[] | null
    failed: boolean
  } | null>(null)

  // `sessions` entra para refazer a busca depois de excluir ou salvar.
  useEffect(() => {
    if (!isOpen || !term) return undefined

    let cancelled = false
    const timer = window.setTimeout(() => {
      searchChatSessionsInBackend(term).then(
        (found) => {
          if (!cancelled) setSearch({ term, sessions: found, failed: false })
        },
        () => {
          if (!cancelled) setSearch({ term, sessions: null, failed: true })
        },
      )
    }, 200)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isOpen, term, sessions])

  const answer = search?.term === term ? search : null
  // Enquanto o banco não responde (ou sem ele), filtra as já carregadas.
  const filtered =
    answer?.sessions ??
    (term
      ? sessions.filter((s) => {
          const q = term.toLowerCase()
          if (s.title.toLowerCase().includes(q)) return true
          return s.messages.some((m) => m.content.toLowerCase().includes(q))
        })
      : sessions)

  let status = ''
  if (!term) status = 'Digite para buscar também nas conversas antigas e arquivadas.'
  else if (!answer) status = 'Buscando em todas as conversas…'
  else if (answer.failed) status = 'A busca completa falhou; só as conversas carregadas aparecem.'
  else if (answer.sessions?.length === CHAT_SEARCH_LIMIT) {
    status = `Só ${CHAT_SEARCH_LIMIT} resultados aparecem. Refine a busca.`
  }

  return (
    // Fechado, o painel continua montado (para o fade) e só fica transparente:
    // `inert` o tira do Tab, senão o foco passava por cada conversa — e pela
    // lixeira dela — sem nada visível. Mesmo recurso da sidebar do canvas.
    <div
      className={[
        'absolute inset-0 z-20 flex flex-col bg-(--f-chat-search)',
        'transition-opacity duration-200',
        isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
      ].join(' ')}
      aria-hidden={!isOpen}
      inert={!isOpen}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-white/8 px-3">
        <Search size={13} className="shrink-0 text-zinc-500" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Pesquisar chats..."
          className="min-w-0 flex-1 bg-transparent text-[13px] text-zinc-200 placeholder-zinc-600 outline-hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="felixo-btn-icon shrink-0 rounded-sm p-0.5 text-zinc-500 hover:text-zinc-300"
          >
            <X size={12} />
          </button>
        )}
        <button
          type="button"
          onClick={closePanel}
          className="felixo-btn shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-300"
        >
          Esc
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-2">
        <p role="status" className="px-4 pb-2 text-[11px] text-zinc-500 empty:pb-0">
          {status}
        </p>
        {filtered.length === 0 ? (
          (!term || answer) && (
            <p className="px-4 pt-6 text-center text-[12px] text-zinc-600">
              {term ? 'Nenhum chat encontrado.' : 'Nenhum chat ainda.'}
            </p>
          )
        ) : (
          filtered.map((session) => {
            const snippet = session.messages.find((m) => {
              const q = term.toLowerCase()
              return q && m.content.toLowerCase().includes(q)
            })?.content ?? session.messages[session.messages.length - 1]?.content ?? ''

            const trimmedSnippet = snippet.length > 80 ? snippet.slice(0, 80) + '…' : snippet

            return (
              <div key={session.id} className="felixo-session-row pr-2 hover:bg-white/5">
                <button
                  type="button"
                  onClick={() => {
                    onSelectSession(session)
                    closePanel()
                  }}
                  className="felixo-btn flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-2.5 text-left"
                >
                  <span className="text-[12px] font-medium text-zinc-300">
                    {highlight(session.title, term)}
                    {session.archived && (
                      <span className="ml-1.5 rounded-sm border border-white/10 px-1 text-[10px] font-normal text-zinc-500">
                        Arquivada
                      </span>
                    )}
                  </span>
                  {trimmedSnippet && (
                    <span className="text-[11px] text-zinc-600 leading-relaxed">
                      {highlight(trimmedSnippet, term)}
                    </span>
                  )}
                </button>
                {!session.archived && (
                  <DeleteSessionButton session={session} onDelete={onDeleteSession} />
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
