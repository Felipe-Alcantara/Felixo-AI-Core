import { useCallback } from 'react'
import { copiarTexto } from '../../shared/ipc/copy-text'
import type { SkillActivationResult } from '../components/tools/SkillsPanel'
import { toActivationResult } from '../services/prompt-delivery-feedback'
import {
  createManualPromptInsertion,
  createPromptInsertion,
  createSkillPromptInsertion,
  type PromptInsertion,
} from '../../shared/types/prompt-insertion'
import { buildSkillActivationPrompt } from '../services/skill-prompt'
import { terminalTextForInsertion } from '../terminal/terminal-input'
import type { TerminalSessionStore } from '../terminal/terminal-session-store'
import type { CanvasSkill } from '../types'

/** Skill e prompt do catálogo: vão para o terminal aberto (expandido) ou, sem ele, para a área de transferência. */
export function useInsercaoNoTerminal(store: Pick<TerminalSessionStore, 'sendText'>, expandedTerminalId: string | null) {
  // Activate a skill: type its "use the file at <path>" instruction into the
  // expanded terminal if one is open (sem Enter: a pessoa revisa e envia);
  // otherwise copy it for manual pasting.
  const activateSkill = useCallback(
    async (skill: CanvasSkill): Promise<SkillActivationResult> => {
      const prompt = buildSkillActivationPrompt(skill)
      const insertion = createSkillPromptInsertion(skill, prompt, { autoSubmit: false })
      if (expandedTerminalId) {
        const result = await store.sendText(expandedTerminalId, prompt, {
          kind: 'skill-prompt',
          insertion,
        })
        return toActivationResult(result)
      }
      // Sem copiar de verdade (sem clipboard ou recusado) a ativação FALHOU: dizer "copiado" perderia a skill.
      return (await copiarTexto(insertion.content)).ok ? 'copied' : 'failed'
    },
    [expandedTerminalId, store],
  )

  // Insert a pre-built automation prompt into the expanded terminal if one is
  // open; otherwise copy it for manual pasting, same fallback as skills. O Enter
  // só vai quando a inserção pede (`autoSubmit`); o catálogo só digita.
  const insertPrompt = useCallback(
    async (promptInput: PromptInsertion | string): Promise<SkillActivationResult> => {
      const insertion = typeof promptInput === 'string'
        ? createManualPromptInsertion(promptInput, { autoSubmit: false })
        : createPromptInsertion({
            ...promptInput,
            content: promptInput.content,
            autoSubmit: promptInput.autoSubmit,
          })
      if (expandedTerminalId) {
        const result = await store.sendText(expandedTerminalId, terminalTextForInsertion(insertion), {
          kind: 'catalog-prompt',
          insertion,
        })
        return toActivationResult(result)
      }
      return (await copiarTexto(insertion.content)).ok ? 'copied' : 'failed'
    },
    [expandedTerminalId, store],
  )

  return { activateSkill, insertPrompt }
}
