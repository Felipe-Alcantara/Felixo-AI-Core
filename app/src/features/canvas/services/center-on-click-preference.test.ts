import { afterEach, describe, expect, it } from 'vitest'
import { loadCenterOnClick, saveCenterOnClick } from './center-on-click-preference'

describe('preferência "Centralizar ao clicar"', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window
  })

  it('nasce desligada e guarda a escolha', () => {
    const valores = new Map<string, string>()
    ;(globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (chave: string) => valores.get(chave) ?? null,
        setItem: (chave: string, valor: string) => void valores.set(chave, valor),
      },
    }

    expect(loadCenterOnClick()).toBe(false)
    saveCenterOnClick(true)
    expect(loadCenterOnClick()).toBe(true)
    saveCenterOnClick(false)
    expect(loadCenterOnClick()).toBe(false)
  })

  it('sem armazenamento fica desligada e gravar não quebra', () => {
    expect(loadCenterOnClick()).toBe(false)
    expect(() => saveCenterOnClick(true)).not.toThrow()
  })
})
