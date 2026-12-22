import { createContext, useContext } from 'react'

/** Trava do canvas, para os botões de remover dos blocos se desabilitarem com o motivo. */
export const CanvasLockContext = createContext(false)

export function useCanvasLocked(): boolean {
  return useContext(CanvasLockContext)
}
