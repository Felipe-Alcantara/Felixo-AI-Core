import { getLocale, translate } from '../../i18n/i18n-store'
import { PT_BR, type MessageKey } from '../../i18n/messages.pt-BR'

/**
 * Nome e descrição, NA TELA, das skills que vêm com o app. O que vai para o agente e o que se grava
 * continua o do catálogo (`skills-catalog.cjs`): use isto só para exibir. Texto que não é o do
 * catálogo (skill da pessoa, ou editada) sai como está.
 */
export function skillDisplay(skill: { id: string; name: string; description: string }) {
  const shown = (field: 'nome' | 'descricao', text: string) => {
    const key = `skills.app.${skill.id}.${field}`
    const same = getLocale() !== 'pt-BR' && (PT_BR as Record<string, string>)[key] === text
    return same ? translate(key as MessageKey) : text
  }
  return { name: shown('nome', skill.name), description: shown('descricao', skill.description) }
}
