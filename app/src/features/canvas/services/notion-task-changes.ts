/**
 * Só os campos que a pessoa mudou no formulário. Regravar os outros estraga o que o formulário não mostra: o fim
 * de um prazo com período, o negrito e os links da descrição.
 */
export function changedTaskFields<T extends object>(original: T, draft: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(draft).filter(([campo, valor]) => valor !== original[campo as keyof T]),
  ) as Partial<T>
}
