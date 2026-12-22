import { translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import type { FelixoSelectOption } from '../components/FelixoSelect'

/**
 * Opções do seletor de tema. Moram aqui, e não em cada tela, porque o canvas e
 * o chat têm seletores próprios: com duas listas, um tema novo entrava num e
 * faltava no outro.
 */
const opcao = (value: string, chave: MessageKey): FelixoSelectOption => ({
  value,
  get label() {
    return translate(chave)
  },
})

export const THEME_OPTIONS: readonly FelixoSelectOption[] = [
  opcao('system', 'tema.sistema'),
  opcao('dark', 'tema.escuro'),
  opcao('light', 'tema.claro'),
  opcao('high_contrast', 'tema.altoContraste'),
]
