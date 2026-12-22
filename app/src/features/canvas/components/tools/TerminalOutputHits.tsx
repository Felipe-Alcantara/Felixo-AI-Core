import { useEffect, useState } from 'react'
import type { Node } from '@xyflow/react'
import { highlight } from '../../../search/SearchControls'
import { countTerminalOrder } from '../../services/node-data-cache'
import { repositoryLabel } from '../../services/repository-grouping'
import {
  compileTerminalSearch,
  requestTerminalSearch,
  terminalSearchSnippet,
  type TerminalSearchMatch,
} from '../../terminal/terminal-search'
import { useTerminalSessions } from '../../terminal/terminal-session-context'
import type { CanvasNodeData } from '../../types'
import { useI18n } from '../../../i18n/useI18n'

const MIN_QUERY_LENGTH = 3
const DEBOUNCE_MS = 250
/** Trechos por agente, os mais recentes; o resto se percorre na barra do terminal. */
const HITS_PER_TERMINAL = 3

type TerminalHits = { nodeId: string; total: number; capped: boolean; matches: TerminalSearchMatch[] }

type TerminalOutputHitsProps = {
  query: string
  nodes: Node<CanvasNodeData>[]
  onOpenTerminal: (nodeId: string) => void
}

/** "Na saída dos terminais": o termo procurado no que o xterm de cada agente guarda. Nada vai para disco nem log. */
export function TerminalOutputHits({ query, nodes, onOpenTerminal }: TerminalOutputHitsProps) {
  const { t } = useI18n()
  const store = useTerminalSessions()
  const order = countTerminalOrder(nodes)
  // Só o termo e a lista de terminais refazem a busca: mover um bloco não.
  const key = JSON.stringify([query, [...order.keys()]])
  const [found, setFound] = useState<{ key: string; terminals: TerminalHits[] }>()
  const active = query.length >= MIN_QUERY_LENGTH && order.size > 0

  useEffect(() => {
    if (!active) return
    const [term, ids] = JSON.parse(key) as [string, string[]]
    const pattern = compileTerminalSearch(term)
    let cancelled = false
    const run = async () => {
      const terminals: TerminalHits[] = []
      for (const nodeId of ids) {
        // Um terminal por tarefa do navegador: com muitos agentes a tela não trava.
        await new Promise((resolve) => setTimeout(resolve))
        if (cancelled || !pattern) return
        const result = store.getSearch(nodeId)?.find(pattern)
        if (!result?.matches.length) continue
        const matches = result.matches.slice(-HITS_PER_TERMINAL).reverse()
        terminals.push({ nodeId, total: result.matches.length, capped: result.capped, matches })
      }
      setFound({ key, terminals })
    }
    const timer = setTimeout(() => void run(), DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [active, key, store])

  if (!active) return null
  const terminals = found?.key === key ? found.terminals : undefined

  return (
    <section aria-label={t('saida.titulo')} className="mt-3 border-t border-white/10 pt-2">
      <h3 className="mb-1 text-xs font-medium text-zinc-400">{t('saida.titulo')}</h3>
      {!terminals && <p role="status" className="text-sm text-zinc-500">{t('saida.procurando')}</p>}
      {terminals?.length === 0 && <p className="text-sm text-zinc-500">{t('saida.nada')}</p>}
      {terminals?.map(({ nodeId, total, capped, matches }) => {
        const data = nodes.find((node) => node.id === nodeId)?.data
        const agent = [`#${order.get(nodeId)}`, data?.label || data?.command || t('saida.terminal'), repositoryLabel(data?.cwd)]
          .filter(Boolean)
          .join(' · ')
        return (
          <div key={nodeId} className="mb-2">
            <p className="flex items-baseline gap-2 px-2 text-sm text-zinc-100">
              <span className="min-w-0 truncate">{agent}</span>
              <span className="shrink-0 text-xs text-zinc-500">
                {total}
                {capped ? '+' : ''} {total === 1 ? t('saida.ocorrencia') : t('saida.ocorrencias')}
              </span>
            </p>
            <ul>
              {matches.map((match) => {
                const snippet = terminalSearchSnippet(match)
                return (
                  <li key={`${match.row}:${match.col}`}>
                    <button
                      type="button"
                      aria-label={t('saida.abrir', { agent, snippet })}
                      onClick={() => {
                        requestTerminalSearch(nodeId, { query, near: { row: match.row, col: match.col } })
                        onOpenTerminal(nodeId)
                      }}
                      className="felixo-btn block w-full truncate rounded-sm px-2 py-1 text-left font-mono text-xs text-zinc-400 hover:bg-white/5"
                    >
                      {highlight(snippet, query)}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
