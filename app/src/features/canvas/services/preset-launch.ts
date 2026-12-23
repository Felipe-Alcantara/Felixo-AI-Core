import { defaultAutomations } from '../../shared/data/automations'
import type { AutomationDefinition } from '../../shared/types/automations'
import type { AgentPreset } from './agent-preset'
import type { NewTerminalOptions, NewTerminalPreset } from './new-terminal-options'
import { composeSelectedPromptInsertion, composeSelectedPrompts } from './prompt-composition'
import { translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import { presetInputLabel } from './agent-preset'

export type RequirementResult = { id: string; ok: boolean; name: string; message: string }

export type PresetLaunchDeps = {
  /** O catálogo como a pessoa o vê (`resolveVisiblePrompts`): vale a edição dela. */
  prompts: AutomationDefinition[]
  /** Conferência feita no processo principal; id sem resposta conta como ausente. */
  checkRequirements: (ids: string[]) => Promise<RequirementResult[]>
}

export type PresetLaunch = { ok: true; preset: NewTerminalPreset } | { ok: false; message: string }

/** Preset com algum campo v2 precisa passar pela abertura; um v1 abre direto, como antes. */
export function needsLaunchStep(preset: AgentPreset): boolean {
  return Boolean(
    preset.promptIds || preset.inputs || preset.requirements || preset.limits || preset.contextArtifacts || preset.execution,
  )
}

/** Permissões mínimas desligam o Yolo, mesmo que a pessoa o marque no formulário. */
export function presetAllowsYolo(preset: Pick<AgentPreset, 'execution'> | null | undefined): boolean {
  return preset?.execution?.permissions !== 'minimal'
}

export function findMissingPromptIds(preset: Pick<AgentPreset, 'promptIds'>, prompts: AutomationDefinition[]): string[] {
  const known = new Set(prompts.map((prompt) => prompt.id))
  return (preset.promptIds ?? []).filter((id) => !known.has(id))
}

/** Prompts citados cujo texto outra instalação não tem (próprios ou de fábrica editados): o arquivo leva só o id. */
export function findLocalPrompts(preset: Pick<AgentPreset, 'promptIds'>, prompts: AutomationDefinition[]): AutomationDefinition[] {
  const factory = new Map(defaultAutomations.map((prompt) => [prompt.id, composeSelectedPrompts([prompt])]))
  return prompts.filter((prompt) => preset.promptIds?.includes(prompt.id) && factory.get(prompt.id) !== composeSelectedPrompts([prompt]))
}

/** `null` quando tudo o que o preset exige está presente. */
export async function missingRequirementsMessage(
  required: string[],
  checkRequirements: PresetLaunchDeps['checkRequirements'],
): Promise<string | null> {
  if (required.length === 0) return null
  const results = new Map((await checkRequirements(required)).map((result) => [result.id, result]))
  const missing = required.filter((id) => !results.get(id)?.ok)
  if (missing.length === 0) return null
  const described = missing.map((id) => {
    const result = results.get(id)
    return result ? `${result.name} — ${result.message}` : translate('preset.abrir.naoConferiu', { id })
  })
  return translate('preset.abrir.falta', { lista: described.join(' ') })
}

/** Junta o que a abertura preparou às opções do configurador, que continuam valendo. */
export function applyPresetLaunch(options: NewTerminalOptions, launch: NewTerminalPreset): NewTerminalOptions {
  const rest = { ...options }
  delete rest.presetSource
  // A conexão do Notion escolhida na abertura vira credencial do terminal, não texto do contexto.
  const { notionConnectionId, ...preset } = launch
  return {
    ...rest,
    ...(notionConnectionId ? { notionConnectionId } : {}),
    preset: { ...preset, ...options.preset } as NewTerminalPreset,
  }
}

const NOTION_SEPARATOR = '::'

/** Valor de uma entrada `notion`: a conexão do app e o database (data source) dela. */
export function encodeNotionChoice(connectionId: string, dataSourceId: string): string {
  return connectionId && dataSourceId ? `${connectionId}${NOTION_SEPARATOR}${dataSourceId}` : ''
}

export function decodeNotionChoice(value: string | undefined): { connectionId: string; dataSourceId: string } {
  const [connectionId = '', dataSourceId = ''] = (value ?? '').split(NOTION_SEPARATOR)
  return { connectionId, dataSourceId }
}

/** O texto que uma entrada `notion` entrega ao agente: o `database_id` é o que a CLI recebe em `--database`. */
export function describeNotionDatabase(choice: {
  connectionLabel: string
  name: string
  databaseId: string | null
  dataSourceId: string
}): string {
  const database = choice.databaseId ? `database_id ${choice.databaseId}` : `data source ${choice.dataSourceId} (sem database_id; confira com notion-tasks buscar)`
  return `"${choice.name}" — ${database}. Conexão "${choice.connectionLabel}" do app: a CLI notion-tasks deste terminal já usa a credencial dela.`
}

/** O texto que uma entrada do tipo "bloco do canvas" entrega ao agente. */
export function describeCanvasBlock(block: { id: string; type: string; label: string }, filePath?: string): string {
  const where = filePath ? `arquivo: ${filePath}` : `tipo ${block.type}, id ${block.id}`
  return `Bloco "${block.label}" do canvas (${where})`
}

// Pasta isolada e histórico efêmero só a caixa Perguntar cumpre; o terminal não.
const UNSUPPORTED: [(preset: AgentPreset) => boolean, MessageKey][] = [
  [(p) => p.execution?.folder === 'isolated', 'preset.abrir.pastaIsolada'],
  [(p) => p.execution?.history === 'ephemeral', 'preset.abrir.historicoEfemero'],
]

/** Módulo da caixa Perguntar: não abre como terminal. */
export const isQuickQuestionPreset = (preset: Pick<AgentPreset, 'execution'>) => preset.execution?.mode === 'quick-question'

/** Valor inicial de cada entrada, para o diálogo de abertura. */
export function initialInputValues(preset: Pick<AgentPreset, 'inputs'>): Record<string, string> {
  return Object.fromEntries((preset.inputs ?? []).map((input) => [input.id, input.default ?? '']))
}

/** Pedir um perfil que o app não cumpre e abrir assim mesmo daria mais acesso do que o preset pede. */
export function unsupportedProfileMessage(preset: AgentPreset): string | null {
  if (isQuickQuestionPreset(preset)) {
    return translate('preset.abrir.perguntaRapida')
  }
  const unsupported = UNSUPPORTED.find(([wants]) => wants(preset))
  return unsupported ? translate('preset.abrir.semSuporte', { recurso: translate(unsupported[1]) }) : null
}

/** Confere tudo o que o preset exige e monta o que o terminal recebe; não abre nada. */
export async function preparePresetLaunch(
  preset: AgentPreset,
  values: Record<string, string>,
  deps: PresetLaunchDeps,
  /** Conexão do Notion escolhida numa entrada `notion`; vira credencial do terminal. */
  notionConnectionId?: string,
): Promise<PresetLaunch> {
  const unsupported = unsupportedProfileMessage(preset)
  if (unsupported) return { ok: false, message: unsupported }

  const filled = (preset.inputs ?? []).map((input) => ({ input, value: (values[input.id] ?? input.default ?? '').trim() }))
  const empty = filled.filter(({ input, value }) => input.required && !value).map(({ input }) => presetInputLabel(preset, input))
  if (empty.length > 0) return { ok: false, message: translate('preset.abrir.preencha', { lista: empty.join(', ') }) }

  const missing = await missingRequirementsMessage(preset.requirements ?? [], deps.checkRequirements)
  if (missing) return { ok: false, message: missing }

  const byId = new Map(deps.prompts.map((prompt) => [prompt.id, prompt]))
  const wanted = preset.promptIds ?? []
  const found = wanted.map((id) => byId.get(id)).filter((prompt): prompt is AutomationDefinition => Boolean(prompt))
  const catalogPrompt = found.length > 0 ? composeSelectedPromptInsertion(found).content : ''

  const main = filled.find(({ input }) => input.main)
  const entries = filled.filter((item) => item !== main && item.value).map(({ input, value }) => ({ label: input.label, value }))

  return {
    ok: true,
    preset: {
      id: preset.id,
      name: preset.name,
      contextPrompt: preset.contextPrompt,
      skillIds: preset.skillIds,
      ...(preset.color ? { color: preset.color } : {}),
      ...(entries.length ? { entries } : {}),
      ...(preset.limits ? { maxSubagents: preset.limits.maxSubagents } : {}),
      ...(catalogPrompt ? { catalogPrompt } : {}),
      ...(main?.value ? { firstRequest: main.value } : {}),
      ...(preset.contextArtifacts?.qualityStandard === false ? { qualityStandard: false as const } : {}),
      ...(preset.contextArtifacts?.skillsManifest ? { skillsManifest: preset.contextArtifacts.skillsManifest } : {}),
      ...(notionConnectionId ? { notionConnectionId } : {}),
    },
  }
}
