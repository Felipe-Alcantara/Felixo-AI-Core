import { useEffect, useRef, useState } from 'react'
import { DETAILS_SYNC_BASE_INTERVAL_MS, nextDetailsSyncDelayMs } from '../services/notion-sync-backoff'
import type { PanelMemory } from '../services/panel-memory'
import { useKept } from './useKept'
import type { RepoBoardDetails } from '../services/notion-repo-board'
import { translate } from '../../i18n/i18n-store'

type NotionBridge = NonNullable<NonNullable<Window['felixo']>['notion']>

export type DetailsSourceTarget = { dataSourceId: string | null; databaseId: string | null }

export type DetailsSourceState = {
  details: RepoBoardDetails | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  message: string | null
}

/** `at`: quando o Notion respondeu, para não reler o que ainda é recente. */
type KeyedState = DetailsSourceState & { key: string; at: number }

const IDLE: DetailsSourceState = { details: null, status: 'idle', message: null }

/**
 * Database de detalhes do Painel (a que a coluna de ligação das tarefas
 * aponta). Mesmo caminho das tarefas: mostra o snapshot local na hora e
 * revalida com o Notion; se a rede falhar e houver snapshot, fica com ele.
 * Recarrega quando o alvo muda, quando o Painel abre, a cada `refreshKey` e,
 * com o Painel aberto, num intervalo próprio (10 min, com backoff nas falhas).
 * Timer próprio: não passa pela fila do coordinator das tarefas.
 */
export function useNotionDetailsSource({
  api,
  connectionId,
  target,
  enabled,
  refreshKey,
  memory,
}: {
  api: NotionBridge | undefined
  connectionId: string
  target: DetailsSourceTarget | null
  enabled: boolean
  refreshKey: number
  memory: PanelMemory
}): DetailsSourceState {
  // `key` diz de qual alvo veio o estado: ao trocar de alvo, o que veio do
  // anterior some na hora em vez de enfeitar os cartões novos com links velhos.
  const [state, setState] = useKept<KeyedState>(memory, 'details', { ...IDLE, key: '', at: 0 })
  const dataSourceId = target?.dataSourceId || undefined
  const databaseId = target?.databaseId || undefined
  const key = `${connectionId}::${dataSourceId || ''}::${databaseId || ''}`
  const active = Boolean(enabled && api && connectionId && (dataSourceId || databaseId))
  const [autoTick, setAutoTick] = useState(0)
  const failures = useRef(0)
  const firstLoad = useRef(true)
  const settled = state.key === key && (state.status === 'ready' || state.status === 'error')

  // Depois de cada carga concluída, agenda a próxima; fechar o Painel (active=false) cancela.
  useEffect(() => {
    if (!active || !settled) return undefined
    failures.current = state.status === 'error' ? failures.current + 1 : 0
    const timer = window.setTimeout(() => setAutoTick((value) => value + 1), nextDetailsSyncDelayMs(failures.current))
    return () => window.clearTimeout(timer)
  }, [active, settled, state])

  useEffect(() => {
    if (!active || !api) return undefined
    // De volta à vista com os detalhes ainda recentes: o Painel já está completo.
    const kept = firstLoad.current ? (memory.get('details') as KeyedState) : null
    firstLoad.current = false
    if (refreshKey === 0 && kept?.key === key && kept.status === 'ready' && Date.now() - kept.at < DETAILS_SYNC_BASE_INTERVAL_MS) return undefined
    let cancelled = false
    const input = { connectionId, dataSourceId, databaseId }

    const timer = window.setTimeout(() => {
      void (async () => {
        setState((current) => ({ ...(current.key === key ? current : { ...IDLE, at: 0 }), key, status: 'loading', message: null }))
        let cached: RepoBoardDetails | null = null
        try {
          const local = await api.getCachedTasks(input)
          if (cancelled) return
          if (local.ok && local.hasCache && local.tasks) {
            cached = { rows: local.tasks, schema: local.schema || {} }
            setState({ key, details: cached, status: 'loading', message: null, at: 0 })
          }
        } catch {
          // Snapshot local é atalho; sem ele a rede ainda responde.
        }

        try {
          const result = await api.listTasks(input)
          if (cancelled) return
          if (result.ok && result.tasks) {
            setState({ key, details: { rows: result.tasks, schema: result.schema || {} }, status: 'ready', message: null, at: Date.now() })
            return
          }
          setState({ key, details: cached, status: 'error', message: result.message || translate('notion.falhaDetalhes'), at: 0 })
        } catch (error) {
          if (cancelled) return
          setState({ key, details: cached, status: 'error', message: error instanceof Error ? error.message : translate('notion.falhaDetalhes'), at: 0 })
        }
      })()
    }, 0)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [active, api, connectionId, dataSourceId, databaseId, key, refreshKey, autoTick, memory, setState])

  if (!active || state.key !== key) return active ? { ...IDLE, status: 'loading' } : IDLE
  return { details: state.details, status: state.status, message: state.message }
}
