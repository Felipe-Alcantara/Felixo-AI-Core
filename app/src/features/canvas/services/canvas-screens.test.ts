import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAIN_VIEW_ID,
  describeDisplay,
  nextScreenNumber,
  nextWindowWithView,
  planScreenTargets,
  positionsCenteredOn,
  readScreenDisplayId,
  readScreenView,
  rememberedScreenFor,
  requestPlacement,
  takePlacement,
  registerViewCenter,
  saveScreenDisplay,
  saveScreenView,
  screenNumberOf,
  screenSurfaceId,
  viewCenter,
  viewCenterOf,
  windowsWithView,
  type ScreenDisplay,
} from './canvas-screens'

// O par da task: vertical à esquerda (100%) e horizontal à direita (150%).
const VERTICAL: ScreenDisplay = { id: 11, label: 'DELL P2419H', bounds: { x: 0, y: 0, width: 1080, height: 1920 }, workArea: { x: 0, y: 0, width: 1080, height: 1880 }, scaleFactor: 1, rotation: 90, internal: false, primary: false, orientation: 'vertical' }
const HORIZONTAL: ScreenDisplay = { id: 22, label: 'LG 27', bounds: { x: 1080, y: 0, width: 1920, height: 1080 }, workArea: { x: 1080, y: 0, width: 1920, height: 1040 }, scaleFactor: 1.5, rotation: 0, internal: false, primary: true, orientation: 'horizontal' }

// Armazenamento em memória: o do Node 25 + jsdom não tem `clear`.
beforeEach(() => {
  const valores = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (chave: string) => valores.get(chave) ?? null,
    setItem: (chave: string, valor: string) => void valores.set(chave, valor),
  })
})

describe('describeDisplay', () => {
  it('mostra nome, tamanho, orientação e escala', () => {
    expect(describeDisplay(HORIZONTAL, 2)).toBe('Monitor 2 · LG 27 · 1920×1080 horizontal · 150%')
    expect(describeDisplay(VERTICAL, 1)).toBe('Monitor 1 · DELL P2419H · 1080×1920 vertical · 100%')
  })
  it('usa um nome genérico quando o sistema não informa o rótulo', () => {
    expect(describeDisplay({ ...VERTICAL, label: '', orientation: 'quadrado' }, 3)).toBe('Monitor 3 · Monitor · 1080×1920 · 100%')
    expect(describeDisplay({ ...VERTICAL, label: ' ', internal: true }, 1)).toContain('Tela do notebook')
  })
})

describe('planScreenTargets', () => {
  it('põe o monitor da principal primeiro e marca onde já há uma tela aberta', () => {
    const alvos = planScreenTargets([VERTICAL, HORIZONTAL], 22, [{ number: 2, displayId: 11 }])
    expect(alvos.map((alvo) => [alvo.display.id, alvo.main, alvo.openScreen])).toEqual([
      [22, true, null],
      [11, false, 2],
    ])
    expect(alvos[0].label).toMatch(/^Monitor 1 · LG 27/)
  })
  it('com um monitor só, ele é o único destino; sem lista, nenhum', () => {
    expect(planScreenTargets([HORIZONTAL], 22, [])).toHaveLength(1)
    expect(planScreenTargets([], null, [])).toEqual([])
  })
  it('monitor desconectado: a tela que apontava para ele não aparece como aberta em nenhum', () => {
    const alvos = planScreenTargets([HORIZONTAL], 22, [{ number: 2, displayId: 11 }])
    expect(alvos.every((alvo) => alvo.openScreen === null)).toBe(true)
  })
})

describe('numeração das telas', () => {
  it('a principal é a 1; a próxima livre começa na 2 e reaproveita buraco', () => {
    expect(nextScreenNumber([])).toBe(2)
    expect(nextScreenNumber([2, 4])).toBe(3)
    expect(nextScreenNumber([2, 3, 4, 5, 6])).toBeNull()
  })
  it('ida e volta entre número e id da superfície', () => {
    expect(screenNumberOf(screenSurfaceId(3))).toBe(3)
    expect(screenNumberOf('screen:1')).toBeNull()
    expect(screenNumberOf('screen:abc')).toBeNull()
    expect(screenNumberOf('tool:search')).toBeNull()
  })
})

describe('vista lembrada de cada tela', () => {
  it('grava e lê x, y e zoom, e o monitor, separados por tela', () => {
    saveScreenView(2, { x: -120, y: 40, zoom: 0.75 })
    saveScreenDisplay(2, 11)
    saveScreenView(3, { x: 0, y: 0, zoom: 1 })
    expect(readScreenView(2)).toEqual({ x: -120, y: 40, zoom: 0.75 })
    expect(readScreenDisplayId(2)).toBe(11)
    expect(readScreenView(3)).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(readScreenView(4)).toBeUndefined()
    expect(readScreenDisplayId(4)).toBeNull()
  })
  it('recusa vista inválida e ignora armazenamento corrompido', () => {
    saveScreenView(2, { x: 1, y: 2, zoom: 0 })
    saveScreenView(2, { x: Number.NaN, y: 2, zoom: 1 })
    expect(readScreenView(2)).toBeUndefined()
    localStorage.setItem('felixo.canvas.telas', '{nao é json')
    expect(readScreenView(2)).toBeUndefined()
    localStorage.setItem('felixo.canvas.telas', '[1,2]')
    expect(readScreenView(2)).toBeUndefined()
  })
})

describe('monitor que volta', () => {
  it('reabre a tela que já era daquele monitor, sem pegar uma em uso', () => {
    saveScreenDisplay(3, 11)
    saveScreenDisplay(2, 11)
    expect(rememberedScreenFor(11, [])).toBe(2)
    expect(rememberedScreenFor(11, [2])).toBe(3)
    expect(rememberedScreenFor(11, [2, 3])).toBeNull()
    expect(rememberedScreenFor(22, [])).toBeNull()
  })
  it('o pedido de posição vale uma vez só', () => {
    requestPlacement(2, 11)
    expect(takePlacement(2)).toBe(11)
    expect(takePlacement(2)).toBeNull()
  })
})

describe('janelas com vista', () => {
  it('lista a principal e as telas em ordem numérica e dá a volta', () => {
    const soltar = [
      registerViewCenter('screen:3', () => ({ x: 3, y: 3 })),
      registerViewCenter(MAIN_VIEW_ID, () => ({ x: 0, y: 0 })),
      registerViewCenter('screen:2', () => ({ x: 2, y: 2 })),
    ]
    expect(windowsWithView()).toEqual([MAIN_VIEW_ID, 'screen:2', 'screen:3'])
    expect(nextWindowWithView(MAIN_VIEW_ID)).toBe('screen:2')
    expect(nextWindowWithView('screen:3')).toBe(MAIN_VIEW_ID)
    expect(viewCenter('screen:2')).toEqual({ x: 2, y: 2 })
    soltar.forEach((fn) => fn())
    expect(windowsWithView()).toEqual([])
    expect(viewCenter('screen:2')).toBeNull()
  })
  it('com uma janela só não há para onde mover', () => {
    const soltar = registerViewCenter(MAIN_VIEW_ID, () => null)
    expect(nextWindowWithView(MAIN_VIEW_ID)).toBeNull()
    soltar()
  })
  it('o cancelamento de um registro velho não derruba o novo', () => {
    const velho = registerViewCenter('screen:2', () => ({ x: 1, y: 1 }))
    registerViewCenter('screen:2', () => ({ x: 9, y: 9 }))
    velho()
    expect(viewCenter('screen:2')).toEqual({ x: 9, y: 9 })
  })
  it('viewCenterOf converte a janela para o ponto do canvas, com zoom', () => {
    expect(viewCenterOf({ x: 0, y: 0, zoom: 1 }, { width: 1000, height: 600 })).toEqual({ x: 500, y: 300 })
    expect(viewCenterOf({ x: -500, y: -100, zoom: 0.5 }, { width: 1000, height: 600 })).toEqual({ x: 2000, y: 800 })
  })
})

describe('positionsCenteredOn', () => {
  const nos = [
    { id: 'a', position: { x: 0, y: 0 }, measured: { width: 200, height: 100 } },
    { id: 'b', position: { x: 300, y: 0 }, width: 100, height: 100 },
    { id: 'filho', position: { x: 10, y: 10 }, parentId: 'g' },
  ]
  it('centra um bloco só no ponto', () => {
    expect(positionsCenteredOn(nos, new Set(['a']), { x: 1000, y: 500 }).get('a')).toEqual({ x: 900, y: 450 })
  })
  it('mantém o arranjo do conjunto e centra o retângulo que o envolve', () => {
    const posicoes = positionsCenteredOn(nos, new Set(['a', 'b']), { x: 1000, y: 500 })
    // caixa 0..400 × 0..100: centro (200, 50) → deslocamento (800, 450)
    expect(posicoes.get('a')).toEqual({ x: 800, y: 450 })
    expect(posicoes.get('b')).toEqual({ x: 1100, y: 450 })
  })
  it('filho de grupo não anda sozinho e seleção vazia não move nada', () => {
    expect(positionsCenteredOn(nos, new Set(['filho']), { x: 0, y: 0 }).size).toBe(0)
    expect(positionsCenteredOn(nos, new Set(), { x: 0, y: 0 }).size).toBe(0)
  })
})
