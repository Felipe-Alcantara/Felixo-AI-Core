import { useMemo } from 'react'
import { TerminalOutputHits } from './TerminalOutputHits'
import type { Node } from '@xyflow/react'
import { FileText, Network, Notebook, Search, Square, Terminal } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import type { CanvasNodeData } from '../../types'
import { useSearchInputFocus, useSearchQuery } from '../../../search/SearchControls'
import { usePanelOpenRequest } from '../../hooks/panel-open-request-context'
import { useI18n } from '../../../i18n/useI18n'

type SearchPanelProps = {
  nodes: Node<CanvasNodeData>[]
  /** Centers/zooms the canvas on a node and selects it. */
  onFocusNode: (nodeId: string) => void
  /** Abre o agente na gaveta (resultado da saída de um terminal). */
  onOpenTerminal: (nodeId: string) => void
  onClose: () => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
}

type SearchHit = {
  id: string
  type: string
  title: string
  /** A short snippet of the matched text, for context. */
  snippet: string
}

const TYPE_ICON: Record<string, typeof FileText> = {
  file: FileText,
  note: Notebook,
  terminal: Terminal,
  group: Square,
  diagram: Network,
}

/** All searchable text for a node, lowercased once for matching. */
function searchableText(node: Node<CanvasNodeData>): string {
  const data = node.data ?? {}
  return [data.label, data.fileName, data.text, data.command]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
    .toLowerCase()
}

/** A human title for a node when it has no explicit label. */
function nodeTitle(node: Node<CanvasNodeData>): string {
  const data = node.data ?? {}
  return (
    data.label ||
    data.fileName ||
    data.command ||
    (data.text ? data.text.slice(0, 40) : '') ||
    `${node.type ?? 'bloco'} ${node.id.slice(0, 6)}`
  )
}

/**
 * Visual search for the canvas — the counterpart to the chat's session search.
 * Instead of messages, it finds BLOCKS by their title, file name, note text or
 * terminal command; picking a result centers and selects that block.
 */
export function SearchPanel({
  nodes,
  onFocusNode,
  onOpenTerminal,
  onClose,
  toolsMenuOpen,
}: SearchPanelProps) {
  const { t } = useI18n()
  const [query, setQuery] = useSearchQuery()
  const inputRef = useSearchInputFocus(usePanelOpenRequest())

  const hits = useMemo<SearchHit[]>(() => {
    const term = query.trim().toLowerCase()
    if (!term) {
      return []
    }
    return nodes.flatMap((node) => {
      const haystack = searchableText(node)
      const at = haystack.indexOf(term)
      if (at === -1) {
        return []
      }
      const start = Math.max(0, at - 16)
      const snippet = `${start > 0 ? '…' : ''}${haystack.slice(start, at + term.length + 24)}`
      return [
        {
          id: node.id,
          type: node.type ?? 'bloco',
          title: nodeTitle(node),
          snippet,
        },
      ]
    })
  }, [nodes, query])

  return (
    <CanvasPanel
      title={t('busca.titulo')}
      panelId="search"
      icon={<Search size={15} />}
      onClose={onClose}
      toolsMenuOpen={toolsMenuOpen}
    >
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t('busca.dica')}
        className="mb-3 w-full rounded-sm border border-white/10 bg-black/30 px-2 py-1.5 text-sm text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:border-white/10"
      />

      {query.trim() && hits.length === 0 && (
        <p className="text-sm text-zinc-500">{t('busca.nenhum')}</p>
      )}

      <ul className="flex flex-col gap-1">
        {hits.map((hit) => {
          const Icon = TYPE_ICON[hit.type] ?? Square
          return (
            <li key={hit.id}>
              <button
                type="button"
                onClick={() => onFocusNode(hit.id)}
                className="felixo-btn flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-white/5"
              >
                <Icon size={14} className="mt-0.5 shrink-0 text-zinc-400" />
                <span className="min-w-0">
                  <span className="block truncate text-sm text-zinc-100">{hit.title}</span>
                  <span className="block truncate text-xs text-zinc-500">{hit.snippet}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>

      <TerminalOutputHits query={query.trim()} nodes={nodes} onOpenTerminal={onOpenTerminal} />
    </CanvasPanel>
  )
}
