import { useCallback, useEffect, useState } from 'react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'

type Estado = { conectado: boolean; escrita: boolean }

const ROTULO = 'Também permitir que os agentes criem e comentem issues e pull requests'

/**
 * Segundo passo do GitHub MCP: o padrão é só leitura; liberar a escrita cria um cadastro à parte,
 * que o agente só recebe se a pessoa o escolher ao abrir o terminal ou no preset. Mesclar e enviar
 * arquivos esperam um "Permitir" no app e apagar não faz parte dele (ver `electron/services/mcp/github-mcp.cjs`).
 */
export function GithubMcpEscrita() {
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
        setErro(resultado?.message ?? 'Não foi possível mudar a escrita do GitHub.')
      }
    } catch (falha) {
      setErro(mensagemDeFalha(falha, 'Não foi possível mudar a escrita do GitHub.'))
    } finally {
      setOcupado(false)
    }
  }, [])

  if (!estado?.conectado) return null
  return (
    <div className="felixo-settings-item mt-3" role="group" aria-label="Escrita no GitHub">
      <div className="flex items-center justify-between gap-3 text-xs font-medium text-zinc-100">
        <span>{ROTULO}</span>
        <FelixoToggle checked={estado.escrita} disabled={ocupado} onChange={(ligar) => void mudar(ligar)} label={ROTULO} />
      </div>
      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
        {estado.escrita
          ? 'Escolha “GitHub (também criar issues e PRs)” ao abrir o agente ou no preset. O “GitHub” comum continua só leitura.'
          : 'Desligado: os agentes só leem repositórios, issues e pull requests.'}{' '}
        Mesclar pull requests e enviar arquivos só acontecem depois do seu “Permitir” no app. Apagar não é entregue ao
        agente, em nenhum dos dois.
      </p>
      {erro && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-2 break-words">
          {erro}
        </p>
      )}
    </div>
  )
}
