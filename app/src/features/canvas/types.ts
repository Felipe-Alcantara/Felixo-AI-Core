import type { AccountFailureClass } from '../shared/types/account-chain'
import type {
  AgentResumeChoice,
  AgentResumeFailure,
  AgentResumePlan,
  AgentSessionReference,
} from './services/agent-session'
import type { TerminalResumeBanner } from './services/terminal-resume-banner'
import type { WorkMark } from './services/workflow-recovery'
import type { PromptInsertionMetadata } from '../shared/types/prompt-insertion'
import type { CloudSessionErrorCode, CloudSessionInfo } from '../shared/types/cloud-session'
import type { PersistedClaudeApiConversation } from './services/claude-api-conversation'

export type CanvasNodeType =
  | 'terminal'
  | 'note'
  | 'group'
  | 'file'
  | 'webpage'
  | 'notionTasks'
  | 'n8nExecutions'
  | 'drawing'
  | 'excalidrawDrawing'
  | 'diagram'
  | 'cloud-session'
  | 'claude-api'
  | 'phone-session'

/** Onde uma task de um lote do orquestrador está. */
export type OrchestrationTaskState = 'waiting' | 'running' | 'done' | 'failed'

/**
 * Uma task de um lote do orquestrador. O estado fica gravado porque a
 * atividade do terminal só existe com o app aberto: depois de reiniciar, o
 * último estado conhecido é o que a pessoa vê.
 */
export type OrchestrationTask = {
  id: string
  titulo: string
  /** Terminal que executa a task; ausente enquanto ela espera por causa de um teto. */
  terminalId?: string
  state: OrchestrationTaskState
  /** O agente já trabalhou nela: separa "ocioso, ainda não começou" de "voltou a esperar". */
  worked?: boolean
  /** A pessoa marcou a task como concluída; a atividade do terminal não a desfaz. */
  manual?: boolean
  /** Por que ela espera (teto atingido) ou por que falhou. */
  note?: string
  /** Detalhe que vai ao agente; guardado enquanto a task espera, para a fila poder abri-la depois. */
  contexto?: string
  /** Task do bloco Tarefas Notion: só o id da conexão do app, nunca o token. */
  notionConnectionId?: string
  /** Pasta local do repositório da task do Notion, guardada com o contexto. */
  pasta?: string
  /** A fila abriu esta task porque sobrou vaga. */
  openedByQueue?: boolean
}

/** O lote de tasks que um grupo do canvas orquestra (ver `orchestration-batch.ts`). */
export type GroupOrchestration = {
  createdAt: string
  cwd?: string
  tasks: OrchestrationTask[]
  /** A pessoa autorizou abrir e começar as que esperam quando houver vaga. */
  autoOpen?: boolean
  /** Por que a fila parou sozinha (teto do total ou "Somente leitura"). */
  queueStopped?: string
}

export type GroupNodeData = {
  label?: string
  /** Presente nos grupos criados pelo painel Orquestrador: o lote e o progresso de cada task. */
  orchestration?: GroupOrchestration
}

/**
 * How the linked .md is treated:
 * - `scratchpad` (default): a light, free-form living log (objective, state,
 *   blockers, next step, signals) that cheap models keep accurate in a loop.
 * - `plan`: the block can ask a connected terminal to write a concrete repo
 *   diagnosis (problems, incomplete, helpers, improvements) into the file.
 */
export type FileNodeMode = 'scratchpad' | 'plan'

/** Metadata safe to persist beside an image produced by an AI operation. */
export type CanvasImageMetadata = {
  /** The image is rendered as a file artifact, never as HTML or a remote URL. */
  kind: 'generated-image' | 'local-image'
  mimeType: string
  prompt?: string
  model?: string
  createdAt?: string
  cost?: number
  requestId?: string
  /** Temporary artifacts can be removed with the explicit cleanup action. */
  temporary?: boolean
}

/** Áudio ou vídeo que um agente salvou na pasta vigiada; chega pelo mesmo canal da imagem gerada. */
export type CanvasMediaArtifact = {
  kind: 'generated-media'
  path: string
  name: string
  mimeType: string
  size: number
  /** Id do bloco do terminal que o gerou. */
  agentNodeId: string
}

/** Main-process result used to create a persistent image file node. */
export type CanvasImageArtifact = CanvasImageMetadata & {
  path: string
  name: string
  size: number
  /** Id do bloco do terminal, quando quem pediu a imagem foi um agente. */
  agentNodeId?: string
}

export type FileNodeData = {
  /** Filename of the .md inside the app's canvas-files directory. */
  fileName?: string
  /**
   * Absolute path of a text file that already existed on disk, opened by the
   * person. Mutually exclusive with `fileName`: when present the block only
   * points at someone else's file, so it neither creates nor deletes it — and
   * the scratchpad/plan modes, which are about coordinating agents through a
   * file the block owns, don't apply.
   */
  filePath?: string
  /** Basename of `filePath`, kept so the header reads well before the file loads. */
  fileLabel?: string
  label?: string
  /** Per-block mode; defaults to `scratchpad` when absent. */
  mode?: FileNodeMode
  /** Image nodes reuse the file block but never pass image bytes through state. */
  fileKind?: 'image'
  /** MIME/path metadata returned by the main process for image artifacts. */
  image?: CanvasImageMetadata
  /** Áudio ou vídeo gerado por um agente: remover o bloco apaga o arquivo (imagem usa `image.temporary`). */
  temporary?: boolean
}

/**
 * A canvas skill: a named, described pointer to a file the agent should use.
 * Activating it tells a connected terminal's agent to read/apply that file.
 */
export type CanvasSkill = {
  id: string
  name: string
  description: string
  /**
   * Where the agent finds the skill: an absolute path to the SKILL.md for
   * skills on disk, or the public URL of the original source for third-party
   * ones — those are referenced, never downloaded or rewritten, so the credit
   * stays with the author and the catalog doesn't age with the app.
   */
  path: string
  /** Who provides it: the app's own library, a third party, or the person. */
  source?: 'builtin' | 'community' | 'user'
  /** For third-party skills, the repository/site it comes from. */
  origin?: string
  /** Agentes que podem receber a skill (ids de AgentId); ausente = todos. Licença do fornecedor. */
  agents?: string[]
  /** Contas do Claude que já a recebem do claude.ai (`''` = Login do sistema): nelas não é listada. */
  nativeInAccounts?: string[]
  /** MCPs que a skill pressupõe (ids do registro); só o agente que recebe um deles a vê. Ausente = todos. */
  mcp?: string[]
}

/** Outcome of an on-demand repo-diagnosis request from a file block. */
export type DiagnosisRequestStatus =
  | 'ok'
  | 'no-terminal'
  | 'no-file'
  | 'resolve-failed'
  /** O texto não chegou ao terminal (sessão ausente, escrita recusada). */
  | 'send-failed'

/** Origem de um bloco criado por uma troca confirmada da cadeia de contas. */
export type TerminalChainOrigin = {
  /** Id da proposta/troca no registro do main (também o ticket). */
  switchEventId: string
  fromNodeId: string
  reasonClass: AccountFailureClass
  /** ISO da confirmação. */
  decidedAt: string
}

/**
 * A conversa que o bloco tinha antes de a atual tomar o lugar dela (a pessoa
 * escolheu outra na lista, ou abriu uma nova). Guardada em vez de descartada:
 * o registro explica de onde o bloco veio, e nada some para esconder que a
 * retomada não foi exata.
 */
export type PreviousAgentSession = {
  reference: AgentSessionReference
  replacedAt: number
}

/** Worktree em que o app isolou o agente: a pasta do bloco (`path`) e o repositório de onde saiu. */
export type TerminalWorktree = {
  repoRoot: string
  path: string
  branch: string
  baseBranch: string
}

export type TerminalNodeData = {
  /** Optional binary to launch; defaults to the shell on the backend. */
  command?: string
  /** CLI arguments for the command (model/effort/yolo flags). */
  args?: string[]
  /** Working directory to open the terminal in; defaults to the app cwd. */
  cwd?: string
  /** Presente quando o agente nasceu isolado; só vale enquanto `cwd` é a pasta dela. */
  worktree?: TerminalWorktree
  /** A pasta da worktree sumiu. Lido do disco a cada abertura, nunca gravado. */
  worktreeRemoved?: boolean
  /** Human label shown on the node header. */
  label?: string
  /**
   * Leitura ligada: a gaveta abre na aba Leitura e o cartão mostra a prévia
   * formatada. Persistido no bloco; ausente (o padrão) é o terminal como
   * sempre. Ver `terminal/reading/`.
   */
  readingMode?: boolean
  /**
   * Launcher configurado pela interface. O spawn direto do Openia recebe o
   * contexto do canvas; nodes antigos sem `run` preservam o menu opaco.
   */
  launchMode?: 'agent' | 'launcher'
  /** Text typed into the agent shortly after spawn (e.g. standing instruction). Persisted with the node so reopen replays it. */
  initialText?: string
  /** One-shot in-memory prompt used by responsibility handoff; never persisted. */
  handoffText?: string
  /**
   * Render-time flag (never persisted): the `initialText` handed to the
   * session carries a handoff, so an automatic relaunch must not resend it.
   */
  initialTextIsHandoff?: boolean
  /** Bloco aberto com primeiro pedido de preset: o contexto sem o pedido; nunca é salvo. */
  contextWithoutRequest?: string
  /** Render-time (never persisted): contexto de abertura que o Reiniciar reentrega. */
  restartContext?: string
  /** Render-time flag: waits for canvas connections/path resolution before spawning. */
  initialTextReady?: boolean
  /** Interpreter to try when `command` isn't installed (Windows `py`/`python`). */
  fallbackCommand?: string
  /**
   * "Run this file" sessions: the command is the whole job, so the terminal
   * must stay interactive after it finishes instead of closing with it.
   */
  keepShellOpen?: boolean
  /**
   * Conta com login próprio em que este terminal nasceu.
   *
   * Fica persistida no bloco de propósito: a sessão do provedor pertence à
   * conta, então reabrir o canvas precisa retomar na mesma — retomar noutra
   * conta é pior do que abrir o seletor.
   */
  accountId?: string
  /** Pessoa que responde por este agente (escolhida ao criar, editável nos detalhes); vai para o registro de sessões. */
  responsible?: string
  /** Conexão Notion do app (só o id) cujo token o main entrega em NOTION_TOKEN neste terminal. */
  notionConnectionId?: string
  /** Sessão do GitHub do agente: 'default' (a global), 'system' ou o id da sessão; vale no próximo spawn. */
  githubSessionChoice?: string
  /** Ids dos MCPs do registro entregues a este terminal; comando e segredo ficam no main. */
  mcpIds?: string[]
  /** Terminal do Claude que para nas ações de risco (preset). */
  confirmRisky?: boolean
  systemRecipesOnly?: boolean
  /** Provedor da CLI que criou este terminal; usado para validar a conta no PTY. */
  providerId?: string
  /**
   * Modo da conta do bloco. Ausente vale `pinned` (decisão 5): só é `chain` o
   * bloco aberto com "Automática (cadeia)" ou criado como continuação
   * confirmada. Persistido; a pessoa troca pelo painel de detalhes.
   */
  accountMode?: 'pinned' | 'chain'
  /**
   * Ticket de uso único da cadeia para o primeiro spawn deste bloco.
   * Transitório: nunca é persistido (reload e restart são spawn comum).
   */
  chainTicket?: string
  /** De onde veio esta continuação da cadeia; persistido, sem segredo. */
  chainOrigin?: TerminalChainOrigin
  /** No bloco antigo: o bloco que continuou o trabalho ("continuado em…"). */
  chainSuccessorNodeId?: string
  /** Start timestamp of the current PTY instance, persisted for reopen. */
  sessionStartedAt?: number
  /** Provider-owned conversation identity used only after exact compatibility checks. */
  agentSession?: AgentSessionReference
  /** Latest prompt provenance without its potentially sensitive body. */
  lastPromptInsertion?: PromptInsertionMetadata
  /** Render-time flag: launch the persisted provider session instead of generic /resume. */
  resumeAgentSession?: boolean
  /**
   * O que a CLI respondeu na última tentativa de retomar a conversa associada
   * (inexistente, ou pediu login). Persistido: sem ele, reabrir o app tentaria
   * a mesma retomada de novo e cairia no mesmo erro. Vale só para o ID que
   * carrega — trocar de conversa o torna inerte, sem apagá-lo.
   */
  resumeFailure?: AgentResumeFailure
  /**
   * A escolha da pessoa na faixa de retomada (lista da CLI ou conversa nova).
   * Transitória, nunca persistida: reabrir o app pergunta de novo em vez de
   * decidir em silêncio com a escolha de ontem.
   */
  resumeChoice?: AgentResumeChoice
  /**
   * Ponto de salvamento do workflow: o agente estava no meio de um turno (ou esperando uma
   * decisão) na última vez que o app o viu. Persistido; só o `idle` o apaga (ver
   * `workflow-recovery.ts`).
   */
  workMark?: WorkMark
  /** Conversa anterior à atual, quando o ID mudou; persistida (ver o tipo). */
  previousAgentSession?: PreviousAgentSession
  /** Render-time (nunca persistido): o plano de retomada do bloco, quando ele segue um. */
  resumePlan?: AgentResumePlan
  /**
   * Render-time (nunca persistido): a versão instalada da CLI com que o plano
   * foi decidido, para o store confirmar a retomada com a mesma versão.
   */
  resumeCliVersion?: string | null
  /** Render-time (nunca persistido): o Reiniciar espera a versão da CLI chegar. */
  resumeVersionPending?: boolean
  /** Render-time (nunca persistido): a faixa da retomada pendente; `null` sem pendência. */
  resumeBanner?: TerminalResumeBanner | null
  /**
   * Render-time only (never persisted): this terminal's position among the
   * currently open terminal blocks, 1-based in creation order. Recomputed on
   * every render from the live node list, so it stays contiguous as
   * terminals open/close — never a stored, ever-growing counter.
   */
  terminalIndex?: number
  /**
   * Render-time total used by the adaptive scrollback policy; never persisted.
   * Existing sessions keep the limit selected when they were created.
   */
  terminalCount?: number
}

/**
 * A canvas block that embeds a live <webview> — a mini-browser docked in the
 * canvas. Only the current/last-navigated URL is kept: back/forward history
 * lives in the webview's own in-memory session and is never serialized.
 */
export type WebpageNodeData = {
  /** Muda para mandar o bloco já montado ir a `url`. */
  navigateRequest?: number
  /** Current/last-navigated URL — restored as-is when the block reopens. */
  url?: string
  /** Human label shown on the node header (searchable). */
  label?: string
  /** O `label` veio do título da página (e não de um nome escolhido): ele segue o título ao reabrir. */
  labelFromPage?: boolean
  /**
   * Perfil do navegador interno (uma partição por perfil). Ausente = o perfil
   * Padrão, que é a partição que já existia — blocos antigos não mudam.
   */
  profileId?: string
}

/**
 * Bloco "Tarefas Notion": a conexão e a database que ele mostra, para reabrir
 * no mesmo lugar. Ausentes (bloco antigo) = a primeira conexão e database.
 */
/** Filtro e "até onde vi as falhas" do bloco de execuções do n8n; nada de chave nem de URL. */
export type N8nExecutionsNodeData = {
  label?: string
  workflowId?: string
  falhasVistasAte?: string
}

export type NotionTasksNodeData = {
  label?: string
  notionConnectionId?: string
  notionDataSourceId?: string
  /** Sincronização automática deste bloco; ausente = ligada. */
  notionAutoSync?: boolean
}

/**
 * Bloco "Agente na nuvem": uma sessão do Claude Code na nuvem (`claude --cloud`)
 * criada por um clique confirmado e acompanhada pelo cartão. Não é um
 * terminal: nada aqui é processo vivo, então abrir, restaurar ou importar o
 * canvas nunca cria sessão.
 *
 * Os campos levam o prefixo `cloud` porque `CanvasNodeData` é uma intersecção
 * plana de todos os tipos de bloco. `cwd` e `accountId` já existem no
 * terminal, e reaproveitá-los faria o código que varre "blocos com conta"
 * tratar este cartão como um terminal vivo daquela conta.
 */
export type CloudSessionStatus = 'draft' | 'launching' | 'created' | 'failed'

export type CloudSessionFollowUp = {
  /** ISO 8601 em UTC. */
  at: string
  text: string
  ok: boolean
  error?: CloudSessionErrorCode
}

export type CloudSessionNodeData = {
  /** Nome do cartão no cabeçalho e no dock de elementos. */
  label?: string
  /** O que a sessão deve fazer, 1 a 4000 caracteres. */
  cloudTask?: string
  /** Pasta do projeto; é o diretório de trabalho do `claude --cloud`. */
  cloudCwd?: string
  /** Vazio = Login do sistema. */
  cloudAccountId?: string
  /** Ausente (bloco antigo ou recém-criado sem dados) vale `draft`. */
  cloudStatus?: CloudSessionStatus
  /** A sessão criada; `createdAt` é carimbado pelo renderer. */
  cloudSession?: CloudSessionInfo & { createdAt: string }
  /** No máximo os 20 mais recentes. */
  cloudFollowUps?: CloudSessionFollowUp[]
  cloudError?: { code: CloudSessionErrorCode; message: string }
}

/**
 * Bloco de conversa do Claude por chave de API. Campos com prefixo `api`,
 * porque `CanvasNodeData` é uma interseção plana: reusar `accountId` ou `cwd`
 * faria as buscas por "bloco com conta" tratarem este bloco como terminal.
 */
export type ClaudeApiNodeData = {
  label?: string
  apiAccountId?: string
  /** Nome da conta quando o bloco nasceu, para mostrar mesmo se a conta sumir. */
  apiAccountLabel?: string
  apiCwd?: string
  apiModel?: string
  apiEffort?: string
  apiYolo?: boolean
  /** Contexto do canvas a mandar como primeira mensagem, uma vez. */
  apiInitialText?: string
  /** Primeiro pedido do preset, escrito na caixa de mensagem até o primeiro envio; nunca é salvo. */
  apiFirstRequest?: string
  apiContextSent?: boolean
  apiConversation?: PersistedClaudeApiConversation
}

/** Conversa começada no celular. O bloco só guarda qual é: as mensagens ficam no arquivo do Claude. */
export type PhoneSessionNodeData = {
  label?: string
  phoneSessionId?: string
}

export type NoteColor = 'amber' | 'emerald' | 'sky' | 'rose' | 'zinc'

export type NoteNodeData = {
  text?: string
  /** Sticky-note color; defaults to amber. */
  color?: NoteColor
  /** Human label shown on the node header (searchable). */
  label?: string
}

/**
 * Traço livre e leve, sem dependência nova: um punhado de caminhos SVG
 * (`<path d="M x y L x y ...">`), cada um com a cor/espessura escolhida na
 * hora do desenho. Guardado como string JSON (não array tipado) pelo mesmo
 * motivo do resto do canvas — `CanvasNodeData` é uma intersecção plana de
 * todos os tipos de node, então cada campo precisa ser serializável sem
 * ambiguidade com os campos dos outros tipos.
 */
export type DrawingStroke = {
  /** Atributo `d` de um `<path>` SVG, já pronto pra desenhar. */
  d: string
  color: string
  /** Espessura em px no espaço de coordenadas do próprio desenho. */
  width: number
}

export type DrawingNodeData = {
  /** `JSON.stringify(DrawingStroke[])`; vazio/ausente é uma tela em branco. */
  strokes?: string
  label?: string
}

/**
 * Modo avançado, estilo Excalidraw de verdade: formas, texto, setas, cores,
 * tudo que a lib oferece. `@excalidraw/excalidraw` só entra no bundle quando
 * um node deste tipo existe e é montado — `ExcalidrawDrawingNode.tsx` carrega
 * a lib via `React.lazy`, então quem nunca abre este node não paga o download.
 */
export type ExcalidrawDrawingNodeData = {
  /**
   * `JSON.stringify({ elements, appState })` — o retorno de `onChange` do
   * Excalidraw, guardando só o que é serializável e relevante pra reabrir a
   * mesma cena (sem `files`/imagens por ora: ficaria pesado demais pro
   * storage por node; documentado como follow-up caso vire pedido real).
   */
  scene?: string
  label?: string
}

/**
 * Bloco Diagrama: um texto curto (DSL, ASCII ou JSON) desenhado com posição automática.
 * Ligado a um arquivo, o arquivo é a fonte e `text` guarda a última cópia lida.
 */
export type DiagramNodeData = {
  text?: string
  /** Arquivo de um projeto, já autorizado pelo processo principal. */
  filePath?: string
  fileLabel?: string
  /** Arquivo da pasta do app, criado para um agente gravar o desenho. */
  fileName?: string
  label?: string
}

/**
 * The user's explicit ordering of the blocks, set by dragging rows in the
 * "Elementos" dock. It decides both the dock's list order and each terminal's
 * "#N" badge, and is persisted per node — the storage layer lists nodes by
 * `updated_at`, so without it the order reshuffles on every save/restart.
 * Absent on nodes created before this existed (and on freshly added blocks
 * until the first reorder); those fall back to their position in the loaded
 * list, which keeps them after the explicitly-ordered ones.
 */
export type OrderedNodeData = {
  orderIndex?: number
}

/**
 * Cor de moldura comum a todos os tipos de bloco (terminal, nota, arquivo,
 * página, Notion, desenho, grupo). É só o contorno/realce — nunca pinta o
 * conteúdo. Token, não hex livre, para manter contraste nos temas. Separada
 * de `NoteNodeData.color`, que é o papel da nota e segue como estava.
 */
export type FrameColor = 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'zinc'

export type FramedNodeData = {
  frameColor?: FrameColor
}

export type CanvasNodeData = TerminalNodeData &
  NoteNodeData &
  GroupNodeData &
  FileNodeData &
  WebpageNodeData &
  NotionTasksNodeData &
  N8nExecutionsNodeData &
  DrawingNodeData &
  ExcalidrawDrawingNodeData &
  DiagramNodeData &
  CloudSessionNodeData &
  ClaudeApiNodeData &
  PhoneSessionNodeData &
  OrderedNodeData &
  FramedNodeData

/** Shape persisted through the `window.felixo.canvas` bridge. */
export type PersistedCanvasNode = {
  id: string
  type: CanvasNodeType
  /** Parent group id, when the node lives inside a group. */
  parentId?: string | null
  position: { x: number; y: number }
  width?: number | null
  height?: number | null
  data: CanvasNodeData
  createdAt?: string
  updatedAt?: string
}

export type PersistedCanvasEdge = {
  id: string
  source: string
  target: string
  createdAt?: string
  updatedAt?: string
}

export type CanvasTransferBundle = {
  format: 'felixo-canvas'
  version: 1
  exportedAt: string
  nodes: PersistedCanvasNode[]
  edges: PersistedCanvasEdge[]
  files: Array<{ name: string; content: string }>
}

/** Estado de sincronização de um repositório após o fetch do Fetch All. */
export type FetchAllRepoState =
  | 'UP_TO_DATE'
  | 'NEEDS_PULL'
  | 'NEEDS_PUSH'
  | 'DIVERGED'
  | 'DIRTY'
  | 'CONFLICT'
  | 'NO_REMOTE'
  | 'NO_UPSTREAM'
  | 'DETACHED'
  | 'FETCH_ERROR'
  | 'GIT_ERROR'

export type FetchAllRepoStatus = {
  path: string
  name: string
  state: FetchAllRepoState
  /** Rótulo legível do estado, montado no processo principal. */
  stateLabel: string
  branch: string
  ahead: number
  behind: number
  detail: string
  dirtyFiles: string[]
}

/** Plano revisável: o que dá para resolver sozinho e o que só é reportado. */
export type FetchAllPlan = {
  upToDate: FetchAllRepoStatus[]
  toPull: FetchAllRepoStatus[]
  toPush: FetchAllRepoStatus[]
  problems: FetchAllRepoStatus[]
  total: number
}

/**
 * Pedido que um agente deixou pelo comando `felixo fetch-all pedir-execucao`.
 *
 * O agente nunca escreve: ele registra a intenção e a pessoa confirma no
 * painel. Por isso o pedido não carrega plano — o plano dele veio de outro
 * processo e já está velho quando chega aqui.
 */
export type FetchAllAgentRequest = {
  id: string
  acao: 'executar-plano'
  comCommit: boolean
  estado: 'pendente' | 'aceito' | 'recusado'
  pedidoEm: string
  origem: string
  resolvidoEm?: string
}

/**
 * Pedido que um agente deixou pelo comando `felixo canvas escrever`.
 *
 * Ao contrário da leitura (`canvas-listar`/`canvas-ler`), este pedido nunca
 * se resolve sozinho: fica pendente até a pessoa aceitar ou recusar no
 * painel — é o risco de segurança que a própria task nomeia (prompt
 * injection tentando mandar escrever em outro lugar).
 */
/** Tipos de agente que as permissões distinguem; `outro` é o terminal comum (`agent-permissions.cjs`). */
export type AgentKind = 'claude' | 'codex' | 'gemini' | 'antigravity' | 'opencode' | 'hermes' | 'openia' | 'outro'

/**
 * O que o main anota num pedido: quem pediu, só quando a assinatura confere e a ação pode ser liberada, e se a
 * pessoa já liberou.
 */
export type AgentGrantNote = { agente?: AgentKind; liberado?: boolean }

/** O que cada tipo de agente faz sem perguntar. */
export type AgentPermissions = {
  /** Tudo o que dá para liberar. */
  acoes: string[]
  /** `antes`: a escolha que "Liberar tudo" cobriu; desligar a chave volta a ela. */
  agentes: { agente: AgentKind; liberadas: string[]; antes: string[] }[]
  /** `false`: o sistema não cifrou o arquivo, e a escolha vale só até fechar o app. */
  persistente: boolean
  /** O chaveiro ainda não respondeu: a lista é só o que foi escolhido nesta abertura, não o que está guardado. */
  aguardando: boolean
}

export type CanvasWriteAgentRequest = AgentGrantNote & {
  id: string
  acao: 'canvas-escrever'
  idDoElemento: string
  conteudo: string
  estado: 'pendente' | 'aceito' | 'recusado'
  pedidoEm: string
  origem: string
  resolvidoEm?: string
}

/** Texto que um agente pediu para digitar em outro terminal (`felixo canvas enviar`). */
export type CanvasSendAgentRequest = AgentGrantNote & {
  id: string
  acao: 'canvas-enviar'
  /** Terminal de destino. */
  idDoElemento: string
  /** `canvas:<nó>` de quem pediu. */
  origemTerminalId: string
  texto: string
  semEnter?: boolean
  estado: 'pendente' | 'aceito' | 'recusado'
  pedidoEm: string
  origem: string
  resolvidoEm?: string
}

/** O que o painel "Pedidos de escrita" mostra: escrita numa nota ou texto para um terminal. */
export type CanvasAgentInputRequest = CanvasWriteAgentRequest | CanvasSendAgentRequest

/**
 * Pergunta com opções que um agente deixou pelo comando `felixo perguntar`.
 * A pessoa responde clicando; a resposta devolvida ao agente é sempre uma das
 * opções que o próprio pedido carrega.
 */
/** Revisão produtor × checador em aberto (`felixo revisao`). */
export type CanvasAgentReview = {
  id: string
  /** Nome do arquivo enviado; `arquivo` é o caminho completo. */
  nome: string
  arquivo: string
  /** Nome do bloco que produziu, quando veio de um terminal do app. */
  papel: string | null
  /** `escalada` espera a pessoa; `reaberta` é a que ela já liberou. */
  estado: 'pendente' | 'recusada' | 'escalada' | 'reaberta'
  rodada: number
  motivo: string | null
}

export type CanvasAgentQuestion = {
  id: string
  acao: 'perguntar'
  pergunta: string
  opcoes: Array<{ label: string; descricao?: string }>
  estado: 'pendente' | 'aceito' | 'recusado'
  pedidoEm: string
  origem: string
  resolvidoEm?: string
}

/** Rotina do sistema que um agente propõe criar ou remover (`felixo rotina`), à espera da pessoa. */
export type CanvasRoutineRequest = {
  id: string
  pedidoEm: string
  origem: string
  titulo: string
  detalhes: string[]
  /** Rótulo do botão de aceitar ("Criar" ou "Remover"). */
  aceitar: string
}

/** Ajuste do sistema que um agente propõe aplicar ou desfazer (`felixo sistema`), à espera da pessoa. */
export type CanvasSystemRequest = CanvasRoutineRequest

/** Um ajuste que o app fez no computador, com o valor anterior guardado. */
export type CanvasSystemChange = {
  id: string
  titulo: string
  de: string
  para: string
  em: string
  origem?: string
  /** Ausente quando o app caiu no meio da mudança. */
  ok?: boolean
  mensagem?: string
  desfeito?: string
}

/** Uma rotina que o app registrou no agendador do sistema. */
export type CanvasRoutine = {
  id: string
  nome: string
  /** Frases prontas: o que faz e quando. */
  oque: string
  quando: string
  pausada: boolean
  concluida: boolean
  /** `false` quando a tarefa sumiu do sistema (apagada por fora ou na desinstalação). */
  noSistema: boolean
  proxima: number | null
  ultima: { em: string; ok: boolean; mensagem?: string } | null
}

/**
 * Script de usuário (Tampermonkey nativo) que um agente propõe instalar
 * (`felixo browser script add`), à espera da pessoa: ela lê o código e o
 * alcance antes de aceitar.
 */
export type CanvasAgentScriptRequest = {
  id: string
  acao: 'pagina-script'
  operacao: 'registrar'
  nome: string
  match: string[]
  mundo: 'pagina' | 'isolado'
  codigo: string
  /** `// @run-at document-start`: roda antes do código da página. */
  noInicio?: boolean
  estado: 'pendente' | 'aceito' | 'recusado'
  pedidoEm: string
  origem: string
}

/** Script de usuário já instalado, como as Configurações o recebem. */
export type UserScript = {
  id: string
  nome: string
  match: string[]
  /** O `match` em texto para a pessoa ("TODAS as páginas web" quando for total). */
  alcance: string
  mundo: 'pagina' | 'isolado'
  codigo: string
  noInicio?: boolean
  ativo: boolean
  instaladoEm: string
}

/** Script que rodou (ou não conseguiu) no documento atual de um bloco Página Web. */
export type UserScriptRun = { id: string; nome: string; falhou: boolean }

/**
 * Comando `git`/`gh` que um agente pede para rodar com OUTRA sessão do GitHub
 * (`felixo github pedir`), à espera da pessoa. O resultado nunca passa pela tela.
 */
export type CanvasGithubRequest = AgentGrantNote & {
  id: string
  /** O que o agente escreveu em `--conta` (login ou id da sessão). */
  conta: string
  /** O login da sessão pedida, quando ela existe. */
  contaLogin: string | null
  executavel: 'git' | 'gh'
  args: string[]
  cwd: string
  motivo: string
  estado: 'pendente'
  pedidoEm: string
  origem: string
}

/** Uma task que um coordenador pede para abrir como agente. */
export type CanvasAgentLaunchTask = {
  titulo: string
  contexto?: string
  /** Só o lote montado no bloco Tarefas Notion preenche; o pedido de um coordenador nunca. */
  notionConnectionId?: string
  /** Pasta local do repositório da task; também só o lote do bloco Tarefas Notion preenche. */
  pasta?: string
  /** Id que o main reservou para o bloco: é por ele que o custo do terminal entra na soma do teto. */
  nodeId?: string
}

/**
 * Pedido de um coordenador para abrir um agente por task
 * (`felixo canvas abrir-agentes`), à espera da pessoa. O app abre os
 * terminais só depois do aceite e dentro dos tetos do orquestrador.
 */
export type CanvasAgentLaunchRequest = AgentGrantNote & {
  id: string
  acao: 'abrir-agentes'
  tarefas: CanvasAgentLaunchTask[]
  estado: 'pendente' | 'aceito' | 'recusado'
  pedidoEm: string
  origem: string
  resolvidoEm?: string
  /** Gasto informado pelos agentes já abertos por esta via e o "Teto de custo" (0 = sem teto). */
  custo?: { gastoUsd: number; tetoUsd: number }
}

/**
 * Pedido de um agente para abrir uma página (`felixo browser open`), à
 * espera da pessoa. `modo` é o destino que o agente sugeriu; quem decide é o
 * cartão de confirmação.
 */
export type CanvasAgentBrowserRequest = AgentGrantNote & {
  id: string
  /** Já serializada pela política de URL web. */
  url: string
  modo: 'externo' | 'embutido'
  /** Perfil do navegador interno pedido por nome (só vale para a Página Web). */
  perfil?: string
  /** Pasta em que o agente rodou o comando. */
  origem: string
  pedidoEm: string
}

/**
 * Pedido de um agente para olhar um bloco Página Web (`felixo browser capture`
 * ou `read`), à espera da pessoa. Só olhar: nada que clique, digite ou leia login.
 */
export type CanvasAgentWebpageInspectRequest = AgentGrantNote & {
  id: string
  idDoElemento: string
  tipo: 'captura' | 'dom' | 'logs' | 'estrutura' | 'rede'
  origem: string
  pedidoEm: string
}

export type CanvasAgentWebpageActRequest = AgentGrantNote & {
  id: string
  idDoElemento: string
  tipo: 'clicar' | 'digitar' | 'rolar' | 'tecla'
  x?: number
  y?: number
  dy?: number
  tecla?: string
  /** Só quantos caracteres: o texto nunca chega ao cartão. */
  caracteres?: number
  campoSensivel?: 'senha' | 'pagamento' | 'quadro'
  origem: string
  pedidoEm: string
}

export type CanvasAgentWebpageActSession = {
  idDoElemento: string
  /** Instante (ms) em que a sessão acaba. */
  expiraEm: number
}

export type FetchAllActionResult = {
  status: FetchAllRepoStatus
  action: 'pull' | 'push' | 'commit'
  ok: boolean
  message: string
}

export type FetchAllSettings = {
  /** Vazio significa que a interface precisa pedir um escopo antes de varrer. */
  scanRoots: string[]
  excludeDirs: string[]
  ignoredPaths: string[]
}

/** Escopo calculado antes da varredura, incluindo a prévia de discos locais. */
export type FetchAllScanScope = {
  configured: string[]
  /** Raízes efetivas; fica vazio enquanto uma configuração ampla aguarda confirmação. */
  resolved: string[]
  /** Discos locais candidatos quando não há raízes configuradas. */
  available: string[]
  requiresConfirmation: boolean
  reason: string
  expectedCost: string
  scopeKey: string
}

/** Avanço da passada, publicado pelo processo principal enquanto ela roda. */
export type FetchAllProgress = {
  phase: 'idle' | 'scanning' | 'analyzing' | 'executing'
  type: 'scan' | 'analyze' | 'execute' | 'done'
  scannedDirs?: number
  foundRepos?: number
  currentPath?: string
  analyzed?: number
  total?: number
  repoName?: string
  stateLabel?: string
  done?: number
  result?: FetchAllActionResult
}
