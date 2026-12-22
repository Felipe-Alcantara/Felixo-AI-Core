import { useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import type { McpHealth } from '../../services/mcp-catalog'

const BOTAO = 'felixo-btn felixo-settings-btn'
const FALHA = 'Não foi possível conferir o OBS.'

/**
 * OBS MCP já instalado: diz se o OBS responde agora (e, se não, por quê) e busca de novo a senha
 * quando ela muda no OBS. A senha fica no processo principal (`electron/services/mcp/obs-mcp.cjs`).
 */
export function ObsConexao() {
  const [resultado, setResultado] = useState<McpHealth | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function conferir(lerSenha: boolean) {
    setOcupado(true)
    setResultado(null)
    try {
      const resposta = await window.felixo?.obsMcp?.check(lerSenha)
      setResultado(resposta?.health ?? { ok: false, message: resposta?.message ?? FALHA })
    } catch (falha) {
      setResultado({ ok: false, message: mensagemDeFalha(falha, FALHA) })
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ocupado} onClick={() => void conferir(false)} className={BOTAO}>
          Testar conexão
        </button>
        <button type="button" disabled={ocupado} onClick={() => void conferir(true)} className={BOTAO}>
          Ler a senha do OBS de novo
        </button>
      </div>
      {resultado && (
        <p role="status" data-tone={resultado.ok ? 'ok' : 'warn'} className="felixo-settings-notice mt-2 break-words">
          {resultado.message}
        </p>
      )}
    </div>
  )
}
