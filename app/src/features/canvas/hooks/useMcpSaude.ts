import { useSyncExternalStore } from 'react'
import type { McpContaCodex, McpSaude } from '../services/mcp-saude'

// Um só estado para a tela toda: dezenas de blocos leem sem cada um perguntar ao processo principal.
let atual: { servidores: McpSaude[]; contas: McpContaCodex[] } = { servidores: [], contas: [] }
const ouvintes = new Set<() => void>()
let parar: (() => void) | null = null

export function publicarSaudeDoMcp(parte: Partial<typeof atual>) {
  atual = { ...atual, ...parte }
  for (const ouvinte of ouvintes) ouvinte()
}

function assinar(ouvinte: () => void) {
  ouvintes.add(ouvinte)
  if (!parar) {
    parar = window.felixo?.mcp?.onHealthChanged?.((servidores) => publicarSaudeDoMcp({ servidores })) ?? null
    void window.felixo?.mcp?.health?.().then(
      (result) => {
        if (result?.ok) publicarSaudeDoMcp({ servidores: result.servidores ?? [] })
      },
      () => {},
    )
  }
  return () => {
    ouvintes.delete(ouvinte)
    if (ouvintes.size > 0) return
    parar?.()
    parar = null
  }
}

/** Estado dos MCPs do cadastro e, depois de uma consulta, o de cada conta do Codex. */
export function useMcpSaude() {
  return useSyncExternalStore(assinar, () => atual)
}
