import { useSyncExternalStore } from 'react'

/** Interface gráfica (canvas) ou modo texto: a escolha é da pessoa e fica lembrada neste computador. */
export type ModoInterface = 'grafico' | 'texto'

const CHAVE = 'felixo-ai-core.modo-interface'
/** Alterna entre os dois modos, em qualquer tela. */
export const ATALHO_MODO_TEXTO = 'Mod+Shift+T'

const ouvintes = new Set<() => void>()
let atual: ModoInterface | null = null

export function lerModoInterface(): ModoInterface {
  if (atual) return atual
  try {
    atual = window.localStorage.getItem(CHAVE) === 'texto' ? 'texto' : 'grafico'
  } catch {
    atual = 'grafico'
  }
  return atual
}

export function trocarModoInterface(modo: ModoInterface): void {
  if (lerModoInterface() === modo) return
  atual = modo
  try {
    window.localStorage.setItem(CHAVE, modo)
  } catch {
    // Sem armazenamento a escolha vale até fechar o app.
  }
  ouvintes.forEach((ouvinte) => ouvinte())
}

function assinar(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte)
  return () => ouvintes.delete(ouvinte)
}

export function useModoInterface(): ModoInterface {
  return useSyncExternalStore(assinar, lerModoInterface, () => 'grafico')
}

/** Só para testes: esquece o valor lido. */
export function esquecerModoInterfaceParaTestes(): void {
  atual = null
}
