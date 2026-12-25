// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { canvasNodeSelector, focusReturnTarget, focusWasLost, getFocusableElements, rovingIndex, tabTrapTarget } from './keyboard-focus'

describe('tabTrapTarget', () => {
  const focusable = ['fechar', 'campo', 'confirmar']

  it('mantém Tab dentro do modal pelas duas extremidades', () => {
    expect(tabTrapTarget(focusable, 'confirmar', false)).toBe('fechar')
    expect(tabTrapTarget(focusable, 'fechar', true)).toBe('confirmar')
  })

  it('deixa a navegação normal seguir quando há outro controle no sentido pedido', () => {
    expect(tabTrapTarget(focusable, 'campo', false)).toBeNull()
    expect(tabTrapTarget(focusable, 'campo', true)).toBeNull()
  })

  it('recupera o foco mesmo se ele escapar do modal', () => {
    expect(tabTrapTarget(focusable, null, false, false)).toBe('fechar')
    expect(tabTrapTarget(focusable, null, true, false)).toBe('confirmar')
  })

  it('não deixa o foco sair se o elemento ativo do diálogo não é um controle', () => {
    expect(tabTrapTarget(focusable, 'painel', false)).toBe('fechar')
    expect(tabTrapTarget(focusable, 'painel', true)).toBe('confirmar')
  })

  it('devolve null quando o diálogo não tem controles focáveis', () => {
    expect(tabTrapTarget([], null, false, false)).toBeNull()
  })
})

describe('getFocusableElements', () => {
  it('conta o summary de um <details>: fora da lista, o Tab nele voltava ao começo do diálogo', () => {
    // O jsdom não desenha: todo elemento ganha uma caixa, como o recolhido também pode ter no Chromium.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const panel = document.createElement('div')
    panel.innerHTML = `<button>fechar</button>
      <details open><summary>aberto</summary><button>campo</button></details>
      <details><summary>recolhido</summary><button>escondido</button><details><summary>neto</summary></details></details>`

    expect(getFocusableElements(panel).map((element) => element.textContent)).toEqual(['fechar', 'aberto', 'campo', 'recolhido'])
    vi.restoreAllMocks()
  })
})

describe('rovingIndex', () => {
  it('circula com as setas da orientação e vai às pontas com Home/End', () => {
    expect(rovingIndex(0, 'ArrowRight', 3)).toBe(1)
    expect(rovingIndex(2, 'ArrowRight', 3)).toBe(0)
    expect(rovingIndex(0, 'ArrowLeft', 3)).toBe(2)
    expect(rovingIndex(1, 'Home', 3)).toBe(0)
    expect(rovingIndex(1, 'End', 3)).toBe(2)
    expect(rovingIndex(0, 'ArrowDown', 3, 'vertical')).toBe(1)
  })

  it('não navega com tecla de outra orientação, outra tecla ou grupo vazio', () => {
    expect(rovingIndex(0, 'ArrowDown', 3)).toBeNull()
    expect(rovingIndex(0, 'Enter', 3)).toBeNull()
    expect(rovingIndex(0, 'ArrowRight', 0)).toBeNull()
  })
})

describe('focusReturnTarget', () => {
  const connected = (name: string) => ({ name, isConnected: true })
  const gone = (name: string) => ({ name, isConnected: false })

  it('volta ao gatilho enquanto ele existe', () => {
    const trigger = connected('ver-opcoes')
    expect(focusReturnTarget(trigger, () => connected('bloco'))).toBe(trigger)
  })

  it('gatilho sumiu (a faixa saiu depois da recusa): vai ao bloco, não ao body', () => {
    const block = connected('bloco')
    expect(focusReturnTarget(gone('ver-opcoes'), () => block)).toBe(block)
    expect(focusReturnTarget(null, () => block)).toBe(block)
  })

  it('sem gatilho nem bloco na página, não foca nada', () => {
    expect(focusReturnTarget(gone('ver-opcoes'), () => null)).toBeNull()
    expect(focusReturnTarget(gone('ver-opcoes'), () => gone('bloco'))).toBeNull()
  })
})

describe('getFocusableElements', () => {
  it('inclui o <summary> e deixa de fora o que está dentro de um <details> fechado', () => {
    // O jsdom não tem layout: sem isto nada conta como visível.
    const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const painel = document.createElement('div')
    painel.innerHTML = '<button>antes</button><details><summary>fechado</summary><button>escondido</button></details>' +
      '<details open><summary>aberto</summary><button>dentro</button></details>'
    expect(getFocusableElements(painel).map((el) => el.textContent)).toEqual(['antes', 'fechado', 'aberto', 'dentro'])
    rects.mockRestore()
  })
})

describe('focusWasLost', () => {
  it('só o body (ou nada) conta como foco perdido', () => {
    const body = { tag: 'body' }
    expect(focusWasLost(body, body)).toBe(true)
    expect(focusWasLost(null, body)).toBe(true)
    expect(focusWasLost({ tag: 'input' }, body)).toBe(false)
  })

  it('controle dentro de uma superfície que está saindo também conta como perdido', () => {
    document.body.innerHTML = '<div data-felixo-closing=""><button></button></div><input>'
    expect(focusWasLost(document.querySelector('button'), document.body)).toBe(true)
    expect(focusWasLost(document.querySelector('input'), document.body)).toBe(false)
    document.body.innerHTML = ''
  })
})

describe('canvasNodeSelector', () => {
  it('acha o nó do React Flow pelo id, com aspas escapadas', () => {
    expect(canvasNodeSelector('bloco-1')).toBe('.react-flow__node[data-id="bloco-1"]')
    expect(canvasNodeSelector('a"b\\c')).toBe('.react-flow__node[data-id="a\\"b\\\\c"]')
  })
})
