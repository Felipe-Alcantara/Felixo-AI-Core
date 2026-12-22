import { describe, expect, it } from 'vitest'
import { droppedOutside, outerDropSide, paneDropZone } from './pane-drag'
import { reduceDrawerPanes } from './terminal-drawer-panes'

describe('arrastar um painel da gaveta', () => {
  const tela = { innerWidth: 1000, innerHeight: 700 }

  it('só fora da janela desencaixa; o cancelamento em (0, 0) não', () => {
    for (const fora of [{ clientX: -1, clientY: 10 }, { clientX: 1001, clientY: 10 }, { clientX: 10, clientY: 701 }, { clientX: 10, clientY: -30 }]) {
      expect(droppedOutside(fora, tela)).toBe(true)
    }
    expect(droppedOutside({ clientX: 0, clientY: 0 }, tela)).toBe(false)
    expect(droppedOutside({ clientX: 1000, clientY: 700 }, tela)).toBe(false)
  })

  it('só a faixa junto à borda da gaveta inteira conta como borda de fora', () => {
    const gaveta = { left: 100, top: 50, width: 900, height: 600 }
    expect(outerDropSide(gaveta, { clientX: 105, clientY: 300 })).toBe('left')
    expect(outerDropSide(gaveta, { clientX: 995, clientY: 300 })).toBe('right')
    expect(outerDropSide(gaveta, { clientX: 500, clientY: 55 })).toBe('top')
    expect(outerDropSide(gaveta, { clientX: 500, clientY: 645 })).toBe('bottom')
    expect(outerDropSide(gaveta, { clientX: 130, clientY: 300 })).toBeNull()
    // Sem medida (ainda não desenhada) não há borda.
    expect(outerDropSide({ left: 0, top: 0, width: 0, height: 0 }, { clientX: 0, clientY: 0 })).toBeNull()
  })

  it('restaurar não passa por cima de uma gaveta já aberta', () => {
    const aberta = reduceDrawerPanes(null, { type: 'open', id: 'a' })!
    const salva = reduceDrawerPanes(null, { type: 'open', id: 'b' })!
    expect(reduceDrawerPanes(aberta, { type: 'restore', state: salva })).toBe(aberta)
    expect(reduceDrawerPanes(null, { type: 'restore', state: salva })).toBe(salva)
  })

  it('perto de uma borda do painel o arrasto divide para aquele lado; no meio troca os dois', () => {
    const painel = { left: 100, top: 50, width: 400, height: 300 }
    expect(paneDropZone(painel, { clientX: 110, clientY: 200 })).toBe('left')
    expect(paneDropZone(painel, { clientX: 490, clientY: 200 })).toBe('right')
    expect(paneDropZone(painel, { clientX: 300, clientY: 60 })).toBe('top')
    expect(paneDropZone(painel, { clientX: 300, clientY: 340 })).toBe('bottom')
    expect(paneDropZone(painel, { clientX: 300, clientY: 200 })).toBe('center')
    // No canto vence a borda mais próxima.
    expect(paneDropZone(painel, { clientX: 104, clientY: 60 })).toBe('left')
    expect(paneDropZone(painel, { clientX: 130, clientY: 52 })).toBe('top')
  })
})

