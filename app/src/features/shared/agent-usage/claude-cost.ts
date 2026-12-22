import { translate, getLocale } from '../../i18n/i18n-store'
export type CostOrigin = 'claude' | 'codex'

export const COST_ORIGIN_LABELS: Record<CostOrigin, string> = { claude: 'Claude', codex: 'Codex' }

/** Uma linha do histórico de custo: uma CLI, um dia, um projeto, um modelo. */
export type ClaudeCostRow = {
  origin: CostOrigin
  day: string
  project: string
  model: string
  messages: number
  input: number
  output: number
  cacheRead: number
  cacheWrite5m: number
  cacheWrite1h: number
  /** `null` quando o modelo não tem preço no arquivo de preços. */
  costUsd: number | null
}

export type ClaudeCostHistoryResult =
  | {
      ok: true
      rows: ClaudeCostRow[]
      unpricedModels: string[]
      pricing: { source: string; asOf: string; currency: 'USD' } | null
      filesRead: number
      truncated: boolean
    }
  | { ok: false; message: string }

export type ClaudeCostGroup = {
  key: string
  origin: CostOrigin
  messages: number
  tokens: number
  /** Soma só dos modelos com preço; `null` se nenhum tem. */
  costUsd: number | null
  /** Alguma linha do grupo ficou sem preço: o custo é parcial. */
  partial: boolean
}

export type ClaudeCostDimension = 'day' | 'project' | 'model'

/**
 * Agrupa por dia, projeto ou modelo, sem misturar Claude e Codex; o maior custo (depois o maior
 * volume de tokens) primeiro, e por dia o mais recente.
 */
export function groupClaudeCost(rows: readonly ClaudeCostRow[], by: ClaudeCostDimension): ClaudeCostGroup[] {
  const groups = new Map<string, ClaudeCostGroup>()
  for (const row of rows) {
    const key = row[by]
    const id = `${row.origin} ${key}`
    const group = groups.get(id) ?? { key, origin: row.origin, messages: 0, tokens: 0, costUsd: null, partial: false }
    group.messages += row.messages
    group.tokens += row.input + row.output + row.cacheRead + row.cacheWrite5m + row.cacheWrite1h
    if (row.costUsd === null) group.partial = true
    else group.costUsd = (group.costUsd ?? 0) + row.costUsd
    groups.set(id, group)
  }
  return [...groups.values()].sort(
    (a, b) => (by === 'day' ? b.key.localeCompare(a.key) : 0) || (b.costUsd ?? 0) - (a.costUsd ?? 0) || b.tokens - a.tokens,
  )
}

export function formatCostUsd(value: number | null): string {
  if (value === null) return translate('uso.semPreco')
  return `US$ ${value.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
