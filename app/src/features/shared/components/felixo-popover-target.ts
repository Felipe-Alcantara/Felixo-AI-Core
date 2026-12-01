/** True for a portaled Felixo menu, even when it lives outside its form. */
export function isFelixoPopoverTarget(target: EventTarget | null): boolean {
  // `nodeType`, e não `instanceof`: o alvo pode ser de uma janela destacada.
  const element = target as Element | null
  return element?.nodeType === 1 && Boolean(element.closest('[data-felixo-popover-surface]'))
}
