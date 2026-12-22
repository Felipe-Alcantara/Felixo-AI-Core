// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { CANVAS_SHORTCUTS } from '../services/canvas-shortcuts'
import { SIDEBAR_SHORTCUTS_KEY, shortcutConflicts } from '../services/sidebar-shortcuts'
import { TerminalShortcutsLayer } from './TerminalShortcutsLayer'

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  ;(window as unknown as { felixo: unknown }).felixo = { platform: 'linux' }
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

const folha = () =>
  render(
    <TerminalShortcutsLayer terminalIds={[]} numbersVisible={false} message={null} sheetOpen onCloseSheet={() => {}} dictationShortcut="Mod+Shift+M" />,
  )
const teclasDe = (descricao: string) => screen.getByText(descricao).closest('li')?.querySelector('kbd')?.textContent

describe('folha do ?', () => {
  it('mostra todo atalho da lista do app, inclusive os de janela e de zoom', () => {
    folha()
    for (const entry of CANVAS_SHORTCUTS) expect(screen.getByText(entry.description)).toBeTruthy()
    const teclas = screen.getAllByRole('listitem').map((item) => item.querySelector('kbd')?.textContent)
    for (const esperada of ['Ctrl+Shift+O', 'Ctrl+W', 'Ctrl+Alt+M', 'Ctrl+= / Ctrl+- / Ctrl+0']) expect(teclas).toContain(esperada)
  })

  it('mostra o que a pessoa definiu, e só o que ela definiu', () => {
    window.localStorage.setItem(SIDEBAR_SHORTCUTS_KEY, JSON.stringify({ 'fit-view': 'Mod+Shift+E' }))
    folha()
    expect(teclasDe('Enquadrar')).toBe('Ctrl+Shift+E')
    expect(teclasDe('Ditar por voz')).toBe('Ctrl+Shift+M')
    expect(teclasDe('Perguntar (pergunta rápida)')).toBe('Ctrl+Shift+Space')
    expect(screen.queryByText('Matriz única')).toBeNull()
  })

  it('a checagem de conflito lê a mesma lista', () => {
    for (const entry of CANVAS_SHORTCUTS) {
      for (const combo of (entry.combos ?? entry.keys.split(' / ')).filter((keys) => /^(Mod|Alt)\+/.test(keys))) {
        expect(shortcutConflicts(combo, 'linux', { action: 'fit-view', shortcuts: {} }).map((conflict) => conflict.kind)).toContain('app')
      }
    }
    expect(shortcutConflicts('Mod+0', 'linux', { action: 'fit-view', shortcuts: {} })[0]?.message).toMatch(/Zoom da interface/)
  })
})
