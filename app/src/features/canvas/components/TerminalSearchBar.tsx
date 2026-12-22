import { useEffect, useEffectEvent, useState } from 'react'
import { CaseSensitive, ChevronDown, ChevronUp, Regex, WholeWord, X } from 'lucide-react'
import { useSearchInputFocus } from '../../search/SearchControls'
import type {
  TerminalSearch,
  TerminalSearchOptions,
  TerminalSearchRequest,
  TerminalSearchResult,
} from '../terminal/terminal-search'

type TerminalSearchBarProps = {
  search: TerminalSearch
  /** Termo e ocorrência pedidos pela Busca do canvas. */
  initial?: TerminalSearchRequest
  /** Muda a cada novo pedido do atalho: volta ao campo e seleciona o termo. */
  focusRequest: number
  /** Leitura, histórico ou gaveta recolhida na frente: some sem perder o termo. */
  hidden: boolean
  onClose: () => void
}

const TOGGLES = [
  { key: 'caseSensitive', name: 'Diferenciar maiúsculas', Icon: CaseSensitive },
  { key: 'wholeWord', name: 'Palavra inteira', Icon: WholeWord },
  { key: 'regex', name: 'Expressão regular', Icon: Regex },
] as const

function summary(result: TerminalSearchResult) {
  if (result.invalid) return 'Expressão inválida'
  if (result.total === 0) return 'Nada encontrado'
  return `${result.current} de ${result.total}${result.capped ? '+' : ''}`
}

/** Barra de busca sobre o terminal: por cima, para o xterm não mudar de tamanho e a CLI não redesenhar. */
export function TerminalSearchBar({ search, initial, focusRequest, hidden, onClose }: TerminalSearchBarProps) {
  const [query, setQuery] = useState(initial?.query ?? '')
  const [options, setOptions] = useState<TerminalSearchOptions>({})
  const [result, setResult] = useState<TerminalSearchResult>()
  const inputRef = useSearchInputFocus(focusRequest)

  useEffect(() => () => search.close(), [search])

  const run = (nextQuery: string, nextOptions: TerminalSearchOptions, step: -1 | 0 | 1) =>
    setResult(search.run(nextQuery, nextOptions, step))

  const runRequest = useEffectEvent((request: TerminalSearchRequest) => {
    setQuery(request.query)
    setResult(search.run(request.query, options, 0, request.near))
  })
  useEffect(() => {
    if (!initial) return
    // Dois quadros: o painel que acabou de abrir ainda anexa o xterm e o encaixa.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => runRequest(initial))
    })
    return () => cancelAnimationFrame(frame)
  }, [initial])

  return (
    <div
      role="search"
      data-felixo-terminal-search
      hidden={hidden}
      className="absolute right-4 top-2 z-10 flex max-w-[calc(100%-2rem)] flex-wrap items-center justify-end gap-1 rounded-sm border border-white/15 bg-(--f-core-black-surface) p-1 text-xs text-zinc-300 shadow-lg"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        // O Esc é da barra: a gaveta não pode fechar junto.
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <input
        ref={inputRef}
        value={query}
        aria-label="Buscar no terminal"
        placeholder="Buscar no terminal"
        onChange={(event) => {
          setQuery(event.target.value)
          run(event.target.value, options, 0)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          run(query, options, event.shiftKey ? -1 : 1)
        }}
        className="w-40 min-w-0 flex-1 rounded-sm border border-white/10 bg-black/30 px-2 py-1 text-zinc-100 outline-hidden placeholder:text-zinc-500 focus:border-(--f-core-active)"
      />
      <span role="status" className="min-w-16 px-1 text-center tabular-nums text-zinc-400">
        {query && result ? summary(result) : ''}
      </span>
      {TOGGLES.map(({ key, name, Icon }) => (
        <button
          key={key}
          type="button"
          aria-label={name}
          aria-pressed={Boolean(options[key])}
          title={name}
          onClick={() => {
            const next = { ...options, [key]: !options[key] }
            setOptions(next)
            run(query, next, 0)
          }}
          className={`felixo-btn-icon rounded-sm p-1 ${options[key] ? 'bg-white/15 text-zinc-100' : 'text-zinc-400 hover:bg-white/10'}`}
        >
          <Icon size={14} aria-hidden />
        </button>
      ))}
      <button type="button" aria-label="Ocorrência anterior" title="Ocorrência anterior (Shift+Enter)" onClick={() => run(query, options, -1)} className="felixo-btn-icon rounded-sm p-1 hover:bg-white/10">
        <ChevronUp size={14} aria-hidden />
      </button>
      <button type="button" aria-label="Próxima ocorrência" title="Próxima ocorrência (Enter)" onClick={() => run(query, options, 1)} className="felixo-btn-icon rounded-sm p-1 hover:bg-white/10">
        <ChevronDown size={14} aria-hidden />
      </button>
      <button type="button" aria-label="Fechar busca" title="Fechar busca (Esc)" onClick={onClose} className="felixo-btn-icon rounded-sm p-1 hover:bg-white/10">
        <X size={14} aria-hidden />
      </button>
    </div>
  )
}
