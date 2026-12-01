import type { CanvasSkill } from '../types'
import { quotePromptPath } from './prompt-paths'

/** Cabeçalhos das partes que o preset acrescenta; o `splitInitialContext` entrega cada uma como arquivo próprio. */
export const PRESET_CATALOG_MARKER = '=== Prompts do catálogo deste preset ==='
export const FIRST_REQUEST_MARKER = '=== Primeiro pedido ==='

/** Primeira linha da instrução do preset; o `splitInitialContext` corta nela e entrega o trecho como artefato `agent-preset`. */
export const PRESET_PROMPT_MARKER = 'Preset deste agente:'

export type PresetForPrompt = {
  name: string
  contextPrompt: string
  skillIds: readonly string[]
  entries?: readonly { label: string; value: string }[]
  maxSubagents?: number
}

/**
 * Trecho do contexto inicial de um agente nascido de um preset.
 *
 * Vai dentro do `initialText` do terminal, que o session-store já entrega por
 * ARQUIVO (a instrução digitada no PTY é só um ponteiro curto) — então um
 * contexto grande de preset nunca é digitado inteiro no terminal.
 *
 * As skills são só referência de consulta: nome, descrição e onde está o
 * arquivo, para o agente ler quando a tarefa combinar. Skill do preset que já
 * não existe no catálogo é ignorada (e contada), nunca inventada.
 */
export function buildPresetInstruction(
  preset: PresetForPrompt | undefined,
  availableSkills: readonly CanvasSkill[],
): string | undefined {
  if (!preset) return undefined

  const context = preset.contextPrompt.trim()
  const byId = new Map(availableSkills.map((skill) => [skill.id, skill]))
  const skills = preset.skillIds
    .map((id) => byId.get(id))
    .filter((skill): skill is CanvasSkill => Boolean(skill))

  const entries = preset.entries ?? []
  if (!context && skills.length === 0 && entries.length === 0 && preset.maxSubagents === undefined) return undefined

  const sections = [`${PRESET_PROMPT_MARKER} ${preset.name}`]
  if (context) sections.push(context)
  if (entries.length > 0) {
    sections.push(['Entradas:', ...entries.map(({ label, value }) => `- ${label}: ${value}`)].join('\n'))
  }
  // Mesmo texto do orquestrador. É instrução: o app não controla os subagentes das CLIs.
  if (preset.maxSubagents !== undefined) sections.push(`- Limites: max ${preset.maxSubagents} sub-agentes no total.`)
  if (skills.length > 0) {
    sections.push(
      [
        'Skills deste agente (leia o arquivo só quando a tarefa combinar):',
        ...skills.map((skill) => {
          const description = skill.description.trim()
          return `- ${skill.name}${description ? `: ${description}` : ''} — ${quotePromptPath(skill.path)}`
        }),
      ].join('\n'),
    )
  }
  return sections.join('\n\n')
}
