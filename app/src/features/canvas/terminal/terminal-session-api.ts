import type { AgentResumeChoice, AgentResumeFailure, AgentSessionReference } from '../services/agent-session'
import type { ContextFileKind } from '../services/context-file-delivery'
import type { TerminalScrollbackStatus } from './terminal-scrollback'
import type { SessionMetadata } from './session-metadata'
import type { PromptInsertion } from '../../shared/types/prompt-insertion'
import type { ReadingBuffer } from './reading/reading-lines'
import type { TerminalSearch } from './terminal-search'

/** The small lifecycle vocabulary needed by cards, the dock, and notices. */
export type SessionActivity =
  | 'starting'
  | 'working'
  | 'idle'
  | 'waiting_approval'
  | 'exited'
  | 'error'

export type SessionSnapshot = {
  activity: SessionActivity
  previewLines: string[]
  /** Gemini CLI: a tela de login mostra a recusa da conta pessoal pelo Google (ver o store). */
  accountRefused?: boolean
  scrollback?: TerminalScrollbackStatus
  exitCode?: number
  message?: string
  contextWarning?: string
  /** Origem do estado, motivo do bloqueio, progresso e assunto que a CLI anuncia (ver o store). */
  statusSource?: 'osc7501' | 'titulo' | 'tela'
  blockKind?: 'permission' | 'question' | 'auth'
  blockMessage?: string
  blockedAt?: number
  progress?: number
  /** Link da sessão do Remote Control lido na tela; `null` quando ela diz que caiu ou foi recusada. */
  remoteControlUrl?: string | null
  subject?: string
  silentIdle?: boolean
  workingSince?: number
  lastPrompt?: string
  /** Provenance of the most recent programmatic or submitted prompt. */
  lastPromptInsertion?: PromptInsertion
  /** Um pedido já foi enviado (Enter) nesta sessão, com o contexto inicial já entregue. */
  submitted?: boolean
  generation?: number
}

export type TerminalTranscript = {
  text: string
  /** Só a tela de agora: o terminal está na tela alternativa e não há conversa lida. */
  screenOnly?: boolean
  /** O texto é a conversa lida do arquivo da sessão do Claude, não do terminal. */
  fromSessionFile?: boolean
  /** O arquivo era grande demais: o meio da conversa ficou de fora. */
  truncated?: boolean
}

/**
 * A tela do terminal para a Leitura: o buffer ativo do xterm e a largura.
 * Quem lê não guarda o buffer — ele muda a cada escrita e é outro depois de
 * um Reiniciar (`generation`).
 */
export type TerminalReadingSource = {
  buffer: ReadingBuffer
  cols: number
  generation: number
}

export type SessionOptions = {
  command?: string
  args?: string[]
  cwd?: string
  initialText?: string
  /** O `initialText` é uma passagem: o relançamento automático nunca o reenvia. */
  initialTextIsHandoff?: boolean
  /** O contexto sem o primeiro pedido do preset (ver `SessionOptions` no store). */
  contextWithoutRequest?: string
  sourceLabel?: string
  fallbackCommand?: string
  keepShellOpen?: boolean
  accountId?: string
  responsible?: string
  notionConnectionId?: string
  githubSessionChoice?: string
  mcpIds?: string[]
  confirmRisky?: boolean
  systemRecipesOnly?: boolean
  providerId?: string
  /** Fixa (padrão) ou da cadeia de contas. */
  accountMode?: 'pinned' | 'chain'
  /** Ticket de uso único da cadeia; só no primeiro spawn do bloco. */
  chainTicket?: string
  startedAt?: number
  agentSession?: AgentSessionReference
  resumeAgentSession?: boolean
  /** Versão instalada da CLI com que o plano de retomada foi decidido. */
  cliVersion?: string | null
  /** A última falha de retomada registrada no nó; o store nunca a repete. */
  resumeFailure?: AgentResumeFailure
  /** A escolha da faixa de retomada; o relançamento automático a respeita. */
  resumeChoice?: AgentResumeChoice
  onAgentSession?: (reference: AgentSessionReference) => void
  /**
   * A CLI respondeu, no boot de um spawn com argumentos de retomada, que a
   * conversa não existe (`expired`) ou que falta login (`auth`). No máximo uma
   * vez por spawn; nunca em spawn sem retomada nem em reanexo a um PTY vivo.
   * `reference` é a conversa que esse spawn tentou retomar.
   */
  onResumeFailure?: (reason: AgentResumeFailure['reason'], reference: AgentSessionReference) => void
  terminalCount?: number
  /** Render-time Modo Performance flag; never persisted in the canvas node. */
  performanceMode?: boolean
}

export type SessionListener = (snapshot: SessionSnapshot) => void

/**
 * Real outcome of `sendText`, replacing the old "fire and forget, assume it
 * worked" contract. `pty.write` can reject or report `delivered: false` (PTY
 * closed, IPC error, drain failure) and the caller needs to know that instead
 * of a false "sent" — this is the base fix for the catalog-delivery
 * reliability bug: callers built on top of this can now show pending/error
 * states instead of a fake success.
 */
export type SendTextResult =
  /**
   * `inline`: o arquivo temporário do contexto falhou e o texto foi direto
   * no terminal (fallback), com o aviso no bloco. A interface diz isso em vez
   * do "inserido" de sempre.
   */
  | { delivered: true; inline?: boolean }
  | { delivered: false; reason: 'no-session' | 'rejected' | 'error'; message?: string }

/** Optional context kind plus the identity kept beside the terminal payload. */
export type SendTextOptions = {
  kind?: ContextFileKind
  insertion?: PromptInsertion
  /** Alias kept for integrations that call the record a prompt insertion. */
  promptInsertion?: PromptInsertion
  /** Alias accepted by older adapters that expose metadata terminology. */
  metadata?: PromptInsertion
}

/** Third argument accepted by the store; a record can be passed directly. */
export type SendTextInput = SendTextOptions | PromptInsertion

/**
 * Resultado de `cancelClaudeAutoContinue`: `cancelled` o Claude confirmou na
 * tela; `not-cancelled` o Esc foi e a continuação seguiu armada (com texto
 * digitado na caixa o Esc não cancela); `not-armed` e `no-session` nada foi
 * escrito.
 */
export type ClaudeAutoContinueCancelResult = 'cancelled' | 'not-cancelled' | 'not-armed' | 'no-session'

/**
 * Runtime surface shared by the canvas and the real xterm-backed store.
 * Keeping this contract free of the concrete store lets the canvas render
 * before the PTY implementation is downloaded.
 */
export type TerminalSessionStoreApi = {
  restart: (id: string, options?: SessionOptions) => void
  ensure: (id: string, options?: SessionOptions) => void
  attach: (id: string, container: HTMLElement) => void
  /** Muda o xterm vivo de hospedeiro (de janela, inclusive) sem reiniciar o PTY. */
  moveTo: (id: string, container: HTMLElement) => boolean
  /** Quem hospeda o xterm vivo da sessão agora, ou null. Cada xterm tem um hospedeiro por vez. */
  hostOf: (id: string) => HTMLElement | null
  /** Tira o xterm de uma janela que vai fechar, sem encaixe de destino. */
  release: (id: string) => void
  handleFileDrop: (id: string, files: Iterable<File>) => void
  fit: (id: string) => void
  focus: (id: string) => void
  sendText: (
    id: string,
    text: string,
    options?: SendTextInput,
  ) => Promise<SendTextResult>
  /** Digita texto puro no PTY, sem Enter e sem arquivo de contexto (ditado por voz). */
  typeText: (id: string, text: string) => Promise<SendTextResult>
  /** Cola um texto literal, sem arquivo de contexto, e aperta no máximo um Enter (envio entre agentes). */
  pasteText: (
    id: string,
    text: string,
    options: { submit: boolean; insertion: PromptInsertion },
  ) => Promise<SendTextResult>
  copy: (id: string) => Promise<string>
  getTranscript: (id: string) => TerminalTranscript
  /**
   * O que vai numa passagem ou troca de conta: com a tela alternativa, a conversa
   * do arquivo da sessão do Claude; sem arquivo legível, a tela.
   */
  getHandoffTranscript: (id: string) => Promise<TerminalTranscript>
  getShellHistory: (id: string) => TerminalTranscript
  /** Busca no texto que o xterm guarda; `undefined` sem sessão (ou antes de o runtime carregar). */
  getSearch: (id: string) => TerminalSearch | undefined
  /** A tela para a Leitura; `undefined` sem sessão (ou antes de o runtime carregar). */
  getReadingSource: (id: string) => TerminalReadingSource | undefined
  /**
   * Avisa quando a tela do terminal muda, no máximo uma vez por quadro. O
   * snapshot só muda na troca de atividade, de propósito; a Leitura precisa
   * de cada redesenho. Sobrevive ao Reiniciar, como `subscribe`.
   */
  subscribeOutput: (id: string, listener: () => void) => () => void
  /**
   * Cancela com um Esc a continuação automática do Claude, só por clique
   * explícito da pessoa (diálogo de troca). Sem a continuação armada na tela
   * não escreve nada; depois do Esc, confere pela tela se cancelou.
   */
  cancelClaudeAutoContinue: (id: string) => Promise<ClaudeAutoContinueCancelResult>
  getSnapshot: (id: string) => SessionSnapshot | undefined
  getSessionMetadata: (id: string) => SessionMetadata | undefined
  getSnapshots: () => Record<string, SessionSnapshot>
  subscribeAll: (listener: () => void) => () => void
  subscribe: (id: string, listener: SessionListener) => () => void
  remove: (id: string) => void
  clear: () => void
  /**
   * Solta xterms, timers e rotas da ponte de todas as sessões sem encerrar os
   * processos (o canvas desmontou; ao voltar, cada sessão reanexa pelo replay).
   */
  detachAll: () => void
}
