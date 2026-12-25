import { createContext, useContext } from 'react'

export const ClosingContext = createContext(false)

/** `true` enquanto um `ExitPresence` acima anima a saída: para superfícies desenhadas por portal. */
export const useClosing = () => useContext(ClosingContext)
