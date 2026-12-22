/**
 * Pergunta rápida: a caixa "Perguntar" do canvas manda a pergunta a uma CLI sem
 * terminal, pelo mesmo motor do chat (`window.felixo.cli.send`, processo
 * persistente: a segunda pergunta não paga a partida da CLI). Aqui fica só a
 * regra pura: configuração, módulo → modelo, primeiro pedido e histórico curto.
 */
import type { Model, ReasoningEffort } from '../../shared/types/models'
import { initialModels } from '../../chat/data/models'
import { readShortcut } from './dictation'
import { withReplyLanguage } from '../../i18n/reply-language'
import { PRESET_CONTEXT_MAX, type AgentPreset } from './agent-preset'
import { isQuickQuestionPreset } from './preset-launch'

/** CLIs com processo persistente no motor do chat (claude, codex app-server, gemini --acp). */
export type QuickQuestionCli = 'claude' | 'codex' | 'gemini'
export const QUICK_QUESTION_CLIS: readonly QuickQuestionCli[] = ['claude', 'codex', 'gemini']

/** `Mod` = Ctrl no Windows/Linux e ⌘ no macOS. Longe do ditado (`Mod+Shift+M`). */
export const DEFAULT_QUICK_QUESTION_SHORTCUT = 'Mod+Shift+Space'
export const QUICK_QUESTION_NATIVE_ID = 'native:pergunta-rapida'
export const QUICK_QUESTION_SETTINGS_KEY = 'felixo:quick-question'
export const QUICK_QUESTION_RECENT_KEY = 'felixo:quick-question-recent'
export const QUICK_QUESTION_ACCOUNT_KEY = 'felixo:quick-question-account'
export const RECENT_MAX = 10
/** Fora do app o atalho é do sistema (no Wayland, o único caminho): ele chama o app com `--pergunta`. */
export const QUICK_QUESTION_WAYLAND_HINT =
  'Para abrir de qualquer app, crie um atalho no próprio sistema (no Linux/Wayland é o único jeito) que rode o Felixo AI Core com o argumento --pergunta: o app vem para a frente com a caixa aberta.'
const ANSWER_MAX = 20_000

/** O que a pessoa define antes, nas Configurações; vale para o módulo nativo. */
export type QuickQuestionSettings = {
  cli: QuickQuestionCli
  model: string
  effort: string
  shortcut: string
}

export const DEFAULT_QUICK_QUESTION_SETTINGS: QuickQuestionSettings = {
  cli: 'claude',
  model: '',
  effort: '',
  shortcut: DEFAULT_QUICK_QUESTION_SHORTCUT,
}

const isCli = (value: unknown): value is QuickQuestionCli => QUICK_QUESTION_CLIS.includes(value as QuickQuestionCli)
const text = (value: unknown, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/** Lido do localStorage: qualquer campo estranho volta ao padrão, sem perder os outros. */
export function readQuickQuestionSettings(raw: string | null | undefined): QuickQuestionSettings {
  let parsed: Record<string, unknown> = {}
  try {
    const value = raw ? JSON.parse(raw) : null
    if (value && typeof value === 'object') parsed = value as Record<string, unknown>
  } catch {
    // JSON quebrado: tudo no padrão.
  }
  return {
    cli: isCli(parsed.cli) ? parsed.cli : DEFAULT_QUICK_QUESTION_SETTINGS.cli,
    model: text(parsed.model),
    effort: text(parsed.effort, 16),
    shortcut: readShortcut(parsed.shortcut, DEFAULT_QUICK_QUESTION_SHORTCUT),
  }
}

/** Módulos que a caixa oferece: o nativo primeiro, depois os da pessoa com modo pergunta rápida. */
export function quickQuestionModules(presets: readonly AgentPreset[]): AgentPreset[] {
  return presets.filter(isQuickQuestionPreset).sort((a, b) => Number(b.id === QUICK_QUESTION_NATIVE_ID) - Number(a.id === QUICK_QUESTION_NATIVE_ID))
}

/** Preset → CLI dele; agente fora das três (Antigravity, Openia) cai na CLI das Configurações. */
function cliOfPreset(preset: AgentPreset, settings: QuickQuestionSettings): QuickQuestionCli {
  return isCli(preset.agentId) ? preset.agentId : settings.cli
}

/** CLI, modelo e esforço de uma rodada: o nativo segue as Configurações; um preset da pessoa, o próprio preset. */
export function resolveQuickQuestionRun(module: AgentPreset, settings: QuickQuestionSettings) {
  if (module.id === QUICK_QUESTION_NATIVE_ID) return { cli: settings.cli, model: settings.model, effort: settings.effort }
  return { cli: cliOfPreset(module, settings), model: module.model, effort: module.effort }
}

const EFFORTS = new Set<string>(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])

const BASE_MODEL_ID: Record<QuickQuestionCli, string> = {
  claude: 'claude-code-cli',
  codex: 'codex-app-server-cli',
  gemini: 'gemini-acp-cli',
}

/** O `Model` que o `cli.send` recebe; sempre uma variante com processo persistente. */
export function quickQuestionModel(run: { cli: QuickQuestionCli; model: string; effort: string }): Model {
  const base = initialModels.find((model) => model.id === BASE_MODEL_ID[run.cli])
  if (!base) throw new Error(`Modelo base ausente para ${run.cli}`)
  const rest: Model = { ...base }
  delete rest.reasoningEffort
  return {
    ...rest,
    id: `quick-question-${run.cli}`,
    name: `Pergunta rápida (${base.name})`,
    ...(run.model ? { providerModel: run.model } : {}),
    ...(EFFORTS.has(run.effort) ? { reasoningEffort: run.effort as ReasoningEffort } : {}),
  }
}

/**
 * O primeiro pedido de cada processo leva o papel do módulo e, numa conversa
 * reaberta, o que já foi dito; os seguintes vão crus, porque o processo
 * persistente lembra a conversa. `previousTurns: null` = processo já aquecido.
 */
export function buildQuickQuestionPrompt(
  module: Pick<AgentPreset, 'contextPrompt'>,
  question: string,
  previousTurns: readonly QuickQuestionTurn[] | null,
): string {
  const pergunta = question.trim()
  if (!previousTurns) return pergunta
  const partes = [module.contextPrompt.trim()]
  if (previousTurns.length) {
    partes.push(`## Conversa até aqui\n${previousTurns.map((t) => `Pergunta: ${t.question.trim()}\nResposta: ${t.answer.trim()}`).join('\n\n')}`)
  }
  partes.push(`## Pergunta\n${pergunta}`)
  return withReplyLanguage(partes.filter(Boolean).join('\n\n'))
}

/** Pedaço de texto do streaming; um `streamItemId` novo (depois de uma ferramenta) abre parágrafo. */
export function appendStreamText(
  current: { text: string; itemId?: string },
  chunk: string,
  itemId?: string,
): { text: string; itemId?: string } {
  if (!chunk) return current
  const novoBloco = Boolean(itemId && current.itemId && itemId !== current.itemId)
  if (novoBloco && !chunk.trim()) return current
  return { text: novoBloco && current.text ? `${current.text}\n\n${chunk}` : current.text + chunk, itemId: itemId ?? current.itemId }
}

export type QuickQuestionTurn = { question: string; answer: string }

export type RecentConversation = {
  id: string
  moduleId: string
  moduleName: string
  at: number
  turns: QuickQuestionTurn[]
}

export function readRecentConversations(raw: string | null | undefined): RecentConversation[] {
  try {
    const value = raw ? JSON.parse(raw) : []
    if (!Array.isArray(value)) return []
    return value
      .filter((item): item is RecentConversation =>
        !!item && typeof item.id === 'string' && typeof item.moduleId === 'string' && Array.isArray(item.turns) && typeof item.at === 'number')
      .slice(0, RECENT_MAX)
  } catch {
    return []
  }
}

/** Grava a conversa no topo (substitui a mesma id) e corta em `RECENT_MAX`; resposta gigante é aparada. */
export function rememberConversation(list: readonly RecentConversation[], conversation: RecentConversation): RecentConversation[] {
  if (!conversation.turns.length) return [...list]
  const trimmed = {
    ...conversation,
    turns: conversation.turns.map((turn) => ({ question: turn.question, answer: turn.answer.slice(0, ANSWER_MAX) })),
  }
  return [trimmed, ...list.filter((item) => item.id !== conversation.id)].slice(0, RECENT_MAX)
}

/**
 * "Continuar como agente": o mesmo módulo vira um agente de terminal comum (sem o
 * modo pergunta rápida), com a conversa no contexto. CLI, modelo e esforço são os
 * que responderam; a pasta fica para a pessoa escolher no formulário.
 */
export function continueAsAgentPreset(
  module: AgentPreset,
  settings: QuickQuestionSettings,
  turns: readonly QuickQuestionTurn[],
): AgentPreset {
  const run = resolveQuickQuestionRun(module, settings)
  const rest: AgentPreset = { ...module }
  delete rest.execution
  delete rest.native
  if (module.execution?.confirmRisky) rest.execution = { confirmRisky: true }
  const conversa = conversationAsMarkdown(module.name, turns)
  return {
    ...rest,
    id: `${module.id}:continuar`,
    name: `${module.name} (continuação)`,
    agentId: run.cli,
    model: run.model,
    effort: run.effort,
    cwd: '',
    contextPrompt: `${module.contextPrompt.trim()}\n\n${conversa}`.slice(-PRESET_CONTEXT_MAX),
  }
}

/** A conversa como texto: vira nota ou contexto do agente em "Continuar como agente". */
export function conversationAsMarkdown(moduleName: string, turns: readonly QuickQuestionTurn[]): string {
  const blocos = turns.map((turn) => `**Pergunta:** ${turn.question.trim()}\n\n${turn.answer.trim()}`)
  return [`## Pergunta rápida — ${moduleName}`, ...blocos].join('\n\n---\n\n')
}
