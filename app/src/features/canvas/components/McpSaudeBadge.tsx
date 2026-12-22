import { useI18n } from '../../i18n/useI18n'
import { providerIdentity } from '../../shared/brand/provider-identity'
import { openSettings } from '../../settings/settings-events'
import { useMcpSaude } from '../hooks/useMcpSaude'
import { resumoDoAgente } from '../services/mcp-saude'

type Props = { command?: string; mcpIds?: string[]; accountId?: string | null }

/** "MCP 3/4" no bloco do agente; o clique abre o cadastro, onde estão o motivo e as ações. */
export function McpSaudeBadge({ command, mcpIds, accountId }: Props) {
  const { t } = useI18n()
  const { servidores, contas } = useMcpSaude()
  const resumo = resumoDoAgente({ servidores, contas, providerId: providerIdentity(command).id, mcpIds, accountId })
  if (!resumo) return null
  return (
    <button
      type="button"
      className="felixo-btn nodrag felixo-node-account"
      data-terminal-mcp={resumo.nivel}
      onClick={() => openSettings('integracoes')}
      title={resumo.detalhe}
      aria-label={t('blocos.mcp.saude', { prontos: resumo.prontos, total: resumo.total, detalhe: resumo.detalhe })}
    >
      {resumo.nivel === 'ok' ? '' : '! '}MCP {resumo.prontos}/{resumo.total}
    </button>
  )
}
