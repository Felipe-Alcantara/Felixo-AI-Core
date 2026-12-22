import type {
  SystemDesignGuide,
  SystemDesignGuideOrigin,
  SystemDesignLayer,
  SystemDesignSyncState,
} from '../../shared/system-design/types'
import { isSubmittedTerminalText, toSubmittedTerminalText } from '../terminal/terminal-input'
import { buildSkillsManifestPrompt } from './skills-manifest'
import { withReplyLanguage } from '../../i18n/reply-language'
import type { CanvasSkill } from '../types'
import {
  buildResumeFallbackNotice,
  explainAgentResume,
  type AgentResumeChoice,
  type AgentResumeFailure,
  type AgentSessionReference,
} from './agent-session'
import { quotePromptPath } from './prompt-paths'
import {
  WORKFLOW_NOTION_PROMPT,
  WORKFLOW_NOTION_PROMPT_MARKER,
  WORKFLOW_PROMPT,
  WORKFLOW_PROMPT_MARKER,
} from './workflow-prompt'

/**
 * Standing instruction typed into a terminal that opens WITH an agent
 * (Claude/Gemini/Codex), telling it to follow the project's quality standard
 * regardless of the task. Independent of file-block linking.
 */

/**
 * A fonte do padrão de qualidade que o texto padrão aponta. Vem da configuração
 * do System Design (`useSystemDesignSettings`); o texto não guarda mais a URL
 * do Felixo fixa.
 */
export type QualityStandardSource = {
  label: string
  repoUrl: string
  branch: string
  sourceMode: 'default' | 'custom'
  syncState: SystemDesignSyncState
}

/** Um guia no lembrete: git (URL + branch) ou pasta de guias dentro do projeto. */
export type QualityStandardGuide = {
  label: string
  repoUrl: string
  branch: string
  kind?: 'git' | 'local'
  /** `kind: 'local'`: caminho da pasta de guias. */
  path?: string
  origin?: SystemDesignGuideOrigin
  syncState: SystemDesignSyncState
}

/**
 * Os guias que valem para UM terminal, já resolvidos pela precedência
 * (projeto > usuário > padrão do app). `replaced` são os guias gerais que a
 * lista do projeto substituiu ali — o lembrete avisa.
 */
export type QualityStandardGuides = {
  layer: SystemDesignLayer
  guides: QualityStandardGuide[]
  replaced: QualityStandardGuide[]
}

function isGuideList(value: QualityStandardSource | QualityStandardGuides): value is QualityStandardGuides {
  return Array.isArray((value as QualityStandardGuides).guides)
}

/** Nome e URL que o texto padrão sempre usou; ainda é o resultado para o default do app. */
const FELIXO_LABEL = 'Felixo System Design'
const FELIXO_URL = 'https://github.com/Felipe-Alcantara/Felixo-System-Design'

/** URL como o agente deve ver: sem credencial embutida e sem o `.git` final. */
function toReadableRepoUrl(repoUrl: string): string {
  return repoUrl
    .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/i, '$1')
    .replace(/\.git$/i, '')
}

function buildQualityStandardTemplate(params: {
  label: string
  url: string
  branchNote: string
  stateNote: string
}): string {
  const { label, url, branchNote, stateNote } = params
  return `Antes de qualquer tarefa: siga o PADRÃO DE QUALIDADE do ${label} (padrões de design, backend/frontend, política de git e o template de contexto IA.md). Procure os guias na pasta "Padrão de qualidade - Felixo System Design/" dentro do repositório; se ela não existir, use a fonte: ${url}${branchNote}.${stateNote} Leia o que for relevante para a tarefa e mantenha esse padrão em tudo que produzir (código, commits e documentação). Se estiver atualizando um arquivo de contexto ou plano, nunca encerre a resposta com o trabalho ainda marcado como "em andamento": faça a última edição do arquivo e deixe o estado final claro (concluído, bloqueado, aguardando decisão ou interrompido com motivo).

Quando precisar perguntar algo ao usuário (escolher entre opções, confirmar uma decisão que só ele pode tomar), use a ferramenta interativa de pergunta da sua própria CLI (ex.: AskUserQuestion), se ela existir — não escreva a pergunta como texto corrido no chat. Pergunta em texto vira só um parágrafo na conversa, sem botão nem campo pra responder; a ferramenta interativa é o que dá ao usuário uma UI de verdade para escolher.`
}

const MULTI_HEADER =
  'Antes de qualquer tarefa: siga o PADRÃO DE QUALIDADE destes guias (padrões de design, backend/frontend, política de git e o template de contexto IA.md):'
const MULTI_TAIL = `Leia o que for relevante para a tarefa e mantenha esses padrões em tudo que produzir (código, commits e documentação). Se estiver atualizando um arquivo de contexto ou plano, nunca encerre a resposta com o trabalho ainda marcado como "em andamento": faça a última edição do arquivo e deixe o estado final claro (concluído, bloqueado, aguardando decisão ou interrompido com motivo).

Quando precisar perguntar algo ao usuário (escolher entre opções, confirmar uma decisão que só ele pode tomar), use a ferramenta interativa de pergunta da sua própria CLI (ex.: AskUserQuestion), se ela existir — não escreva a pergunta como texto corrido no chat. Pergunta em texto vira só um parágrafo na conversa, sem botão nem campo pra responder; a ferramenta interativa é o que dá ao usuário uma UI de verdade para escolher.`

function buildMultiGuideTemplate(params: { lines: string; layerNote: string }): string {
  return `${MULTI_HEADER}${params.lines}\n${params.layerNote ? `${params.layerNote} ` : ''}${MULTI_TAIL}`
}

function folderName(folderPath: string): string {
  return folderPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? folderPath
}

function describeGuideLine(guide: QualityStandardGuide): string {
  if (guide.kind === 'local' && guide.path) {
    return `\n- ${guide.label}: pasta "${folderName(guide.path)}/" dentro deste repositório.`
  }
  const branchNote = guide.branch ? ` (branch: ${guide.branch})` : ''
  const stateNote =
    guide.syncState === 'offline-fallback'
      ? ' Atenção: a última sincronização desse guia falhou; o índice local pode estar desatualizado.'
      : ''
  return `\n- ${guide.label}: ${toReadableRepoUrl(guide.repoUrl)}${branchNote}.${stateNote}`
}

function describeLayerNote(value: QualityStandardGuides): string {
  if (value.layer !== 'projeto') return ''
  const replaced = value.replaced.map((guide) => guide.label).filter(Boolean)
  return replaced.length
    ? `Estes guias são do projeto e valem aqui no lugar dos guias gerais do app (${replaced.join(', ')}).`
    : 'Estes guias são do projeto.'
}

/**
 * Texto para uma LISTA de guias, ou para guias do projeto. Um guia git só,
 * fora da camada de projeto, continua no texto de fonte única (inclusive o
 * literal histórico do default do app).
 */
function buildGuideListPrompt(value: QualityStandardGuides): string {
  const usable = value.guides.filter((guide) => guide.kind === 'local' ? Boolean(guide.path) : Boolean(guide.repoUrl))
  if (!usable.length) return DEFAULT_QUALITY_STANDARD_PROMPT

  const [only] = usable
  if (value.layer !== 'projeto' && usable.length === 1 && only.kind !== 'local') {
    return buildDefaultQualityStandardPrompt({
      label: only.label,
      repoUrl: only.repoUrl,
      branch: only.branch,
      sourceMode: only.origin === 'default' ? 'default' : 'custom',
      syncState: only.syncState,
    })
  }

  return buildMultiGuideTemplate({
    lines: usable.map(describeGuideLine).join(''),
    layerNote: describeLayerNote(value),
  })
}

/**
 * Texto padrão para o padrão de qualidade do Felixo. Para o default do app é
 * idêntico, byte a byte, ao texto fixo que existia antes de a fonte ser
 * configurável (há teste com o literal original).
 */
export const DEFAULT_QUALITY_STANDARD_PROMPT = buildQualityStandardTemplate({
  label: FELIXO_LABEL,
  url: FELIXO_URL,
  branchNote: '',
  stateNote: '',
})

/**
 * Texto padrão para a fonte que está valendo agora.
 *
 * - Default do app: idêntico ao texto histórico.
 * - Fonte escolhida: nome, URL e BRANCH dela — quem escolheu não pode receber
 *   uma instrução que manda o agente para o repositório do Felixo.
 * - Sincronização que falhou ou fonte trocada e ainda não sincronizada: uma
 *   frase avisando que o índice local pode não ser o da fonte citada.
 */
export function buildDefaultQualityStandardPrompt(
  source: QualityStandardSource | QualityStandardGuides | null,
): string {
  if (source && isGuideList(source)) return buildGuideListPrompt(source)
  if (!source || !source.repoUrl) return DEFAULT_QUALITY_STANDARD_PROMPT

  const isCustom = source.sourceMode === 'custom'
  let stateNote = ''
  if (source.syncState === 'offline-fallback') {
    stateNote = ' Atenção: a última sincronização dessa fonte falhou; o índice local pode estar desatualizado.'
  } else if (source.syncState === 'pending-source-change') {
    stateNote = ' Atenção: essa fonte foi alterada e ainda não foi sincronizada; o índice local vem da fonte anterior.'
  }

  return buildQualityStandardTemplate({
    label: isCustom ? source.label : FELIXO_LABEL,
    url: toReadableRepoUrl(source.repoUrl),
    branchNote: isCustom && source.branch ? ` (branch: ${source.branch})` : '',
    stateNote,
  })
}

/**
 * O texto guardado é a personalização de alguém, ou só o padrão que o painel
 * salvou como estava?
 *
 * O painel grava o que está na caixa de texto, inclusive o padrão intocado, então
 * muita instalação tem o texto legado gravado sem nunca tê-lo editado. Esse
 * texto (e qualquer padrão gerado) NÃO é personalização: tratá-lo como tal
 * congelaria a fonte citada no dia em que foi salvo.
 */
export function isCustomizedQualityStandardPrompt(
  stored: string | null | undefined,
  source: QualityStandardSource | QualityStandardGuides | null,
): boolean {
  if (typeof stored !== 'string' || !stored.trim()) return false
  const text = stored.trim()
  if (text === DEFAULT_QUALITY_STANDARD_PROMPT.trim()) return false
  if (text === buildDefaultQualityStandardPrompt(source).trim()) return false
  // Padrão gerado para OUTRA fonte (ou em outro estado, ou outra lista): também
  // não é personalização — reconhecido pela estrutura do modelo.
  return !getGeneratedDefaultPattern().test(text) && !getGeneratedListPattern().test(text)
}

let generatedListPattern: RegExp | null = null

/** Casa qualquer texto que o modelo de LISTA poderia ter gerado. */
function getGeneratedListPattern(): RegExp {
  if (generatedListPattern) return generatedListPattern
  // O aviso de projeto entra com um espaço depois; o marcador o leva junto.
  const skeleton = buildMultiGuideTemplate({ lines: '\u0001', layerNote: '\u0002' }).replace('\u0002 ', '\u0002')
  const escaped = skeleton.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const source = escaped
    .replace('\u0001', '(?:\\n- [^\\n]+)+')
    .replace('\u0002', '(?:Estes guias são do projeto[^\\n]*?\\. )?')
  generatedListPattern = new RegExp(`^${source}$`)
  return generatedListPattern
}

let generatedDefaultPattern: RegExp | null = null

/**
 * Casa qualquer texto que o construtor do padrão poderia ter gerado, com
 * qualquer nome, URL, branch e aviso de estado. Montado a partir do próprio
 * modelo (com marcadores no lugar das partes variáveis), para nunca divergir
 * dele.
 */
function getGeneratedDefaultPattern(): RegExp {
  if (generatedDefaultPattern) return generatedDefaultPattern

  const skeleton = buildQualityStandardTemplate({
    label: '\u0001',
    url: '\u0002',
    branchNote: '\u0003',
    stateNote: '\u0004',
  })
  const escaped = skeleton.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const source = escaped
    .replace('\u0001', '[^\\n]+?')
    .replace('\u0002', '\\S+')
    .replace('\u0003', '(?: \\(branch: [^)\\n]+\\))?')
    .replace('\u0004', '(?: Atenção: [^\\n]*?\\.)?')

  generatedDefaultPattern = new RegExp(`^${source}$`)
  return generatedDefaultPattern
}

/**
 * A fonte que o texto padrão deve citar, a partir da configuração do System
 * Design. Devolve `null` enquanto a configuração ainda não foi lida — melhor
 * o texto histórico do que citar uma fonte que ninguém confirmou.
 *
 * Cita a fonte CONFIGURADA (é o ponteiro para o padrão que a pessoa quer que o
 * agente siga); quando o conteúdo local ainda é de outra fonte, o estado
 * (`syncState`) acrescenta o aviso.
 */
export function qualityStandardSourceFrom(config: {
  label: string
  repoUrl: string
  branch: string
  sourceMode: 'default' | 'custom'
  syncState: SystemDesignSyncState
} | null | undefined): QualityStandardSource | null {
  if (!config || !config.repoUrl) return null
  return {
    label: config.label,
    repoUrl: config.repoUrl,
    branch: config.branch,
    sourceMode: config.sourceMode,
    syncState: config.syncState,
  }
}

function toQualityGuide(guide: SystemDesignGuide): QualityStandardGuide {
  return {
    label: guide.label,
    repoUrl: guide.repoUrl,
    branch: guide.branch,
    kind: guide.kind,
    ...(guide.path ? { path: guide.path } : {}),
    origin: guide.origin,
    syncState: guide.syncState,
  }
}

/**
 * Os guias do lembrete a partir do que o processo principal resolveu: a camada
 * de um projeto (`resolve-project`) ou só a do usuário (`get-config`). `null`
 * enquanto nada foi lido — melhor o texto histórico do que citar uma lista que
 * ninguém confirmou.
 */
export function qualityStandardGuidesFrom(
  input:
    | { layer: SystemDesignLayer; guides: SystemDesignGuide[]; replaced: SystemDesignGuide[] }
    | { sourceMode: 'default' | 'custom'; guides: SystemDesignGuide[] }
    | null
    | undefined,
): QualityStandardGuides | null {
  if (!input || !Array.isArray(input.guides) || input.guides.length === 0) return null
  if ('layer' in input) {
    return {
      layer: input.layer,
      guides: input.guides.map(toQualityGuide),
      replaced: input.replaced.map(toQualityGuide),
    }
  }
  return {
    layer: input.sourceMode === 'custom' ? 'usuario' : 'padrao',
    guides: input.guides.map(toQualityGuide),
    replaced: [],
  }
}

/** Último parágrafo, comum aos dois modelos do lembrete gerado. */
const QUALITY_PROMPT_END =
  'a ferramenta interativa é o que dá ao usuário uma UI de verdade para escolher.'

/**
 * Troca, num texto de largada já gravado, o lembrete GERADO pelo atual: os
 * guias confirmados depois da criação do agente chegam quando ele reinicia.
 * Lembrete personalizado (ou texto que não abre com o lembrete) fica como está.
 */
export function refreshGeneratedQualityPrompt(text: string, current: string): string {
  const end = text.indexOf(QUALITY_PROMPT_END)
  if (end < 0) return text
  const cut = end + QUALITY_PROMPT_END.length
  const head = text.slice(0, cut)
  if (!getGeneratedDefaultPattern().test(head) && !getGeneratedListPattern().test(head)) return text
  return current + text.slice(cut)
}

/** O texto que de fato vai para o agente: a personalização, ou o padrão da fonte atual. */
export function resolveQualityStandardPrompt(params: {
  stored: string | null | undefined
  source: QualityStandardSource | QualityStandardGuides | null
}): string {
  return isCustomizedQualityStandardPrompt(params.stored, params.source)
    ? (params.stored as string)
    : buildDefaultQualityStandardPrompt(params.source)
}

const CANVAS_CONTEXT_PROMPT = `Contexto do canvas: você está em um nó do canvas do Felixo AI Core. Esse terminal faz parte do canvas, então trate o canvas como o ambiente real de trabalho. Se este terminal estiver ligado a um arquivo .md do canvas, esse arquivo é um scratchpad vivo compartilhado entre agentes e é a fonte da verdade do trabalho. Leia-o, siga-o e mantenha-o atualizado conforme o trabalho avançar.`

/** Identity given to an agent terminal: its name, cwd and the multi-agent setting. */
export type AgentIdentity = {
  /** The block's human-given name; the agent should know and use it. */
  agentName?: string
  /** Working directory/project the terminal was opened in. */
  cwd?: string
  /** Login da sessão do GitHub deste terminal; ausente = Login do sistema (nada a dizer). */
  githubSession?: string
  /** Agente isolado numa worktree: a branch dele e de onde ela saiu. */
  worktree?: { branch: string; baseBranch: string }
}

/**
 * Tells the agent who it is inside the canvas: its given name, where it is
 * working, and that other agents may be running in parallel — so it signs its
 * notes in shared files and doesn't assume it is alone in the repo.
 */
export function buildAgentIdentityPrompt(identity: AgentIdentity): string {
  const name = identity.agentName?.trim()
  const cwd = identity.cwd?.trim()
  const githubSession = identity.githubSession?.trim()
  const lines = ['Sua identidade no canvas:']

  if (name) {
    lines.push(
      `- Seu nome neste canvas é "${name}". Quando escrever em arquivos compartilhados ou relatar progresso, identifique-se como "${name}".`,
    )
  }

  if (cwd) {
    lines.push(`- Você está trabalhando no diretório/projeto: ${quotePromptPath(cwd)}`)
  }

  if (githubSession) {
    lines.push(
      `- Sua sessão do GitHub neste terminal é \`${githubSession}\`. Não troque de conta; se uma ação exigir outra conta, use \`felixo github pedir\`.`,
    )
  }

  const worktree = identity.worktree
  lines.push(
    worktree
      ? `- Você está isolado numa worktree do git, na branch \`${worktree.branch}\`, criada a partir de \`${worktree.baseBranch}\`. Outros agentes podem trabalhar no mesmo repositório em paralelo: eles não veem suas mudanças (nem você as deles) até a pessoa juntar a sua branch. Faça commits nela, não troque de branch nem mexa no checkout principal, e instale as dependências aqui se precisar.`
      : '- Este é um ambiente multi-agente: outros agentes podem estar rodando em paralelo em outros terminais do canvas, possivelmente no mesmo repositório. Coordene pelo(s) arquivo(s) .md compartilhados, não assuma que mudanças no repositório são só suas e evite pisar no trabalho dos outros (commits, arquivos em edição, branches).',
  )

  return lines.join('\n')
}

/**
 * A instrução permanente como texto, sem Enter.
 *
 * Ela só prepara o agente: não há nada para executar, então ela é digitada e
 * fica esperando. Quem acrescenta o Enter é o chamador que junta uma tarefa de
 * verdade a ela (ver `composeTerminalInitialText`).
 */
export function buildQualityStandardMessage(template: string): string {
  return template.trimEnd()
}

/** Typed into an agent terminal restored from a previous run instead of its
 *  usual standing instruction — see resolveTerminalInitialText. */
export const RESUME_INITIAL_TEXT = toSubmittedTerminalText('/resume')

/** Primeira linha da instrução do arquivo de planejamento; o `splitInitialContext` corta nela. */
export const PLANNING_PROMPT_MARKER = 'ARQUIVO DE PLANEJAMENTO OBRIGATÓRIO'

/**
 * Creates the standing instruction for an optional external planning file.
 * The file can have any extension: the agent receives its path and decides how
 * to read it, rather than the UI imposing a file-format policy.
 */
export function buildPlanningFileInstruction(
  planningFile?: string,
): string | undefined {
  const path = planningFile?.trim()
  if (!path) {
    return undefined
  }

  return [
    PLANNING_PROMPT_MARKER,
    'Leia o arquivo a seguir antes de começar e siga as funções, etapas e decisões indicadas nele.',
    'Você é responsável por executar e manter esse plano atualizado quando apropriado.',
    `Caminho: ${quotePromptPath(path)}`,
  ].join('\n')
}

/**
 * Junta instruções completas num prompt só, sem decidir se ele roda.
 *
 * Devolve texto puro de propósito: `injetar contexto` e `enviar prompt` são
 * coisas diferentes, e misturar as duas foi o que fez o terminal sair
 * executando sozinho. Quem tem uma tarefa a despachar envolve o resultado em
 * `toSubmittedTerminalText`.
 */
export function composeTerminalInitialText(
  ...sections: Array<string | undefined>
): string | undefined {
  const normalized = sections
    .map((section) => section?.trim())
    .filter((section): section is string => Boolean(section))

  return normalized.length > 0 ? normalized.join('\n\n') : undefined
}

/**
 * A terminal must wait until every source of its first instruction is known.
 * In particular, the restored-agent capture decides whether `/resume` takes
 * precedence over the normal initial prompt after an application restart.
 */
export function isTerminalInitialTextReady(params: {
  restoredAgentsCaptured: boolean
  edgesHydrated: boolean
  connectedCanvasFileCount: number
  resolvedCanvasFileCount: number
}): boolean {
  return (
    params.restoredAgentsCaptured &&
    params.edgesHydrated &&
    (params.connectedCanvasFileCount === 0 ||
      params.resolvedCanvasFileCount >= params.connectedCanvasFileCount)
  )
}

/**
 * Decides what a canvas terminal's first-spawn text should be. A terminal
 * that already existed on disk when the app booted (`isRestoredAgent`) may
 * have unfinished work from a previous run, so it gets "/resume" instead of
 * whatever standing instruction it would otherwise receive — regardless of
 * the quality-standard toggle, since resuming takes priority over restating
 * standing instructions the agent already saw last run.
 */
export function resolveTerminalInitialText(params: {
  isRestoredAgent: boolean
  qualityStandardEnabled: boolean
  qualityStandardPrompt: string
  /** "Incluir o Workflow no contexto inicial": nasce desligado. */
  workflowEnabled?: boolean
  /** Complemento do Notion: só vale com o Workflow ligado; nasce desligado. */
  workflowNotionEnabled?: boolean
  hasCommand: boolean
  command?: string
  existingInitialText?: string
  canvasFilePaths?: string[]
  identity?: AgentIdentity
  cwd?: string
  agentSession?: AgentSessionReference
  /** Conta do bloco; a retomada só vale na conta em que a conversa nasceu. */
  accountId?: string
  resumeAgentSession?: boolean
  /** O que a CLI respondeu na última retomada desta conversa (expirada, login). */
  resumeFailure?: AgentResumeFailure
  /** A escolha da pessoa quando a retomada não é exata. */
  resumeChoice?: AgentResumeChoice
  /** Versão instalada da CLI; ausente = não se sabe. */
  cliVersion?: string | null
}): string | undefined {
  // "/resume" is an agent CLI slash command — meaningless (and potentially
  // confusing) typed into a plain shell, so hasCommand gates it here too,
  // not just in how the caller builds the restored-terminal set.
  if (params.isRestoredAgent && params.hasCommand) {
    const plan = explainAgentResume({
      command: params.command,
      cwd: params.cwd,
      reference: params.agentSession,
      accountId: params.accountId,
      failure: params.resumeFailure,
      choice: params.resumeChoice,
      cliVersion: params.cliVersion,
    })
    switch (plan.outcome) {
      case 'exact':
        // Os argumentos de retomada já levam à conversa; nada a digitar. Sem
        // `resumeAgentSession` o chamador não montou esses argumentos, e a
        // lista da CLI é o caminho honesto.
        return params.resumeAgentSession ? undefined : RESUME_INITIAL_TEXT
      case 'picker':
        return RESUME_INITIAL_TEXT
      case 'new':
        // Conversa nova: o agente recebe o motivo como contexto (não é
        // submetido), para não presumir o histórico da anterior. A pessoa vê o
        // motivo na faixa do cartão, não aqui.
        return buildResumeFallbackNotice(plan, {
          reference: params.agentSession,
          cwd: params.cwd,
          command: params.command,
        })
      case 'pending':
        // O spawn fica segurado até a escolha; não há o que digitar.
        return undefined
    }
  }
  if (params.qualityStandardEnabled && params.hasCommand) {
    return buildCanvasTerminalInitialText(
      params.qualityStandardPrompt,
      params.existingInitialText,
      params.canvasFilePaths,
      params.identity,
      [],
      params.workflowEnabled,
      true,
      params.workflowNotionEnabled,
    )
  }
  return params.existingInitialText
}

/**
 * Builds the full standing instruction for a canvas terminal, combining the
 * quality standard with the canvas-specific shared-scratchpad context and the
 * agent's identity (name, cwd, multi-agent setting).
 *
 * O resultado só é submetido quando `existingPrompt` já vinha submetido — isto
 * é, quando existe uma tarefa de verdade embrulhada nele (uma passagem de
 * responsabilidade). Contexto sozinho não tem o que executar: ele é digitado e
 * espera o usuário escrever o pedido. Sem essa distinção o agente subia já
 * executando e ia caçar uma tarefa dentro do texto de contexto.
 */
export function buildCanvasTerminalInitialText(
  qualityPrompt: string,
  existingPrompt?: string,
  canvasFilePaths: string[] = [],
  identity?: AgentIdentity,
  skills: CanvasSkill[] = [],
  workflowEnabled = false,
  /** `false` = preset que dispensa o padrão de qualidade; o resto do contexto continua. */
  includeQuality = true,
  /** Complemento do Notion, que só acompanha o Workflow ligado. */
  workflowNotionEnabled = false,
): string {
  const basePrompt = includeQuality ? (existingPrompt?.trim() || buildQualityStandardMessage(qualityPrompt)).trimEnd() : (existingPrompt?.trim() ?? '')
  const uniquePaths = [...new Set(canvasFilePaths.map((path) => path.trim()).filter(Boolean))]
  const pathPrompt = uniquePaths.length
    ? [
        'Arquivos .md do canvas ligados a este terminal:',
        ...uniquePaths.map((path) => `- ${quotePromptPath(path)}`),
        'Use esses caminhos para ler e salvar o contexto que aparece nos blocos .md do canvas.',
      ].join('\n')
    : ''

  const sections = basePrompt ? [basePrompt] : []

  // Disponível para qualquer CLI que o canvas abra, não só para agentes que
  // conhecem a antiga skill Playwright. É só um ponteiro: a sessão de UI fica
  // isolada por padrão e o agente decide se a tarefa realmente pede isso.
  if (!basePrompt.includes('felixo devtools')) {
    sections.push(
      'Para rodar e inspecionar o Felixo AI Core em segundo plano, use `felixo devtools --help`. O padrão cria perfil isolado e janela invisível; `--real-profile` é excepcional e protegido.',
    )
  }

  if (!basePrompt.includes('Contexto do canvas:')) {
    sections.push(CANVAS_CONTEXT_PROMPT)
  }

  if (
    identity &&
    (identity.agentName?.trim() || identity.cwd?.trim() || identity.githubSession?.trim()) &&
    !basePrompt.includes('Sua identidade no canvas:')
  ) {
    sections.push(buildAgentIdentityPrompt(identity))
  }

  if (pathPrompt && uniquePaths.some((path) => !basePrompt.includes(path))) {
    sections.push(pathPrompt)
  }

  // Por último: a lista de skills é referência de consulta, não instrução a
  // seguir de cara. Vindo depois da tarefa e da identidade, ela não compete
  // com o que o agente precisa fazer primeiro.
  const skillsPrompt = buildSkillsManifestPrompt(skills)
  if (skillsPrompt && !basePrompt.includes('Skills disponíveis neste sistema')) {
    sections.push(skillsPrompt)
  }

  // Depois das skills: o Workflow é referência longa (vai para arquivo próprio
  // na entrega) e não compete com a tarefa nem com a identidade.
  if (workflowEnabled && !basePrompt.includes(WORKFLOW_PROMPT_MARKER)) {
    sections.push(WORKFLOW_PROMPT)
  }
  if (workflowEnabled && workflowNotionEnabled && !basePrompt.includes(WORKFLOW_NOTION_PROMPT_MARKER)) {
    sections.push(WORKFLOW_NOTION_PROMPT)
  }

  const combined = withReplyLanguage(sections.join('\n\n'))
  return existingPrompt && isSubmittedTerminalText(existingPrompt)
    ? toSubmittedTerminalText(combined)
    : combined
}
