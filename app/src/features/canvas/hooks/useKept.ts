import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import type { PanelMemory } from '../services/panel-memory'

/** `useState` que volta com o valor que tinha quando o bloco saiu da vista. */
export function useKept<T>(memory: PanelMemory, name: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(memory.has(name) ? (memory.get(name) as T) : initial)
  useEffect(() => {
    memory.set(name, value)
  }, [memory, name, value])
  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => {
      // Grava já aqui: a carga que termina com o bloco desmontado também conta.
      if (typeof next !== 'function') memory.set(name, next)
      setValue(next)
    },
    [memory, name],
  )
  return [value, set]
}
