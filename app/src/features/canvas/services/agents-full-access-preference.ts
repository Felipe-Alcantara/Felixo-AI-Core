import { readAgentLaunchPreferences } from './agent-launch-preferences'

/**
 * "Agentes nascem com acesso total" (D4): o padrão de acesso total (yolo, sem
 * confirmações) de todo bloco novo e da troca de conta. Quem decide é esta
 * preferência; a configuração do bloco e o diálogo "Trocar de conta?" só leem.
 */
const STORAGE_KEY = 'felixo:agents-full-access-default'

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>

function browserStorage(): PreferenceStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

/**
 * Lê a preferência. Sem valor gravado, migra a última escolha de yolo que o app
 * já lembrava (`felixo:last-agent-launch-preferences`) e grava, para quem já usa
 * não ver o bloco mudar no primeiro dia.
 */
export function loadAgentsFullAccess(storage: PreferenceStorage | undefined = browserStorage()): boolean {
  try {
    const stored = storage?.getItem(STORAGE_KEY)
    if (stored === 'on' || stored === 'off') return stored === 'on'
  } catch {
    // Sem armazenamento, cai na migração abaixo.
  }
  const migrated = readAgentLaunchPreferences(storage).yolo
  saveAgentsFullAccess(migrated, storage)
  return migrated
}

const CHANGED_EVENT = 'felixo:agents-full-access-changed'

/** Mudança feita nas Configurações: grava e avisa o formulário de agente, que fica montado na barra lateral. */
export function updateAgentsFullAccess(enabled: boolean): void {
  saveAgentsFullAccess(enabled)
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<boolean>(CHANGED_EVENT, { detail: enabled }))
}

/**
 * O mesmo, valendo também para as sessões do celular: desligar encerra as abertas, e o processo principal
 * pergunta antes. Devolve `false` quando a pessoa disse "Voltar" e nada mudou.
 */
export async function changeAgentsFullAccess(enabled: boolean): Promise<boolean> {
  const result = await window.felixo?.phoneSessions?.configure({ fullAccess: enabled }).catch(() => null)
  if (result?.ok && result.cancelled) return false
  updateAgentsFullAccess(enabled)
  return true
}

export function onAgentsFullAccessChanged(listener: (enabled: boolean) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<boolean>).detail)
  window.addEventListener(CHANGED_EVENT, handler)
  return () => window.removeEventListener(CHANGED_EVENT, handler)
}

export function saveAgentsFullAccess(
  enabled: boolean,
  storage: PreferenceStorage | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(STORAGE_KEY, enabled ? 'on' : 'off')
  } catch {
    // Sem armazenamento a escolha vale só até fechar o app.
  }
}
