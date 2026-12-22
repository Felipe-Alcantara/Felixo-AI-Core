/**
 * "Centralizar ao clicar" da lista Elementos: o clique leva a vista do canvas
 * até o bloco, ou só o seleciona. Desligado por padrão, para o clique não
 * desfazer a vista que a pessoa organizou.
 */
const STORAGE_KEY = 'felixo-ai-core.elements-center-on-click'

export function loadCenterOnClick(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'on'
  } catch {
    return false
  }
}

export function saveCenterOnClick(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off')
  } catch {
    // Sem armazenamento a escolha vale só até fechar o app.
  }
}
