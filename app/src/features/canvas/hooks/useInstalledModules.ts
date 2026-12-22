import { useCallback, useState } from 'react'
import type { AgentModule } from '../services/agent-module'

const KEY = 'felixo.agent-modules'

/** `arquivo`: o texto original do módulo assinado, o único que a assinatura confere. */
export type InstalledModule = AgentModule & { arquivo?: string }

function read(): InstalledModule[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list)
      ? list.filter((item): item is InstalledModule => typeof item?.id === 'string' && Array.isArray(item?.presets))
      : []
  } catch {
    return []
  }
}

/**
 * O arquivo de cada módulo instalado, para listar e exportar de novo. Os presets dele moram com os
 * outros presets da pessoa. Reinstalar o mesmo `id` troca o registro.
 */
// shortcut: guardado no localStorage; passar ao SQLite quando o catálogo precisar do registro no processo principal.
export function useInstalledModules() {
  const [modules, setModules] = useState(read)

  const store = useCallback((next: InstalledModule[]): boolean => {
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      return false
    }
    setModules(next)
    return true
  }, [])

  const remember = useCallback(
    (module: InstalledModule) => store([...read().filter((item) => item.id !== module.id), module]),
    [store],
  )
  const forget = useCallback((id: string) => store(read().filter((item) => item.id !== id)), [store])

  return { modules, remember, forget }
}
