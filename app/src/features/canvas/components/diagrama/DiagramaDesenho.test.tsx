// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Desenho } from '../../diagrama/resposta'
import { DiagramaDesenho } from './DiagramaDesenho'

/** Só as medidas do desenho importam aqui: uma caixa basta. */
const desenho = (largura: number, altura: number, direcao: 'direita' | 'baixo' = 'direita'): Desenho => ({
  diagrama: { titulo: 'Loja', direcao, nos: [{ id: 'api', nome: 'API', tipo: 'servico' }], grupos: [], ligacoes: [] },
  posicoes: { largura, altura, caixas: { api: { x: 0, y: 0, largura: 200, altura: 80 } }, rotas: [] },
}) as unknown as Desenho

let area = { largura: 936, altura: 520 }
let medirDeNovo = () => {}
const zoom = () => Number(/calc\(([\d.]+) \*/.exec(screen.getByRole('group').getAttribute('style') ?? '')?.[1])
const rolagem = () => document.querySelector<HTMLElement>('[data-diagrama-area]')!
/** Tamanho do nome da caixa na tela: 14px na escala com que o desenho saiu. */
const letra = (d: Desenho) => 14 * zoom() * Math.min((area.largura - 24) / d.posicoes.largura, (area.altura - 24) / d.posicoes.altura, 1.1)

describe('DiagramaDesenho: a letra se lê sem ampliar', () => {
  beforeEach(() => {
    area = { largura: 936, altura: 520 }
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => area.largura)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => area.altura)
    vi.stubGlobal('ResizeObserver', class {
      constructor(aviso: () => void) { medirDeNovo = aviso }
      observe() {}
      disconnect() {}
    })
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('desenho que cabe legível aparece inteiro; o grande nasce com o nome em 11px', () => {
    render(<DiagramaDesenho desenho={desenho(700, 400)} />)
    expect(zoom()).toBe(1)
    cleanup()

    const grande = desenho(2200, 900)
    render(<DiagramaDesenho desenho={grande} />)
    expect(letra(grande)).toBeCloseTo(11.2, 1)
    expect(rolagem().className).toContain('overflow-auto')
  })

  it('num bloco pequeno a letra continua legível, e "inteiro" ainda mostra tudo', () => {
    area = { largura: 336, altura: 160 }
    const grande = desenho(2200, 900)
    render(<DiagramaDesenho desenho={grande} />)
    expect(letra(grande)).toBeCloseTo(11.2, 1)

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar o desenho inteiro' }))
    expect(zoom()).toBe(1)
  })

  it('acompanha o bloco que muda de tamanho até a pessoa escolher o zoom', async () => {
    const grande = desenho(2200, 900)
    render(<DiagramaDesenho desenho={grande} />)
    area = { largura: 1800, altura: 900 }
    const { act } = await import('@testing-library/react')
    act(() => medirDeNovo())
    expect(zoom()).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Aumentar o desenho' }))
    expect(zoom()).toBe(1.5)
    area = { largura: 336, altura: 160 }
    act(() => medirDeNovo())
    expect(zoom()).toBe(1.5)
  })

  it('a roda e o arrasto só passam para o desenho com o bloco selecionado ou o zoom escolhido', () => {
    const { rerender } = render(<DiagramaDesenho desenho={desenho(2200, 900)} />)
    expect(rolagem().className).not.toContain('nowheel')

    rerender(<DiagramaDesenho desenho={desenho(2200, 900)} selecionado />)
    expect(rolagem().className).toContain('nowheel')
    cleanup()

    render(<DiagramaDesenho desenho={desenho(700, 400)} selecionado />)
    expect(rolagem().className).not.toContain('nowheel')
  })
})
