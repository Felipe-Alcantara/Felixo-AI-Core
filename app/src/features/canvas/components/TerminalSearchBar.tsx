import { useEffect, useEffectEvent, useState } from 'react'
import { CaseSensitive, ChevronDown, ChevronUp, Regex, WholeWord, X } from 'lucide-react'
import { useSearchInputFocus } from '../../search/SearchControls'
import type {
  TerminalSearch,
  TerminalSearchOptions,
  TerminalSearchRequest,
  TerminalSearchResult,
} from '../terminal/terminal-search'
import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'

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
  { key: 'caseSensitive', name: 'agentes.busca.maiusculas' as const, Icon: CaseSensitive },
  { key: 'wholeWord', name: 'agentes.busca.palavra' as const, Icon: WholeWord },
  { key: 'regex', name: 'agentes.busca.regex' as const, Icon: Regex },
] as const

function summary(result: TerminalSearchResult) {
  if (result.invalid) return translate('agentes.busca.invalida')
  if (result.total === 0) return translate('agentes.busca.nada')
  return translate('agentes.busca.posicao', { atual: result.current, total: `${result.total}${result.capped ? '+' : ''}` })
}

/** Barra de busca sobre o terminal: por cima, para o xterm não mudar de tamanho e a CLI não redesenhar. */
export function TerminalSearchBar({ search, initial, focusRequest, hidden, onClose }: TerminalSearchBarProps) {
  const { t } = useI18n()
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
        aria-label={t('agentes.gaveta.buscar')}
        placeholder={t('agentes.gaveta.buscar')}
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
          aria-label={t(name)}
          aria-pressed={Boolean(options[key])}
          title={t(name)}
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
      <button type="button" aria-label={t('agentes.busca.anterior')} title={t('agentes.busca.anteriorDica')} onClick={() => run(query, options, -1)} className="felixo-btn-icon rounded-sm p-1 hover:bg-white/10">
        <ChevronUp size={14} aria-hidden />
      </button>
      <button type="button" aria-label={t('agentes.busca.proxima')} title={t('agentes.busca.proximaDica')} onClick={() => run(query, options, 1)} className="felixo-btn-icon rounded-sm p-1 hover:bg-white/10">
        <ChevronDown size={14} aria-hidden />
      </button>
      <button type="button" aria-label={t('agentes.busca.fechar')} title={t('agentes.busca.fecharDica')} onClick={onClose} className="felixo-btn-icon rounded-sm p-1 hover:bg-white/10">
        <X size={14} aria-hidden />
      </button>
    </div>
  )
}
