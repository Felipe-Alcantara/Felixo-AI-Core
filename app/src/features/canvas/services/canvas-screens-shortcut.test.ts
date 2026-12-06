import { describe, expect, it } from 'vitest'
import { atalhoDeMoverParaTela } from './canvas-screens-shortcut'

const tecla = (parcial: Partial<Parameters<typeof atalhoDeMoverParaTela>[0]>) => ({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, code: 'KeyM', repeat: false, ...parcial })

describe('atalhoDeMoverParaTela', () => {
  it('aceita Ctrl+Alt+M e Cmd+Alt+M', () => {
    expect(atalhoDeMoverParaTela(tecla({ ctrlKey: true, altKey: true }))).toBe(true)
    expect(atalhoDeMoverParaTela(tecla({ metaKey: true, altKey: true }))).toBe(true)
  })
  it('recusa sem Alt, com Shift, repetido, outra tecla ou Ctrl+Cmd juntos', () => {
    expect(atalhoDeMoverParaTela(tecla({ ctrlKey: true }))).toBe(false)
    expect(atalhoDeMoverParaTela(tecla({ ctrlKey: true, altKey: true, shiftKey: true }))).toBe(false)
    expect(atalhoDeMoverParaTela(tecla({ ctrlKey: true, altKey: true, repeat: true }))).toBe(false)
    expect(atalhoDeMoverParaTela(tecla({ ctrlKey: true, altKey: true, code: 'KeyN' }))).toBe(false)
    expect(atalhoDeMoverParaTela(tecla({ ctrlKey: true, metaKey: true, altKey: true }))).toBe(false)
  })
})
