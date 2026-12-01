import { createContext, useContext, useSyncExternalStore } from 'react'
import { assinarSuperficies, superficiesDestacadas } from './superficies'

/** O que o conteúdo de uma superfície destacável precisa saber sobre onde está. */
export type ContextoDeSuperficie = {
  destacada: boolean
  /** Documento da janela própria; ausente enquanto está na principal. */
  documento?: Document
  destacar: () => void
  voltar: () => void
}

export const SuperficieContexto = createContext<ContextoDeSuperficie | null>(null)

/** `null` fora de uma superfície destacável. */
export const useSuperficie = () => useContext(SuperficieContexto)

export const useSuperficiesDestacadas = () => useSyncExternalStore(assinarSuperficies, superficiesDestacadas)

export const useSuperficieDestacada = (id: string) => useSuperficiesDestacadas().find((item) => item.id === id)
