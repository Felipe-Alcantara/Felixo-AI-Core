/** Contrato das sessões do celular (preload `window.felixo.phoneSessions`). Espelha `electron/services/phone-sessions/*`. */

export type PhoneFolderState = 'off' | 'starting' | 'running' | 'retrying' | 'blocked'

/** O que impede o servidor da pasta: os três primeiros só a pessoa resolve. */
export type PhoneFolderReason = 'trust' | 'consent' | 'login' | 'settings' | 'folder'

export type PhoneFolder = {
  path: string
  /** Quantos projetos da pessoa ficam nesta pasta. */
  projects: number
  state: PhoneFolderState
  reason: PhoneFolderReason | null
  message: string
  memoryMb: number | null
  /** Conversas do celular abertas nela agora. */
  open: number
  /** O acesso total mudou e entra quando as conversas abertas acabarem. */
  accessPending: boolean
  /** Argumentos do `claude` para responder num terminal o que ele só pergunta lá. */
  terminalArgs?: string[]
}

export type PhoneSessionsStatus = {
  ok: true
  enabled: boolean
  accountId: string | null
  fullAccess: boolean
  version: string | null
  versionOk: boolean
  minimumVersion: string
  folders: PhoneFolder[]
  suggestions: { path: string; projects: number }[]
}

export type PhoneSessionsPatch = {
  enabled?: boolean
  accountId?: string | null
  addFolder?: string
  removeFolder?: string
  fullAccess?: boolean
}

/** `cancelled`: a pessoa disse "Voltar" na pergunta sobre conversas abertas, e nada mudou. */
export type PhoneSessionsChange = { ok: true; cancelled?: boolean } | { ok: false; message: string }

export type PhoneConversationState = 'working' | 'waiting' | 'idle' | 'ended'

export type PhoneConversationItem = {
  id: number
  role: 'user' | 'assistant' | 'tool'
  text: string
  /** Nome da ferramenta (`role: 'tool'`); o `text` é o que ela recebeu. */
  name?: string
}

export type PhoneConversation =
  | { ok: true; state: PhoneConversationState; mode: string | null; items: PhoneConversationItem[]; omitted: number }
  | { ok: false; state: PhoneConversationState; message: string }

export type PhoneSessionsBridge = {
  status: () => Promise<PhoneSessionsStatus | { ok: false; message: string }>
  configure: (patch: PhoneSessionsPatch) => Promise<PhoneSessionsChange>
  pickFolder: () => Promise<PhoneSessionsChange>
  retry: (folder: string) => Promise<{ ok: boolean }>
  /** Conversas que ainda não viraram bloco. */
  list: () => Promise<{ ok: boolean; sessions?: { id: string; title: string }[] }>
  /** O bloco nasceu: fechado pela pessoa, ele não volta. */
  placed: (id: string) => Promise<{ ok: boolean }>
  conversation: (id: string) => Promise<PhoneConversation>
  /** A configuração ou o estado de alguma pasta mudou. */
  onChanged: (callback: () => void) => () => void
  /** A pasta entrou no ar e o app encerrou o terminal em que a pessoa respondeu ao Claude. */
  onAnswered: (callback: (terminal: { nodeId: string }) => void) => () => void
  /** Uma conversa andou (ou nasceu). */
  onSession: (callback: (session: { id: string }) => void) => () => void
}
