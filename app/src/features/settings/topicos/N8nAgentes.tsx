import { useId, useState } from 'react'
import type { N8nActionResult, N8nStatus } from './n8n-types'

const BOTAO = 'felixo-btn rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50'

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
  const [token, setToken] = useState('')
  const mcp = status.mcp
  const rodando = status.estado === 'rodando'

  return (
    <div className="mt-3 rounded-lg border border-white/8 p-2" aria-label="MCP do n8n para os agentes">
      <p className="text-[11px] font-medium text-zinc-200">Agentes do canvas</p>
      <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
        Com o token do MCP do n8n, o Claude Code, o Codex e o Gemini do canvas procuram, executam e (com a permissão abaixo)
        criam workflows. Cada agente ou preset escolhe em “MCPs do agente”: <strong>n8n (ler e executar)</strong> ou{' '}
        <strong>n8n (também criar e editar)</strong>.
      </p>

      {mcp?.configurado ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-zinc-300">
          <span>Token guardado neste computador.</span>
          <button type="button" disabled={travado} onClick={() => void executar('', clearMcpToken)} className={BOTAO}>
            Remover token
          </button>
        </div>
      ) : rodando ? (
        <div className="mt-2">
          <label htmlFor={tokenId} className="felixo-field-label">
            Token do MCP do n8n
          </label>
          <div className="flex gap-2">
            <input
              id={tokenId}
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              className="felixo-control min-w-0 flex-1 text-sm"
            />
            <button
              type="button"
              disabled={travado || !token.trim()}
              onClick={() => void executar('Testando o token…', () => setMcpToken(token.trim())).then(() => setToken(''))}
              className={BOTAO}
            >
              Salvar token
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
            No editor do n8n: Settings → Instance-level MCP → ligue “Enable MCP access” → Connect a client → API key. O n8n mostra o
            token uma vez só; ele fica cifrado neste computador e chega aos agentes sem passar pela configuração das CLIs. Ao salvar,
            o app baixa também as skills oficiais do n8n (n8n-io/skills), que os agentes com o n8n recebem na lista de skills.
          </p>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-zinc-500">Ligue o n8n para salvar o token.</p>
      )}

      {mcp?.configurado && !mcp.edicao && status.modo === 'local' && (
        <p className="mt-2 text-[11px] leading-relaxed text-amber-300/90">
          “Também criar e editar” aparece depois de separar os nós Code (acima): sem isso, o código que um agente escrevesse
          rodaria com acesso às credenciais do n8n.
        </p>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
        Um agente só lê inteiro e executa o workflow marcado “Available in MCP” no editor, e todo agente conectado enxerga os
        workflows marcados. Executar roda de verdade: pode postar, mandar e-mail ou gastar créditos.
      </p>
    </div>
  )
}
