import { translate } from '../../i18n/i18n-store'
type Tecla = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>

/**
 * Ctrl/⌘+W numa janela destacada volta ao canvas. No terminal o Ctrl+W é do
 * shell (apaga a palavra), então lá vale ⌘+W ou Ctrl+Shift+W.
 */
export function eAtalhoDeVoltar(event: Tecla, { terminal = false }: { terminal?: boolean } = {}): boolean {
  if (event.altKey || event.key.toLowerCase() !== 'w') return false
  if (event.metaKey) return true
  return event.ctrlKey && (!terminal || event.shiftKey)
}

/** Ctrl/⌘+Shift+O: abre em janela o elemento que está com o foco. */
export function eAtalhoDeDestacar(event: Tecla): boolean {
  return !event.altKey && event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o'
}

export const ATALHO_DE_DESTACAR = 'Ctrl/⌘+Shift+O'
export const DICA_DE_DESTACAR = `Abrir em janela (${ATALHO_DE_DESTACAR})`
/** A mesma dica no idioma ligado; a constante fica para quem ainda a importa (canvas). */
export const dicaDeDestacar = () => translate('janela.abrirEm', { atalho: ATALHO_DE_DESTACAR })
