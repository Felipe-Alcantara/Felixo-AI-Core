import { useCallback, useEffect, useRef, useState } from 'react'
import { mensagemDeFalha } from '../../shared/ipc/ipc-result'
import { translate } from '../../i18n/i18n-store'
import type { McpCatalogItem, McpUpdate } from '../services/mcp-catalog'

const FALHA = () => translate('mcp.erro.catalogo')

/** Entradas do catálogo curado com o estado "instalado". Sem a ponte, lista vazia. */
export function useMcpCatalog() {
  const [items, setItems] = useState<McpCatalogItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [updates, setUpdates] = useState<McpUpdate[]>([])
  const mountedRef = useRef(true)

  const refresh = useCallback(() => {
    void window.felixo?.mcpCatalog?.list().then(
      (result) => {
        if (!mountedRef.current) return
        if (!result?.ok) {
          setError(result?.message ?? FALHA())
          return
        }
        setError(null)
        setItems(result.items ?? [])
        // Aviso de versão nova: consulta a rede, e sem ela a vitrine funciona igual.
        void window.felixo?.mcpCatalog?.updates?.().then(
          (found) => {
            if (mountedRef.current && found?.ok) setUpdates(found.updates ?? [])
          },
          () => {},
        )
        // A lista de cadastrados mudou junto (instalar ou desinstalar).
        window.dispatchEvent(new Event('felixo:mcp-servers-changed'))
      },
      (failure) => {
        if (mountedRef.current) setError(mensagemDeFalha(failure, FALHA()))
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

  return { items, updates, error, refresh }
}
