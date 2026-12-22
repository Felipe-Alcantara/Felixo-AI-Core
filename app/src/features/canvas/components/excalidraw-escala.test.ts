// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { corrigirEscalaDoExcalidraw } from './excalidraw-escala'

/** Um editor de 600×400 num canvas a 50%: na tela ocupa 300×200, a partir de (100, 50). */
function montar() {
  const area = document.body.appendChild(document.createElement('div'))
  const raiz = document.createElement('div')
  raiz.className = 'excalidraw-container'
  Object.defineProperties(raiz, { offsetWidth: { value: 600 }, offsetHeight: { value: 400 } })
  const tela = raiz.appendChild(document.createElement('canvas'))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 50, width: 300, height: 200 } as DOMRect)
  return { area, raiz, tela }
}
const apontar = (alvo: Element, tipo: string, clientX: number, clientY: number) => {
  let visto: [number, number] | undefined
  alvo.addEventListener(tipo, (event) => (visto = [(event as MouseEvent).clientX, (event as MouseEvent).clientY]), { once: true })
  alvo.dispatchEvent(new MouseEvent(tipo, { bubbles: true, clientX, clientY }))
  return visto
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.textContent = ''
})

describe('excalidraw no canvas afastado', () => {
  it('o editor mede o tamanho de layout e o ponteiro chega nas mesmas medidas', async () => {
    const { area, raiz, tela } = montar()
    const reposicionar = vi.fn()
    const desligar = corrigirEscalaDoExcalidraw(area, reposicionar)
    // A raiz aparece depois, como no editor de verdade (carrega o idioma antes).
    area.appendChild(raiz)
    await Promise.resolve()

    expect(raiz.getBoundingClientRect()).toMatchObject({ left: 100, top: 50, width: 600, height: 400 })
    expect(apontar(tela, 'pointerdown', 250, 150)).toEqual([400, 250])
    expect(reposicionar).toHaveBeenCalledTimes(1)
    // O traço que sai da área segue convertido; depois de soltar, o resto da página não.
    expect(apontar(document.body, 'pointermove', 40, 50)).toEqual([-20, 50])
    apontar(document.body, 'pointerup', 40, 50)
    expect(apontar(document.body, 'pointermove', 40, 50)).toEqual([40, 50])

    desligar()
    expect(apontar(tela, 'pointerdown', 250, 150)).toEqual([250, 150])
  })
})
