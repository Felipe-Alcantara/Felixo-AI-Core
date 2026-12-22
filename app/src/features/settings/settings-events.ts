import { useSyncExternalStore } from 'react'
import type { SettingsEntryId } from './settings-registry'

/**
 * Ponte entre o diálogo de Configurações (montado no `App`) e o resto do app:
 * quem abre (trilho do canvas, botão do Chat, atalhos) e quem precisa saber
 * do que foi salvo (o canvas relê os prompts sem recarregar nada). Segue o
 * padrão `felixo:*` com `window.dispatchEvent` que o app já usa.
 */

export type OpenSettingsRequest = {
  /** Tópico da lateral; id desconhecido cai em "Todas". */
  topico?: string
  /** Seção a levar à vista e focar depois de abrir. */
  configuracao?: SettingsEntryId
}

const OPEN_EVENT = 'felixo:abrir-configuracoes'

/** Abre o diálogo de Configurações por cima do app inteiro (canvas ou chat). */
export function openSettings(topico?: string, configuracao?: SettingsEntryId): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<OpenSettingsRequest>(OPEN_EVENT, { detail: { topico, configuracao } }))
}

const CLOSE_EVENT = 'felixo:fechar-configuracoes'

/** Fecha o diálogo (e devolve o foco a quem o abriu): ações que abrem algo por cima do app, como o tutorial, começam por aqui. */
export function closeSettings(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(CLOSE_EVENT))
}

/** Escuta os pedidos de fechamento; devolve a função que para de escutar. */
export function onCloseSettingsRequest(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(CLOSE_EVENT, listener)
  return () => window.removeEventListener(CLOSE_EVENT, listener)
}

/** Escuta os pedidos de abertura; devolve a função que para de escutar. */
export function onOpenSettingsRequest(listener: (request: OpenSettingsRequest) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => listener((event as CustomEvent<OpenSettingsRequest>).detail ?? {})
  window.addEventListener(OPEN_EVENT, handler)
  return () => window.removeEventListener(OPEN_EVENT, handler)
}

export type SettingsPromptSaved =
  | { kind: 'file-link'; prompt: string }
  | { kind: 'bootstrap'; prompt: string }
  | { kind: 'quality'; value: { prompt: string; enabled: boolean; workflowEnabled?: boolean; workflowNotionEnabled?: boolean } }

const PROMPT_SAVED_EVENT = 'felixo:configuracoes-prompt-salvo'

/** Avisa o canvas de que uma instrução foi salva, para os terminais novos já usarem o texto novo. */
export function announceSettingsPromptSaved(saved: SettingsPromptSaved): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<SettingsPromptSaved>(PROMPT_SAVED_EVENT, { detail: saved }))
}

export function onSettingsPromptSaved(listener: (saved: SettingsPromptSaved) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const saved = (event as CustomEvent<SettingsPromptSaved | undefined>).detail
    if (saved) listener(saved)
  }
  window.addEventListener(PROMPT_SAVED_EVENT, handler)
  return () => window.removeEventListener(PROMPT_SAVED_EVENT, handler)
}

/**
 * Pastas dos terminais do canvas, para a seção do System Design mostrar os
 * guias de cada projeto. O canvas publica; o diálogo (que vive fora do canvas) lê.
 */
let projectDirectories: readonly string[] = []
const directoryListeners = new Set<() => void>()

export function publishSettingsProjectDirectories(next: readonly string[]): void {
  if (next.length === projectDirectories.length && next.every((dir, index) => dir === projectDirectories[index])) return
  projectDirectories = next
  directoryListeners.forEach((listener) => listener())
}

function subscribeProjectDirectories(listener: () => void): () => void {
  directoryListeners.add(listener)
  return () => directoryListeners.delete(listener)
}

export function useSettingsProjectDirectories(): readonly string[] {
  return useSyncExternalStore(subscribeProjectDirectories, () => projectDirectories, () => projectDirectories)
}
