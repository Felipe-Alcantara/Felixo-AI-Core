import { useCallback, useEffect, useRef, useState } from 'react'
import { mensagemDeFalha } from '../../shared/ipc/ipc-result'
import { translate } from '../../i18n/i18n-store'
import type { McpCliStatus, McpServer, McpServerInput } from '../services/mcp-servers'

/** Avisa as outras instâncias (configurador, presets, configurações) que o cadastro mudou. */
const MCP_CHANGED_EVENT = 'felixo:mcp-servers-changed'
const FALHA_AO_LISTAR = () => translate('mcp.erro.carregar')

/** MCPs do registro central. Sem a ponte (preview web) a lista fica vazia. */
export function useMcpServers() {
  const [servers, setServers] = useState<McpServer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [nasClis, setNasClis] = useState<McpCliStatus>({})
  const mountedRef = useRef(true)

  const load = useCallback(() => {
    void window.felixo?.mcp?.list().then(
      (result) => {
        if (!mountedRef.current) return
        if (!result?.ok) {
          setError(result?.message ?? FALHA_AO_LISTAR())
          return
        }
        setServers(result.servers ?? [])
        setNasClis(result.nasClis ?? {})
      },
      (failure) => {
        if (mountedRef.current) setError(mensagemDeFalha(failure, FALHA_AO_LISTAR()))
      },
    )
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load()
    window.addEventListener(MCP_CHANGED_EVENT, load)
    return () => {
      mountedRef.current = false
      window.removeEventListener(MCP_CHANGED_EVENT, load)
    }
  }, [load])

  const run = useCallback(
    async (action: () => Promise<{ ok: boolean; message?: string }> | undefined, fallback: string) => {
      try {
        const result = await action()
        if (!result?.ok) {
          setError(result?.message ?? fallback)
          return false
        }
        setError(null)
        window.dispatchEvent(new Event(MCP_CHANGED_EVENT))
        return true
      } catch (failure) {
        setError(mensagemDeFalha(failure, fallback))
        return false
      }
    },
    [],
  )

  const save = useCallback(
    (server: McpServerInput, secrets: Record<string, string>) =>
      run(() => window.felixo?.mcp?.save(server, secrets), translate('mcp.erro.salvar')),
    [run],
  )
  const remove = useCallback(
    (id: string) => run(() => window.felixo?.mcp?.remove(id), translate('mcp.erro.remover')),
    [run],
  )

  /** Para quem mudou o cadastro por outro caminho (importação). */
  const refresh = useCallback(() => window.dispatchEvent(new Event(MCP_CHANGED_EVENT)), [])

  return { servers, error, nasClis, save, remove, refresh }
}
