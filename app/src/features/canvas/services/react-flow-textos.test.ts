import { describe, expect, it } from 'vitest'
import { TEXTOS_DO_REACT_FLOW } from './react-flow-textos'

describe('textos do React Flow para o leitor de tela', () => {
  it('diz a direção do movimento em português', () => {
    const dizer = TEXTOS_DO_REACT_FLOW['node.a11yDescription.ariaLiveMessage']!
    expect(dizer({ direction: 'up', x: 10, y: -5 })).toBe('Bloco movido para cima. Posição nova: x 10, y -5')
  })
})
