import { useSyncExternalStore } from 'react'

/**
 * Estilo do app: a cara (cantos, cores, painéis), escolhida à parte do tema (claro, escuro, alto contraste).
 * O CSS de cada um mora em `estilos/` e lê o `data-visual` do <html>. O `<head>` do index.html aplica a escolha
 * antes da primeira pintura, com a mesma chave (um teste confere).
 */
export const ESTILOS_VISUAIS = ['colorido', 'preto-e-branco', 'discreto', 'classico'] as const
export type EstiloVisual = (typeof ESTILOS_VISUAIS)[number]

export const ESTILO_PADRAO: EstiloVisual = 'colorido'
export const ESTILO_STORAGE_KEY = 'felixo-ai-core.estilo'

const ouvintes = new Set<() => void>()

export function isEstiloVisual(valor: unknown): valor is EstiloVisual {
  return (ESTILOS_VISUAIS as readonly unknown[]).includes(valor)
}

/** A escolha gravada; sem escolha, ou com um valor que não existe mais, o padrão. */
export function lerEstiloVisual(): EstiloVisual {
  try {
    const gravado = window.localStorage.getItem(ESTILO_STORAGE_KEY)
    return isEstiloVisual(gravado) ? gravado : ESTILO_PADRAO
  } catch {
    return ESTILO_PADRAO
  }
}

/** O estilo na tela agora: o atributo, que é o que o CSS lê. */
export function estiloVisualAtual(): EstiloVisual {
  const aplicado = typeof document === 'undefined' ? undefined : document.documentElement.dataset.visual
  return isEstiloVisual(aplicado) ? aplicado : ESTILO_PADRAO
}

export function aplicarEstiloVisual(estilo: EstiloVisual) {
  if (document.documentElement.dataset.visual === estilo) return
  document.documentElement.dataset.visual = estilo
  ouvintes.forEach((avisar) => avisar())
  // Quem mede a janela no `resize` (altura dos painéis, terminal) mede de novo com as medidas do estilo novo.
  window.dispatchEvent(new Event('resize'))
}

/** Grava e troca na hora, sem recarregar. */
export function escolherEstiloVisual(estilo: EstiloVisual) {
  try {
    window.localStorage.setItem(ESTILO_STORAGE_KEY, estilo)
  } catch {
    // Sem localStorage a escolha vale só para esta sessão.
  }
  aplicarEstiloVisual(estilo)
}

export function useEstiloVisual(): EstiloVisual {
  return useSyncExternalStore((avisar) => {
    ouvintes.add(avisar)
    return () => ouvintes.delete(avisar)
  }, estiloVisualAtual, () => ESTILO_PADRAO)
}

/**
 * Medidas em px que o layout em JS repete do CSS do estilo (`--felixo-topbar-height`, `--felixo-statusbar-height`,
 * trilho). `sobAPilula` é o que o painel deixa livre embaixo para a pílula de zoom, com 8 a 10 px de folga:
 * 46 + 44 nas ilhas, 38 + 42 com a barra colada.
 */
const COM_ILHAS = { topo: 64, rodape: 40, trilho: 62, sobAPilula: 100, grade: { gap: 26, size: 2 } }
const COLADO_NA_BORDA = { topo: 48, rodape: 30, trilho: 52, sobAPilula: 88, grade: { gap: 32, size: 1 } }

export function medidasDoEstilo(estilo: EstiloVisual = estiloVisualAtual()) {
  return estilo === 'discreto' || estilo === 'classico' ? COLADO_NA_BORDA : COM_ILHAS
}
