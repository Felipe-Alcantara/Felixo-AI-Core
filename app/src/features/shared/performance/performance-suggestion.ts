import { useSyncExternalStore } from 'react'

/**
 * Sugestão de ligar o Modo Performance (poucas CPUs lógicas ou canvas carregado).
 *
 * Só sugere: quem liga é a pessoa, pelo botão da sugestão ou pelas
 * Configurações. A resposta (ligar ou "agora não") fica lembrada, e a
 * sugestão não volta — nem se a pessoa desligar o modo depois, porque aí a
 * escolha foi consciente. Os dois avisos (hardware e carga do canvas) dividem
 * a mesma marca: responder um silencia o outro, na hora e nas próximas aberturas.
 */

/** Como o processo principal descreve a máquina (`hardware:get-profile`). */
export type HardwareProfile = {
  logicalCpuCount: number | null
  lowCpu: boolean
  lowCpuThreshold: number
  /** Falso na instância de automação, salvo pedido explícito. */
  suggestPerformanceMode: boolean
}

const SUGGESTION_STORAGE_KEY = 'felixo-ai-core.performance-suggestion'
/** Marca antiga do aviso por carga do canvas: ainda vale, só não é mais gravada. */
const LEGACY_LOAD_SUGGESTION_STORAGE_KEY = 'felixo-ai-core.performance-load-suggestion'
const ANSWERED = 'answered'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

export function loadSuggestionAnswered(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return [SUGGESTION_STORAGE_KEY, LEGACY_LOAD_SUGGESTION_STORAGE_KEY].some((key) => storage?.getItem(key) === ANSWERED)
  } catch {
    return false
  }
}

// Sem localStorage a resposta vale só nesta sessão, e é este bit que a mantém.
let answeredThisSession = false
const listeners = new Set<() => void>()

export function saveSuggestionAnswered(storage: StorageLike | null = defaultStorage()) {
  try {
    storage?.setItem(SUGGESTION_STORAGE_KEY, ANSWERED)
  } catch {
    // Sem localStorage a resposta vale só nesta sessão; não é motivo de erro.
  }
  answeredThisSession = true
  listeners.forEach((listener) => listener())
}

export function subscribeSuggestionAnswered(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const readSuggestionAnswered = () => answeredThisSession || loadSuggestionAnswered()

/** Já respondida por qualquer um dos avisos; muda na hora quando o outro aviso responde. */
export function useSuggestionAnswered(): boolean {
  return useSyncExternalStore(subscribeSuggestionAnswered, readSuggestionAnswered, readSuggestionAnswered)
}

// Os dois avisos têm o mesmo título: com o de hardware na tela, o por carga do canvas espera.
let hardwareSuggestionShowing = false
const readHardwareSuggestionShowing = () => hardwareSuggestionShowing

export function setHardwareSuggestionShowing(showing: boolean) {
  hardwareSuggestionShowing = showing
  listeners.forEach((listener) => listener())
}

export function useHardwareSuggestionShowing(): boolean {
  return useSyncExternalStore(subscribeSuggestionAnswered, readHardwareSuggestionShowing, readHardwareSuggestionShowing)
}

export function shouldSuggestPerformanceMode({
  profile,
  performanceMode,
  answered,
}: {
  profile: HardwareProfile | null
  performanceMode: boolean
  answered: boolean
}): boolean {
  return Boolean(profile?.lowCpu && profile.suggestPerformanceMode) && !performanceMode && !answered
}

/** Texto da sugestão, com o número desta máquina e o ganho medido. */
export function describeLowCpuSuggestion(profile: HardwareProfile): string {
  const cpus =
    profile.logicalCpuCount === null
      ? 'poucos processadores lógicos'
      : `${profile.logicalCpuCount} ${profile.logicalCpuCount === 1 ? 'processador lógico' : 'processadores lógicos'}`
  return (
    `Este computador tem ${cpus}. Numa máquina assim, o Modo Performance deixou a ` +
    'interface de 16% a 23% mais fluida nas medições do projeto. O histórico menor dos terminais vale só ' +
    'para os abertos depois. Dá para mudar depois em Configurações.'
  )
}

/**
 * Resposta à sugestão do Modo Performance: grava que foi respondida (a sugestão não volta) e só liga o modo no "sim".
 * Fora do componente para ser testada sem renderizar.
 */
export function answerPerformanceSuggestion(
  enable: boolean,
  actions: { saveAnswered: () => void; setPerformanceMode: (on: boolean) => void },
) {
  actions.saveAnswered()
  if (enable) actions.setPerformanceMode(true)
}
