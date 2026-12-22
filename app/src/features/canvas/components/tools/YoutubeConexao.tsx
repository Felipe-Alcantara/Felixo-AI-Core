import { useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import type { McpHealth } from '../../services/mcp-catalog'
import type { MessageKey } from '../../../i18n/messages.pt-BR'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

const BOTAO = 'felixo-btn felixo-settings-btn'
const LINK = 'underline decoration-dotted hover:text-zinc-200'
const CONSOLE = 'https://console.cloud.google.com'

const PASSOS: ReadonlyArray<{ texto: MessageKey; link: MessageKey; endereco: string }> = [
  { texto: 'youtube.criePasso', link: 'youtube.criarProjeto', endereco: `${CONSOLE}/projectcreate` },
  { texto: 'youtube.ligueApi', link: 'youtube.abrirApi', endereco: `${CONSOLE}/apis/library/youtube.googleapis.com` },
  { texto: 'youtube.consentimento', link: 'youtube.abrirPublico', endereco: `${CONSOLE}/auth/audience` },
  { texto: 'youtube.cliente', link: 'youtube.abrirClientes', endereco: `${CONSOLE}/auth/clients` },
]

/**
 * YouTube MCP já instalado: guia o projeto Google da pessoa, entra pelo navegador e diz qual canal
 * ficou conectado. O arquivo e o login ficam no processo principal (`youtube-mcp.cjs`).
 */
export function YoutubeConexao() {
  const { t } = useI18n()
  const [resultado, setResultado] = useState<McpHealth | null>(null)
  const [ocupado, setOcupado] = useState<'login' | 'teste' | null>(null)

  async function pedir(qual: 'login' | 'teste', outroArquivo = false) {
    const falha = qual === 'login' ? translate('youtube.falhaEntrar') : translate('youtube.falhaConferir')
    setOcupado(qual)
    setResultado(null)
    try {
      const api = window.felixo?.youtubeMcp
      const resposta = await (qual === 'login' ? api?.login(outroArquivo) : api?.check())
      setResultado(resposta?.health ?? { ok: false, message: resposta?.message ?? falha })
    } catch (erro) {
      setResultado({ ok: false, message: mensagemDeFalha(erro, falha) })
    } finally {
      setOcupado(null)
    }
  }

  return (
    <div className="mt-2">
      <details className="text-xs text-zinc-400">
        <summary className="cursor-pointer">{t('youtube.como')}</summary>
        <ol className="mt-1 list-decimal space-y-0.5 pl-4">
          {PASSOS.map((passo) => (
            <li key={passo.endereco}>
              {t(passo.texto)}{' '}
              <a href={passo.endereco} target="_blank" rel="noreferrer" className={LINK}>
                {t(passo.link)}
              </a>
            </li>
          ))}
        </ol>
      </details>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('login')} className={BOTAO}>
          {t('youtube.entrar')}
        </button>
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('login', true)} className={BOTAO}>
          {t('youtube.outroArquivo')}
        </button>
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('teste')} className={BOTAO}>
          {t('youtube.testar')}
        </button>
        {ocupado === 'login' && (
          <button type="button" onClick={() => void window.felixo?.youtubeMcp?.cancel()} className={BOTAO}>
            {t('youtube.cancelarLogin')}
          </button>
        )}
      </div>
      {ocupado === 'login' && (
        <p className="mt-2 text-xs text-zinc-400" aria-live="polite">
          {t('youtube.termine')}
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
