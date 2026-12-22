import type { NewTerminalOptions } from './new-terminal-options'

/**
 * Um terminal pedido fora do canvas (o "Entrar" de uma conta, no Chat): espera aqui até o canvas estar na tela
 * com os blocos carregados, que é quem sabe abrir terminal.
 */
let pending: NewTerminalOptions | null = null

export function requestTerminalOnCanvas(options: NewTerminalOptions): void {
  pending = options
}

/** Entrega o pedido uma vez só. */
export function takePendingTerminal(): NewTerminalOptions | null {
  const options = pending
  pending = null
  return options
}
