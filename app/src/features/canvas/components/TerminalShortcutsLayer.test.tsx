// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { useTerminalShortcuts } from '../hooks/useTerminalShortcuts'
import { CANVAS_SHORTCUTS, DEFAULT_AGENT_SHORTCUTS } from '../services/canvas-shortcuts'
import { SIDEBAR_SHORTCUTS_KEY, shortcutConflicts } from '../services/sidebar-shortcuts'
import { TerminalShortcutsLayer } from './TerminalShortcutsLayer'
import { ShortcutsEditor } from './tools/ShortcutsEditor'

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

  it('trocar as teclas de agente nas Configurações vale na hora, e a folha mostra as novas', () => {
    const openTerminal = vi.fn()
    function Canvas() {
      const atalhos = useTerminalShortcuts({ terminalIds: ['a', 'b'], notifications: [], openTerminal, enabled: true })
      return (
        <>
          <ShortcutsEditor />
          <TerminalShortcutsLayer terminalIds={['a', 'b']} numbersVisible={atalhos.numbersVisible} message={null} sheetOpen={atalhos.sheetOpen} onCloseSheet={atalhos.closeSheet} dictationShortcut="Mod+Shift+M" />
        </>
      )
    }
    render(<Canvas />)
    const capturar = () => screen.getByRole('button', { name: 'Atalho de Abrir o agente #N' })
    const teclar = (alvo: Element | Window, code: string, extra: object) => fireEvent.keyDown(alvo, { code, key: code.slice(-1), ...extra })

    // Gravando, a tecla que já vale vai para o campo em vez de abrir o agente.
    fireEvent.click(capturar())
    teclar(capturar(), 'Digit2', { altKey: true })
    expect(openTerminal).not.toHaveBeenCalled()

    fireEvent.click(capturar())
    teclar(capturar(), 'KeyJ', { altKey: true })
    expect(screen.getByRole('alert').textContent).toMatch(/número de 1 a 9/)
    teclar(capturar(), 'Digit5', { altKey: true, ctrlKey: true })
    expect(capturar().textContent).toBe('Ctrl+Alt+1…9')

    teclar(window, 'Digit2', { altKey: true })
    expect(openTerminal).not.toHaveBeenCalled()
    teclar(window, 'Digit2', { altKey: true, ctrlKey: true })
    expect(openTerminal).toHaveBeenCalledWith('b')

    fireEvent.keyDown(window, { key: '?' })
    expect(teclasDe('Abrir o agente #N (o número aparece no cartão e no dock)')).toBe('Ctrl+Alt+1…9')
  })

  it('o conflito usa as teclas de agente em uso, e "Restaurar padrão" volta à de fábrica', () => {
    window.localStorage.setItem('felixo:agent-shortcuts', JSON.stringify({ jump: 'Mod+Shift+1' }))
    window.localStorage.setItem(SIDEBAR_SHORTCUTS_KEY, JSON.stringify({ 'fit-view': 'Mod+Shift+7' }))
    render(<ShortcutsEditor />)
    expect(screen.getByText(/Já é o atalho de "Abrir o agente #N"/)).toBeTruthy()
    expect(screen.getByText(/Já é o atalho de "Enquadrar"/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar o padrão de Abrir o agente #N' }))
    expect(screen.queryByText(/Já é o atalho de/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Atalho de Abrir o agente #N' }).textContent).toBe('Alt+1…9')
    // Trocada a tecla, a de fábrica fica livre: não pode continuar avisando.
    cleanup()
    window.localStorage.setItem('felixo:agent-shortcuts', JSON.stringify({ 'next-pending': 'Alt+J' }))
    window.localStorage.setItem(SIDEBAR_SHORTCUTS_KEY, JSON.stringify({ 'fit-view': 'Alt+N' }))
    render(<ShortcutsEditor />)
    expect(screen.queryByText(/Já é o atalho de/)).toBeNull()
  })

  it('a checagem de conflito lê a mesma lista', () => {
    // Os trocáveis entram no aviso pelo editor, com a tecla em uso (teste acima).
    for (const entry of CANVAS_SHORTCUTS.filter((item) => !(item.id in DEFAULT_AGENT_SHORTCUTS))) {
      for (const combo of (entry.combos ?? entry.keys.split(' / ')).filter((keys) => /^(Mod|Alt)\+/.test(keys))) {
        expect(shortcutConflicts(combo, 'linux', { action: 'fit-view', shortcuts: {} }).map((conflict) => conflict.kind)).toContain('app')
      }
    }
    expect(shortcutConflicts('Mod+0', 'linux', { action: 'fit-view', shortcuts: {} })[0]?.message).toMatch(/Zoom da interface/)
  })
})
