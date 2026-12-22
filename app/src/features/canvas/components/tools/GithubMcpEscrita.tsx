import { useCallback, useEffect, useState } from 'react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'

type Estado = { conectado: boolean; escrita: boolean }

const ROTULO = 'mcp.github.rotulo'

/**
 * Segundo passo do GitHub MCP: o padrão é só leitura; liberar a escrita cria um cadastro à parte,
 * que o agente só recebe se a pessoa o escolher ao abrir o terminal ou no preset. Mesclar e enviar
 * arquivos esperam um "Permitir" no app e apagar não faz parte dele (ver `electron/services/mcp/github-mcp.cjs`).
 */
export function GithubMcpEscrita() {
  const { t } = useI18n()
  const [estado, setEstado] = useState<Estado | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    void window.felixo?.githubMcp?.status().then(
      (resultado) => {
        if (vivo && resultado?.ok) setEstado({ conectado: resultado.conectado === true, escrita: resultado.escrita === true })
      },
      () => {},
    )
    return () => {
      vivo = false
    }
  }, [])

  const mudar = useCallback(async (ligar: boolean) => {
    setOcupado(true)
    setErro(null)
    try {
      const resultado = await window.felixo?.githubMcp?.setWrite(ligar)
      if (resultado?.ok) {
        setEstado({ conectado: resultado.conectado === true, escrita: resultado.escrita === true })
        // A lista de MCPs cadastrados ganha ou perde o "GitHub (também criar issues e PRs)".
        window.dispatchEvent(new Event('felixo:mcp-servers-changed'))
      } else {
        setErro(resultado?.message ?? translate('mcp.github.erro'))
      }
    } catch (falha) {
      setErro(mensagemDeFalha(falha, translate('mcp.github.erro')))
    } finally {
      setOcupado(false)
    }
  }, [])

  if (!estado?.conectado) return null
  return (
    <div className="felixo-settings-item mt-3" role="group" aria-label={t('mcp.github.escrita')}>
      <div className="flex items-center justify-between gap-3 text-xs font-medium text-zinc-100">
        <span>{t(ROTULO)}</span>
        <FelixoToggle checked={estado.escrita} disabled={ocupado} onChange={(ligar) => void mudar(ligar)} label={t(ROTULO)} />
      </div>
      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
        {estado.escrita
          ? t('mcp.github.ligado')
          : t('mcp.github.desligado')}{' '}
        {t('mcp.github.mesclar')}
      </p>
      {erro && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-2 break-words">
          {erro}
        </p>
      )}
    </div>
  )
}
