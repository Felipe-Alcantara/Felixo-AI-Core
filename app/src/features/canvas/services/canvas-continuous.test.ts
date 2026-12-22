// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fitContinuous,
  fitIntoUnion,
  pointOnRealMonitor,
  registerContinuousWindow,
  setContinuousEnabled,
  setScreenLayout,
  syncContinuousFrom,
  type MonitorGeometry,
  type Rect,
} from './canvas-continuous'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'

// Notebook a 150% (1280×720 DIP) e, à direita, um monitor vertical a 100%.
const NOTEBOOK: MonitorGeometry = { bounds: { x: 0, y: 0, width: 1280, height: 720 }, scaleFactor: 1.5, physical: { x: 0, y: 0, width: 1920, height: 1080 } }
const VERTICAL: MonitorGeometry = { bounds: { x: 1280, y: 0, width: 1080, height: 1920 }, scaleFactor: 1, physical: { x: 1920, y: 0, width: 1080, height: 1920 } }

describe('ponteiro entre escalas diferentes', () => {
  it('leva o ponto para o monitor onde o cursor está de verdade', () => {
    // 100 px físicos para dentro do vertical chegam à janela do notebook como 1280 + 100 / 1,5.
    const real = pointOnRealMonitor({ x: 1280 + 100 / 1.5, y: 200 }, NOTEBOOK.bounds, [NOTEBOOK, VERTICAL])
    expect(real.x).toBeCloseTo(1380)
    expect(real.y).toBeCloseTo(300)
  })

  it('não mexe dentro do próprio monitor, sem monitor físico (macOS, X11) ou com o vizinho desligado', () => {
    const dentro = { x: 100, y: 100 }
    expect(pointOnRealMonitor(dentro, NOTEBOOK.bounds, [NOTEBOOK, VERTICAL])).toBe(dentro)
    const fora = { x: 1400, y: 100 }
    expect(pointOnRealMonitor(fora, NOTEBOOK.bounds, [{ bounds: NOTEBOOK.bounds, scaleFactor: 2 }])).toBe(fora)
    expect(pointOnRealMonitor(fora, NOTEBOOK.bounds, [NOTEBOOK])).toBe(fora)
  })
})

describe('enquadrar pela união das telas', () => {
  const HORIZONTAL: Rect = { x: 0, y: 0, width: 1920, height: 1080 }
  const EM_PE: Rect = { x: 1920, y: 0, width: 1080, height: 1920 }
  const caixa = (conteudo: Rect, vista: { x: number; y: number; zoom: number }) => ({
    left: vista.x + conteudo.x * vista.zoom,
    top: vista.y + conteudo.y * vista.zoom,
    right: vista.x + (conteudo.x + conteudo.width) * vista.zoom,
    bottom: vista.y + (conteudo.y + conteudo.height) * vista.zoom,
  })

  it('usa as duas telas para um conteúdo largo, sem cair na área morta abaixo da horizontal', () => {
    const conteudo = { x: -500, y: 40, width: 4000, height: 1000 }
    const fim = caixa(conteudo, fitIntoUnion(conteudo, [HORIZONTAL, EM_PE])!)
    expect(fim.right - fim.left).toBeGreaterThan(1920)
    expect(fim.top).toBeGreaterThanOrEqual(0)
    expect(fim.bottom).toBeLessThanOrEqual(1080)
    expect(fim.left).toBeGreaterThanOrEqual(0)
    expect(fim.right).toBeLessThanOrEqual(3000)
  })

  it('um conteúdo alto vai inteiro para a tela em pé', () => {
    const conteudo = { x: 0, y: 0, width: 500, height: 2000 }
    const fim = caixa(conteudo, fitIntoUnion(conteudo, [HORIZONTAL, EM_PE])!)
    expect(fim.left).toBeGreaterThanOrEqual(1920)
    expect(fim.bottom).toBeLessThanOrEqual(1920)
  })

  it('sem tela ou sem conteúdo não há vista', () => {
    expect(fitIntoUnion({ x: 0, y: 0, width: 10, height: 10 }, [])).toBeNull()
    expect(fitIntoUnion({ x: 0, y: 0, width: 0, height: 0 }, [HORIZONTAL])).toBeNull()
  })
})

describe('janelas ligadas', () => {
  // innerWidth do jsdom = 1024: com janelas dessa largura o zoom da janela é 1.
  const LAYOUT = {
    available: true,
    windows: { principal: { x: 0, y: 40, width: 1024, height: 700 }, 's-screen-2': { x: 1024, y: 0, width: 1024, height: 740 } },
    monitors: [],
  }
  const janela = (layoutKey: string) => ({ layoutKey, container: () => document.createElement('div'), view: () => ({ x: 10, y: 20, zoom: 0.5 }), setView: vi.fn() })
  const ligar = () => {
    const principal = janela('principal')
    const tela = janela('s-screen-2')
    const sair = [registerContinuousWindow('principal', principal), registerContinuousWindow('screen:2', tela)]
    return { principal, tela, sair: () => sair.forEach((fim) => fim()) }
  }

  beforeEach(() => {
    instalarLocalStorageEmMemoria()
    setScreenLayout(LAYOUT)
  })

  it('a outra janela passa a olhar o pedaço ao lado, no mesmo zoom; desligado, nada muda', () => {
    const { principal, tela, sair } = ligar()
    syncContinuousFrom('principal')
    expect(tela.setView).not.toHaveBeenCalled()

    setContinuousEnabled(true)
    syncContinuousFrom('principal')
    expect(tela.setView).toHaveBeenCalledWith({ x: 10 - 1024, y: 20 + 40, zoom: 0.5 })
    expect(principal.setView).not.toHaveBeenCalled()

    // Janela minimizada some do layout e fica onde estava.
    setScreenLayout({ ...LAYOUT, windows: { 's-screen-2': LAYOUT.windows['s-screen-2'] } })
    syncContinuousFrom('screen:2')
    expect(principal.setView).toHaveBeenCalledWith({ x: 10 + 1024, y: 20 - 40, zoom: 0.5 })
    sair()
  })

  it('arrastando para o monitor de outra escala, o React Flow lê o ponto de onde o cursor está', () => {
    setContinuousEnabled(true)
    setScreenLayout({ available: true, windows: { principal: NOTEBOOK.bounds, 's-screen-2': VERTICAL.bounds }, monitors: [NOTEBOOK, VERTICAL] })
    const { sair } = ligar()
    // innerWidth 1024 numa janela de 1280 DIP: zoom da janela 1,25.
    const mover = (buttons: number) => {
      const evento = new MouseEvent('mousemove', { buttons, clientX: (1280 + 150 / 1.5) / 1.25, clientY: 0 })
      window.dispatchEvent(evento)
      return evento.clientX
    }
    expect(mover(1)).toBeCloseTo((1280 + 150) / 1.25)
    // Sem botão apertado não há arrasto: o evento passa como veio.
    expect(mover(0)).toBeCloseTo(1380 / 1.25, 0)
    sair()
    expect(mover(1)).toBeCloseTo(1380 / 1.25, 0)
  })

  it('"Enquadrar todos" só assume com o modo ligado e outra tela aberta', () => {
    setContinuousEnabled(true)
    expect(fitContinuous({ x: 0, y: 0, width: 100, height: 100 })).toBe(false)
    const { sair } = ligar()
    setScreenLayout({ ...LAYOUT, available: false })
    expect(fitContinuous({ x: 0, y: 0, width: 100, height: 100 })).toBe(false)
    sair()
  })
})
