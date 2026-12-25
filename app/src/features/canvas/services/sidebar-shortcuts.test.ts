import { describe, expect, it } from 'vitest'
import { readSidebarShortcuts, shortcutConflicts, sidebarActionAllowedOn, sidebarActionFromEvent } from './sidebar-shortcuts'

const tecla = (key: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

describe('readSidebarShortcuts', () => {
  it('guarda só ação conhecida com atalho válido', () => {
    const raw = JSON.stringify({ 'fit-view': 'Mod+Shift+E', 'arrange-single': 'E', desconhecida: 'Mod+X', 'toggle-mode': 42 })
    expect(readSidebarShortcuts(raw)).toEqual({ 'fit-view': 'Mod+Shift+E' })
  })

  it('guarda o atalho de abrir o painel Prompts', () => {
    expect(readSidebarShortcuts(JSON.stringify({ 'open-prompts': 'Alt+Shift+P' }))).toEqual({ 'open-prompts': 'Alt+Shift+P' })
  })

  it('lixo vira vazio', () => {
    expect(readSidebarShortcuts('{quebrado')).toEqual({})
    expect(readSidebarShortcuts(null)).toEqual({})
  })
})

describe('sidebarActionFromEvent', () => {
  const shortcuts = { 'arrange-single': 'Alt+Shift+1', 'fit-view': 'Mod+Shift+E' }

  it('acha a ação pela combinação, com Mod = Ctrl fora do macOS', () => {
    expect(sidebarActionFromEvent(tecla('e', { ctrlKey: true, shiftKey: true }), shortcuts, 'win32')).toBe('fit-view')
    expect(sidebarActionFromEvent(tecla('e', { metaKey: true, shiftKey: true }), shortcuts, 'darwin')).toBe('fit-view')
  })

  it('no macOS, acha a ação de Option pela tecla física', () => {
    const evento = { ...tecla('¡', { altKey: true }), code: 'Digit1' }
    expect(sidebarActionFromEvent(evento, { 'fit-view': 'Alt+1' }, 'darwin')).toBe('fit-view')
    expect(sidebarActionFromEvent(evento, { 'fit-view': 'Alt+¡' }, 'darwin')).toBe('fit-view')
  })

  it('sem combinação definida, nada acontece', () => {
    expect(sidebarActionFromEvent(tecla('e', { ctrlKey: true }), shortcuts, 'win32')).toBeNull()
    expect(sidebarActionFromEvent(tecla('e'), shortcuts, 'win32')).toBeNull()
  })
})

describe('shortcutConflicts', () => {
  it('avisa quando o Windows pega a combinação antes', () => {
    const conflitos = shortcutConflicts('Alt+F4', 'win32', { action: 'fit-view', shortcuts: {} })
    expect(conflitos).toEqual([{ kind: 'sistema', message: 'No Windows, esta combinação fecha a janela.' }])
  })

  it('avisa do AltGr no Windows, mas não no Linux', () => {
    expect(shortcutConflicts('Mod+Alt+E', 'win32', { action: 'fit-view', shortcuts: {} })[0]?.message).toMatch(/AltGr/)
    expect(shortcutConflicts('Mod+Alt+E', 'linux', { action: 'fit-view', shortcuts: {} })).toEqual([])
  })

  it('avisa de atalho do app, inclusive os configuráveis', () => {
    expect(shortcutConflicts('Mod+K', 'win32', { action: 'fit-view', shortcuts: {} })[0]?.message).toMatch(/Busca/)
    expect(
      shortcutConflicts('Mod+Shift+M', 'linux', { action: 'fit-view', shortcuts: {}, extraApp: { 'Mod+Shift+M': 'Ditado por voz' } })[0]?.message,
    ).toMatch(/Ditado/)
  })

  it('avisa quando duas ações da seção usam a mesma combinação, sem acusar a própria', () => {
    const shortcuts = { 'fit-view': 'Mod+Shift+E', 'arrange-single': 'Mod+Shift+E' }
    expect(shortcutConflicts('Mod+Shift+E', 'linux', { action: 'fit-view', shortcuts })).toEqual([
      { kind: 'app', message: 'Já é o atalho de "Matriz única" nesta seção.' },
    ])
  })

  it('combinação livre não tem aviso', () => {
    expect(shortcutConflicts('Mod+Shift+E', 'win32', { action: 'fit-view', shortcuts: { 'fit-view': 'Mod+Shift+E' } })).toEqual([])
  })
})

describe('sidebarActionAllowedOn', () => {
  // Alvo de teste: responde `closest` para o seletor que o contém.
  const dentroDe = (marca: string) => ({ closest: (seletor: string) => (seletor.split(', ').includes(marca) ? {} : null) }) as unknown as EventTarget

  it('abrir Prompts vale dentro do terminal e fora dele; as ações do canvas, só fora', () => {
    expect(sidebarActionAllowedOn('open-prompts', dentroDe('.xterm'))).toBe(true)
    expect(sidebarActionAllowedOn('open-prompts', dentroDe('footer'))).toBe(true)
    expect(sidebarActionAllowedOn('fit-view', dentroDe('.xterm'))).toBe(false)
    expect(sidebarActionAllowedOn('fit-view', dentroDe('footer'))).toBe(true)
  })

  it('nada age em campo de texto nem enquanto se grava uma tecla', () => {
    expect(sidebarActionAllowedOn('open-prompts', dentroDe('textarea'))).toBe(false)
    expect(sidebarActionAllowedOn('open-prompts', dentroDe('[data-capturing-shortcut]'))).toBe(false)
  })
})
