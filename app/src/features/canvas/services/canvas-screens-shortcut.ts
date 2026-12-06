/** Ctrl+Alt+M (Mod+Alt+M no Mac): leva a seleção para a próxima tela do canvas. */
export function atalhoDeMoverParaTela(event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'code' | 'repeat'>): boolean {
  // `code`, não `key`: com Alt o caractere muda conforme o teclado, a tecla física não.
  return event.code === 'KeyM' && event.altKey && !event.shiftKey && !event.repeat && (event.ctrlKey !== event.metaKey)
}
