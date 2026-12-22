import { useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'

const BOTAO = 'felixo-btn felixo-settings-btn'

/**
 * Blender MCP já instalado: põe o add-on no Blender do computador e diz se ele responde
 * (`electron/services/mcp/blender-mcp.cjs`). Serve às duas variantes.
 */
export function BlenderConexao({ id }: { id: string }) {
  const [resultado, setResultado] = useState<{ ok: boolean; message: string } | null>(null)
  const [ocupado, setOcupado] = useState<'addon' | 'teste' | null>(null)

  async function pedir(qual: 'addon' | 'teste') {
    const falha = qual === 'addon' ? 'Não foi possível instalar o add-on no Blender.' : 'Não foi possível conferir o Blender.'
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
        Feche o Blender, instale o add-on e abra o Blender de novo: ele liga o add-on sozinho.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('addon')} className={BOTAO}>
          Instalar o add-on no Blender
        </button>
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('teste')} className={BOTAO}>
          Testar conexão
        </button>
      </div>
      {ocupado === 'addon' && (
        <p className="mt-2 text-xs text-zinc-400" aria-live="polite">
          Instalando no Blender…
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
