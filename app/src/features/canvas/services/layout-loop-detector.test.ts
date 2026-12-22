import { describe, expect, it } from 'vitest'
import { createLayoutLoopDetector } from './layout-loop-detector'

/** Alimenta uma fonte com um valor a cada `passoMs` e devolve as entradas geradas. */
function serie(valores: number[], passoMs: number) {
  let agora = 0
  const detector = createLayoutLoopDetector(() => agora)
  return valores.flatMap((valor) => {
    agora += passoMs
    return detector.record('painel', valor) ?? []
  })
}

const alternando = (vezes: number) => Array.from({ length: vezes }, (_, i) => (i % 2 ? 420 : 300))

describe('createLayoutLoopDetector', () => {
  it('avisa o vai-e-volta uma vez por intervalo de 10 s', () => {
    const primeiras = serie(alternando(300), 33)
    expect(primeiras).toHaveLength(1)
    expect(primeiras[0]).toMatchObject({
      level: 'warn',
      scope: 'canvas:layout-loop',
      details: { fonte: 'painel', valores: [300, 420] },
    })
    // 700 valores a 33 ms são 23 s: um aviso a cada 10 s de laço.
    expect(serie(alternando(700), 33)).toHaveLength(3)
  })

  it('não avisa em arrasto, abrir e fechar, nem valor repetido', () => {
    const arrasto = [
      ...Array.from({ length: 60 }, (_, i) => 260 + i * 4),
      ...Array.from({ length: 30 }, (_, i) => 496 - i * 4),
      ...Array.from({ length: 30 }, (_, i) => 380 + i * 4),
    ]
    expect(serie(arrasto, 16)).toEqual([])
    // Mouse sacudido ou painel aberto e fechado sem parar: 10 inversões por segundo.
    expect(serie(alternando(100), 100)).toEqual([])
    expect(serie(Array.from({ length: 100 }, () => 300), 16)).toEqual([])
  })

  it('conta cada fonte separada', () => {
    let agora = 0
    const detector = createLayoutLoopDetector(() => agora)
    // Cada fonte sozinha inverte 12 vezes por segundo; somadas passariam de 20.
    const entradas = Array.from({ length: 200 }, (_, i) => {
      agora += 40
      return detector.record(i % 2 ? 'painel' : 'gaveta', Math.floor(i / 2) % 2 ? 420 : 300)
    })
    expect(entradas.filter(Boolean)).toEqual([])
  })
})
