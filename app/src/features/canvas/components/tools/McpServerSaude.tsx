import { useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { publicarSaudeDoMcp, useMcpSaude } from '../../hooks/useMcpSaude'
import { COR_ESTADO, ROTULO_ESTADO } from '../../services/mcp-saude'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import type { McpServer } from '../../services/mcp-servers'

const BOTAO = 'felixo-btn felixo-settings-btn'

/** Estado de um MCP do cadastro, com as ações: testar, reiniciar e ler o log. */
export function McpServerSaude({ server }: { server: McpServer }) {
  const { t } = useI18n()
  const { servidores, contas } = useMcpSaude()
  const [ocupado, setOcupado] = useState(false)
  const [log, setLog] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const saude = servidores.find((item) => item.id === server.id)
  const estado = saude?.estado ?? 'desconhecido'

  async function agir(acao: 'checkHealth' | 'restartServer') {
    setOcupado(true)
    setErro(null)
    try {
      const result = await window.felixo?.mcp?.[acao](server.id)
      if (result?.ok) publicarSaudeDoMcp({ servidores: result.servidores ?? [] })
      else setErro(result?.message ?? translate('mcp.saude.erroFalar'))
    } catch (failure) {
      setErro(mensagemDeFalha(failure, translate('mcp.saude.erroFalar')))
    } finally {
      setOcupado(false)
    }
  }

  async function alternarLog() {
    if (log !== null) return setLog(null)
    const result = await window.felixo?.mcp?.serverLog(server.id).catch(() => null)
    setLog(result?.ok ? result.log || translate('mcp.saude.logVazio') : translate('mcp.saude.erroLog'))
  }

  // O Claude só é consultado sobre MCP de endereço; a falha da conta dele não cabe nos outros.
  const porCli = (['claude', 'codex'] as const).map((providerId) => ({
    providerId,
    lidas: contas.filter(
      (conta) =>
        conta.providerId === providerId &&
        (conta.servidores[server.id] || (conta.erro && (providerId === 'codex' || server.transporte === 'http'))),
    ),
  }))

  return (
    <span className="mt-1 flex flex-wrap items-center gap-1">
      <span className={`${COR_ESTADO[estado]} min-w-0`}>
        {t('mcp.saude.estado')} {ROTULO_ESTADO[estado]}
        {saude?.motivo ? `. ${saude.motivo}` : ''}
      </span>
      <button type="button" disabled={ocupado} onClick={() => void agir('checkHealth')} aria-label={t('mcp.saude.testarNome', { nome: server.nome })} className={BOTAO}>
        {t('mcp.testar')}
      </button>
      {saude?.supervisionado && (
        <>
          <button type="button" disabled={ocupado} onClick={() => void agir('restartServer')} aria-label={t('mcp.saude.reiniciarNome', { nome: server.nome })} className={BOTAO}>
            {t('mcp.saude.reiniciar')}
          </button>
          <button type="button" aria-expanded={log !== null} onClick={() => void alternarLog()} aria-label={t('mcp.saude.logNome', { nome: server.nome })} className={BOTAO}>
            {log === null ? t('mcp.saude.verLog') : t('mcp.saude.esconderLog')}
          </button>
        </>
      )}
      {porCli.map(
        ({ providerId, lidas }) =>
          lidas.length > 0 && (
            <span key={providerId} className="block w-full text-zinc-500">
              {t('mcp.saude.naCli', { cli: providerId === 'claude' ? 'Claude' : 'Codex' })}{' '}
              {lidas.map((conta, indice) => {
                const naConta = conta.servidores[server.id]
                return (
                  <span key={conta.accountId ?? ''} title={conta.erro ?? naConta.motivo}>
                    {indice > 0 ? ' · ' : ''}
                    {conta.conta}:{' '}
                    <span className={COR_ESTADO[naConta?.estado ?? 'desconhecido']}>
                      {naConta ? ROTULO_ESTADO[naConta.estado] : t('mcp.saude.semResposta')}
                    </span>
                  </span>
                )
              })}
            </span>
          ),
      )}
      {log !== null && (
        <pre tabIndex={0} aria-label={t('mcp.saude.fimLog', { nome: server.nome })} className="max-h-40 w-full overflow-auto rounded-sm bg-black/30 p-2 text-[11px] whitespace-pre-wrap text-zinc-400">
          {log}
        </pre>
      )}
      {erro && (
        <span role="alert" className="block w-full text-(--color-error)">
          {erro}
        </span>
      )}
    </span>
  )
}
