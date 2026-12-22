/**
 * Catalog of the native agent CLIs and how to turn the user's choices
 * (model / effort / yolo) into the real command-line arguments each one expects.
 *
 * Flags verified against the installed CLIs (`<cli> --help`):
 * - Claude Code: --model <m> · --effort <low|medium|high|xhigh|max> · --dangerously-skip-permissions
 *   (níveis conferidos no `claude --help` da 2.1.285)
 * - Codex:       --model <m> · -c model_reasoning_effort=<...> · -c service_tier=priority (fast) · --dangerously-bypass-approvals-and-sandbox
 * - Gemini:      --model <m> · (no effort) · --yolo
 * - Antigravity: --model <m> · --effort <low|medium|high|xhigh|max> · --dangerously-skip-permissions
 *   (`agy --help` da 1.5.8; os modelos são os do `agy models` com a conta logada)
 * - OpenCode:    --auto (só na 2.x; o processo principal tira da 1.x, ver `openCodeArgs`)
 * - Hermes:      --yolo · o modelo é escolhido dentro dele (`--model` só existe em `hermes chat`)
 *   (OpenCode e Hermes: código e documentação oficiais, 22/12/2026; não instalados)
 *
 * Codex model slugs and their supported effort levels come straight from
 * `~/.codex/models_cache.json` (fetched by the installed CLI itself) — each
 * model advertises a different effort set, e.g. Terra supports "ultra" but
 * Luna doesn't, so effort options must be looked up per model, not per agent.
 */
import { buildFolderArgs, type AgentFolder } from './agent-folders'

export type AgentId = 'claude' | 'codex' | 'gemini' | 'antigravity' | 'opencode' | 'hermes' | 'openia'

export type EffortLevel = 'low' | 'medium' | 'high' | 'max' | 'xhigh' | 'ultra'

export type AgentDefinition = {
  id: AgentId
  /** Binary to launch. */
  command: string
  label: string
  /** Model options shown in the menu (extendable — adding new ones is safe). */
  models: string[]
  /** Launcher whose interface/key/model contract is configured by its host UI. */
  isLauncher?: boolean
  /**
   * CLI ligada só como terminal: modelo, login e conversas ficam com ela. O app
   * não passa `--model` nem retoma conversa.
   */
  terminalOnly?: boolean
  /** O que a pessoa precisa saber antes de abrir, mostrado no menu do agente. */
  note?: string
  /**
   * Effort levels supported, or null when the CLI has no effort flag.
   * Either a flat list shared by every model, or a per-model lookup (Codex).
   */
  effortLevels: EffortLevel[] | Record<string, EffortLevel[]> | null
  /**
   * Modelos que aceitam o modo fast (`service_tier = "priority"`, rotulado
   * "Fast" pelo próprio Codex: mais rápido, mais uso do limite). Vem do
   * catálogo de modelos do Codex (`serviceTiers` de cada modelo). Ausente =
   * a CLI não tem o modo.
   */
  fastModels?: string[]
  /** Nome de exibição de cada modelo, da CLI (ex.: `opus` → "Opus 5.5", `gpt-6.3-astra` → "GPT-6.3-Astra"). */
  modelLabels?: Record<string, string>
  /** Versão real de cada apelido, da CLI (ex.: `opus` → `claude-opus-5-5`). */
  resolvedModels?: Record<string, string>
  /** O que "Padrão" abre hoje, pelo nome (ex.: "Opus 5.5"). */
  defaultModelLabel?: string
  /** Sucessor de um modelo que sai de linha (Codex: `upgrade` do cache). */
  modelUpgrades?: Record<string, { model: string; retirementAt?: string }>
}

export const AGENTS: AgentDefinition[] = [
  {
    id: 'claude',
    command: 'claude',
    label: 'Claude',
    models: ['opus', 'sonnet', 'haiku'],
    // O fast do Claude Code só existe no Opus.
    fastModels: ['opus'],
    // Na ordem do `claude --help` (2.1.285): o xhigh fica entre high e max.
    effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    id: 'codex',
    command: 'codex',
    label: 'Codex',
    models: ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'],
    effortLevels: {
      'gpt-5.6-sol': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
      'gpt-5.6-terra': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
      'gpt-5.6-luna': ['low', 'medium', 'high', 'xhigh', 'max'],
    },
    fastModels: ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'],
  },
  {
    id: 'gemini',
    command: 'gemini',
    label: 'Gemini',
    models: ['gemini-3-pro-preview', 'gemini-3-flash', 'gemini-2.5-pro'],
    effortLevels: null,
  },
  {
    id: 'antigravity',
    command: 'agy',
    label: 'Antigravity',
    models: [
      'gemini-3.8-flash-high',
      'gemini-3.8-flash-medium',
      'gemini-3.8-flash-low',
      'claude-sonnet-4-6',
      'claude-opus-4-6-thinking',
      'gpt-oss-120b-medium',
    ],
    effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    id: 'opencode',
    command: 'opencode',
    label: 'OpenCode',
    models: [],
    effortLevels: null,
    terminalOnly: true,
    note: 'Modelo e login são os do próprio OpenCode. Por padrão ele já age sem pedir confirmação; o Yolo (2.0 ou mais novo) só dispensa as regras de "perguntar" que você configurou nele.',
  },
  {
    id: 'hermes',
    command: 'hermes',
    label: 'Hermes',
    models: [],
    effortLevels: null,
    terminalOnly: true,
    note: 'Modelo e login são os do próprio Hermes (configure com "hermes setup"). O trabalho roda no serviço dele: fechar o bloco não interrompe a tarefa; use /stop antes.',
  },
  {
    id: 'openia',
    command: 'openia',
    label: 'Openia (launcher OpenRouter)',
    models: [],
    effortLevels: null,
    isLauncher: true,
  },
]

export function getAgent(id: AgentId): AgentDefinition | undefined {
  return AGENTS.find((agent) => agent.id === id)
}

/** Default Codex effort set — used when `model` isn't a recognized slug. */
const DEFAULT_CODEX_EFFORT_LEVELS = (AGENTS.find((a) => a.id === 'codex')
  ?.effortLevels as Record<string, EffortLevel[]>)['gpt-5.6-sol']

/** Effort levels available for `agent`, resolved against `model` when the agent's list is per-model. */
export function getEffortLevels(
  agent: AgentDefinition,
  model: string,
): EffortLevel[] | null {
  const { effortLevels } = agent
  if (!effortLevels) {
    return null
  }
  if (Array.isArray(effortLevels)) {
    return effortLevels
  }
  if (agent.id === 'codex') {
    return effortLevels[model] ?? DEFAULT_CODEX_EFFORT_LEVELS
  }
  return effortLevels[model] ?? null
}

/**
 * A versão real que o nome da CLI acrescenta ao id ("Opus 5.5" para `opus`;
 * com modelo vazio, o que o "Padrão" abre). `null` sem nome descoberto ou
 * quando o nome é o próprio id escrito bonito ("GPT-6.3-Astra").
 */
export function modelVersionLabel(agent: AgentDefinition | undefined, model: string): string | null {
  const nome = model ? agent?.modelLabels?.[model] : agent?.defaultModelLabel
  if (!nome) return null
  const simples = (texto: string) => texto.toLowerCase().replace(/[^a-z0-9]/g, '')
  return model && simples(nome) === simples(model) ? null : nome
}

/** O agente da lista descoberta quando é o mesmo da escolha; senão o da lista fixa. */
function agentFor(choices: AgentLaunchChoices, agentDefinition?: AgentDefinition): AgentDefinition | undefined {
  return agentDefinition?.id === choices.agentId ? agentDefinition : getAgent(choices.agentId)
}

/** O mesmo marcador de `electron/services/pty-ipc-handlers.cjs`. */
const CLAUDE_FAST_FLAG = '--felixo-claude-fast'

/**
 * True quando o modo fast pode ser oferecido/aplicado para `agent` + `model`.
 * Modelo vazio ("padrão") conta como compatível: todo modelo do Codex que o
 * Felixo lista aceita o tier, e o fast do Claude troca para o Opus.
 */
export function supportsFastMode(agent: AgentDefinition | undefined, model: string): boolean {
  if (!agent?.fastModels?.length) {
    return false
  }
  return !model || agent.fastModels.includes(model)
}

/**
 * Frase para os menus dos agentes que o app sabe que NÃO têm modo fast (o
 * `gemini --help` 0.69 não traz flag, tier nem velocidade). Claude e
 * Antigravity ficam sem frase: o contrato deles ainda não foi decidido/medido.
 */
export function fastModeUnavailableNote(agent: AgentDefinition | undefined): string | null {
  return agent?.id === 'gemini' ? 'O Gemini CLI não tem modo fast.' : null
}

const ALL_EFFORT_LEVELS: ReadonlySet<string> = new Set<EffortLevel>(['low', 'medium', 'high', 'max', 'xhigh', 'ultra'])
/** Id que pode virar `--model` sem surpresa (o mesmo `MODEL_VALUE` do processo principal). */
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:\-[\]]{0,119}$/

/**
 * Modelo, esforço e fast guardados (preset, últimas escolhas). A lista fixa
 * valida só os modelos que ela conhece: um modelo fora dela pode ser novo na
 * conta (a lista é descoberta) e fica, com o esforço e o fast escolhidos. Quem
 * abre confere contra a lista da conta (`buildAgentArgs` com o agente
 * descoberto, e a oferta de troca quando ele saiu de linha).
 */
export function normalizeSavedModelChoice(
  agent: AgentDefinition | undefined,
  requested: { model: string; effort: string; fast: boolean },
): { model: string; effort: string; fast: boolean } {
  if (!agent) return { model: '', effort: '', fast: false }
  const model = !agent.terminalOnly && MODEL_ID.test(requested.model) ? requested.model : ''
  if (!model || agent.models.includes(model)) {
    return {
      model,
      effort: isEffortValidForModel(agent, model, requested.effort) ? requested.effort : '',
      fast: requested.fast && supportsFastMode(agent, model),
    }
  }
  return {
    model,
    effort: ALL_EFFORT_LEVELS.has(requested.effort) && agent.effortLevels ? requested.effort : '',
    fast: requested.fast && Boolean(agent.fastModels?.length),
  }
}

/** True when `effort` is a valid choice for `agent` + `model` (empty effort is always valid — it means "default"). */
export function isEffortValidForModel(
  agent: AgentDefinition,
  model: string,
  effort: string,
): boolean {
  if (!effort) {
    return true
  }
  return getEffortLevels(agent, model)?.includes(effort as EffortLevel) ?? false
}

/**
 * True when `command` is a native agent CLI (claude/codex/gemini/agy/opencode/hermes) — the only
 * terminals meant to receive a standing instruction typed after they spawn
 * (quality standard, `/resume`). A terminal running an arbitrary command
 * (e.g. `python file.py` from the Projects panel) has a command too, but
 * typing text into it afterwards would go to that process' stdin instead,
 * which is not what either feature is for.
 */
export function isKnownAgentCommand(command?: string): boolean {
  return AGENTS.some((agent) => agent.command === command && !agent.isLauncher)
}

/** Agente cuja conversa o canvas sabe reabrir (retomada pelo ID ou `/resume`). */
export function supportsResume(command?: string): boolean {
  return AGENTS.some((agent) => agent.command === command && !agent.isLauncher && !agent.terminalOnly)
}

/**
 * True for the Openia invocation assembled by the Felixo spawn form. Old
 * persisted launcher nodes have no `run` argument and must keep their opaque,
 * manual-menu behavior.
 */
export function isDirectOpeniaLaunch(
  command?: string,
  args?: readonly string[],
): boolean {
  return command === 'openia' && args?.[0] === 'run'
}

export type AgentLaunchChoices = {
  agentId: AgentId
  /** Empty string means "default model" — no model flag is added. */
  model?: string
  effort?: EffortLevel
  yolo?: boolean
  /** Modo fast do Codex; ignorado quando o agente/modelo não o suporta. */
  fast?: boolean
  /**
   * Remote Control do Claude Code (`--remote-control <nome>`): a sessão aparece no app
   * Claude do celular e em claude.ai/code. O nome é obrigatório para a flag não engolir
   * um argumento posicional que venha depois dela.
   */
  remoteControl?: string
  /** Pastas extras liberadas ao agente (Claude, Codex e Gemini). */
  folders?: AgentFolder[]
  /**
   * Ponte com o VS Code (só o Claude, por `--ide`): seleção, diffs e erros do editor aberto na
   * pasta. O processo principal lê a escolha nesta flag, então ela vale também ao reabrir o bloco.
   */
  vsCodeBridge?: boolean
}

/**
 * Builds the real CLI args for a launch choice, per the flag tables above.
 * Returns `null` when the agent is unknown. `agentDefinition`: o agente com a
 * lista descoberta da conta (esforço e fast de um modelo novo vêm dela).
 */
export function buildAgentArgs(choices: AgentLaunchChoices, agentDefinition?: AgentDefinition): string[] | null {
  const agent = agentFor(choices, agentDefinition)
  if (!agent) {
    return null
  }

  // Openia has a dedicated host-UI contract. The generic native-agent helper
  // must not invent flags; use the launcher-specific builder instead.
  if (agent.isLauncher) {
    return []
  }

  const args: string[] = []

  if (choices.model && !agent.terminalOnly) {
    args.push('--model', choices.model)
  }

  const availableEffortLevels = getEffortLevels(agent, choices.model ?? '')
  if (choices.effort && availableEffortLevels?.includes(choices.effort)) {
    if (agent.id === 'claude' || agent.id === 'antigravity') {
      args.push('--effort', choices.effort)
    } else if (agent.id === 'codex') {
      args.push('-c', `model_reasoning_effort=${choices.effort}`)
    }
  }

  if (choices.fast && supportsFastMode(agent, choices.model ?? '')) {
    // No Claude é um marcador: o processo principal o tira e pergunta antes, porque cobra crédito pago.
    args.push(...(agent.id === 'claude' ? [CLAUDE_FAST_FLAG] : ['-c', 'service_tier=priority']))
  }

  if (choices.remoteControl?.trim() && agent.id === 'claude') {
    args.push('--remote-control', choices.remoteControl.trim())
  }

  if (choices.vsCodeBridge && agent.id === 'claude') {
    args.push('--ide')
  }

  args.push(...buildFolderArgs(agent.id, choices.folders))

  if (choices.yolo) {
    if (agent.id === 'claude' || agent.id === 'antigravity') {
      args.push('--dangerously-skip-permissions')
    } else if (agent.id === 'codex') {
      args.push('--dangerously-bypass-approvals-and-sandbox')
    } else if (agent.id === 'gemini' || agent.id === 'hermes') {
      args.push('--yolo')
    } else if (agent.id === 'opencode') {
      args.push('--auto')
    }
  }

  return args
}

/**
 * As duas grafias da mesma opção do Codex. Para o `clap` (o parser da CLI) são
 * um argumento só: a flag longa mais o apelido `--yolo` também é "usada várias
 * vezes". Medido com o `codex` 0.162.1.
 */
const CODEX_YOLO_FLAGS: ReadonlySet<string> = new Set([
  '--dangerously-bypass-approvals-and-sandbox',
  '--yolo',
])

/**
 * Rede de segurança do lançamento: o Codex recusa subir com duas flags de yolo
 * antes do subcomando ("the argument '…' cannot be used multiple times"), antes
 * mesmo de olhar conta ou modelo — e o bloco nasce "encerrado". Mantém a
 * PRIMEIRA ocorrência e devolve o que descartou, para o chamador registrar.
 *
 * Só o Codex: o Claude e o Gemini aceitam a repetição. Só descarta opção
 * repetida de yolo (nunca `-c` ou `--model`, que podem repetir de propósito), e
 * deixa em paz tudo depois de `--`, que já é texto e não opção.
 */
export function dropRepeatedYoloFlags(
  command: string | undefined,
  args: readonly string[],
): { args: string[]; removed: string[] } {
  if (command !== 'codex') {
    return { args: [...args], removed: [] }
  }

  const kept: string[] = []
  const removed: string[] = []
  let sawYolo = false
  let afterDoubleDash = false

  for (const arg of args) {
    if (afterDoubleDash) {
      kept.push(arg)
      continue
    }
    if (arg === '--') {
      afterDoubleDash = true
      kept.push(arg)
      continue
    }
    if (CODEX_YOLO_FLAGS.has(arg)) {
      if (sawYolo) {
        removed.push(arg)
        continue
      }
      sawYolo = true
    }
    kept.push(arg)
  }

  return { args: kept, removed }
}

/**
 * Tira todas as grafias de yolo do Codex, preservando o resto (e o que vem
 * depois de `--`). É o que o fallback de "o Codex recusou a repetição" manda
 * de volta: a flag que a CLI já recebeu de fora fica valendo, a do app sai.
 */
export function withoutCodexYoloFlags(command: string | undefined, args: readonly string[]): string[] {
  if (command !== 'codex') {
    return [...args]
  }

  const kept: string[] = []
  let afterDoubleDash = false
  for (const arg of args) {
    if (afterDoubleDash) {
      kept.push(arg)
      continue
    }
    if (arg === '--') {
      afterDoubleDash = true
      kept.push(arg)
      continue
    }
    if (!CODEX_YOLO_FLAGS.has(arg)) {
      kept.push(arg)
    }
  }
  return kept
}

/** Quantas flags de yolo do Codex há na lista (as duas grafias contam como uma opção). */
export function countCodexYoloFlags(args: readonly string[]): number {
  return args.filter((arg) => CODEX_YOLO_FLAGS.has(arg)).length
}

const CODEX_REPEATED_YOLO_ERROR = new RegExp(
  `theargument'(?:${[...CODEX_YOLO_FLAGS].join('|')})'cannotbeusedmultipletimes`,
  'i',
)

/**
 * A saída do Codex quando ele recusa a flag de yolo repetida:
 * "error: the argument '--dangerously-bypass-approvals-and-sandbox' cannot be
 * used multiple times". O terminal quebra a linha nas colunas (no meio da frase
 * ou até da flag), então a comparação ignora todo espaço em branco.
 */
export function codexRejectedRepeatedYolo(output: string): boolean {
  return CODEX_REPEATED_YOLO_ERROR.test(output.replace(/\s+/g, ''))
}

/**
 * Short human label for the block, e.g. "Claude opus (Opus 5.5) high" or
 * "Codex gpt-5.6-sol high ⚡ fast": com a lista descoberta, a versão real do
 * apelido (ou do Padrão) entre parênteses.
 */
export function describeLaunch(choices: AgentLaunchChoices, agentDefinition?: AgentDefinition): string {
  const agent = agentFor(choices, agentDefinition)
  const parts = [agent?.label ?? choices.agentId]
  if (choices.model) {
    parts.push(choices.model)
  }
  const versao = modelVersionLabel(agent, choices.model ?? '')
  if (versao) {
    parts.push(`(${versao})`)
  }
  // O esforço também decide custo e velocidade: aparece depois do modelo.
  if (choices.effort) {
    parts.push(choices.effort)
  }
  // Aparece no cabeçalho do terminal: fast gasta mais limite, a pessoa precisa ver.
  if (choices.fast && supportsFastMode(agent, choices.model ?? '')) {
    parts.push('⚡ fast')
  }
  if (choices.yolo) {
    parts.push('yolo')
  }
  return parts.join(' ')
}
