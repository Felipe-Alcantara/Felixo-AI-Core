/**
 * A pergunta de idioma da primeira abertura: quem nunca usou o app escolhe; quem já usa continua em pt-BR sem ver nada.
 * "Primeira abertura" é o mesmo sinal do tutorial (`onboarding-boot-signals.ts`), e responder grava a escolha.
 */
import type { OnboardingBootSignals } from '../onboarding/onboarding-state'
import { LOCALE_STORAGE_KEY, type AppLocale } from './i18n-store'

export function shouldAskLanguage(
  signals: OnboardingBootSignals,
  storage?: Pick<Storage, 'getItem'>,
): boolean {
  if (!signals.marcadorPrimeiroBoot) return false
  try {
    return (storage ?? window.localStorage).getItem(LOCALE_STORAGE_KEY) === null
  } catch {
    return false
  }
}

/**
 * Como o tutorial (`onboarding-automation.cjs`): a instância de automação não pergunta sozinha, porque sem resposta o
 * canvas não monta e a medição espera para sempre. Sem a ponte não é o app, é o bundle aberto pela medição de carga.
 */
export function mayAskLanguage(bridge: { devtools?: { onboarding?: boolean } } | undefined = window.felixo): boolean {
  return Boolean(bridge) && (!bridge?.devtools || bridge.devtools.onboarding === true)
}

/** O idioma do computador só decide qual botão nasce com o foco. */
export function preferredLocale(language: string | null | undefined): AppLocale {
  return language?.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en'
}
