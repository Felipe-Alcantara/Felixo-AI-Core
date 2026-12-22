/**
 * Rótulo do botão Ajuda no rail. Fica fora de `onboarding-messages.ts` porque
 * o botão existe antes de qualquer tour: entra no chunk do canvas, sem puxar o
 * catálogo de textos do chunk preguiçoso. O pt-BR daqui é a fonte;
 * `onboarding-messages.ts` reusa as mesmas constantes (sem texto duplicado).
 */

export const HELP_BUTTON_LABEL = 'Ajuda'

export const HELP_BUTTON_LABEL_WITH_NEWS = Object.freeze({
  one: 'Ajuda ({n} novidade)',
  other: 'Ajuda ({n} novidades)',
})

export const HELP_BUTTON_LABEL_EN = 'Help'

export const HELP_BUTTON_LABEL_WITH_NEWS_EN = Object.freeze({
  one: 'Help ({n} new item)',
  other: 'Help ({n} new items)',
})

/** "Ajuda", ou "Ajuda (1 novidade)" / "Ajuda (2 novidades)", no idioma do app. */
export function helpButtonLabel(
  novidades: number,
  // O idioma do app chega pelo `lang` do documento: o tutorial não importa de fora da própria pasta.
  locale: string = typeof document === 'undefined' ? 'pt-BR' : document.documentElement.lang,
): string {
  const label = locale === 'en' ? HELP_BUTTON_LABEL_EN : HELP_BUTTON_LABEL
  if (!Number.isInteger(novidades) || novidades <= 0) return label
  const forms = locale === 'en' ? HELP_BUTTON_LABEL_WITH_NEWS_EN : HELP_BUTTON_LABEL_WITH_NEWS
  const form = new Intl.PluralRules(locale || 'pt-BR').select(novidades) === 'one' ? 'one' : 'other'
  return forms[form].replace('{n}', String(novidades))
}

/**
 * `aria-controls` do botão Ajuda: o menu só existe no DOM aberto, e um
 * `aria-controls` que aponta para um id ausente é referência quebrada. Fechado,
 * o botão não declara nada.
 */
export function helpMenuControls(open: boolean, menuId: string): { controls?: string } {
  return open ? { controls: menuId } : {}
}
