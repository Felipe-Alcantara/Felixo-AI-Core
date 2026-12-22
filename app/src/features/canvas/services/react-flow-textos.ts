import type { AriaLabelConfig } from '@xyflow/react'

const DIRECOES: Record<string, string> = { up: 'para cima', down: 'para baixo', left: 'para a esquerda', right: 'para a direita' }

/** O que o leitor de tela ouve do React Flow, que vem em inglês de fábrica. */
export const TEXTOS_DO_REACT_FLOW: Partial<AriaLabelConfig> = {
  'node.a11yDescription.default': 'Enter ou espaço seleciona o bloco. Delete remove e Esc cancela.',
  'node.a11yDescription.keyboardDisabled':
    'Enter ou espaço seleciona o bloco. Depois, as setas movem o bloco, Delete remove e Esc cancela.',
  'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }) =>
    `Bloco movido ${DIRECOES[direction] ?? direction}. Posição nova: x ${x}, y ${y}`,
  'edge.a11yDescription.default': 'Enter ou espaço seleciona a conexão. Delete remove e Esc cancela.',
  'handle.ariaLabel': 'Ponto de conexão',
}
