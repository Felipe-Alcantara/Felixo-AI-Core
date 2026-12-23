import { buildPresetInstruction, FIRST_REQUEST_MARKER, PRESET_CATALOG_MARKER } from './agent-preset-prompt'
import { buildFoldersInstruction } from './agent-folders'
import { isDirectOpeniaLaunch } from './agent-launch-options'
import type { NewTerminalOptions } from './new-terminal-options'
import {
  buildCanvasTerminalInitialText,
  buildPlanningFileInstruction,
  buildQualityStandardMessage,
  composeTerminalInitialText,
} from './quality-standard-prompt'
import { skillsForAgent } from './skills-manifest'
import { toSubmittedTerminalText } from '../terminal/terminal-input'
import { replyLanguageNote, withReplyLanguage } from '../../i18n/reply-language'
import type { CanvasSkill } from '../types'

/** Opções de um terminal novo, mais o pedido que ele herda numa passagem de responsabilidade. */
export type TerminalNodeDataOptions = NewTerminalOptions & {
  handoffText?: string
  handoffAutoSubmit?: boolean
}

type TerminalNodeDataContext = {
  /** O lembrete do padrão de qualidade e se ele está ligado. */
  quality: { prompt: string; enabled: boolean; workflowEnabled?: boolean; workflowNotionEnabled?: boolean }
  /** O texto do lembrete que vale na pasta deste terminal (guias do projeto ou da pessoa). */
  qualityPrompt: string
  availableSkills: CanvasSkill[]
  /** MCPs do registro marcados "em todo agente". */
  everyAgentMcpIds?: string[]
}

/**
 * Dados gravados num bloco de terminal novo: comando, pasta, conta e o texto
 * que o agente recebe ao subir.
 */
export function buildTerminalNodeData(
  options: TerminalNodeDataOptions,
  { quality, qualityPrompt, availableSkills: allSkills, everyAgentMcpIds }: TerminalNodeDataContext,
) {
  // Skill de documentos da Anthropic só vai para agente Claude (licença).
  // A skill que a conta claude.ai deste terminal já tem não volta pelo catálogo.
  const availableSkills = skillsForAgent(allSkills, options.command, options.mcpIds, everyAgentMcpIds).filter(
    (skill) => !skill.nativeInAccounts?.includes(options.accountId ?? ''),
  )
  // Agent terminals get the standing quality-standard instruction (if on)
  // plus their canvas identity (name, cwd, multi-agent setting); a plain
  // shell does not (there's no agent to read it).
  //
  // Só a passagem de responsabilidade sai submetida: ela carrega um pedido
  // que alguém despachou de propósito para este terminal. A instrução
  // permanente sozinha é contexto — fica digitada na entrada esperando o
  // usuário escrever a tarefa, em vez de o agente subir executando.
  const isDirectOpenia = isDirectOpeniaLaunch(options.command, options.args)
  const isOpaqueLauncher = options.launchMode === 'launcher' && !isDirectOpenia
  const isContextAwareCommand = Boolean(options.command && !isOpaqueLauncher)
  const planningInstruction = isContextAwareCommand
    ? buildPlanningFileInstruction(options.planningFile)
    : undefined
  const foldersInstruction = isContextAwareCommand ? buildFoldersInstruction(options.folders) : undefined
  // Preset de agente: contexto e skills dele entram no mesmo initialText,
  // que o session-store entrega por arquivo. Passagem de responsabilidade
  // (handoff) carrega o próprio pedido e não recebe preset.
  const presetInstruction = isContextAwareCommand && !options.handoffText
    ? buildPresetInstruction(options.preset, availableSkills)
    : undefined
  const handoffSections = isContextAwareCommand && options.handoffText
    ? composeTerminalInitialText(
        quality.enabled ? buildQualityStandardMessage(qualityPrompt) : undefined,
        options.handoffText,
        foldersInstruction,
        planningInstruction,
        // No fim: a passagem precisa continuar começando pela abertura dela.
        replyLanguageNote(),
      )
    : undefined
  // Na continuação da cadeia a pessoa pode desmarcar "pedir para o agente
  // continuar": aí o contexto vai sem submissão, esperando por ela.
  const handoffInstruction = handoffSections
    ? options.handoffAutoSubmit === false
      ? handoffSections
      : toSubmittedTerminalText(handoffSections)
    : undefined
  const preset = isContextAwareCommand && !options.handoffText ? options.preset : undefined
  const manifestSkills = preset?.skillsManifest === 'preset' ? availableSkills.filter((skill) => preset.skillIds.includes(skill.id)) : availableSkills
  const contextText = isContextAwareCommand && !handoffInstruction
    ? withReplyLanguage(composeTerminalInitialText(
        quality.enabled
          ? buildCanvasTerminalInitialText(
              qualityPrompt,
              undefined,
              [],
              { agentName: options.label, cwd: options.cwd, githubSession: options.githubSessionLogin, worktree: options.worktree },
              manifestSkills,
              quality.workflowEnabled,
              preset?.qualityStandard !== false,
              quality.workflowNotionEnabled,
            )
          : undefined,
        presetInstruction,
        foldersInstruction,
        planningInstruction,
        preset?.catalogPrompt ? `${PRESET_CATALOG_MARKER}\n${preset.catalogPrompt}` : undefined,
      ))
    : undefined
  // O pedido de abertura sai enviado, mas uma vez só: vai no campo que não é salvo no canvas.
  const request = preset?.firstRequest
    ? toSubmittedTerminalText(composeTerminalInitialText(contextText, `${FIRST_REQUEST_MARKER}\n${preset.firstRequest}`) as string)
    : undefined
  const initialText = isContextAwareCommand ? (handoffInstruction ?? contextText) : undefined

  return {
    label: options.label,
    ...(options.command ? { command: options.command } : {}),
    ...(options.args && options.args.length ? { args: options.args } : {}),
    ...(options.cwd ? { cwd: options.cwd } : {}),
    ...(options.worktree ? { worktree: options.worktree } : {}),
    ...(options.accountId ? { accountId: options.accountId } : {}),
    ...(options.responsible ? { responsible: options.responsible } : {}),
    ...(options.notionConnectionId ? { notionConnectionId: options.notionConnectionId } : {}),
    ...(options.githubSessionChoice ? { githubSessionChoice: options.githubSessionChoice } : {}),
    ...(options.mcpIds?.length ? { mcpIds: options.mcpIds } : {}),
    ...(options.confirmRisky ? { confirmRisky: true } : {}),
    ...(options.systemRecipesOnly ? { systemRecipesOnly: true } : {}),
    ...(options.providerId ? { providerId: options.providerId } : {}),
    // Só a cadeia marca `chain`; ausente o bloco é fixo (decisão 5).
    ...(options.accountMode === 'chain' ? { accountMode: 'chain' as const } : {}),
    ...(options.chainTicket ? { chainTicket: options.chainTicket } : {}),
    ...(options.chainOrigin ? { chainOrigin: options.chainOrigin } : {}),
    ...(options.launchMode ? { launchMode: options.launchMode } : {}),
    ...(options.preset?.color ? { frameColor: options.preset.color } : {}),
    ...(initialText && !options.handoffText ? { initialText } : {}),
    ...(options.handoffText ? { handoffText: initialText } : {}),
    // O mesmo contexto sem o pedido: é o que um relançamento pode reenviar.
    ...(request ? { handoffText: request, contextWithoutRequest: contextText ?? '' } : {}),
  }
}
