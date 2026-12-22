import { useId, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import type { N8nActionResult, N8nStatus } from './n8n-types'

const BOTAO = 'felixo-btn felixo-settings-btn'

type Props = {
  status: N8nStatus
  travado: boolean
  executar: (rotulo: string, acao: () => Promise<N8nActionResult>) => Promise<void>
  setMcpToken: (token: string) => Promise<N8nActionResult>
  clearMcpToken: () => Promise<N8nActionResult>
}

/**
 * MCP do n8n para os agentes do canvas: o token pessoal entra uma vez e o app o entrega aos
 * agentes e presets que marcarem "n8n". O token nunca volta para a tela.
 */
export function N8nAgentesSection({ status, travado, executar, setMcpToken, clearMcpToken }: Props) {
  const tokenId = useId()
  const { t } = useI18n()
  const [token, setToken] = useState('')
  const mcp = status.mcp
  const rodando = status.estado === 'rodando'

  return (
    <div className="felixo-settings-item mt-3" aria-label={t('n8n.mcp.rotulo')}>
      <p className="text-xs font-medium text-zinc-100">{t('n8n.mcp.agentes')}</p>
      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
        {t('n8n.mcp.ajuda')} <strong>{t('n8n.mcp.lerExecutar')}</strong> {t('n8n.mcp.ou')}{' '}
        <strong>{t('n8n.mcp.tambemCriar')}</strong>.
      </p>

      {mcp?.configurado ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
          <span>{t('n8n.mcp.guardado')}</span>
          <button type="button" disabled={travado} onClick={() => void executar('', clearMcpToken)} className={BOTAO}>
            {t('n8n.mcp.remover')}
          </button>
        </div>
      ) : rodando ? (
        <div className="mt-2">
          <label htmlFor={tokenId} className="felixo-field-label">
            {t('n8n.mcp.token')}
          </label>
          <div className="flex gap-2">
            <input
              id={tokenId}
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              className="felixo-control min-w-0 flex-1 text-xs"
            />
            <button
              type="button"
              disabled={travado || !token.trim()}
              onClick={() => void executar(t('n8n.mcp.testando'), () => setMcpToken(token.trim())).then(() => setToken(''))}
              className={BOTAO}
            >
              {t('n8n.mcp.salvar')}
            </button>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-zinc-500">
            {t('n8n.mcp.onde')}
          </p>
        </div>
      ) : (
        <p className="mt-2 text-xs text-zinc-500">{t('n8n.mcp.ligue')}</p>
      )}

      {mcp?.configurado && !mcp.edicao && status.modo === 'local' && (
        <p className="mt-2 text-xs leading-relaxed text-(--color-warning)">
          {t('n8n.mcp.separeAntes')}
        </p>
      )}
      <p className="mt-2 text-xs leading-relaxed text-zinc-500">
        {t('n8n.mcp.disponivel')}
      </p>
    </div>
  )
}
