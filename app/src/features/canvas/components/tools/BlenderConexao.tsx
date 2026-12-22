import { useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

const BOTAO = 'felixo-btn felixo-settings-btn'

/**
 * Blender MCP já instalado: põe o add-on no Blender do computador e diz se ele responde
 * (`electron/services/mcp/blender-mcp.cjs`). Serve às duas variantes.
 */
export function BlenderConexao({ id }: { id: string }) {
  const { t } = useI18n()
  const [resultado, setResultado] = useState<{ ok: boolean; message: string } | null>(null)
  const [ocupado, setOcupado] = useState<'addon' | 'teste' | null>(null)

  async function pedir(qual: 'addon' | 'teste') {
    const falha = qual === 'addon' ? translate('blender.falhaInstalar') : translate('blender.falhaConferir')
    setOcupado(qual)
    setResultado(null)
    try {
      if (qual === 'addon') {
        const resposta = await window.felixo?.blenderMcp?.installAddon(id)
        setResultado({ ok: resposta?.ok === true, message: resposta?.aviso ?? resposta?.message ?? falha })
      } else {
        const resposta = await window.felixo?.blenderMcp?.check(id)
        setResultado(resposta?.health ?? { ok: false, message: resposta?.message ?? falha })
      }
    } catch (erro) {
      setResultado({ ok: false, message: mensagemDeFalha(erro, falha) })
    } finally {
      setOcupado(null)
    }
  }

  return (
    <div className="mt-2">
      <p className="mb-1.5 text-xs text-zinc-400">
        {t('blender.ajuda')}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('addon')} className={BOTAO}>
          {t('blender.instalar')}
        </button>
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('teste')} className={BOTAO}>
          {t('blender.testar')}
        </button>
      </div>
      {ocupado === 'addon' && (
        <p className="mt-2 text-xs text-zinc-400" aria-live="polite">
          {t('blender.instalando')}
        </p>
      )}
      {resultado && (
        <p role="status" data-tone={resultado.ok ? 'ok' : 'warn'} className="felixo-settings-notice mt-2 break-words">
          {resultado.message}
        </p>
      )}
    </div>
  )
}
