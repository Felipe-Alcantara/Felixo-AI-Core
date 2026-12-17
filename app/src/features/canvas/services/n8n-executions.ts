import type { N8nExecution } from '../../settings/topicos/n8n-types'

const FALHAS = new Set(['error', 'crashed'])
const momento = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0)

/** Falhas que começaram depois do que a pessoa já viu. Sem marca ainda, nada é novidade. */
export function falhasNovas(execucoes: readonly N8nExecution[], vistasAte: string | undefined): N8nExecution[] {
  if (!vistasAte) return []
  const corte = momento(vistasAte)
  return execucoes.filter((e) => FALHAS.has(e.status) && momento(e.startedAt) > corte)
}

/** O início mais recente entre as falhas: marcar como vista não esconde o que falhar depois. */
export function dataDaFalha(falhas: readonly N8nExecution[]): string {
  return new Date(Math.max(...falhas.map((e) => momento(e.startedAt)))).toISOString()
}
