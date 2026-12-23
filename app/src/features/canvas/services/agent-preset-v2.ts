/**
 * Campos do preset v2: o que um módulo de qualquer área precisa dizer sobre o
 * agente (o que lê, o que recebe ao abrir, o que a máquina precisa ter e quanto
 * pode gastar). Todos opcionais e gravados só quando fogem do padrão, para um
 * preset v1 continuar idêntico.
 *
 * Preset importado é dado não confiável: aqui só entram ids e textos. Comando e
 * variável de ambiente não têm campo.
 */

export const PRESET_PROMPTS_MAX = 30
export const PRESET_INPUTS_MAX = 12
export const PRESET_REQUIREMENTS_MAX = 20
export const PRESET_SUBAGENTS_MAX = 50
const PROMPT_ID_MAX = 120
const LABEL_MAX = 80
const VALUE_MAX = 4000
const OPTIONS_MAX = 20
/** Ferramenta do catálogo do app (`git`) ou MCP do registro (`mcp:obs`). */
const REQUIREMENT = /^(?:mcp:)?[a-z0-9][a-z0-9-]{0,39}$/

export const PRESET_INPUT_TYPES = ['texto', 'linha', 'escolha', 'bloco', 'notion'] as const
export type PresetInputType = (typeof PRESET_INPUT_TYPES)[number]

export type PresetInput = {
  id: string
  label: string
  /**
   * `texto` = várias linhas; `bloco` = referência a um bloco do canvas;
   * `notion` = conexão e database do Notion do app (a conexão vai ao terminal).
   */
  type: PresetInputType
  options?: string[]
  default?: string
  required: boolean
  /** A entrada principal vira o primeiro pedido, enviado ao agente. No máximo uma. */
  main?: boolean
}

/**
 * Perfil de execução. Só `terminal` abre nesta versão; os demais valores existem
 * para o formato mudar uma vez só (pergunta rápida).
 */
export type PresetExecution = {
  mode?: 'quick-question'
  permissions?: 'minimal'
  /** O Claude espera o sim antes das ações de risco, mesmo com acesso total. */
  confirmRisky?: true
  /** O Claude só roda `felixo sistema` e lê o contexto do app; o resto é negado sem perguntar. */
  systemRecipesOnly?: true
  /** O Claude abre ligado ao VS Code da pasta (`--ide`). */
  vsCodeBridge?: true
  folder?: 'isolated'
  history?: 'ephemeral'
}

export type AgentPresetV2Fields = {
  /** Prompts do catálogo, entregues ao abrir com a edição que a pessoa fez. */
  promptIds?: string[]
  inputs?: PresetInput[]
  requirements?: string[]
  /** Vira instrução ao agente; o app não controla subagentes das CLIs. */
  limits?: { maxSubagents: number }
  contextArtifacts?: { qualityStandard?: false; skillsManifest?: 'preset' }
  execution?: PresetExecution
}

type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const unique = (values: string[], max: number) => [...new Set(values.filter(Boolean))].slice(0, max)

export function inputIdFromLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

function normalizeInputs(value: unknown): PresetInput[] {
  if (!Array.isArray(value)) return []
  const inputs: PresetInput[] = []
  let hasMain = false
  for (const raw of value) {
    if (!isObject(raw)) continue
    const label = text(raw.label, LABEL_MAX)
    const id = inputIdFromLabel(text(raw.id, 60) || label)
    if (!label || !id || inputs.some((input) => input.id === id)) continue
    const options = Array.isArray(raw.options) ? unique(raw.options.map((item) => text(item, LABEL_MAX)), OPTIONS_MAX) : []
    let type: PresetInputType = PRESET_INPUT_TYPES.includes(raw.type as PresetInputType) ? (raw.type as PresetInputType) : 'linha'
    if (type === 'escolha' && options.length === 0) type = 'linha'
    const initial = text(raw.default, VALUE_MAX)
    const main: boolean = raw.main === true && !hasMain
    hasMain ||= main
    inputs.push({
      id,
      label,
      type,
      ...(type === 'escolha' ? { options } : {}),
      ...(initial && (type !== 'escolha' || options.includes(initial)) ? { default: initial } : {}),
      required: raw.required === true,
      ...(main ? { main: true } : {}),
    })
    if (inputs.length === PRESET_INPUTS_MAX) break
  }
  return inputs
}

export function normalizeV2Fields(raw: Raw): AgentPresetV2Fields {
  const promptIds = Array.isArray(raw.promptIds) ? unique(raw.promptIds.map((id) => text(id, PROMPT_ID_MAX)), PRESET_PROMPTS_MAX) : []
  const inputs = normalizeInputs(raw.inputs)
  const requirements = Array.isArray(raw.requirements)
    ? unique(raw.requirements.map((id) => (typeof id === 'string' && REQUIREMENT.test(id) ? id : '')), PRESET_REQUIREMENTS_MAX)
    : []
  const subagents = isObject(raw.limits) ? raw.limits.maxSubagents : undefined
  const maxSubagents = typeof subagents === 'number' && Number.isInteger(subagents) && subagents >= 0 ? Math.min(subagents, PRESET_SUBAGENTS_MAX) : null
  const artifacts = isObject(raw.contextArtifacts) ? raw.contextArtifacts : {}
  const contextArtifacts: NonNullable<AgentPresetV2Fields['contextArtifacts']> = {
    ...(artifacts.qualityStandard === false ? { qualityStandard: false as const } : {}),
    ...(artifacts.skillsManifest === 'preset' ? { skillsManifest: 'preset' as const } : {}),
  }
  const wanted = isObject(raw.execution) ? raw.execution : {}
  const execution: PresetExecution = {
    ...(wanted.mode === 'quick-question' ? { mode: 'quick-question' as const } : {}),
    ...(wanted.permissions === 'minimal' ? { permissions: 'minimal' as const } : {}),
    ...(wanted.confirmRisky === true ? { confirmRisky: true as const } : {}),
    ...(wanted.systemRecipesOnly === true ? { systemRecipesOnly: true as const } : {}),
    ...(wanted.vsCodeBridge === true ? { vsCodeBridge: true as const } : {}),
    ...(wanted.folder === 'isolated' ? { folder: 'isolated' as const } : {}),
    ...(wanted.history === 'ephemeral' ? { history: 'ephemeral' as const } : {}),
  }
  return {
    ...(promptIds.length ? { promptIds } : {}),
    ...(inputs.length ? { inputs } : {}),
    ...(requirements.length ? { requirements } : {}),
    ...(maxSubagents !== null ? { limits: { maxSubagents } } : {}),
    ...(Object.keys(contextArtifacts).length ? { contextArtifacts } : {}),
    ...(Object.keys(execution).length ? { execution } : {}),
  }
}
