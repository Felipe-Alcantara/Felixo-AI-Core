import { useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import type { McpHealth } from '../../services/mcp-catalog'

const BOTAO = 'felixo-btn felixo-settings-btn'
const LINK = 'underline decoration-dotted hover:text-zinc-200'
const CONSOLE = 'https://console.cloud.google.com'

const PASSOS = [
  { texto: 'Crie um projeto. Ele é seu: a cota e o controle do canal ficam com você.', link: 'Criar projeto', endereco: `${CONSOLE}/projectcreate` },
  { texto: 'Nele, ligue a “YouTube Data API v3”.', link: 'Abrir a API', endereco: `${CONSOLE}/apis/library/youtube.googleapis.com` },
  { texto: 'Na tela de consentimento, escolha “Externo” e ponha o seu e-mail em “Usuários de teste”.', link: 'Abrir o público', endereco: `${CONSOLE}/auth/audience` },
  { texto: 'Crie um cliente do tipo “App para computador” e baixe o JSON (client_secret).', link: 'Abrir os clientes', endereco: `${CONSOLE}/auth/clients` },
]

/**
 * YouTube MCP já instalado: guia o projeto Google da pessoa, entra pelo navegador e diz qual canal
 * ficou conectado. O arquivo e o login ficam no processo principal (`youtube-mcp.cjs`).
 */
export function YoutubeConexao() {
  const [resultado, setResultado] = useState<McpHealth | null>(null)
  const [ocupado, setOcupado] = useState<'login' | 'teste' | null>(null)

  async function pedir(qual: 'login' | 'teste', outroArquivo = false) {
    const falha = qual === 'login' ? 'Não foi possível entrar com o Google.' : 'Não foi possível conferir o YouTube.'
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
        <summary className="cursor-pointer">Como criar o seu projeto no Google Cloud (uma vez só)</summary>
        <ol className="mt-1 list-decimal space-y-0.5 pl-4">
          {PASSOS.map((passo) => (
            <li key={passo.endereco}>
              {passo.texto}{' '}
              <a href={passo.endereco} target="_blank" rel="noreferrer" className={LINK}>
                {passo.link}
              </a>
            </li>
          ))}
        </ol>
      </details>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('login')} className={BOTAO}>
          Entrar com o Google
        </button>
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('login', true)} className={BOTAO}>
          Usar outro client_secret.json
        </button>
        <button type="button" disabled={ocupado !== null} onClick={() => void pedir('teste')} className={BOTAO}>
          Testar conexão
        </button>
        {ocupado === 'login' && (
          <button type="button" onClick={() => void window.felixo?.youtubeMcp?.cancel()} className={BOTAO}>
            Cancelar login
          </button>
        )}
      </div>
      {ocupado === 'login' && (
        <p className="mt-2 text-xs text-zinc-400" aria-live="polite">
          Termine o login no navegador. O Google avisa que o app é seu e está em teste: pode continuar.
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
