/** Ctrl+Alt+M (Mod+Alt+M no Mac): leva a seleção para a próxima tela do canvas. */
export function atalhoDeMoverParaTela(event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'code' | 'repeat'>): boolean {
  // `code`, não `key`: com Alt o caractere muda conforme o teclado, a tecla física não.
  return event.code === 'KeyM' && event.altKey && !event.shiftKey && !event.repeat && (event.ctrlKey !== event.metaKey)
}

/**
 * Delete/Backspace numa tela extra, nas mesmas condições do React Flow na
 * principal: sem modificador, fora de campo de texto e de `.nokey`.
 */
export function atalhoDeApagar(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat' | 'target'>): boolean {
  if (event.key !== 'Delete' && event.key !== 'Backspace') return false
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat) return false
  // Sem `instanceof`: cada janela tem as suas classes.
  const alvo = event.target as Element | null
  return !alvo?.closest?.('input, textarea, select, [contenteditable], .nokey')
}
