import { describe, expect, it } from 'vitest'

import { describeGuestAddress, findWebpageGuest, registerWebpageGuest, renderAtFullScale } from './webpage-guest-registry'

describe('webpage-guest-registry', () => {
  it('liga o bloco ao guest e solta só o que o próprio registro pôs', () => {
    const first = { guestId: 1, getUrl: () => 'https://a.test/', profileName: 'Padrão' }
    const second = { guestId: 2, getUrl: () => 'https://b.test/', profileName: 'Trabalho' }
    const releaseFirst = registerWebpageGuest('w1', first)
    registerWebpageGuest('w1', second)
    releaseFirst()
    expect(findWebpageGuest('w1')).toBe(second)
    expect(findWebpageGuest('nao-existe')).toBeNull()
  })

  it('desfaz o zoom do canvas durante a captura e devolve o estilo depois', async () => {
    const afastado = { offsetWidth: 640, style: { transform: '', transformOrigin: '' }, getBoundingClientRect: () => ({ width: 160 }) }
    const restore = await renderAtFullScale(afastado as unknown as HTMLElement)
    expect(afastado.style.transform).toBe('scale(4)')
    restore()
    expect(afastado.style).toEqual({ transform: '', transformOrigin: '' })

    const aproximado = { offsetWidth: 640, style: { transform: '' }, getBoundingClientRect: () => ({ width: 960 }) }
    ;(await renderAtFullScale(aproximado as unknown as HTMLElement))()
    expect(aproximado.style.transform).toBe('')
  })

  it('mostra o endereço sem query nem hash', () => {
    expect(describeGuestAddress('https://example.com/a/b?token=abc#x')).toBe('https://example.com/a/b')
    expect(describeGuestAddress('')).toBe('Página em branco')
  })
})
