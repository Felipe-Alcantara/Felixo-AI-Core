import { translate } from '../../i18n/i18n-store'
/**
 * Saúde dos MCPs como a tela a mostra. Quem sonda, decide o estado e reinicia é o
 * processo principal (`electron/services/mcp/saude.cjs`); aqui só se lê.
 */

export type McpEstado = 'iniciando' | 'pronto' | 'falhou' | 'precisa-login' | 'desconhecido'

export type McpSaude = {
  id: string
  nome: string
  emTodoAgente: boolean
  /** O app sobe o processo e o reinicia quando o endereço para de responder. */
  supervisionado: boolean
  estado: McpEstado
  motivo: string
  em?: number
}

/** O que a CLI diz de cada MCP numa conta (`claude mcp get`; no Codex, `mcpServerStatus/list`). */
export type McpConta = {
  providerId: 'claude' | 'codex'
  accountId: string | null
  conta: string
  servidores: Record<string, { estado: McpEstado; motivo: string }>
  erro?: string
}

export const ROTULO_ESTADO: Record<McpEstado, string> = {
  get iniciando() { return translate('mcp.estado.abrindo') },
  get pronto() { return translate('mcp.estado.pronto') },
  get falhou() { return translate('mcp.estado.falhou') },
  get 'precisa-login'() { return translate('mcp.estado.precisaLogin') },
  get desconhecido() { return translate('mcp.estado.naoTestado') },
}

export const COR_ESTADO: Record<McpEstado, string> = {
  iniciando: 'text-zinc-400',
  pronto: 'text-emerald-300',
  falhou: 'text-(--color-error)',
  'precisa-login': 'text-(--color-warning)',
  desconhecido: 'text-zinc-500',
}

export type McpResumoDoAgente = { prontos: number; total: number; nivel: 'ok' | 'atencao' | 'falha'; detalhe: string }

/**
 * O selo do bloco: dos MCPs do cadastro que este agente recebe, quantos estão
 * prontos. `null` quando não há o que dizer (terminal comum, nenhum MCP, ou
 * nenhum testado ainda).
 */
export function resumoDoAgente({
  servidores,
  contas = [],
  providerId,
  mcpIds = [],
  accountId = null,
}: {
  servidores: McpSaude[]
  contas?: McpConta[]
  providerId: string
  mcpIds?: string[]
  accountId?: string | null
}): McpResumoDoAgente | null {
  if (!['claude', 'codex', 'gemini'].includes(providerId)) return null
  const conta = contas.find((item) => item.providerId === providerId && item.accountId === accountId)
  const entregues = servidores
    .filter((server) => server.emTodoAgente || mcpIds.includes(server.id))
    .map((server) => {
      const naConta = conta?.servidores[server.id]
      // Servidor fora do ar agora vale mais que a consulta da conta; no resto, a conta sabe do login.
      return server.estado !== 'falhou' && naConta && naConta.estado !== 'desconhecido' ? { ...server, ...naConta } : server
    })
  if (entregues.every((server) => server.estado === 'desconhecido')) return null
  return {
    prontos: entregues.filter((server) => server.estado === 'pronto').length,
    total: entregues.length,
    nivel: entregues.some((server) => server.estado === 'falhou')
      ? 'falha'
      : entregues.some((server) => server.estado === 'precisa-login')
        ? 'atencao'
        : 'ok',
    detalhe: entregues
      .map((server) => `${server.nome}: ${ROTULO_ESTADO[server.estado]}${server.motivo ? `. ${server.motivo}` : ''}`)
      .join('\n'),
  }
}
