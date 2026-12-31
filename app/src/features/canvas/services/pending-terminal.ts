import type { NewTerminalOptions } from './new-terminal-options'

/**
 * Um terminal pedido fora do canvas (o "Entrar" de uma conta, no Chat; a resposta das sessões do celular, nas
 * Configurações): espera aqui até o canvas estar na tela com os blocos carregados, que é quem sabe abrir terminal.
 */
let pending: NewTerminalOptions | null = null
const listeners = new Set<() => void>()

export function requestTerminalOnCanvas(options: NewTerminalOptions): void {
  pending = options
  listeners.forEach((listener) => listener())
}

/** Avisa quem já está com o canvas na tela; devolve a função que para de escutar. */
export function onTerminalRequested(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Entrega o pedido uma vez só. */
export function takePendingTerminal(): NewTerminalOptions | null {
  const options = pending
  pending = null
  return options
}
