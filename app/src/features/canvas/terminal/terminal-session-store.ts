import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { ptySessionIdForNode } from './pty-session-id'
import { findSpanningUrlLinks } from './terminal-spanning-url-links'
import { TERMINAL_URL_REGEX } from './terminal-url-regex'
import {
  describeTerminalLinkHover,
  isAllowedTerminalExternalLink,
  isTerminalLinkDragGesture,
  isTerminalLinkGesture,
} from './terminal-external-link'
import { openLinkChooser, type LinkChooserAnchor } from '../../shared/links/link-chooser-store'
import { isKeyboardContextMenu } from '../../shared/links/link-chooser-menu'
import { buildDroppedFileReference } from './terminal-dropped-files'
import { splitTerminalSubmission, toSubmittedTerminalText, writeWithSeparateEnter } from './terminal-input'
import { decideCopyShortcut } from './terminal-copy-shortcut'
import {
  buildForcedSelectionEventInit,
  buildReplayEventInit,
  exceedsDragThreshold,
  isMacPlatform,
  neighborCellClientX,
  shouldDeferMouseDown,
  xtermAlreadyForcesSelection,
  type PointerPosition,
} from './terminal-mouse-selection'
import {
  buildClearInputSequence,
  findMultiLineTypedInputRange,
  isComposingKeyEvent,
  isDeleteSelectionKey,
  isNewlineShortcut,
  isSelectInputShortcut,
} from './terminal-input-selection'
import {
  findClipboardImage,
  formatImagePathForPrompt,
  hasClipboardText,
  isImagePasteShortcut,
} from './terminal-image-paste'
import { isSubmissionPending } from './terminal-submission'
import './terminal-textos'
import { clearTerminalContainer, isElementNode, isInNarrowDrawer } from './terminal-container'
import { kindFromSendInput, normalizeInsertionForDelivery } from './terminal-insertion'
import { unreadContextPatch, watchContextReads } from './terminal-context-reads'
import {
  buildContextFileReferences,
  buildInlineFallback,
  contextFileKindForPrompt,
  isAgentCliCommand,
  splitInitialContext,
  promptInsertionSourceForContextKind,
} from '../services/context-file-delivery'
import { containsControlChars } from '../services/dictation'
import { showsGeminiAccountRefusal } from '../services/gemini-account-refused-banner'
import { providerIdentity } from '../../shared/brand/provider-identity'
import type { ContextFileKind } from '../services/context-file-delivery'
import {
  createManualPromptInsertion,
  createPromptInsertion,
  promptRequestsSubmission,
  toPromptInsertionMetadata,
  type PromptInsertion,
  type PromptInsertionMetadata,
} from '../../shared/types/prompt-insertion'
import { prepareHandoffTranscript } from '../services/terminal-handoff'
import {
  buildAgentResumeArgs,
  canResumeAgentSession,
  describeAgentResumeForPerson,
  explainAgentResume,
  isAgentResumeFailure,
  isAgentSessionReference,
  type AgentResumeChoice,
  type AgentResumeFailure,
  type AgentSessionReference,
} from '../services/agent-session'
import { resolveTerminalInitialText } from '../services/quality-standard-prompt'
import {
  codexRejectedRepeatedYolo,
  countCodexYoloFlags,
  dropRepeatedYoloFlags,
  withoutCodexYoloFlags,
} from '../services/agent-launch-options'
import { createResumeOutcomeDetector, type ResumeOutcomeDetector } from './resume-outcome-detector'
import type { SessionMetadata } from './session-metadata'
import { pasteIntoTerminal } from './terminal-paste'
import { createTerminalSearch, type TerminalSearch } from './terminal-search'
import {
  PROGRAM_STATUS_PROBE_REPLY,
  onlyBackgroundCommandsRunning,
  parseProgramStatus,
  subjectFromTitle,
  titleSaysWorking,
  type ProgramBlockKind,
  type ProgramState,
} from './program-status'
import {
  computePreview,
  computeSignature,
  isAlternateScreen,
  readBuffer,
  readShellHistory,
  readTranscript,
  readViewport,
} from './terminal-buffer-reader'
import { readRemoteControlState } from './remote-control-detector'
import {
  cleanPrompt,
  codexOpensProvisionalComposer,
  hasCodexInteractivePrompt,
  isBusyScreen,
  isClaudeAutoContinueArmed,
  isClaudeAutoContinueCancelled,
  isClaudeBypassPermissionsWarning,
  isClaudeTrustPrompt,
  isCodexTrustPrompt,
  isCodexUpdateExitBanner,
  looksLikeApprovalPrompt,
  readCodexVersion,
  readInputLineState,
} from './terminal-screen-state'
import type {
  ClaudeAutoContinueCancelResult,
  SendTextInput,
  TerminalReadingSource,
  TerminalTranscript,
} from './terminal-session-api'
import { createPtyEventRouter, type PtyEventRouter } from './pty-event-router'
import { createFlowControl, type FlowControl } from './terminal-flow-control'
import { createRollingText, type RollingText } from './rolling-text'
import { loadClaudeTerminalScroll, shouldUseClassicScreen } from '../services/terminal-scroll-preference'
import { copiarTexto } from '../../shared/ipc/copy-text'
import { attachAgentScrollbar, claudeConversationReader, marcarSemHistorico, scrollsOwnConversation, wheelInput, type AgentScrollbar } from './terminal-agent-scrollbar'
import {
  TERMINAL_REPLAY_BUFFER_CHARS,
  describeTerminalScrollbackUsage,
  terminalScrollbackForSessionCount,
  type TerminalScrollbackStatus,
} from './terminal-scrollback'
import { translate } from '../../i18n/i18n-store'

type PtyBridge = NonNullable<NonNullable<Window['felixo']>['pty']>
type PtyDataEvent = Parameters<Parameters<PtyBridge['onData']>[0]>[0]

/**
 * Activity derived from the output stream:
 * - `working`: received output very recently (the agent is generating).
 * - `idle`: alive but quiet for a while (waiting for you / finished a turn).
 * - `waiting_approval`: quiet, and the settled buffer looks like an
 *   interactive decision prompt (approval, question, plan confirmation).
 * - `exited`: the underlying process ended.
 * - `error`: failed to start.
 */
export type SessionActivity =
  | 'starting'
  | 'working'
  | 'idle'
  | 'waiting_approval'
  | 'exited'
  | 'error'

export type StatusSource = 'osc7501' | 'titulo' | 'tela'

export type SessionSnapshot = {
  activity: SessionActivity
  /** Last lines of output, for the collapsed card preview. */
  previewLines: string[]
  /** Gemini CLI: a tela de login mostra que o Google recusou a conta pessoal (ver `gemini-account-refused-banner.ts`). */
  accountRefused?: boolean
  /** The actual visual-buffer limit and rollover state for this session. */
  scrollback?: TerminalScrollbackStatus
  exitCode?: number
  message?: string
  /** File delivery failed; the session used the old inline fallback. */
  contextWarning?: string
  /** De onde veio o estado: o programa (OSC 7501), o título da janela ou a heurística da tela. */
  statusSource?: StatusSource
  /** Por que a CLI pede a pessoa (OSC 7501, `state=blocked`). */
  blockKind?: ProgramBlockKind
  /** O que ela pede (`msg` do mesmo relato, texto puro) e desde quando espera. */
  blockMessage?: string
  blockedAt?: number
  /** 0 a 100, quando o programa informa (OSC 7501). */
  progress?: number
  /** Link da sessão do Remote Control lido na tela; `null` quando ela diz que caiu ou foi recusada. */
  remoteControlUrl?: string | null
  /** Assunto atual da conversa, do título que a CLI manda; texto puro. */
  subject?: string
  /** `idle` anunciado pelo programa (ex.: a pessoa cancelou): em repouso, sem aviso de "terminou". */
  silentIdle?: boolean
  /** Quando o trabalho atual (ou o último) começou; um pedido de aprovação no meio não recomeça. */
  workingSince?: number
  /** The most recent prompt submitted to the session (typed or programmatic). */
  lastPrompt?: string
  /** Provenance of the most recent prompt; content never enters PTY options. */
  lastPromptInsertion?: PromptInsertion
  /** Um pedido já foi enviado (Enter) nesta sessão, com o contexto inicial já entregue. */
  submitted?: boolean
  /**
   * Bumped every time `ensure()` creates a brand-new `xterm.Terminal` for this
   * id (first mount, or after `restart()`). The id itself doesn't change on
   * restart, so consumers that mount the terminal's DOM element into a
   * container (the drawer) need this to notice the swap and re-attach —
   * otherwise the new instance is never mounted until the component remounts.
   */
  generation?: number
}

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

type SessionListener = (snapshot: SessionSnapshot) => void

/** Aviso do bloco quando o relançamento do Codex retém o texto de passagem. */
export const CODEX_RELAUNCH_HANDOFF_NOTICE = () =>
  translate('agentes.codex.passagem')

export const CODEX_RELAUNCH_REQUEST_NOTICE = () =>
  translate('agentes.codex.pedido')

/**
 * Começo do aviso do bloco quando o relançamento do Codex não pode retomar a
 * conversa exata e sobe numa conversa nova. O motivo vem logo depois, no
 * texto de `describeAgentResumeForPerson` (sem ID nenhum).
 */
export const CODEX_RELAUNCH_NEW_CONVERSATION_NOTICE = () =>
  translate('agentes.codex.conversaNova')

/**
 * Por quanto tempo depois do spawn a saída de uma retomada é lida à procura
 * de "conversa não existe" ou "faça login" (ver `watchResumeOutcome`).
 *
 * As CLIs medidas respondem a uma retomada impossível no boot, em poucos
 * segundos (o Claude e o Codex imprimem o motivo e saem). 30 s cobrem um boot
 * lento no Windows, com servidores MCP subindo, sem transformar a vigia numa
 * leitura permanente da conversa: depois do boot, o que aparece na tela é o
 * trabalho do agente — que pode muito bem citar essas frases.
 */
const RESUME_FAILURE_WINDOW_MS = 30000

/**
 * A janela quando a CLI abriu numa tela inicial (no Claude, o tema numa pasta
 * de configuração nova ou a confiança na pasta): a retomada só começa depois de a
 * pessoa responder, então o relógio de 30 s e a "primeira tecla" não valem.
 */
const RESUME_ONBOARDING_WINDOW_MS = 5 * 60 * 1000

/** Ms of output silence after which a running session is considered idle. */
const IDLE_AFTER_MS = 1500
/** A configured agent should not terminate silently immediately after launch. */
const SILENT_EARLY_EXIT_MS = 5000
/**
 * Janela em que uma saída do Codex com código diferente de zero, sem a pessoa
 * ter digitado nada, conta como falha de lançamento (recusa de argumentos,
 * login, instalação quebrada). A recusa do `clap` sai em menos de um segundo.
 */
const CODEX_BOOT_FAILURE_MS = 10_000
/** Aviso do bloco reaberto sem a flag de yolo do app (ver `relaunchWithoutDuplicateYolo`). */
const CODEX_DUPLICATE_YOLO_NOTICE = () =>
  translate('agentes.codex.yolo')
/** Aviso do bloco cujo contexto foi direto no terminal, sem o arquivo temporário. */
const INLINE_FALLBACK_WARNING = () =>
  translate('agentes.codex.fallbackInline')
/** Quanto da tela entra no registro de diagnóstico: o fim, onde a CLI diz o erro. */
const BOOT_FAILURE_OUTPUT_CHARS = 2_000
/** A tela reconhecida, e não um atraso fixo, decide quando o texto pode entrar. */
const DEFAULT_INITIAL_TEXT_DELAY_MS = 0
/** Fallback de silêncio para CLIs cuja linha de entrada não conhecemos. */
const INITIAL_TEXT_READY_QUIET_MS = 500
/** Safety fallback for CLIs that do not emit a startup banner. */
const INITIAL_TEXT_MAX_WAIT_MS = 10000
/**
 * Teto para as CLIs cuja linha de entrada sabemos reconhecer (Claude, Codex).
 *
 * Enquanto a entrada não aparece, escrever é jogar o texto fora, então vale
 * esperar bem mais do que o fallback cego: um boot travado num aviso só sai de
 * lá quando a pessoa responde, e é melhor entregar o contexto tarde do que
 * digitá-lo numa tela que ninguém lê.
 */
const INITIAL_TEXT_INPUT_WAIT_MS = 60000
/** Espera curta depois de reconhecer uma tela de aceite antes de responder a ela. */
const SCREEN_ACCEPT_DELAY_MS = 150
/**
 * Intervalo entre duas teclas de uma mesma resposta (mover a seleção, confirmar).
 *
 * Mesma razão do intervalo entre o texto inicial e o seu Enter: com as duas
 * teclas na mesma escrita, o TUI trata o bloco como uma sequência só e ignora a
 * confirmação — verificado contra a CLI real, em que `seta-baixo + Enter` juntos
 * deixavam o aviso do modo yolo intocado e separados o aceitavam.
 */
const KEY_SEQUENCE_DELAY_MS = 200
/** Reconferência do aceite: a tela diz se a tecla foi recebida. */
const SCREEN_ACCEPT_ATTEMPTS = 3
/** Quanto esperar o Claude confirmar na tela o cancelamento da continuação automática. */
const AUTO_CONTINUE_CANCEL_WAIT_MS = 3_000
const AUTO_CONTINUE_CANCEL_POLL_MS = 100
/** Depois de aceitar a tela, tempo para a CLI sair dela e carregar o REPL. */
/** Após o aceite, basta dar ao TUI uma volta curta antes de reler a tela. */
const POST_ACCEPT_INITIAL_TEXT_DELAY_MS = 250
const ACCEPT_SCREEN_BUFFER_LIMIT = 12000
/** Lets the Codex TUI process pasted text before it receives the Enter key. */
const INITIAL_TEXT_SUBMIT_DELAY_MS = 75
/**
 * O Enter pode se perder quando o TUI ainda está redesenhando — sob carga (o
 * app reiniciando com vários agentes), o texto fica escrito na linha de entrada
 * esperando submissão. Estas constantes governam a reconferência: se o texto
 * ainda estiver na linha de entrada, o Enter é reenviado.
 */
const SUBMIT_RETRY_DELAY_MS = 600
const SUBMIT_RETRY_LIMIT = 3
/**
 * Reconferência do texto de contexto, que não tem Enter e portanto não tem
 * submissão para confirmar: o único sinal de que ele chegou é ele aparecer na
 * linha de entrada. Sem isso, um contexto perdido é perdido em silêncio — foi o
 * que manteve este bug de pé por três rodadas.
 */
// Give the TUI time to redraw the pasted context before deciding it was lost.
// This remains a delivery check, not a startup delay: the first write is still
// released as soon as the recognized input line is ready.
const CONTEXT_CONFIRM_DELAY_MS = 2000
const CONTEXT_REWRITE_LIMIT = 3
/** Janela total da reconferência, para o timer não sobreviver ao boot da CLI. */
const CONTEXT_DELIVERY_WINDOW_MS = 30000
/**
 * Janela em que uma segunda tentativa de colar imagem é tratada como eco da
 * primeira. Curta o bastante para não atrapalhar quem cola duas imagens em
 * sequência, longa o bastante para cobrir a ida e volta ao processo principal.
 */
const IMAGE_PASTE_DEDUPE_MS = 500

/**
 * Até onde subir atrás do começo da caixa de edição.
 *
 * Eram 4 linhas, e isso quebrava o Ctrl+A no Codex: ele mantém cada linha do
 * que foi escrito, então o contexto inicial que o app digita no composer
 * empurra o marcador para uma dúzia de linhas acima do cursor. (O Claude
 * escapava porque colapsa texto longo em `[Pasted text #1 +6 lines]`, uma
 * linha só.) O teto é a altura da janela, porque a caixa de edição não passa
 * disso — e quem procura o marcador exige que ele esteja na borda esquerda,
 * então subir mais não faz eleger saída antiga como entrada.
 */
const MAX_MULTILINE_INPUT_ROWS = 200

type SessionOptions = {
  command?: string
  args?: string[]
  cwd?: string
  /** Text submitted to the PTY shortly after spawn (e.g. a standing instruction). */
  initialText?: string
  /**
   * O `initialText` carrega uma passagem de responsabilidade: é um pedido de
   * verdade, não uma instrução de largada. Um relançamento automático nunca o
   * reenvia (a tarefa rodaria de novo e o débito dobraria).
   */
  initialTextIsHandoff?: boolean
  /**
   * O `initialText` leva o primeiro pedido de um preset, e este é o mesmo
   * contexto sem ele. Depois de digitado, relançamento nenhum repete o pedido.
   */
  contextWithoutRequest?: string
  /** Marcado pela própria sessão depois de digitar o primeiro pedido. */
  requestSent?: boolean
  /** Human label used in the generated context-file header. */
  sourceLabel?: string
  /** Interpreter to try when `command` isn't installed (Windows `py`/`python`). */
  fallbackCommand?: string
  /** Keeps the terminal interactive after the command exits (run-a-file). */
  keepShellOpen?: boolean
  /**
   * Conta com login próprio em que este terminal nasce. Ausente = o login do
   * sistema, que é o comportamento de sempre.
   */
  accountId?: string
  /** Responsável pelo agente; só vai ao registro de sessões do main. */
  responsible?: string
  /** Conexão Notion do app: o main entrega o token dela só no ambiente deste terminal. */
  notionConnectionId?: string
  githubSessionChoice?: string
  /** MCPs do registro para este terminal (ids). */
  mcpIds?: string[]
  confirmRisky?: boolean
  systemRecipesOnly?: boolean
  /** Provedor da CLI, para impedir ambiente de outra conta no boundary do PTY. */
  providerId?: string
  /** Fixa (padrão) ou da cadeia de contas; o main confere e lista por sessão. */
  accountMode?: 'pinned' | 'chain'
  /**
   * Ticket de uso único da cadeia (só no primeiro spawn do bloco criado pela
   * cadeia). Sai das opções guardadas assim que o spawn é aceito: um
   * relançamento ou reinício é spawn comum na mesma conta, nunca uma troca.
   */
  chainTicket?: string
  /** Restored timestamp; omitted on restart so a fresh clock is created. */
  startedAt?: number
  agentSession?: AgentSessionReference
  resumeAgentSession?: boolean
  /**
   * Versão instalada da CLI, lida pelo processo principal quando o canvas
   * montou o plano. Entra em `buildAgentResumeArgs` para o store confirmar a
   * retomada com a mesma versão com que o plano foi decidido; ausente = não
   * se sabe (o Gemini não retoma pelo ID sem ela).
   */
  cliVersion?: string | null
  /**
   * O que a CLI respondeu na última retomada desta conversa (persistido no
   * nó). Com ele, o store nunca monta a mesma retomada de novo — nem no spawn
   * pedido pela interface, nem no relançamento automático do Codex.
   */
  resumeFailure?: AgentResumeFailure
  /**
   * A escolha da pessoa na faixa de retomada (`/resume` ou conversa nova).
   * O relançamento automático a respeita em vez de reabrir pelo ID ou por uma
   * conversa nova em silêncio.
   */
  resumeChoice?: AgentResumeChoice
  onAgentSession?: (reference: AgentSessionReference) => void
  /**
   * A CLI respondeu, logo no boot de um spawn que subiu com argumentos de
   * retomada, que a conversa não existe (`expired`) ou que falta login
   * (`auth`). Chamada no máximo uma vez por spawn; nunca num spawn sem
   * retomada nem no reanexo a um PTY vivo. `reference` é a conversa que esse
   * spawn tentou retomar, para o registro da falha não depender do que o nó
   * guarda no momento da chamada.
   */
  onResumeFailure?: (reason: AgentResumeFailure['reason'], reference: AgentSessionReference) => void
  /** Render-time total; never persisted in the canvas node. */
  terminalCount?: number
  /** Render-time Modo Performance flag; never persisted in the canvas node. */
  performanceMode?: boolean
}

type Session = {
  id: string
  ptySessionId: string
  terminal: Terminal
  fitAddon: FitAddon
  listeners: Set<SessionListener>
  snapshot: SessionSnapshot
  idleTimer: ReturnType<typeof setTimeout> | null
  offData: () => void
  offExit: () => void
  offSession: () => void
  /** Artefatos de contexto que o agente tentou ler e ainda não conseguiu. */
  contextReadFailures: Set<string>
  /** Arquivos de contexto gravados para esta sessão que o agente ainda não leu. */
  contextUnread: Set<string>
  disposed: boolean
  startedAt: number
  receivedOutput: boolean
  /** Logical line feeds received; used only to explain visual rollover. */
  outputLineCount: number
  /**
   * A CLI já desenhou algo, não apenas emitiu bytes.
   *
   * Uma CLI de tela cheia começa mandando só sequências de escape (cursor,
   * modos do terminal, alt-screen) que não mudam nada na tela. Tratar esses
   * bytes como "a CLI começou" fazia a espera por silêncio terminar antes de
   * existir qualquer prompt: o relógio do silêncio nunca era reiniciado, então
   * "quieto há 500 ms" já era verdade no primeiro byte.
   */
  paintedOutput: boolean
  pendingWrites: number
  /** Marcas d'água do que o xterm ainda não processou (pausa/retoma o PTY). */
  flow: FlowControl
  pendingExit?: { exitCode: number; signal?: number }
  /** Já existe uma microtarefa agendada para ler a tela depois desta fatia. */
  outputFlushQueued: boolean
  /** Avança a cada `finishExit`: invalida a leitura agendada antes do exit. */
  outputFlushGeneration: number
  command?: string
  /** Printable keystrokes typed since the last submit, to capture the prompt. */
  inputBuffer: string
  /** Programmatic insertions (enviadas ou só digitadas) waiting for the Enter from xterm. */
  pendingPromptInsertions: PromptInsertion[]
  /** Metadata for the startup context before it reaches the PTY. */
  initialTextInsertion?: PromptInsertion
  /** Last insertion acknowledged by the PTY. */
  lastPromptInsertion?: PromptInsertion
  /**
   * O texto que o Ctrl+A destacou na linha de entrada.
   *
   * Guardado para que o Backspace só apague a linha quando a seleção ainda for
   * aquela — uma seleção feita com o mouse no meio do histórico não pode virar
   * um comando de limpar a entrada.
   */
  selectedInput?: {
    /** Texto que o xterm destacou, usado para confirmar que ele ainda está ativo. */
    selection: string
    /** Texto digitado sem o prompt nem a moldura que a CLI desenha. */
    text: string
    /**
     * Quantas linhas visuais do buffer a seleção ocupou.
     *
     * É o que decide quantas vezes `Ctrl+U` precisa se repetir para apagar a
     * entrada inteira — uma por linha visual, não uma por quebra lógica
     * (`\n`), porque é a linha visual que o composer da CLI desenha e é nela
     * que o `Ctrl+U` age.
     */
    visualLineCount: number
  }
  /** Buffer signature at the last idle check, to ignore in-place UI redraws. */
  lastSignature: string
  /** When output last changed the buffer in a meaningful way. */
  lastMeaningfulAt: number
  args: string[]
  /** Argumentos pedidos ao store, antes de `dropRepeatedYoloFlags` mexer neles. */
  requestedArgs: string[]
  /** Flags de yolo repetidas que o store descartou neste spawn (para o diagnóstico). */
  droppedYoloFlags: string[]
  /** Relógio deste processo: `startedAt` vem do bloco e pode ser de uma execução antiga. */
  spawnedAt: number
  initialText?: string
  rawInitialText?: string
  /** Arquivos que o `initialText` referencia, até o PTY aceitar a escrita. */
  initialTextArtifactNames: string[]
  sourceLabel?: string
  agentSession?: AgentSessionReference
  /**
   * A conversa que o `onSession` DESTE processo reportou — ao contrário de
   * `agentSession`, que nasce da referência restaurada. Só ela prova em que
   * pasta a CLI rodou de fato (ver o relançamento do Codex em `finishExit`).
   */
  liveAgentSession?: AgentSessionReference
  /** Vigia da saída inicial de um spawn de retomada; ver `watchResumeOutcome`. */
  resumeWatch?: ResumeWatch
  /** Falha de retomada reconhecida neste spawn; o relançamento não a repete. */
  detectedResumeFailure?: AgentResumeFailure
  /** Serializes programmatic deliveries so file creation cannot reorder prompts. */
  sendChain: Promise<void>
  initialTextTimer: ReturnType<typeof setTimeout> | null
  /** Reconferência de que o prompt inicial foi submetido, não só digitado. */
  submitRetryTimer: ReturnType<typeof setTimeout> | null
  /** Reconferência de que o texto de contexto chegou na linha de entrada. */
  contextRetryTimer: ReturnType<typeof setTimeout> | null
  initialTextSent: boolean
  /**
   * Alguém já escreveu nesta entrada depois de nós (o usuário digitando, um
   * aviso de renomeação). A partir daí a linha é dele: reescrever contexto ali
   * atropelaria o que ele está montando.
   */
  inputTouched: boolean
  /** The paste interceptor is bound to the xterm element, which outlives attach. */
  imagePasteBound: boolean
  /** O interceptador de clique-arrastar é ligado ao elemento do xterm, como o de colar imagem. */
  mouseSelectionBound: boolean
  hoveredLink?: string
  /**
   * Onde o ponteiro estava sobre o link. O menu aberto pela tecla de menu não
   * traz posição de ponteiro, e nasce aqui. (Shift+F10 não serve no terminal:
   * o xterm entrega o F10 à CLI, que tem uso para ele.)
   */
  hoveredLinkPoint?: LinkChooserAnchor
  /**
   * Onde o último `mousedown` do botão principal aconteceu no terminal.
   *
   * O xterm ativa um link no `mouseup` sempre que o botão desceu e subiu sobre
   * o mesmo link, inclusive depois de um Ctrl+arrastar que só queria
   * selecionar parte da URL. Comparar este ponto com o do `mouseup` é o que
   * separa o arrasto do clique (ver `linkEvents.activate`).
   */
  linkGestureOrigin?: PointerPosition
  offLinkContextMenu?: () => void
  /** Encerra um gesto de mouse retido e solta os listeners do documento. */
  offMouseSelection?: () => void
  /** A barra de rolagem do app, no elemento do xterm (Claude e Codex em tela cheia). */
  scrollbar?: AgentScrollbar
  fileDropBound: boolean
  /**
   * Quando uma imagem foi colada por aqui pela última vez.
   *
   * Colar imagem chega por dois caminhos — o evento `paste` e a tecla Ctrl+V —
   * e qual deles dispara depende de plataforma e do que está na área de
   * transferência. Se os dois dispararem para a mesma colagem, o arquivo seria
   * salvo duas vezes e o caminho digitado duas vezes.
   */
  lastImagePasteAt: number
  /**
   * Saída recente lida pelas varreduras de tela de aceite (confiança do Codex;
   * aviso do modo yolo e confiança do Claude), uma janela só para as três.
   */
  acceptScreenWindow: RollingText
  /**
   * A linha de entrada da CLI apareceu sem tela de decisão: as telas de aceite
   * só vêm antes dela, então as varreduras param (`trackReplRecognized`).
   */
  replRecognized: boolean
  codexTrustHandled: boolean
  /** Últimos bytes de saída do Codex, para reconhecer na saída do processo
   * (`finishExit`) se ele acabou de se auto-atualizar. Só é lida no fim. */
  codexUpdateWindow: RollingText
  /** Abertura do Codex 0.158+, que desenha um compositor provisório; ver `isCodexStillStarting`. */
  codexStartup: CodexStartupState
  /** Último relato do registro raiz do OSC 7501; `undefined` enquanto a CLI não fala o protocolo. */
  programStatus?: { state: ProgramState; kind?: ProgramBlockKind; progress?: number; title?: string; msg?: string }
  /** O `pty.spawn` já respondeu: antes disso não se sabe se a saída é replay de um PTY vivo. */
  spawnSettled: boolean
  /**
   * Sondagens do OSC 7501 vistas antes de o spawn responder: se o PTY era um
   * processo vivo (`reused`), elas são o replay do buffer e não se respondem.
   * `Early` conta as que chegaram; `Deferred`, as que o xterm já leu e esperam
   * a decisão; `ToSkip`, as que ainda serão lidas e devem ser ignoradas.
   */
  probesEarly: number
  probesDeferred: number
  probesToSkip: number
  titleWorkingAt?: number
  claudeBypassHandled: boolean
  claudeTrustHandled: boolean
  /** Opções de lançamento originais, guardadas para relançar sozinho após um
   * auto-update do Codex — ver `finishExit`. `startedAt` não entra: um
   * relançamento sempre ganha um relógio novo. */
  launchOptions: SessionOptions
}

/**
 * Estado da vigia de um spawn que subiu com argumentos de retomada.
 *
 * O `onData` é assinado antes do `spawn`, e o reanexo a um PTY vivo reenvia o
 * buffer antigo por ele: uma falha que apareça antes de o spawn responder
 * pode ser só o eco de um processo anterior. Por isso ela fica em `pending`
 * até o spawn confirmar que subiu um processo novo (`confirmed`), e é
 * descartada se ele for um reanexo.
 */
type ResumeWatch = {
  detector: ResumeOutcomeDetector
  /** A conversa que os argumentos deste spawn pediram. */
  reference: AgentSessionReference
  startedAt: number
  confirmed: boolean
  pending?: AgentResumeFailure['reason']
}

/**
 * O que o store sabe da abertura de um Codex.
 *
 * Desde o 0.158 o Codex desenha o compositor enquanto ainda inicializa e só
 * depois decide se mostra uma tela protegida (confiança na pasta, login,
 * migração de modelo). Antes dela, descarta o que foi digitado e espera a
 * entrada ficar quieta por 1 s. Com o contexto digitado no compositor
 * provisório essa espera estourava, e o Codex saía com "timed out discarding
 * buffered terminal input". Na tela os dois compositores são iguais; o que o
 * chat de verdade tem a mais é o título da janela (OSC 0/2) e, desde o
 * 0.163, o estado do programa (OSC 7501). O provisório não emite nenhum dos dois.
 */
type CodexStartupState = {
  /** O chat de verdade já abriu: veio o OSC 7501 ou um título depois do compositor. */
  chatOpened: boolean
  /**
   * O compositor já apareceu na tela alguma vez. Só um título que chega depois
   * disso é do Codex: no Windows o ConPTY repassa o título do console (o
   * `cmd.exe`) antes de a CLI desenhar qualquer coisa.
   */
  composerSeen: boolean
  /** Último título recebido, para a repetição do mesmo título não contar. */
  lastTitle?: string
  /** Versão lida do cabeçalho; `undefined` enquanto ele não aparece. */
  version?: string
}

/** Estado do programa que o Codex 0.163+ emite: `ESC ] 7501 ; state=idle:app=codex`. */
const CODEX_PROGRAM_STATUS_OSC = 7501
/** Começo da sondagem do OSC 7501, para contar as que chegam antes do spawn responder. */
const PROGRAM_STATUS_PROBE = '\x1b]7501;?'

/**
 * Conta quebras de linha sem alocar: roda em todo pedaço de saída de todo
 * terminal, e o `match(/\n/g)` anterior criava um array por pedaço só para
 * ler o tamanho dele.
 */
export function countLineFeeds(data: string): number {
  const text = String(data)
  let count = 0
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) {
    count += 1
  }
  return count
}

function readScrollbackStatus(
  terminal: Terminal,
  outputLines: number,
  previous?: TerminalScrollbackStatus,
): TerminalScrollbackStatus {
  const limit = Math.max(0, Math.floor(Number(terminal.options.scrollback) || 0))
  // O histórico mora no buffer normal: a tela alternativa (apps de tela cheia,
  // o Claude Code por padrão) nunca tem scrollback, então medir o buffer ativo
  // dava 24 linhas nela e escondia o que o normal já tinha acumulado.
  const retainedRows = terminal.buffer.normal.length

  return {
    retainedRows,
    outputLines,
    limit,
    ...describeTerminalScrollbackUsage({
      retainedRows,
      rows: terminal.rows,
      limit,
      alreadyTruncated: previous?.limit === limit && previous.historyTruncated,
    }),
    replayLimitChars: TERMINAL_REPLAY_BUFFER_CHARS,
    // O corte da retomada e a saída descartada são deste xterm: valem até ele ser recriado.
    ...(previous?.replayTruncated ? { replayTruncated: true } : {}),
    ...(previous?.droppedOutputChars ? { droppedOutputChars: previous.droppedOutputChars } : {}),
  }
}

/**
 * Owns terminal sessions independently of any React component, so a terminal
 * keeps running while its card is collapsed. The xterm DOM element is moved
 * (attach/detach) between the collapsed preview and the expanded drawer rather
 * than re-created, so scrollback and the live process survive.
 */
/** O pouco do interior do xterm 6 que `seguirJanela` precisa ajustar ao mudar de janela. */
type XtermPorDentro = {
  _document?: Document
  _coreBrowserService?: { window?: Window }
  _renderService?: { _renderDebouncer?: { _animationFrame?: number } }
}

export class TerminalSessionStore {
  private sessions = new Map<string, Session>()
  private listeners = new Map<string, Set<SessionListener>>()
  /** Quem relê a tela a cada redesenho (a Leitura); sobrevive ao Reiniciar. */
  private outputListeners = new Map<string, Set<() => void>>()
  private allListeners = new Set<() => void>()
  /** Immutable cache used by React's external-store subscription. */
  private snapshots: Record<string, SessionSnapshot> = {}
  /** Survives `remove()`, so a restart's fresh session gets a new generation. */
  private generations = new Map<string, number>()
  /**
   * Um ouvinte `pty:data` por ponte, não um por sessão — ver
   * `pty-event-router.ts`. Indexado pela própria ponte para continuar certo
   * se `window.felixo.pty` for trocado (testes, recarga do preload).
   */
  private ptyDataRouters = new WeakMap<object, PtyEventRouter<PtyDataEvent>>()
  private watchingContextReads = false

  private watchContextReads(): void {
    this.watchingContextReads ||= watchContextReads(this.sessions, (session, patch) => this.update(session, patch))
  }

  /**
   * Ends an exited/errored session and immediately re-creates it with the
   * same launch options — e.g. after a Codex login attempt closes the CLI,
   * so the user can retry without deleting and re-adding the terminal node.
   */
  restart(id: string, options: SessionOptions = {}): void {
    // O canvas segue com o pedido no bloco; quem sabe que ele já foi digitado é a sessão.
    const requestSent = this.sessions.get(id)?.launchOptions.requestSent
    const listeners = this.listeners.get(id)
    this.remove(id)
    if (listeners) {
      this.listeners.set(id, listeners)
    }
    this.ensure(id, requestSent ? withoutSentRequest(options) : options)
  }

  /** Returns the existing session for an id, creating it on first use. */
  ensure(id: string, options: SessionOptions = {}): void {
    if (this.sessions.has(id)) {
      return
    }

    this.watchContextReads()

    const pty = window.felixo?.pty
    let createdSession: Session | null = null
    // Os dois caminhos de link — texto que parece URL (WebLinksAddon) e
    // hyperlink OSC 8 (`linkHandler`) — usam o mesmo gesto, a mesma dica e o
    // mesmo menu de destino. Sem `linkHandler`, o xterm abriria o OSC 8 com um
    // clique simples, um `confirm()` em inglês e um `window.open()` sem
    // política.
    const linkEvents = {
      activate: (event: MouseEvent, text: string) => {
        // A plataforma entra no gesto porque, no macOS, Ctrl+clique é o clique
        // secundário: o menu já foi pedido pelo `contextmenu` do mousedown, e
        // este mouseup com Ctrl o pediria de novo (ver `hasTerminalLinkModifier`).
        if (!createdSession || !isTerminalLinkGesture(event, isMacPlatform(window.navigator))) return
        // Ctrl+arrastar dentro de uma URL é seleção, não pedido de abrir: o
        // xterm ativa o link no mouseup mesmo assim. O critério é o gesto ter
        // andado, e não existir seleção — ver `isTerminalLinkDragGesture` para
        // o Ctrl+clique legítimo que `hasSelection()` recusava.
        if (isTerminalLinkDragGesture(createdSession.linkGestureOrigin, event)) return
        // O gesto nunca abre o link: pergunta para onde, com o destino escrito.
        this.openLinkChooserFor(createdSession, text, { x: event.clientX, y: event.clientY })
      },
      hover: (event: MouseEvent, text: string) => {
        if (!createdSession) return
        createdSession.hoveredLink = text
        createdSession.hoveredLinkPoint = { x: event.clientX, y: event.clientY }
        if (createdSession.terminal.element) {
          createdSession.terminal.element.title = describeTerminalLinkHover(text)
        }
      },
      leave: () => {
        if (!createdSession) return
        // Sem limpar, um clique direito longe do link ainda abriria o menu dele.
        createdSession.hoveredLink = undefined
        createdSession.hoveredLinkPoint = undefined
        if (createdSession.terminal.element) {
          createdSession.terminal.element.title = ''
        }
      },
    }
    const terminal = new Terminal({
      convertEol: false,
      // `true` não abre nada a mais: só impede o xterm de descartar em silêncio
      // o OSC 8 com `file:`/`vscode:`. Com `false`, esse link sumia sem dica,
      // sem menu e sem "Copiar link". Assim ele aparece, a dica diz por que foi
      // recusado e o menu oferece só copiar: a política web do menu recusa
      // esses esquemas.
      linkHandler: { ...linkEvents, allowNonHttpProtocols: true },
      // O destaque das ocorrências da busca usa `registerDecoration`, API proposta do xterm.
      allowProposedApi: true,
      cursorBlink: true,
      // A canvas with 10+ terminals gets the compact candidate. The decision is
      // made once per xterm: changing this option later would discard old rows.
      scrollback: terminalScrollbackForSessionCount(
        options.terminalCount ?? this.sessions.size + 1,
        'adaptive',
        options.performanceMode,
      ),
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 13,
      theme: {
        background: '#0b0f14',
        // O cinza de fábrica da barra (20%) some neste fundo; os mesmos tons de `.felixo-agent-scrollbar`.
        scrollbarSliderBackground: 'rgba(255, 255, 255, 0.34)',
        scrollbarSliderHoverBackground: 'rgba(255, 255, 255, 0.5)',
        scrollbarSliderActiveBackground: 'rgba(255, 255, 255, 0.65)',
      },
      // A seleção de mouse deste app força Option no macOS para vencer o
      // "mouse tracking" das CLIs de tela cheia (ver terminal-mouse-selection.ts).
      // Sem esta opção, Option-arrastar cairia no modo de seleção em coluna do
      // xterm.js em vez de selecionar o texto normalmente; com ela, o próprio
      // xterm.js neutraliza esse modo quando Option está forçando seleção.
      macOptionClickForcesSelection: true,
      // O mesmo Option forçado dispararia "mover o cursor da CLI para onde
      // cliquei" num clique rápido sem arrastar — comportamento do xterm.js
      // que este app não pediu e que confundiria quem só queria clicar.
      altClickMovesCursor: false,
    })
    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    // No máximo uma vez por quadro, depois do parse: a Leitura relê a tela.
    // O `dispose` do terminal solta este ouvinte junto.
    terminal.onWriteParsed(() => this.notifyOutput(id))
    // Antes do WebLinksAddon de propósito: no xterm, o primeiro provedor que
    // acha link na posição vence. Este só responde por URL que a TUI de um
    // agente quebrou em várias linhas com recuo (ver
    // `terminal-spanning-url-links.ts`); onde ele não acha nada, o addon segue
    // valendo. Mesmo gesto, mesma dica e mesmo menu de destino.
    terminal.registerLinkProvider({
      provideLinks: (bufferLineNumber, callback) => {
        const buffer = terminal.buffer.active
        const links = findSpanningUrlLinks(
          {
            cols: terminal.cols,
            length: buffer.length,
            row: (index) => {
              const line = buffer.getLine(index)
              return line ? { text: line.translateToString(true) } : null
            },
          },
          bufferLineNumber - 1,
        )
        callback(
          links.length === 0
            ? undefined
            : links.map((link) => ({
                range: link.range,
                text: link.url,
                activate: (event: MouseEvent, text: string) => linkEvents.activate(event, text),
                hover: (event: MouseEvent, text: string) => linkEvents.hover(event, text),
                leave: () => linkEvents.leave(),
              })),
        )
      },
    })
    terminal.loadAddon(
      new WebLinksAddon(linkEvents.activate, {
        hover: linkEvents.hover,
        leave: linkEvents.leave,
        // A padrão do addon cortava `Rust_(…)` e ignorava `Https://`.
        urlRegex: TERMINAL_URL_REGEX,
      }),
    )

    const generation = (this.generations.get(id) ?? 0) + 1
    this.generations.set(id, generation)

    const resumeFailure = isAgentResumeFailure(options.resumeFailure) ? options.resumeFailure : undefined
    const resumeArgs = options.resumeAgentSession
      ? buildAgentResumeArgs(
          options.command,
          options.args ?? [],
          options.cwd,
          options.agentSession,
          options.accountId,
          resumeFailure,
          options.cliVersion,
        )
      : undefined
    // Rede de segurança: o Codex recusa subir com duas flags de yolo antes do
    // subcomando, e o bloco nasceria "encerrado". Vale para o lançamento comum e
    // para a retomada (`resume <flags> <id>`), que passam por aqui.
    const requestedArgs = resumeArgs ?? options.args ?? []
    const { args: launchArgs, removed: droppedYoloFlags } = dropRepeatedYoloFlags(
      options.command,
      requestedArgs,
    )
    // Só um spawn que sobe DE FATO com argumentos de retomada tem uma
    // resposta de retomada para vigiar; `buildAgentResumeArgs` já garantiu
    // que a referência é válida quando devolveu argumentos. O detector recebe
    // o ID pedido: "conversa não existe" só vale com ESTE ID na linha, e não
    // com o de outra conversa que o histórico redesenhado mostre.
    const resumeWatch: ResumeWatch | undefined =
      resumeArgs && options.agentSession
        ? {
            detector: createResumeOutcomeDetector({
              sessionId: options.agentSession.sessionId,
              provider: options.agentSession.provider,
            }),
            reference: options.agentSession,
            startedAt: Date.now(),
            confirmed: false,
          }
        : undefined

    const session: Session = {
      id,
      // The id must survive renderer HMR, navigation to Chat and a drawer
      // remount. The Electron process uses it to reattach instead of spawning
      // a second CLI in the same project.
      ptySessionId: ptySessionIdForNode(id),
      terminal,
      fitAddon,
      listeners: this.listeners.get(id) ?? new Set(),
      snapshot: {
        activity: 'starting',
        previewLines: [],
        scrollback: readScrollbackStatus(terminal, 0),
        generation,
      },
      idleTimer: null,
      offData: () => {},
      offExit: () => {},
      offSession: () => {},
      contextReadFailures: new Set(),
      contextUnread: new Set(),
      disposed: false,
      startedAt: options.startedAt ?? Date.now(),
      receivedOutput: false,
      outputLineCount: 0,
      paintedOutput: false,
      pendingWrites: 0,
      flow: createFlowControl((paused) => {
        void window.felixo?.pty?.flow?.({ sessionId: ptySessionIdForNode(id), paused })
      }),
      outputFlushQueued: false,
      outputFlushGeneration: 0,
      command: options.command,
      inputBuffer: '',
      pendingPromptInsertions: [],
      initialTextInsertion: undefined,
      lastPromptInsertion: undefined,
      lastSignature: '',
      lastMeaningfulAt: Date.now(),
      args: [...launchArgs],
      requestedArgs: [...requestedArgs],
      droppedYoloFlags,
      spawnedAt: Date.now(),
      initialText: undefined,
      rawInitialText: options.initialText,
      initialTextArtifactNames: [],
      sourceLabel: options.sourceLabel,
      agentSession: isAgentSessionReference(options.agentSession)
        ? options.agentSession
        : undefined,
      liveAgentSession: undefined,
      resumeWatch,
      detectedResumeFailure: undefined,
      sendChain: Promise.resolve(),
      initialTextTimer: null,
      submitRetryTimer: null,
      contextRetryTimer: null,
      initialTextSent: false,
      inputTouched: false,
      imagePasteBound: false,
      mouseSelectionBound: false,
      hoveredLink: undefined,
      linkGestureOrigin: undefined,
      fileDropBound: false,
      lastImagePasteAt: 0,
      acceptScreenWindow: createRollingText(ACCEPT_SCREEN_BUFFER_LIMIT),
      replRecognized: false,
      codexTrustHandled: false,
      codexUpdateWindow: createRollingText(ACCEPT_SCREEN_BUFFER_LIMIT),
      codexStartup: { chatOpened: false, composerSeen: false },
      spawnSettled: false,
      probesEarly: 0,
      probesDeferred: 0,
      probesToSkip: 0,
      claudeBypassHandled: false,
      claudeTrustHandled: false,
      launchOptions: options,
    }
    createdSession = session
    this.listeners.set(id, session.listeners)
    this.sessions.set(id, session)
    this.snapshots = { ...this.snapshots, [id]: session.snapshot }
    this.notifyAll()
    // Terminal novo (primeiro spawn ou Reiniciar): quem lia o antigo relê.
    this.notifyOutput(id)

    if (!pty) {
      this.update(session, { activity: 'error', message: translate('agentes.terminal.semPonte') })
      return
    }

    this.watchProgramStatus(session)
    if (session.command === 'codex') {
      this.watchCodexStartup(session)
    }

    session.offData = this.routePtyData(pty, session.ptySessionId, (event) => {
      if (event.sessionId === session.ptySessionId) {
        session.receivedOutput ||= event.data.length > 0
        if (!session.spawnSettled && event.data.includes(PROGRAM_STATUS_PROBE)) {
          session.probesEarly += event.data.split(PROGRAM_STATUS_PROBE).length - 1
        }
        session.outputLineCount += countLineFeeds(event.data)
        this.scanAcceptScreens(session, event.data)
        this.trackCodexUpdateBanner(session, event.data)
        this.watchResumeOutcome(session, event.data)
        this.writeOutput(session, event.data)
      }
    })

    session.offExit = pty.onExit((event) => {
      if (event.sessionId !== session.ptySessionId) {
        return
      }
      this.clearIdleTimer(session)
      if (session.pendingWrites > 0) {
        session.pendingExit = event
        return
      }
      this.finishExit(session, event)
    })

    session.offSession =
      pty.onSession?.((event) => {
        if (event.ptySessionId !== session.ptySessionId || !isAgentSessionReference(event)) {
          return
        }
        session.agentSession = event
        session.liveAgentSession = event
        options.onAgentSession?.(event)
        this.notifyAll()
      }) ?? (() => {})

    // Shift+Enter inserts a newline instead of submitting. xterm sends plain
    // CR ('\r') for both Enter and Shift+Enter, so the agent CLI can't tell
    // them apart. We intercept Shift+Enter here and send a bare LF ('\n'),
    // which Claude Code treats as "new line, don't send" (CR is "send").
    // Returning false stops xterm's default handling so it doesn't also emit a
    // CR via onData, which would submit.
    terminal.attachCustomKeyEventHandler((event) => {
      // Ver `isComposingKeyEvent`: sair antes de qualquer atalho, sem tocar em
      // nada, deixa o xterm.js tratar sozinho um acento composto ou IME em
      // andamento.
      if (isComposingKeyEvent(event)) {
        return true
      }
      if (event.type === 'keydown') {
        // Tecla de verdade, vinda do teclado: daqui em diante a linha de entrada
        // tem dono. É o sinal mais confiável para isso — ao contrário do
        // `onData`, nada além de uma pessoa gera keydown.
        session.inputTouched = true
      }
      if (isNewlineShortcut(event)) {
        // Só escrevemos no keydown — isNewlineShortcut também reconhece o
        // keypress que o xterm.js dispara logo depois (ver o porquê no
        // próprio módulo), e escrever nos dois duplicaria o '\n'.
        if (event.type === 'keydown') {
          void pty.write({ sessionId: session.ptySessionId, data: '\n' })
        }
        return false
      }
      // Ctrl+A: selecionar o que foi escrito na linha de entrada.
      //
      // No terminal essa tecla é o `0x01` — "ir para o começo da linha" — e não
      // existe seleção de texto numa linha de PTY. O que existe é a seleção do
      // xterm, a mesma do mouse, que o Ctrl+C já copia: é ela que destacamos,
      // do fim do prompt até o cursor. Com a entrada vazia (ou numa linha sem
      // prompt) não há o que destacar e a tecla segue crua, preservando o gesto
      // de sempre onde ele não atrapalha.
      if (isSelectInputShortcut(event)) {
        // `false` engole a tecla quando houve seleção; `true` deixa o `0x01`
        // seguir para o PTY quando não havia nada escrito.
        return !this.selectTypedInput(session)
      }
      // Backspace com essa seleção ativa apaga a linha inteira — sem isso, o
      // Ctrl+A destacaria um texto que ninguém consegue apagar de uma vez, que
      // era exatamente a queixa de origem.
      if (isDeleteSelectionKey(event) && this.hasTypedInputSelection(session)) {
        const clearSequence = buildClearInputSequence(session.selectedInput?.visualLineCount ?? 1)
        void pty.write({ sessionId: session.ptySessionId, data: clearSequence })
        session.terminal.clearSelection()
        session.selectedInput = undefined
        return false
      }
      // Ctrl+C dentro do terminal é o `0x03`: `SIGINT` para a CLI do agente, que
      // interrompe o turno (e encerra a sessão no segundo aperto seguido). Com
      // texto selecionado a intenção é copiar, e é isso que atendemos aqui,
      // devolvendo `false` para o PTY não receber o sinal. Sem seleção a tecla
      // segue intacta: interromper com Ctrl+C é o gesto padrão de terminal.
      const copyDecision = decideCopyShortcut(event, terminal.hasSelection())
      if (copyDecision === 'copy') {
        void this.copySelection(session)
        return false
      }
      if (copyDecision === 'passthrough') {
        return true
      }
      // Ctrl+V (Cmd+V no macOS) com imagem na área de transferência não gera
      // evento `paste` nenhum — ver `pasteClipboardImageFromOs`. A tecla, essa,
      // chega, e é por ela que a colagem é atendida.
      //
      // `false` impede o xterm de mandar o ^V (0x16) para o PTY. Sem isso a
      // tecla é atendida duas vezes: por nós e pela própria CLI, para quem lê a
      // área de transferência sozinha — o Codex lê, com biblioteca nativa e sem
      // depender de `xclip`, e anexava a mesma imagem de novo (`[Image #1]
      // [Image #2]` por um único Ctrl+V). Colar texto não depende do ^V: quem
      // cola é o evento `paste`, que continua nascendo normalmente.
      if (isImagePasteShortcut(event)) {
        void this.pasteClipboardImageFromOs(session)
        return false
      }
      return true
    })

    // Keyboard → PTY. We also track what's typed so we can surface the last
    // submitted prompt. The PTY is raw, so we reconstruct the current line:
    // accumulate printable chars, handle backspace, and on CR (Enter = submit)
    // commit the buffer as the last prompt. Shift+Enter sends LF via the custom
    // handler above and never reaches here, so it correctly keeps building.
    terminal.onData((data) => {
      // O Enter da pessoa envia um prompt que o app só digitou: a identidade dele vai junto, para o
      // registro de sessões. O que o app já enviou levou a identidade na própria escrita.
      const pending = data.includes('\r') ? session.pendingPromptInsertions[0] : undefined
      void pty.write({
        sessionId: session.ptySessionId,
        data,
        ...(pending && !pending.autoSubmit ? { insertion: toPromptInsertionMetadata(pending) } : {}),
      })

      // O `onData` do xterm carrega duas coisas diferentes: o que a pessoa
      // digita e as respostas que o próprio terminal dá às perguntas da CLI
      // (atributos do dispositivo, foco), que chegam como sequência de escape
      // durante o boot. Tratar essas respostas como digitação fazia o store
      // acreditar que a linha de entrada já tinha dono — e, antes disso, colava
      // o texto da resposta (`[?1;2c`) no início do prompt mostrado no card.
      if (data.startsWith('\x1b')) {
        return
      }

      session.inputTouched = true
      this.trackTypedInput(session, data)
    })

    if (droppedYoloFlags.length > 0) {
      this.logLaunch(session, 'warn', 'terminal-launch:args-normalized', {
        requestedArgs: session.requestedArgs,
        launchArgs: session.args,
        removed: droppedYoloFlags,
      })
    }

    void pty
      .spawn({
        sessionId: session.ptySessionId,
        command: options.command,
        args: launchArgs,
        cwd: options.cwd,
        cols: terminal.cols || 80,
        rows: terminal.rows || 24,
        reuseExisting: true,
        fallbackCommand: options.fallbackCommand,
        keepShellOpen: options.keepShellOpen,
        classicScreen: shouldUseClassicScreen(options.command, loadClaudeTerminalScroll()),
        accountId: options.accountId,
        ...(options.responsible ? { responsible: options.responsible } : {}),
        ...(options.notionConnectionId ? { notionConnectionId: options.notionConnectionId } : {}),
        ...(options.githubSessionChoice ? { githubSessionChoice: options.githubSessionChoice } : {}),
        ...(options.mcpIds?.length ? { mcpIds: options.mcpIds } : {}),
        ...(options.confirmRisky ? { confirmRisky: true } : {}),
        ...(options.systemRecipesOnly ? { systemRecipesOnly: true } : {}),
        providerId: options.providerId,
        ...(options.sourceLabel ? { blockRole: options.sourceLabel } : {}),
        ...(options.accountMode ? { accountMode: options.accountMode } : {}),
        ...(options.chainTicket ? { chainTicket: options.chainTicket } : {}),
      })
      .then((result) => {
        if (session.disposed) {
          return
        }
        // Só `result.ok` decide se o spawn deu certo. A checagem de
        // `activity === 'starting'` mora no ramo de erro, e não aqui: o
        // `onData` é assinado antes do `spawn`, então a CLI pode pintar a
        // primeira tela — e levar a sessão para 'working' — antes desta
        // promise resolver. No Windows o ConPTY ganha essa corrida quase
        // sempre, e o spawn bem-sucedido era marcado como erro, o que ainda
        // impedia `scheduleInitialText` de enviar o texto inicial.
        session.spawnSettled = true
        if (result?.ok && result.reused) {
          // Reanexo: a sondagem que veio no replay já foi respondida há muito tempo.
          session.probesToSkip = session.probesEarly - session.probesDeferred
        } else if (session.probesDeferred > 0) {
          this.answerProgramProbe(session)
        }
        session.probesEarly = 0
        session.probesDeferred = 0
        if (result?.ok) {
          if (session.launchOptions.chainTicket) {
            session.launchOptions = { ...session.launchOptions, chainTicket: undefined }
          }
          if (result.reused) {
            // The PTY already contains the original agent turn. Replaying the
            // initial instruction here would submit a duplicate task after a
            // renderer reload, which was the development reset bug.
            this.markInitialTextSent(session)
            this.clearInitialTextTimer(session)
            // Reanexo não é retomada: o processo vivo já respondeu à retomada
            // dele há muito tempo, e o que chegou até aqui foi o eco do buffer.
            session.resumeWatch = undefined
            if (result.replayTruncated) {
              // O xterm recriado só recebeu a cauda do replay: o aviso aponta o
              // Histórico arquivado da gaveta, onde está o começo.
              this.update(session, {
                scrollback: { ...readScrollbackStatus(session.terminal, session.outputLineCount), replayTruncated: true },
              })
            }
            this.markWorking(session)
            return
          }

          this.confirmResumeWatch(session)

          void this.prepareInitialText(session).then(() => {
            if (session.disposed) return

            // A CLI pode sair enquanto o contexto é gravado: o bloco continua encerrado e avisa,
            // e o que foi gravado depois da liberação do fim sai da pasta viva.
            if (session.snapshot.exitCode !== undefined) {
              this.update(session, unreadContextPatch(session))
              void window.felixo?.contextFiles?.release({ sessionId: session.ptySessionId })
              return
            }

            this.markWorking(session)

            // Nada de delay calculado para adivinhar quando a CLI está pronta:
            // o relógio só decide quando começar a olhar a tela. Quem libera a
            // escrita é a linha de entrada aparecer (`scheduleInitialText`), e
            // as telas de aceite que aparecem antes dela são respondidas pelos
            // observadores do stream de saída mais abaixo.
            this.scheduleInitialText(session, DEFAULT_INITIAL_TEXT_DELAY_MS)
          })
        } else {
          // Sem processo novo, não há retomada cuja resposta vigiar.
          session.resumeWatch = undefined
          if (session.snapshot.activity === 'starting') {
            // Uma sessão que já saiu de 'starting' teve seu estado definido por
            // algo mais recente (saída da CLI, exit, dispose); não o sobrescreve.
            this.update(session, {
              activity: 'error',
              message: result?.message ?? translate('agentes.terminal.falhaIniciar'),
            })
          }
        }
      })
      .catch((error: unknown) => {
        // O invoke rejeitou (IPC caído, handler que lançou): sem isto a sessão ficava em "starting" para sempre,
        // sem mensagem. Mesma regra do ramo de falha: não sobrescreve um estado mais recente.
        if (session.disposed) return
        session.spawnSettled = true
        session.resumeWatch = undefined
        if (session.snapshot.activity === 'starting') {
          this.update(session, {
            activity: 'error',
            message: error instanceof Error && error.message ? error.message : translate('agentes.terminal.falhaIniciar'),
          })
        }
      })
  }

  /** Mounts the session's terminal element into a container. */
  attach(id: string, container: HTMLElement): void {
    const session = this.sessions.get(id)
    if (!session) {
      // Bloco sem sessão (segurado, "aguardando escolha"): a gaveta reaproveita
      // o container, e ele ainda mostraria o xterm do bloco anterior — um
      // clique ou uma tecla ali iria para o PTY daquele bloco. Esvazia; quando
      // a sessão nascer, a troca de `generation` faz a gaveta anexar de novo.
      clearTerminalContainer(container)
      return
    }

    // The drawer reuses one container across sessions; clear any previously
    // mounted terminal element so switching cards doesn't stack terminals.
    clearTerminalContainer(container, session.terminal.element)

    if (!session.terminal.element) {
      session.terminal.open(container)
      marcarSemHistorico(session.terminal)
    } else if (session.terminal.element.parentElement !== container) {
      container.appendChild(session.terminal.element)
      this.seguirJanela(session.terminal)
    }

    this.bindLinkContextMenu(session)
    this.bindFileDrop(session)

    this.bindImagePaste(session)
    this.bindMouseSelection(session)
    this.bindScrollbar(session)
    this.fit(session)
  }

  /**
   * Quem hospeda o xterm vivo da sessão agora (o container da gaveta, do bloco
   * ou de uma janela auxiliar), ou null se não há sessão ou ele não está montado.
   * Cada xterm tem UM hospedeiro por vez.
   */
  hostOf(id: string): HTMLElement | null {
    return this.sessions.get(id)?.terminal.element?.parentElement ?? null
  }

  /**
   * Muda o xterm vivo de hospedeiro (de janela, inclusive) sem reiniciar nada:
   * é um `attach` que nunca esvazia o destino nem encerra a sessão, então o PID,
   * o histórico e a digitação continuam os mesmos. NUNCA chame `remove()` para
   * "trocar de janela": ele mata o PTY. Devolve false se a sessão não existe.
   */
  moveTo(id: string, container: HTMLElement): boolean {
    if (!this.sessions.has(id)) return false
    this.attach(id, container)
    return true
  }

  /**
   * Tira o xterm de uma janela que vai fechar sem ter para onde levá-lo: ele volta
   * ao documento principal, fora de qualquer encaixe. NUNCA feche uma janela com o
   * xterm dentro: apontando para uma janela destruída, ele derrubou o renderer.
   */
  release(id: string): void {
    const terminal = this.sessions.get(id)?.terminal
    if (!terminal?.element || terminal.element.ownerDocument === document) return
    document.adoptNode(terminal.element)
    this.seguirJanela(terminal)
  }

  /**
   * O xterm só passa a usar o relógio de animação, o monitor de DPR e os
   * observadores de outra janela quando `open()` é chamado de novo (num terminal
   * já aberto, só troca a janela). Sem isso o terminal destacado é desenhado pela
   * principal: com ela minimizada, a saída atrasava ~0,8 s (27/11/2026).
   */
  private seguirJanela(terminal: Terminal): void {
    const element = terminal.element
    if (!element?.ownerDocument.defaultView) return
    // Campos privados do xterm 6, conferidos contra o pacote em `xterm-documento.test.ts`.
    const core = (terminal as unknown as { _core?: XtermPorDentro })._core
    // O xterm registra o "soltar o botão" no documento da PRIMEIRA abertura: sem trocar, o clique numa TUI
    // com mouse começava na outra janela e nunca terminava.
    if (core?._document) core._document = element.ownerDocument
    const anterior = core?._coreBrowserService?.window
    terminal.open(element.parentElement ?? element)
    // O desenho espera o quadro pedido na janela anterior; se ela fechar antes, o id nunca é limpo e a saída
    // para de aparecer (digitar e clicar não mudam a tela). Cancela lá e pede de novo na janela nova.
    const debouncer = core?._renderService?._renderDebouncer
    if (debouncer?._animationFrame === undefined) return
    try {
      anterior?.cancelAnimationFrame(debouncer._animationFrame)
    } catch {
      // Janela já destruída: não há o que cancelar.
    }
    debouncer._animationFrame = undefined
    terminal.refresh(0, terminal.rows - 1)
  }

  private bindLinkContextMenu(session: Session): void {
    const element = session.terminal.element
    if (!element || session.offLinkContextMenu) return

    // Clique direito, toque longo ou a tecla de menu sobre um link: o mesmo
    // menu do Ctrl/Cmd+clique. Longe de um link, o terminal segue sem menu.
    const onContextMenu = (event: MouseEvent) => {
      const url = session.hoveredLink
      if (!url) return
      event.preventDefault()
      event.stopPropagation()
      const anchor =
        isKeyboardContextMenu(event as MouseEvent & { pointerType?: string }) && session.hoveredLinkPoint
          ? session.hoveredLinkPoint
          : { x: event.clientX, y: event.clientY }
      this.openLinkChooserFor(session, url, anchor)
    }
    element.addEventListener('contextmenu', onContextMenu)
    session.offLinkContextMenu = () => element.removeEventListener('contextmenu', onContextMenu)
  }

  /**
   * Pede o menu de destino para um link deste terminal. O bloco de origem é o
   * próprio terminal (a Página Web nasce ao lado dele, mesmo com o terminal
   * aberto na gaveta), e o foco volta para a entrada do xterm ao fechar.
   */
  private openLinkChooserFor(session: Session, url: string, anchor: LinkChooserAnchor): void {
    const textarea = session.terminal.textarea
    openLinkChooser({
      url,
      origin: 'terminal',
      anchor,
      sourceNodeId: session.id,
      returnFocus: textarea ?? null,
      documento: session.terminal.element?.ownerDocument,
    })
  }

  private bindFileDrop(session: Session): void {
    const element = session.terminal.element
    if (!element || session.fileDropBound) return

    session.fileDropBound = true
    const isFileDrag = (event: DragEvent) =>
      Boolean(
        Array.from(event.dataTransfer?.types ?? []).includes('Files') ||
          event.dataTransfer?.files.length,
      )
    const clearFeedback = () => element.classList.remove('felixo-terminal-drop-target')

    const onDragOver = (event: DragEvent) => {
      if (!isFileDrag(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      element.classList.add('felixo-terminal-drop-target')
    }
    const onDragLeave = (event: DragEvent) => {
      if (!element.contains(event.relatedTarget as Node | null)) {
        clearFeedback()
      }
    }
    const onDrop = (event: DragEvent) => {
      if (!isFileDrag(event)) return
      event.preventDefault()
      event.stopPropagation()
      clearFeedback()
      this.handleFileDrop(session.id, event.dataTransfer?.files ?? [])
    }

    element.addEventListener('dragover', onDragOver)
    element.addEventListener('dragleave', onDragLeave)
    element.addEventListener('drop', onDrop)
  }

  /** Insere referências no terminal exato do drop; nunca envia Enter. */
  handleFileDrop(id: string, files: Iterable<File>): void {
    const session = this.sessions.get(id)
    if (!session || session.disposed) return

    const reference = buildDroppedFileReference(
      files,
      (file) => window.felixo?.getFilePath?.(file) ?? '',
    )
    if (!reference.text) return

    this.typeIntoSession(session, reference.text)
    session.terminal.focus()
  }

  /**
   * Makes a plain Ctrl+V / Cmd+V carry images, not just text.
   *
   * xterm only knows how to paste text, and the agent CLIs that do accept an
   * image each use a different shortcut — and, on Linux, depend on `xclip` or
   * `wl-paste` being installed, which they usually are not. Intercepting the
   * paste here, before xterm sees it, saves the image alongside the other
   * attachments and types its path into the prompt. One shortcut, same result
   * on every OS and for every agent.
   */
  private bindImagePaste(session: Session): void {
    const element = session.terminal.element

    if (!element || session.imagePasteBound) {
      return
    }

    session.imagePasteBound = true

    // Capture phase: xterm listens on its inner textarea, so this runs first
    // and can stop an image from being pasted as the empty string it looks
    // like to a text-only handler. The listener needs no teardown — it lives on
    // the element, which `terminal.dispose()` destroys along with the session.
    element.addEventListener(
      'paste',
      (event) => {
        void this.handleImagePaste(session, event as ClipboardEvent)
      },
      { capture: true },
    )
  }

  /**
   * Decide, por gesto, quem fica com o mouse: a CLI (clique) ou a seleção
   * (arrasto) — ver `terminal-mouse-selection.ts` para o porquê de a decisão
   * não poder sair no `mousedown`.
   *
   * A fase de captura garante que este listener roda antes dos `mousedown` do
   * próprio xterm.js, que estão presos ao mesmo elemento em fase de bolha
   * (`CoreBrowserTerminal` os registra em `element`, um para o relatório de
   * mouse e outro para a seleção). Retemos o evento, esperamos o gesto se
   * revelar e então redisparamos o que for o caso. Os sintéticos passam de novo
   * por aqui, mas `shouldDeferMouseDown` os deixa seguir (`isTrusted: false`).
   */
  private bindMouseSelection(session: Session): void {
    const element = session.terminal.element

    if (!element || session.mouseSelectionBound) {
      return
    }

    session.mouseSelectionBound = true
    const isMac = isMacPlatform(window.navigator)

    // O `mousedown` retido, à espera de virar clique ou arrasto. Enquanto ele
    // existe, o gesto está indefinido e ninguém — nem a CLI, nem a seleção —
    // recebeu nada.
    let pendingDown: MouseEvent | null = null
    // O link da web em que o gesto retido começou: esse clique não vai à CLI.
    let pendingLink: string | undefined
    const openChooser = (url: string, anchor: LinkChooserAnchor): void => this.openLinkChooserFor(session, url, anchor)

    // O documento/janela onde o gesto começou: o xterm pode estar numa janela
    // auxiliar, e o `document` global é o da principal.
    let gestureDocument: Document | null = null
    const forget = (): void => {
      pendingDown = null
      const doc = gestureDocument ?? document
      doc.removeEventListener('mousemove', onDocumentMove, true)
      doc.removeEventListener('mouseup', onDocumentUp, true)
      ;(doc.defaultView ?? window).removeEventListener('blur', onWindowBlur)
    }

    // Andou o bastante: é arrasto. A seleção nasce ancorada em onde o gesto
    // COMEÇOU, não em onde o ponteiro está agora — senão os primeiros pixels
    // do arrasto ficariam de fora da seleção.
    function onDocumentMove(event: Event): void {
      const origin = pendingDown
      if (!origin || !exceedsDragThreshold(origin, event as MouseEvent)) {
        return
      }

      forget()
      redispatch(origin, 'mousedown', buildForcedSelectionEventInit(origin, isMac))
      // Se o ponteiro já saiu do elemento, o movimento original tem `document`
      // como alvo e o xterm.js não o verá. Reenviar o primeiro movimento ao
      // alvo do `mousedown` mantém a seleção ancorada e inicia o trecho que
      // ultrapassou o limiar.
      redispatch(origin, 'mousemove', buildReplayEventInit(event as MouseEvent))
    }

    // Soltou sem sair do lugar: é clique, e fora de um link a CLI precisa dele inteiro. O par
    // é devolvido na ordem original, sem modificador nenhum; o `mouseup` real
    // é engolido no lugar dele para o processo não receber duas soltas.
    function onDocumentUp(event: Event): void {
      const origin = pendingDown
      const up = event as MouseEvent
      if (!origin || up.button !== 0) {
        return
      }

      forget()
      event.preventDefault()
      event.stopImmediatePropagation()
      if (pendingLink) {
        // Com o mouse ligado, Claude Code e Codex abrem o link sozinhos ao receber o clique (o Codex, até o
        // simples). Quem decide é o menu do app; o clique simples só foca o terminal.
        session.terminal.focus()
        if (isTerminalLinkGesture(origin, isMac)) openChooser(pendingLink, { x: up.clientX, y: up.clientY })
        return
      }
      redispatch(origin, 'mousedown', buildReplayEventInit(origin))
      redispatch(origin, 'mouseup', buildReplayEventInit(up))
    }

    // A janela perdeu o foco no meio do gesto: não haverá `mouseup` para
    // fechá-lo. Descartar é melhor que deixar um gesto pendente que
    // transformaria o próximo movimento do ponteiro numa seleção fantasma.
    function onWindowBlur(): void {
      forget()
    }

    function redispatch(origin: MouseEvent, type: string, init: MouseEventInit): void {
      // Sem teste de classe: um terminal reiniciado numa janela auxiliar tem nós dela, que a principal não
      // reconhece como `EventTarget`, e o clique retido era descartado.
      origin.target?.dispatchEvent(new MouseEvent(type, init))
    }

    // Toque ou caneta: antes do `mousemove` que o Chromium sintetiza, move o
    // "mouse" para a célula vizinha, para o Linkifier do xterm consultar os
    // links na célula tocada mesmo que o mouse tenha parado nela por último
    // (ver `neighborCellClientX`). Capturado em `pointerdown`, que vem antes
    // dos eventos de mouse compatíveis.
    element.addEventListener(
      'pointerdown',
      (event) => {
        const pointer = event as PointerEvent
        const target = pointer.target
        if (pointer.pointerType === 'mouse' || !isElementNode(target) || target.closest('.xterm-hover')) {
          return
        }
        const screen = (element.querySelector('.xterm-screen') ?? element).getBoundingClientRect()
        if (screen.width === 0) return
        target.dispatchEvent(
          new MouseEvent('mousemove', {
            bubbles: true,
            clientX: neighborCellClientX(pointer.clientX, screen, session.terminal.cols),
            clientY: pointer.clientY,
          }),
        )
      },
      { capture: true },
    )

    element.addEventListener(
      'mousedown',
      (event) => {
        const mouseEvent = event as MouseEvent

        // Origem do gesto para o portão dos links (`linkEvents.activate`),
        // guardada antes de qualquer retenção e com ou sem mouse tracking: o
        // xterm ativa o link nos dois casos. O sintético que redisparamos
        // depois traz as coordenadas do original, então passar de novo por
        // aqui não muda o ponto.
        if (mouseEvent.button === 0) {
          session.linkGestureOrigin = { clientX: mouseEvent.clientX, clientY: mouseEvent.clientY }
        }

        const mouseTrackingActive = session.terminal.modes.mouseTrackingMode !== 'none'

        const link = session.hoveredLink
        const webLink =
          mouseTrackingActive && mouseEvent.button === 0 && link && isAllowedTerminalExternalLink(link) ? link : undefined
        // No macOS o Ctrl+clique não é retido (é o secundário, e o menu vem do `contextmenu`), mas
        // sobre um link também não pode chegar à CLI.
        if (webLink && isMac && mouseEvent.ctrlKey) {
          event.stopImmediatePropagation()
          return
        }

        if (
          !shouldDeferMouseDown(mouseEvent, mouseTrackingActive, isMac) ||
          xtermAlreadyForcesSelection(mouseEvent, isMac)
        ) {
          return
        }

        event.preventDefault()
        event.stopImmediatePropagation()

        pendingDown = mouseEvent
        pendingLink = webLink
        // No documento, e em captura: o gesto continua valendo se o ponteiro
        // sair do terminal, e a decisão precisa acontecer antes de qualquer
        // outro interessado no mesmo evento.
        const doc = (gestureDocument = element.ownerDocument ?? document)
        doc.addEventListener('mousemove', onDocumentMove, true)
        doc.addEventListener('mouseup', onDocumentUp, true)
        ;(doc.defaultView ?? window).addEventListener('blur', onWindowBlur)
      },
      { capture: true },
    )

    session.offMouseSelection = forget
  }

  private async handleImagePaste(
    session: Session,
    event: ClipboardEvent,
  ): Promise<void> {
    const clipboardData = event.clipboardData
    const image = findClipboardImage(clipboardData)

    if (!image && hasClipboardText(clipboardData)) {
      // Ordinary text: xterm's own paste still owns this.
      return
    }

    // Claim the event before the first `await`. Afterwards the paste has
    // already happened and preventing it is too late.
    event.preventDefault()
    event.stopPropagation()

    if (!image) {
      // Nem imagem no evento, nem texto. Alguns ambientes — a ferramenta de
      // captura do Linux Mint entre eles — publicam o bitmap num formato que o
      // renderer nunca enxerga, mas a leitura nativa acha.
      await this.pasteClipboardImageFromOs(session)
      return
    }

    if (!this.claimImagePaste(session)) {
      return
    }

    const saved = await window.felixo?.files?.saveAttachment({
      name: image.name,
      type: image.type,
      data: await image.arrayBuffer(),
    })

    if (saved?.ok && saved.filePath) {
      this.typeIntoSession(session, formatImagePathForPrompt(saved.filePath))
    }
  }

  /**
   * Lê a imagem da área de transferência do sistema e digita o caminho dela.
   *
   * É o caminho que atende o Ctrl+V: com uma imagem na área de transferência não
   * há nada para inserir como texto, então o comando de colar do Chromium não
   * faz nada e **nenhum evento `paste` chega à página** — o evento só nasce
   * quando há texto. Sem isso, Ctrl+V simplesmente não colava imagem, e só o
   * Ctrl+Shift+V (que não tem acelerador de menu e segue o caminho nativo do
   * navegador) funcionava.
   */
  private async pasteClipboardImageFromOs(session: Session): Promise<void> {
    if (!this.claimImagePaste(session)) {
      return
    }

    const saved = await window.felixo?.files?.saveClipboardImage()

    if (saved?.ok && saved.filePath) {
      this.typeIntoSession(session, formatImagePathForPrompt(saved.filePath))
    }
  }

  /**
   * Reserva esta colagem, para os dois caminhos (evento e tecla) não atenderem
   * o mesmo Ctrl+V. Devolve `false` quando outro caminho acabou de atender.
   */
  private claimImagePaste(session: Session): boolean {
    const now = Date.now()

    if (now - session.lastImagePasteAt < IMAGE_PASTE_DEDUPE_MS) {
      return false
    }

    session.lastImagePasteAt = now
    return true
  }

  /** Fire-and-forget PTY writes must not become unhandled rejections on teardown. */
  private writePtySafely(
    session: Session,
    data: string,
    record?: { insertion?: PromptInsertionMetadata; automatic?: boolean },
  ): void {
    void Promise.resolve()
      .then(() => window.felixo?.pty?.write({ sessionId: session.ptySessionId, data, ...record }))
      .catch(() => {})
  }

  /** O Enter do contexto inicial vai separado do texto; a repetição dele conta uma vez só. */
  private submitInitialText(session: Session, submit: string): void {
    const insertion = session.initialTextInsertion
    this.writePtySafely(session, submit, insertion && { insertion: toPromptInsertionMetadata(insertion) })
  }

  /** Writes text into the PTY exactly as if the person had typed it. */
  private typeIntoSession(session: Session, text: string): void {
    if (!text || session.disposed) {
      return
    }

    const delivery = session.sendChain.then(() => {
      if (session.disposed) return
      this.writePtySafely(session, text)
      session.inputTouched = true
      this.trackTypedInput(session, text)
    })
    session.sendChain = delivery.catch(() => {})
  }

  /** Re-fits the terminal to its current container and pushes a PTY resize. */
  fit(id: string): void
  fit(session: Session): void
  fit(target: string | Session): void {
    const session = typeof target === 'string' ? this.sessions.get(target) : target
    if (!session || !session.terminal.element || isInNarrowDrawer(session.terminal.element)) {
      return
    }

    try {
      // Caixa sem largura, de qualquer origem: o FitAddon não falha, propõe o mínimo dele (2 colunas), e a
      // linha que está chegando fica partida para sempre.
      if ((session.fitAddon.proposeDimensions()?.cols ?? Infinity) <= 2) return
      session.fitAddon.fit()
      void window.felixo?.pty?.resize({
        sessionId: session.ptySessionId,
        cols: session.terminal.cols,
        rows: session.terminal.rows,
      })
    } catch {
      // Container may be momentarily zero-sized; ignore.
    }
  }

  focus(id: string): void {
    this.sessions.get(id)?.terminal.focus()
  }

  /** Claude e Codex em tela cheia: a barra do app, que vive no elemento do xterm e o acompanha em qualquer janela. */
  private bindScrollbar(session: Session): void {
    const { terminal } = session
    if (!terminal.element || session.scrollbar || !scrollsOwnConversation(session.command)) return

    // Pelo `input` do xterm, o mesmo caminho do teclado: o `onData` escreve no PTY.
    const send = (input: string) => terminal.input(input, true)
    session.scrollbar = attachAgentScrollbar(terminal.element, {
      isActive: () => {
        const { activity } = session.snapshot
        return terminal.buffer.active.type === 'alternate' && activity !== 'exited' && activity !== 'error'
      },
      readScreen: () => readViewport(terminal),
      scrollLines: (lines) => {
        // Sem o mouse ligado a CLI leria a roda como texto digitado; as pontas e a trilha seguem valendo.
        if (terminal.modes.mouseTrackingMode === 'none') return
        send(wheelInput(lines, Math.ceil(terminal.cols / 4), Math.ceil(terminal.rows / 3)))
      },
      send,
      focus: () => terminal.focus(),
      readConversation: claudeConversationReader(session),
    })
    terminal.onWriteParsed(session.scrollbar.refresh)
  }

  /**
   * Um Esc no Claude que espera o limite, para ele não continuar sozinho na
   * conta antiga. Só por clique da pessoa no diálogo de troca: o app nunca
   * escreve no terminal antigo por conta própria. Sem o rodapé da continuação
   * na tela nada vai (com o Claude trabalhando, o Esc o interromperia), e o
   * resultado vem da tela: com texto digitado na caixa, o Esc não cancela.
   */
  async cancelClaudeAutoContinue(id: string): Promise<ClaudeAutoContinueCancelResult> {
    const session = this.sessions.get(id)
    if (!session || session.disposed || session.snapshot.activity === 'exited') return 'no-session'
    if (!isClaudeAutoContinueArmed(readViewport(session.terminal))) return 'not-armed'

    this.writePtySafely(session, '\x1b')
    for (let waited = 0; waited < AUTO_CONTINUE_CANCEL_WAIT_MS; waited += AUTO_CONTINUE_CANCEL_POLL_MS) {
      await new Promise((resolve) => setTimeout(resolve, AUTO_CONTINUE_CANCEL_POLL_MS))
      if (session.disposed) return 'no-session'
      const viewport = readViewport(session.terminal)
      if (!isClaudeAutoContinueArmed(viewport) && isClaudeAutoContinueCancelled(viewport)) return 'cancelled'
    }
    return 'not-cancelled'
  }

  /** Types text into the session's PTY as if the user had typed it. */
  async sendText(
    id: string,
    text: string,
    options: SendTextInput = {},
  ): Promise<SendTextResult> {
    const session = this.sessions.get(id)
    // Só um Enter também não vai: sem texto, ele responderia o que a CLI estiver perguntando.
    if (!session || session.disposed || !text.trim()) {
      return { delivered: false, reason: 'no-session' }
    }

    // Keep the old no-options delivery kind for string callers. The manual
    // panel opts into `manual-prompt` explicitly, while integrations that only
    // know the historical `sendText(id, text)` shape keep their catalog file
    // naming and payload behavior.
    const kind = kindFromSendInput(options) ?? 'catalog-prompt'
    const insertion = normalizeInsertionForDelivery(text, options, kind)
    let outcome: SendTextResult = { delivered: false, reason: 'error' }

    const delivery = session.sendChain.then(async () => {
      if (session.disposed) {
        outcome = { delivered: false, reason: 'no-session' }
        return
      }

      const warningBefore = session.snapshot.contextWarning
      const { data: delivered, inline, names } = await this.deliverContextText(
        session,
        text,
        kind,
        insertion,
      )
      if (session.disposed) {
        outcome = { delivered: false, reason: 'no-session' }
        return
      }
      // O fallback avisa antes da escrita: se o PTY recusar, nada foi digitado.
      const undoInlineWarning = () => {
        if (inline && !session.disposed) this.update(session, { contextWarning: warningBefore })
      }

      // Sem tipo próprio: o da ponte (vite-env.d.ts) faz o typecheck recusar um campo que o main não manda.
      let ptyResult
      try {
        ptyResult = await writeWithSeparateEnter(delivered, INITIAL_TEXT_SUBMIT_DELAY_MS, () => session.disposed, async (data, last) =>
          window.felixo?.pty?.write({
            sessionId: session.ptySessionId,
            data,
            ...(last ? { insertion: toPromptInsertionMetadata(insertion) } : {}),
          }))
      } catch (error) {
        undoInlineWarning()
        outcome = {
          delivered: false,
          reason: 'error',
          message: error instanceof Error ? error.message : String(error),
        }
        return
      }

      if (!ptyResult?.ok || ptyResult.delivered === false) {
        undoInlineWarning()
        outcome = {
          delivered: false,
          reason: 'rejected',
          message: ptyResult?.message,
        }
        return
      }

      session.inputTouched = true
      this.markContextPathTyped(session, names)
      if (delivered.endsWith('\r')) this.markSubmitted(session)
      const prompt = cleanPrompt(delivered)
      if (prompt) this.update(session, { lastPrompt: prompt })
      this.recordPromptInsertion(session, insertion)
      // Enviada ou só digitada, a inserção espera o Enter da pessoa para ficar
      // com o nome dela: a só digitada (catálogo, skill) vai quando a pessoa
      // revisa e envia, às vezes completando o pedido antes.
      session.pendingPromptInsertions = [insertion]
      outcome = inline ? { delivered: true, inline: true } : { delivered: true }
    })

    // Keep the chain alive after one failed delivery. A transient IPC failure
    // must not permanently disable later prompts for this session.
    session.sendChain = delivery.catch(() => {})
    await delivery.catch((error) => {
      outcome = {
        delivered: false,
        reason: 'error',
        message: error instanceof Error ? error.message : String(error),
      }
    })
    return outcome
  }

  /**
   * Digita texto puro no PTY como o teclado faria: sem arquivo de contexto e
   * sem Enter — o texto fica na linha de entrada esperando a pessoa revisar e
   * enviar. Usado pelo ditado por voz.
   *
   * Recusa qualquer caractere de controle por conta própria (defesa em
   * profundidade): um `\r`/`\n` executaria o que foi ditado, e um ESC mexeria
   * no terminal. Quem chama já limpa o texto; esta guarda existe para que um
   * chamador futuro que esqueça não consiga enviar sem querer.
   */
  async typeText(id: string, text: string): Promise<SendTextResult> {
    const session = this.sessions.get(id)
    if (!session || session.disposed || !text) {
      return { delivered: false, reason: 'no-session' }
    }
    if (containsControlChars(text)) {
      return { delivered: false, reason: 'rejected', message: translate('agentes.terminal.controle') }
    }

    let outcome: SendTextResult = { delivered: false, reason: 'error' }
    const delivery = session.sendChain.then(async () => {
      if (session.disposed) {
        outcome = { delivered: false, reason: 'no-session' }
        return
      }
      const ptyResult = await window.felixo?.pty?.write({ sessionId: session.ptySessionId, data: text })
      if (!ptyResult?.ok || ptyResult.delivered === false) {
        outcome = { delivered: false, reason: 'rejected', message: ptyResult?.message }
        return
      }
      session.inputTouched = true
      outcome = { delivered: true }
    })
    // Uma falha não pode travar as entregas seguintes desta sessão.
    session.sendChain = delivery.catch(() => {})
    await delivery.catch((error) => {
      outcome = { delivered: false, reason: 'error', message: error instanceof Error ? error.message : String(error) }
    })
    return outcome
  }

  /** Cola um texto de outro agente que a pessoa confirmou (ver `terminal-paste.ts`), na vez dele na fila da sessão. */
  async pasteText(
    id: string,
    text: string,
    { submit, insertion }: { submit: boolean; insertion: PromptInsertion },
  ): Promise<SendTextResult> {
    const session = this.sessions.get(id)
    if (!session || session.disposed || !text) return { delivered: false, reason: 'no-session' }
    const delivery = session.sendChain.then(async () => {
      const outcome = await pasteIntoTerminal(text, { submit, submitDelayMs: INITIAL_TEXT_SUBMIT_DELAY_MS }, {
        bracketedPaste: () => session.terminal.modes.bracketedPasteMode,
        isDisposed: () => session.disposed,
        write: async (data, submits) =>
          window.felixo?.pty?.write({ sessionId: session.ptySessionId, data, ...(submits ? { insertion: toPromptInsertionMetadata(insertion) } : {}) }),
        onPasted: () => { session.inputTouched = true },
        onSubmitted: () => this.markSubmitted(session),
      })
      if (outcome.delivered) {
        this.update(session, { lastPrompt: cleanPrompt(text) })
        this.recordPromptInsertion(session, insertion)
        session.pendingPromptInsertions = [insertion]
      }
      return outcome
    })
    // Uma falha não pode travar as entregas seguintes desta sessão.
    session.sendChain = delivery.then(() => {}, () => {})
    return delivery.catch((error): SendTextResult => ({ delivered: false, reason: 'error', message: error instanceof Error ? error.message : String(error) }))
  }

  private markSubmitted(session: Session): void {
    if (!session.snapshot.submitted) this.update(session, { submitted: true })
  }

  private recordPromptInsertion(session: Session, insertion: PromptInsertion): void {
    session.lastPromptInsertion = insertion
    this.update(session, { lastPromptInsertion: insertion })
  }

  /**
   * Reconstruct the line being typed so we can capture it on submit. xterm emits
   * one `onData` per keystroke (or a chunk for paste): printable text appends,
   * backspace (\x7f / \b) deletes, and CR (\r) submits — at which point we store
   * the line as the last prompt and reset. Control sequences (arrows, etc.) are
   * best-effort ignored; this is a convenience label, not a perfect transcript.
   */
  private trackTypedInput(session: Session, data: string): void {
    for (const char of data) {
      if (char === '\r') {
        // Enter antes do contexto chegar responde a uma tela de abertura, não envia pedido.
        if (session.initialTextSent || !session.rawInitialText) this.markSubmitted(session)
        const rawPrompt = session.inputBuffer
        const prompt = cleanPrompt(rawPrompt)
        session.inputBuffer = ''
        if (prompt) {
          const pending = session.pendingPromptInsertions[0]
          if (pending && cleanPrompt(pending.content) === prompt) {
            session.pendingPromptInsertions.shift()
            this.update(session, { lastPrompt: prompt, lastPromptInsertion: pending })
          } else if (pending && !pending.autoSubmit) {
            // Prompt do catálogo (ou skill) só digitado e completado pela
            // pessoa: a mensagem enviada é ele mais o que ela escreveu, e o
            // nome dele continua sendo o do envio.
            session.pendingPromptInsertions.shift()
            this.update(session, { lastPrompt: prompt, lastPromptInsertion: pending })
          } else {
            // A keystroke-originated prompt has no catalog label. It still gets
            // an id and timestamp so the session history can distinguish it
            // from a preceding programmatic insertion.
            this.recordPromptInsertion(
              session,
              createManualPromptInsertion(rawPrompt, { autoSubmit: true }),
            )
            this.update(session, { lastPrompt: prompt })
          }
        } else if (session.pendingPromptInsertions.length > 0) {
          // Some TUIs echo a programmatic Enter without echoing the body.
          const pending = session.pendingPromptInsertions.shift()
          if (pending) this.update(session, { lastPromptInsertion: pending })
        }
      } else if (char === '\x7f' || char === '\b') {
        session.pendingPromptInsertions = []
        session.inputBuffer = session.inputBuffer.slice(0, -1)
      } else if (char === '\n') {
        // Shift+Enter newline inside the prompt — keep it as a line break. Um
        // prompt só digitado continua valendo: a pessoa está completando o pedido.
        session.pendingPromptInsertions = session.pendingPromptInsertions.filter((pending) => !pending.autoSubmit)
        session.inputBuffer += '\n'
      } else if (char === '\x03' || char === '\x15') {
        // Ctrl+C e Ctrl+U limpam a linha de entrada nas CLIs: um prompt só
        // digitado e abandonado não pode dar nome ao próximo pedido.
        session.pendingPromptInsertions = []
        session.inputBuffer = ''
      } else if (char >= ' ') {
        // Printable character (skips other control/escape bytes).
        // The person started typing before a synthetic Enter echo; the new
        // line belongs to the person and must not consume an older record.
        // Um prompt só digitado continua valendo: ela está completando o pedido.
        session.pendingPromptInsertions = session.pendingPromptInsertions.filter((pending) => !pending.autoSubmit)
        session.inputBuffer += char
      }
    }
  }

  /**
   * Destaca o texto digitado na linha onde o cursor está.
   *
   * Devolve `false` quando não há nada a destacar, para quem chamou deixar a
   * tecla seguir para o PTY.
   */
  private selectTypedInput(session: Session): boolean {
    const { terminal } = session
    const buffer = terminal.buffer.active
    const cursorRow = buffer.baseY + buffer.cursorY

    // Quebras visuais e lógicas deixam o cursor numa linha sem marcador. A
    // janela cobre a caixa de edição inteira sem varrer o histórico: no máximo
    // a altura da janela, que é o tamanho que o composer pode ter.
    const searchRows = Math.min(MAX_MULTILINE_INPUT_ROWS, terminal.rows)
    const firstRow = Math.max(0, cursorRow - (searchRows - 1))
    const lines: string[] = []
    // `isWrapped` separa a quebra que o terminal fez da que a pessoa digitou:
    // só a segunda vira `\n` no texto copiado.
    const wrapped: boolean[] = []
    for (let row = firstRow; row <= cursorRow; row += 1) {
      const line = buffer.getLine(row)
      lines.push(line?.translateToString(false) ?? '')
      wrapped.push(line?.isWrapped === true)
    }

    const range = findMultiLineTypedInputRange(
      lines,
      lines.length - 1,
      buffer.cursorX,
      wrapped,
    )
    if (!range) {
      return false
    }

    const startRow = firstRow + range.startLine
    const selectionLength =
      (cursorRow - startRow) * terminal.cols + buffer.cursorX - range.startColumn
    terminal.select(range.startColumn, startRow, selectionLength)
    session.selectedInput = {
      selection: terminal.getSelection(),
      text: range.text,
      // `cursorRow - startRow` linhas visuais entre o começo da seleção e o
      // cursor, mais a própria linha do cursor.
      visualLineCount: cursorRow - startRow + 1,
    }

    return Boolean(session.selectedInput)
  }

  /** Se a seleção ativa ainda é a que o Ctrl+A fez na linha de entrada. */
  private hasTypedInputSelection(session: Session): boolean {
    const selectedInput = session.selectedInput
    if (!selectedInput) {
      return false
    }

    return session.terminal.hasSelection() && session.terminal.getSelection() === selectedInput.selection
  }

  /**
   * Copia a seleção pelo teclado e a desfaz em seguida.
   *
   * Diferente de `copy`, não cai para o viewport: quem chega aqui só chega com
   * seleção, e limpar depois evita que o próximo Ctrl+C copie de novo sem querer
   * quando a intenção já era interromper o agente.
   */
  private async copySelection(session: Session): Promise<void> {
    const selection = session.terminal.getSelection()
    const text =
      session.selectedInput?.selection === selection ? session.selectedInput.text : selection
    if (!text) {
      return
    }
    // Copiar falhou: a seleção fica, para a pessoa tentar de novo (limpar agora perderia a seleção sem ter copiado).
    if (!(await copiarTexto(text)).ok) return
    session.terminal.clearSelection()
    session.selectedInput = undefined
  }

  /**
   * Copies the current mouse selection to the clipboard. Falls back to the
   * visible viewport text when nothing is selected, so the button is never a
   * no-op. Returns the copied text (empty string if there was nothing). REJEITA quando a área de transferência
   * recusa ou não existe: o botão mostra a falha em vez de um ✓ que não aconteceu.
   */
  async copy(id: string): Promise<string> {
    const session = this.sessions.get(id)
    if (!session) {
      return ''
    }

    const selection = session.terminal.getSelection()
    const text = selection || readViewport(session.terminal)
    if (text) {
      const copy = await copiarTexto(text)
      if (!copy.ok) throw new Error(copy.message)
    }
    return text
  }

  async getHandoffTranscript(id: string): Promise<TerminalTranscript> {
    const screen = this.getTranscript(id)
    const session = this.sessions.get(id)
    if (!session || !screen.screenOnly) return screen
    try {
      const read = await window.felixo?.pty?.readConversation?.({ sessionId: session.ptySessionId })
      if (read?.ok && read.text) return { text: read.text, fromSessionFile: true, truncated: read.truncated }
    } catch {
      // Sem a conversa, a passagem segue com a tela e o diálogo diz isso.
    }
    return screen
  }

  /** Returns the complete text available in the active xterm scrollback. */
  getTranscript(id: string): TerminalTranscript {
    const session = this.sessions.get(id)
    return {
      text: session ? readTranscript(session.terminal) : '',
      screenOnly: session ? isAlternateScreen(session.terminal) : false,
    }
  }

  /**
   * Histórico de comandos do shell, mesmo com um app de tela cheia
   * (nano/vim/less/htop…) ocupando a tela agora — ver `readShellHistory`.
   */
  getShellHistory(id: string): TerminalTranscript {
    const session = this.sessions.get(id)
    return { text: session ? readShellHistory(session.terminal) : '' }
  }

  /** Um por xterm: o Reiniciar cria outro terminal e, com ele, outra busca. */
  private readonly searches = new WeakMap<Terminal, TerminalSearch>()

  getSearch(id: string): TerminalSearch | undefined {
    const session = this.sessions.get(id)
    if (!session || session.disposed) return undefined
    let search = this.searches.get(session.terminal)
    if (!search) this.searches.set(session.terminal, (search = createTerminalSearch(session.terminal)))
    return search
  }

  getReadingSource(id: string): TerminalReadingSource | undefined {
    const session = this.sessions.get(id)
    if (!session || session.disposed) return undefined
    return {
      buffer: session.terminal.buffer.active,
      cols: session.terminal.cols,
      generation: session.snapshot.generation ?? 0,
    }
  }

  subscribeOutput(id: string, listener: () => void): () => void {
    const listeners = this.outputListeners.get(id) ?? new Set()
    listeners.add(listener)
    this.outputListeners.set(id, listeners)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) this.outputListeners.delete(id)
    }
  }

  private notifyOutput(id: string): void {
    for (const listener of this.outputListeners.get(id) ?? []) {
      listener()
    }
  }

  getSnapshot(id: string): SessionSnapshot | undefined {
    return this.sessions.get(id)?.snapshot
  }

  /** Metadata for the details surface; keeps PTY lifecycle out of React. */
  getSessionMetadata(id: string): SessionMetadata | undefined {
    const session = this.sessions.get(id)
    if (!session) return undefined

    return {
      elementId: session.id,
      ptySessionId: session.ptySessionId,
      activity: session.snapshot.activity,
      startedAt: session.startedAt,
      command: session.command,
      args: [...session.args],
      agentSessionId: session.agentSession?.sessionId,
      agentSession: session.agentSession,
      lastPromptInsertion: session.lastPromptInsertion,
      lastPromptInsertionMetadata: session.lastPromptInsertion
        ? toPromptInsertionMetadata(session.lastPromptInsertion)
        : undefined,
    }
  }

  getSnapshots(): Record<string, SessionSnapshot> {
    return this.snapshots
  }

  subscribeAll(listener: () => void): () => void {
    this.allListeners.add(listener)
    return () => this.allListeners.delete(listener)
  }

  subscribe(id: string, listener: SessionListener): () => void {
    let listeners = this.listeners.get(id)
    if (!listeners) {
      listeners = new Set()
      this.listeners.set(id, listeners)
    }

    listeners.add(listener)
    const snapshot = this.getSnapshot(id)
    if (snapshot) {
      listener(snapshot)
    }
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0 && !this.sessions.has(id)) {
        this.listeners.delete(id)
      }
    }
  }

  private routePtyData(
    pty: PtyBridge,
    ptySessionId: string,
    handler: (event: PtyDataEvent) => void,
  ): () => void {
    let router = this.ptyDataRouters.get(pty)
    if (!router) {
      router = createPtyEventRouter<PtyDataEvent>((listener) => pty.onData(listener))
      this.ptyDataRouters.set(pty, router)
    }
    return router.route(ptySessionId, handler)
  }

  /**
   * Entrega a saída ao xterm. O `write` lança acima de 50 MB pendentes ("write
   * data discarded"): antes, o pedaço sumia em silêncio e o `pendingWrites`
   * nunca voltava a zero, então o fim do processo nunca era mostrado. Agora a
   * perda vira aviso no snapshot (o trecho está no Histórico arquivado) e o
   * fim segue normal. O contador sobe só junto do `write`, para nenhuma
   * checagem anterior deixá-lo preso.
   */
  private writeOutput(session: Session, data: string): void {
    const settle = () => {
      session.pendingWrites -= 1
      session.flow.parsed(data.length)
      if (session.disposed) {
        return
      }

      if (session.pendingWrites === 0 && session.pendingExit) {
        const pendingExit = session.pendingExit
        session.pendingExit = undefined
        this.finishExit(session, pendingExit)
        return
      }

      this.scheduleOutputFlush(session)
    }

    session.pendingWrites += 1
    session.flow.written(data.length)
    try {
      session.terminal.write(data, settle)
    } catch {
      this.recordDroppedOutput(session, data.length)
      settle()
    }
  }

  private recordDroppedOutput(session: Session, chars: number): void {
    const current = session.snapshot.scrollback ?? readScrollbackStatus(session.terminal, session.outputLineCount)
    this.update(session, {
      scrollback: { ...current, droppedOutputChars: (current.droppedOutputChars ?? 0) + chars },
    })
  }

  /** Permanently ends a session and frees its resources. */
  remove(id: string): void {
    const session = this.sessions.get(id)
    if (!session) {
      return
    }

    this.releaseRenderer(session)
    void window.felixo?.pty?.kill({ sessionId: session.ptySessionId, force: true })
    void window.felixo?.contextFiles?.release({ sessionId: session.ptySessionId })
    this.sessions.delete(id)
    this.listeners.delete(id)
    if (id in this.snapshots) {
      const remainingSnapshots = { ...this.snapshots }
      delete remainingSnapshots[id]
      this.snapshots = remainingSnapshots
      this.notifyAll()
    }
  }

  /** Permanently ends every terminal session owned by the canvas. */
  clear(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.remove(id)
    }
  }

  /**
   * Solta o lado do renderer de todas as sessões, SEM encerrar os processos:
   * o canvas desmontou (ir ao Chat) e o provider vai criar outro store ao
   * voltar, que reanexa cada PTY pelo replay do processo principal. Antes, o
   * store antigo ficava para trás com os xterms, os timers e o ouvinte do
   * `pty:data` da ponte vivos. Os arquivos de contexto ficam: são do processo,
   * que segue rodando. Os ouvintes do React (por id) também ficam: uma sessão
   * recriada neste mesmo store (o StrictMode remonta assim) os reaproveita.
   */
  detachAll(): void {
    for (const session of this.sessions.values()) {
      // Pausa pedida por este xterm (controle de fluxo) não pode sobreviver a
      // ele: a CLI ficaria bloqueada escrevendo até alguém voltar ao canvas.
      session.flow.release()
      this.releaseRenderer(session)
    }
    this.sessions.clear()
    if (Object.keys(this.snapshots).length > 0) {
      this.snapshots = {}
      this.notifyAll()
    }
  }

  /** Timers, rotas da ponte, ouvintes do DOM e o xterm: tudo do renderer, nada do processo. */
  private releaseRenderer(session: Session): void {
    session.disposed = true
    this.clearIdleTimer(session)
    this.clearInitialTextTimer(session)
    this.clearSubmitRetryTimer(session)
    this.clearContextRetryTimer(session)
    session.offLinkContextMenu?.()
    session.offMouseSelection?.()
    session.scrollbar?.dispose()
    session.offData()
    session.offExit()
    session.offSession()
    session.terminal.dispose()
  }

  /**
   * Lê a tela uma vez por fatia de parse, não uma vez por pedaço.
   *
   * O xterm chama o callback de `write` em sequência, sincronamente, para cada
   * pedaço que processa numa mesma fatia (até 12 ms; sob carga, dezenas de
   * pedaços). A assinatura da tela e o marcador de scrollback só importam no
   * estado em que a fatia deixa o terminal, então calcular os dois numa
   * microtarefa — que roda assim que a fatia termina, sem espera nenhuma —
   * dá o mesmo resultado sem ler as linhas visíveis a cada pedaço. Com 20
   * terminais transmitindo, era isso que ocupava o renderer (a mesma thread
   * do canvas e do teclado) entre um quadro e outro.
   */
  private scheduleOutputFlush(session: Session): void {
    if (session.outputFlushQueued) {
      return
    }

    session.outputFlushQueued = true
    const generation = session.outputFlushGeneration
    queueMicrotask(() => {
      session.outputFlushQueued = false
      // Um exit processado nesta mesma fatia já publicou o estado final (e o
      // marcador de scrollback): a leitura agendada antes dele não pode
      // devolver a sessão para 'working'.
      if (session.disposed || session.outputFlushGeneration !== generation) {
        return
      }

      // Publish the rollover marker only when its state changes. Retaining
      // metadata must not turn every PTY chunk into a React render.
      this.syncScrollbackStatus(session)
      this.onOutput(session)
    })
  }

  private onOutput(session: Session): void {
    // Agent CLIs animate a spinner/timer while idle, emitting bytes every frame.
    // Treat output as real "work" only when the buffer changes beyond that
    // in-place animation; otherwise a waiting agent would look busy forever.
    const signature = computeSignature(session.terminal)
    if (signature !== session.lastSignature) {
      session.lastSignature = signature
      session.lastMeaningfulAt = Date.now()
      session.paintedOutput = true
      // Com o programa falando OSC 7501, a tela não decide mais o estado.
      if (!session.programStatus) this.markWorking(session)
      // A assinatura já diz se há aviso do Remote Control na tela (ela perde "-" e "/").
      if (session.command === 'claude' && signature.includes('emote')) this.trackRemoteControl(session)
      this.trackCodexStartupScreen(session)
      this.trackReplRecognized(session)
      // A tela acabou de mudar: a próxima checagem não precisa esperar o
      // intervalo de polling. Para Codex e Claude, a linha de entrada é a
      // confirmação de prontidão; se ela ainda não existir, scheduleInitialText
      // volta ao polling curto sem escrever no lugar errado.
      if (session.initialText && !session.initialTextSent) {
        this.scheduleInitialText(session, 0)
      }
    } else {
      // Only the animation moved — make sure an idle check is scheduled so we
      // eventually settle even though bytes keep arriving.
      if (!session.programStatus) this.scheduleIdleCheck(session)
    }
  }

  private trackRemoteControl(session: Session): void {
    const { cols, rows, buffer } = session.terminal
    const url = readRemoteControlState(
      {
        cols,
        length: buffer.active.length,
        row: (index) => {
          const line = buffer.active.getLine(index)
          return line ? { text: line.translateToString(true) } : null
        },
      },
      rows,
    )
    if (url !== undefined && url !== session.snapshot.remoteControlUrl) {
      this.update(session, { remoteControlUrl: url })
    }
  }

  private finishExit(
    session: Session,
    event: { exitCode: number; signal?: number },
  ): void {
    // Antes de tudo: o relançamento do Codex logo abaixo precisa saber se a
    // retomada deste spawn foi recusada.
    this.watchResumeExit(session, event.exitCode)
    session.outputFlushGeneration += 1
    this.clearInitialTextTimer(session)
    this.clearContextRetryTimer(session)
    // Once the process is gone, keeping its private bootstrap/handoff files
    // serves no live session. The main process also removes stale leftovers at
    // startup for crashes and renderer resets that bypass this callback.
    void window.felixo?.contextFiles?.release({ sessionId: session.ptySessionId })

    if (
      session.command === 'codex' &&
      event.exitCode === 0 &&
      isCodexUpdateExitBanner(session.codexUpdateWindow.toString())
    ) {
      // O Codex se auto-atualiza via npm e sai sozinho (código 0) só depois de
      // avisar "Please restart Codex" — sem isto, o bloco ficava "encerrado"
      // no canvas até alguém notar e clicar em reiniciar à mão. Relança com as
      // mesmas opções de sempre, como o botão de reiniciar faria.
      //
      // `agentSession` usa o valor ao vivo da sessão, não o instantâneo de
      // `launchOptions` guardado no primeiro `ensure()`: se a conversa já
      // avançou (novo `onSession`) antes do auto-update chegar, retomar do
      // instantâneo antigo reabriria uma conversa mais velha do que a que
      // estava de pé. `startedAt` fica de fora para o relógio da sessão
      // começar do zero.
      const agentSession = session.agentSession ?? session.launchOptions.agentSession
      // A pasta efetiva é a do bloco. Num bloco "Local (sem projeto)" ela é
      // vazia e o PTY rodou na pasta do usuário (`resolveWorkingDirectory` em
      // pty-process-manager.cjs): a referência que ESTE processo reportou traz
      // essa pasta real, e o relançamento sobe nela explicitamente — a mesma
      // em que a CLI já estava. Uma referência apenas restaurada não prova
      // pasta nenhuma; sem pasta, a retomada não é exata (`missing-cwd`).
      const launchCwd = session.launchOptions.cwd?.trim() ? session.launchOptions.cwd : undefined
      const cwd = launchCwd ?? session.liveAgentSession?.cwd
      const accountId = session.launchOptions.accountId
      // A falha vista neste spawn é mais recente que a registrada no nó.
      const resumeFailure =
        session.detectedResumeFailure ??
        (isAgentResumeFailure(session.launchOptions.resumeFailure)
          ? session.launchOptions.resumeFailure
          : undefined)
      // Mesma regra do spawn pedido pela interface: só retoma pelo ID no mesmo
      // provedor, pasta e conta, sem falha registrada para a conversa. Antes,
      // qualquer referência bastava, e o Codex podia retomar uma conversa de
      // outra pasta ou conta (ou uma que ele já tinha dito não existir).
      const resumeAgentSession = canResumeAgentSession(
        session.command,
        cwd,
        agentSession,
        accountId,
        resumeFailure,
        session.launchOptions.cliVersion,
      )
      // Há conversa, mas não dá para retomá-la exatamente: o relançamento sobe
      // SEM retomada — uma conversa nova, que é o que o Codex sem argumentos
      // abre — e sem digitar nada nela (nem `/resume`, nem a instrução de
      // largada, como já era com referência). Não em silêncio: o bloco mostra
      // o motivo, no texto de `describeAgentResumeForPerson`, e a referência
      // segue nas opções para o nó não perdê-la. Segurar o spawn até a pessoa
      // escolher (o `pending` da restauração) deixaria um bloco que estava
      // vivo parado sem ninguém ter pedido.
      // Escolha da pessoa (picker/new) vence: o texto vem da fonte única do
      // primeiro spawn e não há aviso, porque a conversa nova foi pedida.
      const resumeChoice = session.launchOptions.resumeChoice
      const choiceText = resumeChoice
        ? resolveTerminalInitialText({
            isRestoredAgent: true,
            hasCommand: true,
            qualityStandardEnabled: false,
            qualityStandardPrompt: '',
            command: session.command,
            cwd,
            agentSession,
            accountId,
            resumeAgentSession,
            resumeFailure,
            resumeChoice,
            cliVersion: session.launchOptions.cliVersion,
          })
        : undefined
      const withheldResume =
        agentSession && !resumeAgentSession && !resumeChoice
          ? explainAgentResume({
              command: session.command,
              cwd,
              reference: agentSession,
              accountId,
              failure: resumeFailure,
              cliVersion: session.launchOptions.cliVersion,
            })
          : undefined
      // Sem conversa, reenviar a instrução de largada é o certo; reenviar uma
      // PASSAGEM não: ela é um pedido de verdade, o agente o executaria de
      // novo do zero e o débito dobraria. Retido, o bloco diz por quê.
      // Pedido de preset ainda não digitado não é reenvio: segue para a primeira entrega.
      const handoffWithheld =
        !resumeAgentSession &&
        session.launchOptions.initialTextIsHandoff === true &&
        session.launchOptions.contextWithoutRequest === undefined &&
        Boolean(session.launchOptions.initialText)
      this.restart(session.id, {
        ...session.launchOptions,
        startedAt: undefined,
        ...(resumeAgentSession && cwd && !launchCwd ? { cwd } : {}),
        agentSession,
        resumeAgentSession,
        resumeFailure,
        initialText: resumeChoice
          ? choiceText
          : agentSession || handoffWithheld
            ? undefined
            : session.launchOptions.initialText,
      })
      const relaunched = this.sessions.get(session.id)
      const warning = withheldResume
        ? buildRelaunchWithoutResumeWarning(
            describeAgentResumeForPerson(withheldResume, {
              reference: agentSession,
              cwd,
              command: session.command,
            }).detail,
            handoffWithheld,
          )
        : handoffWithheld
          ? CODEX_RELAUNCH_HANDOFF_NOTICE()
          : session.launchOptions.requestSent && !resumeAgentSession
            ? CODEX_RELAUNCH_REQUEST_NOTICE()
            : undefined
      if (relaunched && warning) {
        this.update(relaunched, { contextWarning: warning })
      }
      return
    }

    if (this.relaunchWithoutDuplicateYolo(session, event)) {
      return
    }

    const silentEarlyExit =
      Boolean(session.command) &&
      !session.receivedOutput &&
      Date.now() - session.startedAt < SILENT_EARLY_EXIT_MS
    // Registra sempre que for falha de lançamento; a mensagem na tela só entra se a
    // da saída silenciosa (mais específica) não estiver lá.
    const bootFailureMessage = this.reportCodexBootFailure(session, event)
    const message = silentEarlyExit
      ? translate('agentes.terminal.semSaida', { command: session.command ?? '' })
      : bootFailureMessage

    this.update(session, {
      ...unreadContextPatch(session),
      activity: silentEarlyExit ? 'error' : 'exited',
      exitCode: event.exitCode,
      message,
      scrollback: readScrollbackStatus(session.terminal, session.outputLineCount, session.snapshot.scrollback),
    })
  }

  /**
   * O Codex recusou a flag de yolo repetida logo ao abrir e o app mandou
   * exatamente uma: então a outra vem de fora (um `codex` embrulhado, um alias
   * no sistema). Reproduzido no app real com um `codex` na frente do PATH que
   * sempre soma a flag — sem o checkbox o bloco abre em YOLO mode só por ela;
   * com o checkbox, dava este erro e o bloco nascia "encerrado".
   *
   * A recusa prova que o yolo vale pela flag de fora, então reabrir sem a do app
   * não tira permissão nenhuma. Uma vez só: sem a flag do app não há o que tirar
   * de novo, então não há laço. Só reabre um processo que morreu sem receber
   * nada (nenhuma tecla da pessoa, nenhum texto do app), por isso é seguro
   * reenviar o contexto inicial.
   */
  private relaunchWithoutDuplicateYolo(
    session: Session,
    event: { exitCode: number; signal?: number },
  ): boolean {
    if (
      session.command !== 'codex' ||
      event.exitCode === 0 ||
      session.inputTouched ||
      session.initialTextSent ||
      Date.now() - session.spawnedAt >= CODEX_BOOT_FAILURE_MS ||
      countCodexYoloFlags(session.args) !== 1 ||
      !codexRejectedRepeatedYolo(readBuffer(session.terminal))
    ) {
      return false
    }

    const retryArgs = withoutCodexYoloFlags(session.command, session.launchOptions.args ?? [])
    this.logLaunch(session, 'warn', 'terminal-launch:yolo-duplicate-retry', {
      args: session.args,
      retryArgs,
      exitCode: event.exitCode,
      elapsedMs: Date.now() - session.spawnedAt,
    })

    this.restart(session.id, { ...session.launchOptions, args: retryArgs })
    const relaunched = this.sessions.get(session.id)
    if (relaunched) {
      this.update(relaunched, { contextWarning: CODEX_DUPLICATE_YOLO_NOTICE() })
    }
    return true
  }

  /**
   * Grava no log de QA (escopo `terminal-launch`) o que o app mandou e o que a
   * CLI respondeu quando um Codex cai logo ao abrir, e devolve o texto que o
   * bloco mostra. Existe porque um bloco Codex nasceu "encerrado" com "the
   * argument '--dangerously-bypass-approvals-and-sandbox' cannot be used
   * multiple times" e, sem os argumentos de fato enviados, não dava para
   * separar "o bloco guarda a flag duas vezes" de "um `codex` embrulhado
   * soma a sua". Só o Codex: Claude e Gemini têm os próprios avisos de
   * retomada e login, que esta mensagem repetiria.
   */
  private reportCodexBootFailure(
    session: Session,
    event: { exitCode: number; signal?: number },
  ): string | undefined {
    if (
      session.command !== 'codex' ||
      event.exitCode === 0 ||
      session.inputTouched ||
      Date.now() - session.spawnedAt >= CODEX_BOOT_FAILURE_MS
    ) {
      return undefined
    }

    this.logLaunch(session, 'error', 'terminal-launch:early-exit', {
      args: session.args,
      requestedArgs: session.requestedArgs,
      removed: session.droppedYoloFlags,
      exitCode: event.exitCode,
      signal: event.signal ?? null,
      elapsedMs: Date.now() - session.spawnedAt,
      outputTail: readBuffer(session.terminal).trimEnd().slice(-BOOT_FAILURE_OUTPUT_CHARS),
    })

    const sent = session.args.length > 0 ? session.args.join(' ') : translate('agentes.codex.nenhum')
    const dropped =
      session.droppedYoloFlags.length > 0
        ? translate('agentes.codex.flagDescartada', { join: session.droppedYoloFlags.join(', ') })
        : ''
    return (
      translate('agentes.codex.encerrou', { exitCode: event.exitCode, sent }) +
      translate('agentes.codex.diagnostico', { dropped })
    )
  }

  /** Evento de diagnóstico do lançamento. Nunca atrapalha o terminal: melhor esforço. */
  private logLaunch(
    session: Session,
    level: 'warn' | 'error',
    message: string,
    details: Record<string, unknown>,
  ): void {
    try {
      void Promise.resolve(
        window.felixo?.qaLogger?.log({
          level,
          scope: 'terminal-launch',
          sessionId: session.ptySessionId,
          message,
          details: {
            terminal: session.id,
            command: session.command,
            accountId: session.launchOptions.accountId ?? null,
            providerId: session.launchOptions.providerId ?? null,
            cliVersion: session.launchOptions.cliVersion ?? null,
            platform: window.navigator?.platform ?? null,
            ...details,
          },
        }),
      ).catch(() => {})
    } catch {
      // O registro de QA é melhor esforço: uma ponte antiga não pode quebrar o spawn.
    }
  }

  private markWorking(session: Session): void {
    if (session.programStatus) return
    // Only emit on the transition into 'working' to avoid a re-render per byte;
    // the preview is refreshed once the session goes idle.
    if (session.snapshot.activity !== 'working') {
      this.update(session, { activity: 'working' })
    }
    this.scheduleIdleCheck(session)
  }

  /**
   * (Re)arms the idle check. The session only settles to `idle` once the buffer
   * has gone IDLE_AFTER_MS without a *meaningful* change — animation frames
   * (spinner/timer) bump no clock here, so a waiting agent reaches idle even
   * while it keeps repainting its prompt.
   */
  private scheduleIdleCheck(session: Session): void {
    if (session.idleTimer || session.disposed) {
      return
    }
    session.idleTimer = setTimeout(() => {
      session.idleTimer = null
      if (session.disposed || session.programStatus || session.snapshot.activity !== 'working') {
        return
      }
      if (this.titleSaysWorkingNow(session)) {
        // O título ainda gira (spinner): a tela parada não é fim de turno.
        this.scheduleIdleCheck(session)
        return
      }
      const quietFor = Date.now() - session.lastMeaningfulAt
      if (quietFor >= IDLE_AFTER_MS) {
        const viewport = readViewport(session.terminal)
        if (isBusyScreen(viewport)) {
          // The CLI is still showing its "working" banner — only its elapsed-time
          // counter is ticking, which the signature check normalizes away. Stay
          // 'working' instead of settling to idle/green while it's still busy.
          this.scheduleIdleCheck(session)
          return
        }
        // Refresh the preview from the now-settled buffer. A settled prompt
        // that looks like a decision/approval screen gets its own state so
        // it's visually distinct from "finished a turn, ready for more".
        const activity = looksLikeApprovalPrompt(viewport) ? 'waiting_approval' : 'idle'
        this.update(session, {
          activity,
          statusSource: 'tela',
          scrollback: readScrollbackStatus(session.terminal, session.outputLineCount, session.snapshot.scrollback),
        })
      } else {
        this.scheduleIdleCheck(session)
      }
    }, IDLE_AFTER_MS)
  }

  private clearIdleTimer(session: Session): void {
    if (session.idleTimer) {
      clearTimeout(session.idleTimer)
      session.idleTimer = null
    }
  }

  /** Texto de largada entregue a este processo: um primeiro pedido nele não volta a outro. */
  private markInitialTextSent(session: Session): void {
    session.initialTextSent = true
    if (session.launchOptions.contextWithoutRequest !== undefined) {
      session.launchOptions = withoutSentRequest(session.launchOptions)
    }
  }

  private scheduleInitialText(
    session: Session,
    delayMs: number,
    waitStartedAt = Date.now(),
  ): void {
    if (!session.initialText || session.initialTextSent || session.disposed) {
      return
    }

    this.clearInitialTextTimer(session)
    session.initialTextTimer = setTimeout(() => {
      session.initialTextTimer = null
      if (
        session.disposed ||
        session.initialTextSent ||
        session.snapshot.activity === 'exited' ||
        session.snapshot.activity === 'error'
      ) {
        return
      }

      const elapsed = Date.now() - waitStartedAt
      const quietFor = Date.now() - session.lastMeaningfulAt
      const viewport = readViewport(session.terminal)
      // A pergunta que importa é "a linha de entrada da CLI já existe?", e não
      // "faz quanto tempo que a tela não muda": uma CLI inicializando, um aviso
      // do modo yolo e um REPL esperando texto ficam igualmente quietos, e só um
      // dos três lê o que escrevemos. Para a CLI que não sabemos ler, resta o
      // silêncio como sinal — com teto bem mais curto, porque é um palpite.
      const inputLine = readInputLineState(session.command, viewport)
      // Uma tela de decisão reconhecida (confiança na pasta, aviso do modo
      // yolo, aprovação de ferramenta) nunca aceita texto livre, então nem o
      // palpite de silêncio nem o fallback de emergência contam enquanto ela
      // estiver parada aí — por mais que o relógio já tenha estourado. Sem
      // isto, medido ao vivo: o Claude Code para na checagem de confiança de
      // workspace mesmo com `--dangerously-skip-permissions` (a flag pula
      // aprovação de ferramenta, não esta tela), e o contexto inicial era
      // digitado dentro do menu "No, exit / Yes, I trust this folder" em vez
      // de na entrada do REPL — a sessão começava sem contexto nenhum.
      const blockedByDecisionScreen = looksLikeApprovalPrompt(viewport)
      // O Codex 0.158+ desenha o compositor antes de decidir se precisa de uma
      // tela protegida; texto digitado ali o fazia sair com "timed out
      // discarding buffered terminal input". Ver `CodexStartupState`.
      const codexStillStarting = this.isCodexStillStarting(session, viewport)
      const processLooksReady =
        !blockedByDecisionScreen &&
        !codexStillStarting &&
        session.paintedOutput &&
        (inputLine ? inputLine.ready : quietFor >= INITIAL_TEXT_READY_QUIET_MS)
      // Sem sinal do chat, o prazo de emergência ainda vale, mas só com um
      // compositor na tela: as telas de abertura do Codex 0.158+ que não
      // reconhecemos como decisão (login, migração de modelo) são menus, e os
      // dígitos do contexto escolheriam uma opção.
      const fallbackReady =
        !blockedByDecisionScreen &&
        (!codexStillStarting || inputLine?.visible === true) &&
        elapsed >= (inputLine ? INITIAL_TEXT_INPUT_WAIT_MS : INITIAL_TEXT_MAX_WAIT_MS)

      // A PTY sobe muito antes de a CLI chegar no prompt: até lá, cada volta só
      // olha a tela de novo. O fallback mantém utilizável a CLI que não desenha
      // nada reconhecível, e é deliberadamente limitado.
      if (!processLooksReady && !fallbackReady) {
        this.scheduleInitialText(
          session,
          Math.min(250, INITIAL_TEXT_READY_QUIET_MS),
          waitStartedAt,
        )
        return
      }

      this.markInitialTextSent(session)
      const submission = splitTerminalSubmission(session.initialText ?? '')
      // shortcut: se a reconferência sem Enter redigitar e o PTY aceitar depois de uma falha
      // passageira, o aviso não volta; observar essa escrita se isso aparecer.
      const dropInlineWarning = () => {
        if (!session.disposed && session.snapshot.contextWarning === INLINE_FALLBACK_WARNING()) {
          this.update(session, { contextWarning: undefined })
        }
      }
      void Promise.resolve()
        .then(() => window.felixo?.pty?.write({
          sessionId: session.ptySessionId,
          data: submission.text,
        }))
        .then((result) => {
          if (!result || (result.ok !== false && result.delivered !== false)) {
            this.markContextPathTyped(session, session.initialTextArtifactNames)
            if (session.initialTextInsertion) {
              this.recordPromptInsertion(session, session.initialTextInsertion)
              session.pendingPromptInsertions = session.initialTextInsertion.autoSubmit
                ? [session.initialTextInsertion]
                : []
            }
          } else {
            dropInlineWarning()
          }
        })
        .catch(dropInlineWarning)

      // Sem Enter, o prompt é contexto: fica escrito na entrada da CLI e quem
      // decide executar é o usuário, que ainda vai digitar a tarefa depois
      // dele. Não há envio a confirmar, mas há entrega: o texto precisa estar
      // na linha de entrada, e é isso que a reconferência abaixo verifica.
      const submit = submission.submit
      if (!submit) {
        this.confirmContextDelivery(session, submission.text)
        return
      }

      // Codex occasionally treats an immediate CR appended to a programmatic
      // paste as a line break. Delivering the key separately mirrors a real
      // user submission after the TUI has consumed the text.
      setTimeout(() => {
        if (!session.disposed) {
          this.submitInitialText(session, submit)
          this.markSubmitted(session)
          this.confirmSubmission(session, submission.text, submit)
        }
      }, INITIAL_TEXT_SUBMIT_DELAY_MS)
    }, delayMs)
  }

  /**
   * Converts injected context into a short PTY reference after the process is
   * known to exist. Slash commands such as `/resume` stay inline because they
   * are parsed by the agent CLI itself, not read as context.
   */
  private async prepareInitialText(session: Session): Promise<void> {
    const text = session.rawInitialText
    if (!text) {
      session.initialText = undefined
      session.initialTextInsertion = undefined
      return
    }

    const kind = isAgentCliCommand(text) ? undefined : contextFileKindForPrompt(text)
    session.initialTextInsertion = createPromptInsertion({
      id: kind === 'handoff' ? 'handoff' : 'initial-context',
      name: kind === 'handoff' ? translate('agentes.terminal.passagemNome') : translate('agentes.terminal.contextoInicial'),
      source: kind ? promptInsertionSourceForContextKind(kind) : 'system',
      content: text,
      combinedNames: [],
      autoSubmit: promptRequestsSubmission(text),
    })

    const { data, names } = await this.deliverContextText(session, text, kind, session.initialTextInsertion)
    session.initialText = data
    session.initialTextArtifactNames = names
  }

  /** Writes one generated, read-only context file or returns an explicit inline fallback. */
  private async deliverContextText(
    session: Session,
    text: string,
    kind?: ContextFileKind,
    insertion?: PromptInsertion,
  ): Promise<{ data: string; inline: boolean; names: string[] }> {
    // Comando da CLI e texto sem tipo vão crus por desenho: não é fallback.
    if (isAgentCliCommand(text) || !kind) {
      return { data: text, inline: false, names: [] }
    }

    const split = splitTerminalSubmission(text)
    const parts = kind === 'initial-context'
      ? splitInitialContext(split.text)
      : [{ kind, content: split.text }]
    const deliveredFiles: Array<{ name: string; kind: ContextFileKind }> = []
    // Mesmo caminho em toda escrita desta sessão (é o shim da instância, não
    // varia por arquivo); guardamos o primeiro que a ponte devolver.
    let commandPath: string | undefined

    for (const part of parts) {
      let result: { ok?: boolean; name?: string; commandPath?: string } | undefined
      try {
        result = await window.felixo?.contextFiles?.write({
          sessionId: session.ptySessionId,
          kind: part.kind,
          source: session.sourceLabel || session.command || session.id,
          terminal: session.id,
          agent: session.command || session.sourceLabel || 'shell',
          ...(insertion ? { insertion: toPromptInsertionMetadata(insertion) } : {}),
          content: part.content,
        })
      } catch {
        // A renderer/main-process boundary can fail while the PTY is still
        // usable (startup race, old packaged preload, or a permission error).
        // Treat that exactly like an IPC error response and preserve the old
        // inline delivery with a visible warning.
        result = undefined
      }

      // A path returned by an older bridge is deliberately not enough: paths
      // are the multi-OS bug this channel is fixing. The prompt must carry only
      // the stable artifact name, which the active `felixo` shim resolves.
      if (!result?.ok || !result.name) {
        return { data: this.contextDeliveryFallback(session, text, kind, insertion), inline: true, names: [] }
      }
      deliveredFiles.push({ name: result.name, kind: part.kind })
      commandPath ??= result.commandPath
    }

    // Sem a ponte que conta as leituras o app nunca saberia do "lido": nada a cobrar.
    if (this.watchingContextReads) deliveredFiles.forEach((file) => session.contextUnread.add(file.name))

    // Só o aviso desta entrega sai: o do relançamento, posto antes dela, precisa ficar.
    if (session.snapshot.contextWarning === INLINE_FALLBACK_WARNING()) {
      this.update(session, { contextWarning: undefined })
    }
    return {
      data: buildContextFileReferences(deliveredFiles, Boolean(split.submit), commandPath),
      inline: false,
      names: deliveredFiles.map((file) => file.name),
    }
  }

  private contextDeliveryFallback(
    session: Session,
    text: string,
    kind?: ContextFileKind,
    insertion?: PromptInsertion,
  ): string {
    this.update(session, { contextWarning: INLINE_FALLBACK_WARNING() })
    void Promise.resolve(
      window.felixo?.qaLogger?.log({
        level: 'error',
        scope: 'context-delivery',
        sessionId: session.ptySessionId,
        message: 'context-delivery:failed',
        details: {
          artifactId: null,
          terminal: session.id,
          agent: session.command || session.sourceLabel || 'shell',
          state: 'failed',
          reason: 'context-file-write-failed',
          ...(insertion ? { insertion: toPromptInsertionMetadata(insertion) } : {}),
        },
      }),
    ).catch(() => {})
    const split = splitTerminalSubmission(text)
    if (!split.submit || kind !== 'handoff') {
      return buildInlineFallback(text)
    }

    const prepared = prepareHandoffTranscript(split.text)
    return buildInlineFallback(toSubmittedTerminalText(prepared.text))
  }

  /**
   * Persists the point at which the generated artifact reference was accepted
   * by the PTY. The standalone `felixo context read` command appends the final
   * `read` transition, so a restart still has a joinable written → typed → read
   * trail. Older preloads may not expose this optional method.
   *
   * `names` são os da própria escrita confirmada: guardados na sessão, o envio
   * seguinte (um `/clear`) marcava a referência que o PTY tinha recusado.
   */
  private markContextPathTyped(session: Session, names: string[]): void {
    if (names.length === 0) return

    const markPathTyped = window.felixo?.contextFiles?.markPathTyped
    if (typeof markPathTyped !== 'function') return

    void Promise.resolve(
      markPathTyped({
        sessionId: session.ptySessionId,
        names,
        terminal: session.id,
        agent: session.command || session.sourceLabel || 'shell',
      }),
    ).catch(() => {
      // Delivery evidence is best effort and must not affect terminal input.
    })
  }

  /**
   * Confere se o prompt inicial foi realmente submetido e reenvia o Enter
   * enquanto o texto continuar parado na linha de entrada.
   *
   * O Enter é entregue numa escrita separada do texto (ver acima), e essa
   * segunda escrita pode chegar enquanto o TUI ainda redesenha — aí a tecla se
   * perde e o `/resume` fica escrito, esperando. O intervalo fixo não tem como
   * saber disso; o conteúdo da tela tem.
   *
   * Reenviar Enter é seguro justamente porque só acontece quando o texto ainda
   * está pendente: se a CLI já submeteu, a linha de entrada está limpa e nada
   * é enviado.
   */
  private confirmSubmission(
    session: Session,
    text: string,
    submit: string,
    attempt = 1,
  ): void {
    if (attempt > SUBMIT_RETRY_LIMIT) {
      return
    }

    session.submitRetryTimer = setTimeout(() => {
      session.submitRetryTimer = null
      if (session.disposed || !isSubmissionPending(readViewport(session.terminal), text)) {
        return
      }

      this.submitInitialText(session, submit)
      this.confirmSubmission(session, text, submit, attempt + 1)
    }, SUBMIT_RETRY_DELAY_MS)
  }

  /**
   * Confere se o texto de contexto realmente chegou na linha de entrada e o
   * reescreve enquanto ela continuar vazia.
   *
   * Texto sem Enter não tem submissão para confirmar, e era justamente aí que
   * ele se perdia sem deixar rastro: escrito num instante em que a CLI ainda não
   * estava lendo o teclado, ou dentro de uma tela de aceite. Agora a entrega tem
   * a mesma reconferência que a submissão já tinha — pelo conteúdo da tela, não
   * pelo relógio.
   *
   * Reescrever é seguro porque só acontece com a entrada vazia: se o contexto
   * está lá, se o usuário digitou (`inputTouched`) ou se a CLI ainda não mostrou
   * a entrada, nada é escrito. `deadline` fecha a janela para o timer não
   * sobreviver ao boot da CLI.
   */
  private confirmContextDelivery(
    session: Session,
    text: string,
    rewrites = 0,
    deadline = Date.now() + CONTEXT_DELIVERY_WINDOW_MS,
  ): void {
    if (rewrites >= CONTEXT_REWRITE_LIMIT || Date.now() >= deadline) {
      return
    }

    this.clearContextRetryTimer(session)
    session.contextRetryTimer = setTimeout(() => {
      session.contextRetryTimer = null
      if (
        session.disposed ||
        session.inputTouched ||
        session.snapshot.activity === 'exited' ||
        session.snapshot.activity === 'error'
      ) {
        return
      }

      const inputLine = readInputLineState(session.command, readViewport(session.terminal))
      if (!inputLine) {
        // CLI cuja entrada não sabemos ler: não há como confirmar a entrega, e
        // reescrever no escuro seria pior do que não reescrever.
        return
      }

      if (!inputLine.visible) {
        // A entrada ainda não apareceu — a CLI pode estar num aviso. Não há o
        // que reescrever ainda; a próxima volta pega a entrada quando existir.
        this.confirmContextDelivery(session, text, rewrites, deadline)
        return
      }

      if (!inputLine.empty) {
        // O contexto está na entrada (ou alguém assumiu a linha): entregue.
        return
      }

      this.writePtySafely(session, text)
      this.confirmContextDelivery(session, text, rewrites + 1, deadline)
    }, CONTEXT_CONFIRM_DELAY_MS)
  }

  private clearContextRetryTimer(session: Session): void {
    if (session.contextRetryTimer) {
      clearTimeout(session.contextRetryTimer)
      session.contextRetryTimer = null
    }
  }

  private clearSubmitRetryTimer(session: Session): void {
    if (session.submitRetryTimer) {
      clearTimeout(session.submitRetryTimer)
      session.submitRetryTimer = null
    }
  }

  private clearInitialTextTimer(session: Session): void {
    if (session.initialTextTimer) {
      clearTimeout(session.initialTextTimer)
      session.initialTextTimer = null
    }
  }

  /**
   * Escuta o que a CLI anuncia sozinha: o estado do programa (OSC 7501) e o
   * título da janela (OSC 0/2). Precedência: OSC 7501 > título > tela.
   */
  private watchProgramStatus(session: Session): void {
    const { terminal } = session
    terminal.parser.registerOscHandler(CODEX_PROGRAM_STATUS_OSC, (data) => {
      const message = parseProgramStatus(data)
      if (message?.type === 'probe') {
        if (session.probesToSkip > 0) session.probesToSkip -= 1
        else this.answerProgramProbe(session)
      } else if (message?.type === 'clear') {
        // Sem `id` apaga tudo; com `id` só mexe em filhos, que não mandam no selo.
        if (!message.id) this.applyProgramStatus(session, undefined)
      } else if (message && !message.id && session.command !== 'codex' && message.app !== 'codex') {
        // O Codex segue pela tela, como antes: o 7501 dele só abre o chat (abaixo).
        const turnEnded = message.state === 'working' && onlyBackgroundCommandsRunning(message.msg)
        this.applyProgramStatus(session, turnEnded ? { ...message, state: 'done' } : message)
      }
      // `false`: o tratador do Codex (abertura do chat) também precisa ver o relato.
      return false
    })
    terminal.onTitleChange((title) => {
      session.titleWorkingAt = titleSaysWorking(title) ? Date.now() : undefined
      const subject = subjectFromTitle(title)
      if (!session.programStatus?.title && subject !== session.snapshot.subject) {
        this.update(session, { subject })
      }
      // Sinal secundário, só para quem não fala OSC 7501.
      if (session.titleWorkingAt && !session.programStatus && session.snapshot.activity === 'idle') {
        this.update(session, { activity: 'working', statusSource: 'titulo', silentIdle: false })
        this.scheduleIdleCheck(session)
      }
    })
  }

  private titleSaysWorkingNow(session: Session): boolean {
    return session.titleWorkingAt !== undefined && Date.now() - session.titleWorkingAt < 2000
  }

  /** Responde à sondagem pelo caminho do próprio xterm: a resposta sai antes da do `CSI c`. */
  private answerProgramProbe(session: Session): void {
    if (session.disposed) return
    if (!session.spawnSettled) {
      // Pode ser replay de um PTY vivo: espera o spawn dizer se o processo é novo.
      session.probesDeferred += 1
      return
    }
    session.terminal.input(PROGRAM_STATUS_PROBE_REPLY, false)
  }

  private applyProgramStatus(session: Session, report: Session['programStatus']): void {
    session.programStatus = report
    const current = session.snapshot.activity
    if (current === 'exited' || current === 'error') return
    if (!report) {
      // `clear`: a heurística volta a mandar.
      this.update(session, {
        statusSource: 'tela',
        blockKind: undefined,
        blockMessage: undefined,
        blockedAt: undefined,
        progress: undefined,
        silentIdle: false,
      })
      this.markWorking(session)
      return
    }
    // `error` do programa é falha da conversa (API, rede), não processo morto:
    // o `error` da atividade significa "não subiu", então fica em repouso e avisa.
    const activity: SessionActivity =
      report.state === 'working' ? 'working' : report.state === 'blocked' ? 'waiting_approval' : 'idle'
    const blocked = report.state === 'blocked'
    // Relato repetido não reinicia a espera: é ela que ordena o painel de aprovações.
    const blockedAt = current === 'waiting_approval' ? (session.snapshot.blockedAt ?? Date.now()) : Date.now()
    this.clearIdleTimer(session)
    this.update(session, {
      activity,
      statusSource: 'osc7501',
      blockKind: blocked ? report.kind : undefined,
      blockMessage: blocked ? report.msg : undefined,
      blockedAt: blocked ? blockedAt : undefined,
      progress: report.progress,
      silentIdle: report.state === 'idle',
      subject: report.title ?? session.snapshot.subject,
      scrollback: readScrollbackStatus(session.terminal, session.outputLineCount, session.snapshot.scrollback),
    })
  }

  /**
   * Escuta os dois sinais de que o chat do Codex abriu de verdade: o estado do
   * programa (OSC 7501, Codex 0.163+) e o título da janela depois que o
   * compositor apareceu (0.158+). Ver `CodexStartupState`.
   */
  private watchCodexStartup(session: Session): void {
    const { terminal } = session
    terminal.parser.registerOscHandler(CODEX_PROGRAM_STATUS_OSC, (data) => {
      if (data.includes('app=codex')) {
        this.markCodexChatOpened(session)
      }
      // Nenhum outro tratador usa este OSC; `false` só deixa o xterm seguir.
      return false
    })
    terminal.onTitleChange((title) => {
      const startup = session.codexStartup
      const repeated = title === startup.lastTitle
      startup.lastTitle = title
      if (startup.chatOpened || repeated) {
        return
      }
      // O ConPTY pode mandar o título antes do quadro que apaga a tela de
      // confiança; por isso vale também o compositor já visto antes.
      if (startup.composerSeen || hasCodexInteractivePrompt(readViewport(terminal))) {
        this.markCodexChatOpened(session)
      }
    })
  }

  /**
   * Enquanto há contexto a entregar e o chat não abriu, guarda a versão do
   * cabeçalho e se o compositor já apareceu. Roda a cada mudança de tela, e só
   * nessa janela.
   */
  private trackCodexStartupScreen(session: Session): void {
    const startup = session.codexStartup
    if (
      session.command !== 'codex' ||
      startup.chatOpened ||
      !session.rawInitialText ||
      session.initialTextSent ||
      (startup.composerSeen && startup.version !== undefined)
    ) {
      return
    }
    const viewport = readViewport(session.terminal)
    startup.version ??= readCodexVersion(viewport)
    startup.composerSeen ||= hasCodexInteractivePrompt(viewport)
  }

  private markCodexChatOpened(session: Session): void {
    if (session.codexStartup.chatOpened || session.disposed) {
      return
    }
    session.codexStartup.chatOpened = true
    // O quadro do chat costuma chegar junto; não esperar a próxima volta da espera.
    if (session.initialText && !session.initialTextSent) {
      this.scheduleInitialText(session, 0)
    }
  }

  /**
   * O Codex ainda está abrindo atrás do compositor provisório.
   *
   * Só vale para versão lida do cabeçalho e que sabemos ter esse compositor
   * (0.158+). Sem versão, fica o comportamento de antes: o compositor visível
   * libera a escrita.
   */
  private isCodexStillStarting(session: Session, viewport: string): boolean {
    const startup = session.codexStartup
    if (session.command !== 'codex' || startup.chatOpened) {
      return false
    }
    startup.version ??= readCodexVersion(viewport)
    return startup.version !== undefined && codexOpensProvisionalComposer(startup.version)
  }

  /**
   * Confiança na pasta do Codex (texto antigo e o do 0.158+, ver
   * `isCodexTrustPrompt`). Só responde sozinho com o Yolo; sem ele, quem
   * decide confiar numa pasta nova é a pessoa. A seleção já começa em confiar,
   * então basta o Enter.
   */
  private handleCodexTrustPrompt(session: Session, screen: string): void {
    if (!this.awaitsCodexTrust(session) || !isCodexTrustPrompt(screen)) {
      return
    }

    session.codexTrustHandled = true
    this.clearInitialTextTimer(session)

    const canAutoAccept = session.args.includes(
      '--dangerously-bypass-approvals-and-sandbox',
    )
    if (!canAutoAccept) {
      return
    }

    setTimeout(() => {
      if (!session.disposed) {
        this.writePtySafely(session, '\r', { automatic: true })
      }
    }, SCREEN_ACCEPT_DELAY_MS)

    this.scheduleInitialText(session, POST_ACCEPT_INITIAL_TEXT_DELAY_MS)
  }

  /**
   * Guarda os últimos bytes de saída do Codex numa janela rolante, só para
   * `finishExit` reconhecer se o banner de auto-update ("Please restart
   * Codex") apareceu pouco antes do processo terminar. Diferente dos outros
   * `handle*`, não reage no ato — o auto-update não pede uma tecla, só um
   * relançamento depois que o processo já morreu sozinho.
   */
  private trackCodexUpdateBanner(session: Session, data: string): void {
    if (session.command !== 'codex' || !data) {
      return
    }

    session.codexUpdateWindow.append(data)
  }

  /**
   * As três varreduras de tela de aceite leem a mesma janela de saída recente.
   * Rodam a cada pedaço só até a tela delas aparecer ou o REPL ser reconhecido
   * (`trackReplRecognized`): antes, numa pasta já confiável a tela nunca vinha
   * e a varredura rodava a sessão inteira (~83 µs por pedaço, 28/09/2026).
   */
  private scanAcceptScreens(session: Session, data: string): void {
    if (!data || !this.hasPendingAcceptScreen(session)) {
      return
    }

    session.acceptScreenWindow.append(data)
    const screen = session.acceptScreenWindow.toString()
    this.handleCodexTrustPrompt(session, screen)
    this.handleClaudeBypassWarning(session, screen)
    this.handleClaudeTrustPrompt(session, screen)
  }

  private hasPendingAcceptScreen(session: Session): boolean {
    return (
      !session.replRecognized &&
      (this.awaitsCodexTrust(session) ||
        this.awaitsClaudeBypassWarning(session) ||
        this.awaitsClaudeTrust(session))
    )
  }

  private awaitsCodexTrust(session: Session): boolean {
    return session.command === 'codex' && !session.codexTrustHandled
  }

  private isClaudeYolo(session: Session): boolean {
    return session.command === 'claude' && session.args.includes('--dangerously-skip-permissions')
  }

  private awaitsClaudeBypassWarning(session: Session): boolean {
    return this.isClaudeYolo(session) && !session.claudeBypassHandled
  }

  private awaitsClaudeTrust(session: Session): boolean {
    return this.isClaudeYolo(session) && !session.claudeTrustHandled
  }

  /**
   * Sinal positivo de que as telas de aceite ficaram para trás: a linha de
   * entrada da CLI está pronta (`readInputLineState`), sem tela de decisão e,
   * no Codex 0.158+, com o chat de verdade aberto (o compositor provisório vem
   * ANTES da tela de confiança). Não serve o `initialTextSent`: o prazo de
   * emergência de `scheduleInitialText` o marca pelo relógio, sem REPL, e uma
   * tela de confiança tardia ficaria sem resposta, com a sessão presa no menu.
   * Roda a cada mudança de tela, só enquanto alguma varredura está pendente.
   */
  private trackReplRecognized(session: Session): void {
    if (!this.hasPendingAcceptScreen(session)) {
      return
    }
    const viewport = readViewport(session.terminal)
    if (
      !readInputLineState(session.command, viewport)?.ready ||
      looksLikeApprovalPrompt(viewport) ||
      this.isCodexStillStarting(session, viewport)
    ) {
      return
    }
    session.replRecognized = true
    session.acceptScreenWindow.clear()
  }

  /**
   * Lê a saída inicial de um spawn que subiu com argumentos de retomada à
   * procura da resposta "essa conversa não existe" ou "faça login" (as frases
   * medidas estão em `resume-outcome-detector.ts`).
   *
   * A janela fecha no que vier primeiro:
   * - 30 s depois do spawn (`RESUME_FAILURE_WINDOW_MS`): a CLI responde a uma
   *   retomada impossível no boot;
   * - a primeira tecla ou escrita na entrada (`inputTouched`: a pessoa
   *   digitando, um envio do canvas). Dali em diante o que aparece responde a ela, não à
   *   retomada — um "faça login" depois da primeira mensagem é problema da
   *   conta, que a vigia de contas já trata, e a conversa foi, sim, retomada.
   *   Exceção: se a CLI abriu numa tela inicial (no Claude, o tema numa pasta
   *   de configuração nova ou a confiança na pasta), responder a ela não é a
   *   primeira mensagem; a janela segue aberta por `RESUME_ONBOARDING_WINDOW_MS`,
   *   e a ausência da conversa é reconhecida depois da resposta.
   * - o reconhecimento: avisa uma vez só.
   */
  private watchResumeOutcome(session: Session, data: string): void {
    const watch = session.resumeWatch
    if (!watch || watch.pending || !data) {
      return
    }

    const onboarding = watch.detector.onboarding()
    const windowMs = onboarding ? RESUME_ONBOARDING_WINDOW_MS : RESUME_FAILURE_WINDOW_MS
    if ((session.inputTouched && !onboarding) || Date.now() - watch.startedAt > windowMs) {
      // Ainda sem resposta do spawn, a vigia fica para `confirmResumeWatch`
      // descartá-la; confirmado, ela já pode sair.
      if (watch.confirmed) session.resumeWatch = undefined
      return
    }

    const reason = watch.detector.feed(data)
    if (!reason) {
      return
    }
    watch.pending = reason
    if (watch.confirmed) {
      this.reportResumeFailure(session)
    }
  }

  /**
   * O processo saiu. Algumas recusas só valem com o código de saída (o Gemini
   * imprime "No previous sessions found for this project." sem o ID e sai com
   * 42; ver `ResumeOutcomeDetector.exit`). Mesma janela de `watchResumeOutcome`:
   * depois dela, ou da primeira tecla, a saída não responde mais à retomada.
   */
  private watchResumeExit(session: Session, exitCode: number): void {
    const watch = session.resumeWatch
    if (!watch || watch.pending) {
      return
    }
    if (session.inputTouched || Date.now() - watch.startedAt > RESUME_FAILURE_WINDOW_MS) {
      return
    }
    const reason = watch.detector.exit(exitCode)
    if (!reason) {
      return
    }
    watch.pending = reason
    if (watch.confirmed) {
      this.reportResumeFailure(session)
    }
  }

  /** O spawn subiu um processo novo: a falha vista antes da resposta já vale. */
  private confirmResumeWatch(session: Session): void {
    const watch = session.resumeWatch
    if (!watch) {
      return
    }
    watch.confirmed = true
    if (watch.pending) {
      this.reportResumeFailure(session)
    }
  }

  private reportResumeFailure(session: Session): void {
    const watch = session.resumeWatch
    session.resumeWatch = undefined
    if (!watch?.pending || session.disposed) {
      return
    }

    session.detectedResumeFailure = {
      sessionId: watch.reference.sessionId,
      reason: watch.pending,
      at: Date.now(),
    }
    try {
      session.launchOptions.onResumeFailure?.(watch.pending, watch.reference)
    } catch {
      // Quem ouve é a interface; um erro dela não pode derrubar o caminho da
      // saída do PTY, que ainda vai escrever este pedaço no xterm.
    }
  }

  /**
   * O Claude em modo yolo (`--dangerously-skip-permissions`) abre todo processo
   * novo no aviso do modo, antes do REPL: um terminal yolo salvo no canvas
   * parece ter "voltado ao normal" depois de reiniciar o app. Aceita o aviso
   * quando ele aparece de fato no stream de saída, e não num delay adivinhado.
   *
   * A seleção nesse aviso começa em "1. No, exit", então aceitar é descer uma
   * opção e confirmar. É por isso que a tecla depende de reconhecer a tela certa:
   * as mesmas teclas na tela de confiança na pasta (onde a seleção já começa em
   * "Yes, proceed") escolheriam sair e matariam a CLI.
   */
  private handleClaudeBypassWarning(session: Session, screen: string): void {
    if (!this.awaitsClaudeBypassWarning(session) || !isClaudeBypassPermissionsWarning(screen)) {
      return
    }

    session.claudeBypassHandled = true
    this.clearInitialTextTimer(session)
    this.acceptClaudeDecisionScreen(session, isClaudeBypassPermissionsWarning)
    this.scheduleInitialText(session, POST_ACCEPT_INITIAL_TEXT_DELAY_MS)
  }

  /**
   * A Claude Code mostra esta checagem de confiança de workspace na primeira
   * vez que abre uma pasta que ela nunca viu — inclusive em modo yolo
   * (`--dangerously-skip-permissions`), medido ao vivo: a flag pula a
   * aprovação de ferramenta, não esta tela. Sem tratá-la à parte, o fallback
   * de `scheduleInitialText` acabava digitando o contexto inicial dentro
   * deste menu, e a sessão começava sem contexto nenhum.
   *
   * Só responde sozinho em modo yolo: fora dele, a pessoa está olhando o
   * terminal e é ela quem decide confiar ou não numa pasta nova — não é uma
   * decisão para o app tomar em silêncio.
   */
  private handleClaudeTrustPrompt(session: Session, screen: string): void {
    if (!this.awaitsClaudeTrust(session) || !isClaudeTrustPrompt(screen)) {
      return
    }

    session.claudeTrustHandled = true
    this.clearInitialTextTimer(session)
    this.acceptClaudeDecisionScreen(session, isClaudeTrustPrompt)
    this.scheduleInitialText(session, POST_ACCEPT_INITIAL_TEXT_DELAY_MS)
  }

  /**
   * Responde uma tela de decisão do Claude cuja seleção começa na primeira
   * opção ("No, exit"): desce uma linha e confirma. Serve tanto para o aviso
   * do modo bypass quanto para a checagem de confiança na pasta — as duas
   * usam a mesma navegação, só o texto muda, e é o texto (`isStillShowing`)
   * que decide se a tela ainda está lá.
   *
   * As duas teclas vão em escritas separadas porque juntas não funcionam — a CLI
   * ignora a confirmação e o aviso fica na tela. E o resultado é reconferido pela
   * tela, não pelo relógio: enquanto o aviso continuar visível, a tecla se
   * perdeu no redesenho e vale reenviar.
   */
  private acceptClaudeDecisionScreen(
    session: Session,
    isStillShowing: (viewport: string) => boolean,
    attempt = 1,
  ): void {
    if (attempt > SCREEN_ACCEPT_ATTEMPTS) {
      return
    }

    setTimeout(() => {
      if (session.disposed) {
        return
      }
      // Na primeira tentativa a tela acabou de ser reconhecida no stream, e o
      // xterm pode ainda não ter desenhado; a partir da segunda, a tela já é
      // fonte confiável de "o aceite passou ou não".
      if (attempt > 1 && !isStillShowing(readViewport(session.terminal))) {
        return
      }

      this.writePtySafely(session, '\x1b[B')
      setTimeout(() => {
        // No reenvio a CLI lenta pode ter trocado de tela entre a seta e o Enter:
        // ele cairia no REPL e submeteria o contexto já digitado.
        if (session.disposed || (attempt > 1 && !isStillShowing(readViewport(session.terminal)))) {
          return
        }
        this.writePtySafely(session, '\r', { automatic: true })
        this.acceptClaudeDecisionScreen(session, isStillShowing, attempt + 1)
      }, KEY_SEQUENCE_DELAY_MS)
    }, SCREEN_ACCEPT_DELAY_MS)
  }

  private update(session: Session, patch: Partial<SessionSnapshot>): void {
    const { activity } = session.snapshot
    const startsWork = patch.activity === 'working' && activity !== 'working' && activity !== 'waiting_approval'
    session.snapshot = {
      ...session.snapshot,
      ...patch,
      ...(startsWork ? { workingSince: Date.now() } : {}),
      previewLines: computePreview(session.terminal),
      // A frase do Google fica fora das últimas linhas da prévia: lê a tela inteira, só no Gemini.
      ...(providerIdentity(session.command).id === 'gemini'
        ? { accountRefused: showsGeminiAccountRefusal(readViewport(session.terminal)) }
        : {}),
    }
    this.snapshots = { ...this.snapshots, [session.id]: session.snapshot }
    // Processo encerrado: a barra some mesmo sem saída nova.
    if (patch.activity) session.scrollbar?.refresh()
    for (const listener of session.listeners) {
      listener(session.snapshot)
    }
    this.notifyAll()
  }

  /**
   * Publishes the rollover marker at most once per state transition. Keeping
   * `retainedRows` current during the idle transition is enough for the UI;
   * while a CLI is streaming, React should continue to receive only activity
   * transitions and not one update per output chunk.
   */
  private syncScrollbackStatus(session: Session): void {
    const next = readScrollbackStatus(session.terminal, session.outputLineCount, session.snapshot.scrollback)
    const previous = session.snapshot.scrollback
    if (
      previous &&
      previous.limit === next.limit &&
      previous.historyTruncated === next.historyTruncated &&
      previous.nearLimit === next.nearLimit
    ) {
      return
    }

    this.update(session, { scrollback: next })
  }

  private notifyAll(): void {
    for (const listener of this.allListeners) {
      listener()
    }
  }
}

/** Opções de um processo novo depois que o primeiro pedido já foi digitado: só o contexto volta. */
function withoutSentRequest(options: SessionOptions): SessionOptions {
  const { contextWithoutRequest, ...rest } = options
  return {
    ...rest,
    requestSent: true,
    ...(contextWithoutRequest !== undefined
      ? { initialText: contextWithoutRequest, initialTextIsHandoff: false }
      : {}),
  }
}

/**
 * Aviso do bloco relançado numa conversa nova: o que aconteceu, o motivo (já
 * sem IDs) e, se for o caso, que a passagem também ficou de fora.
 */
function buildRelaunchWithoutResumeWarning(reason: string, handoffWithheld: boolean): string {
  return [
    CODEX_RELAUNCH_NEW_CONVERSATION_NOTICE(),
    reason,
    handoffWithheld ? translate('agentes.codex.passagemRetida') : '',
  ]
    .filter(Boolean)
    .join(' ')
}
