import { useCallback, useEffect, useRef, useState } from 'react'
import { mensagemDeFalha } from '../../shared/ipc/ipc-result'
import type { McpCatalogItem } from '../services/mcp-catalog'

const FALHA = 'Não foi possível carregar o catálogo de MCPs.'

/** Entradas do catálogo curado com o estado "instalado". Sem a ponte, lista vazia. */
export function useMcpCatalog() {
  const [items, setItems] = useState<McpCatalogItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)

  const refresh = useCallback(() => {
    void window.felixo?.mcpCatalog?.list().then(
      (result) => {
        if (!mountedRef.current) return
        if (!result?.ok) {
          setError(result?.message ?? FALHA)
          return
        }
        setError(null)
        setItems(result.items ?? [])
        // A lista de cadastrados mudou junto (instalar ou desinstalar).
        window.dispatchEvent(new Event('felixo:mcp-servers-changed'))
      },
      (failure) => {
        if (mountedRef.current) setError(mensagemDeFalha(failure, FALHA))
      },
    )
  }, [])

  useEffect(() => {
    mountedRef.current = true
    refresh()
    return () => {
      mountedRef.current = false
    }
  }, [refresh])

  return { items, error, refresh }
}
