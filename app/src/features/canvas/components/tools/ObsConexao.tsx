import { useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import type { McpHealth } from '../../services/mcp-catalog'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'

const BOTAO = 'felixo-btn felixo-settings-btn'
const falhaObs = () => translate('obs.falhaConferir')

/**
 * OBS MCP já instalado: diz se o OBS responde agora (e, se não, por quê) e busca de novo a senha
 * quando ela muda no OBS. A senha fica no processo principal (`electron/services/mcp/obs-mcp.cjs`).
 */
export function ObsConexao() {
  const { t } = useI18n()
  const [resultado, setResultado] = useState<McpHealth | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function conferir(lerSenha: boolean) {
    setOcupado(true)
    setResultado(null)
    try {
      const resposta = await window.felixo?.obsMcp?.check(lerSenha)
      setResultado(resposta?.health ?? { ok: false, message: resposta?.message ?? falhaObs() })
    } catch (falha) {
      setResultado({ ok: false, message: mensagemDeFalha(falha, falhaObs()) })
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ocupado} onClick={() => void conferir(false)} className={BOTAO}>
          {t('obs.testar')}
        </button>
        <button type="button" disabled={ocupado} onClick={() => void conferir(true)} className={BOTAO}>
          {t('obs.lerSenha')}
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
