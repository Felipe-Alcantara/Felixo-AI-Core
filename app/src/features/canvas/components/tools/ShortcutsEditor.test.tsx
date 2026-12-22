// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../../shared/test-support/jsdom-storage'
import { FixedShortcutsList, ShortcutsEditor } from './ShortcutsEditor'

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  ;(window as unknown as { felixo: unknown }).felixo = { platform: 'linux' }
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

const botao = (acao: string) => screen.getByRole('button', { name: `Atalho de ${acao}` })
const gravar = (acao: string, tecla: string) => {
  fireEvent.click(botao(acao))
  fireEvent.keyDown(window, { key: tecla, code: `Key${tecla.toUpperCase()}`, ctrlKey: true, shiftKey: true })
}

describe('editor único de atalhos', () => {
  it('reúne as ações do canvas, o ditado e a pergunta rápida', () => {
    render(<ShortcutsEditor />)
    expect(botao('Ditado por voz')).toBeTruthy()
    expect(botao('Perguntar (pergunta rápida)')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^Atalho de / }).length).toBeGreaterThan(2)
  })

  it('avisa o conflito entre o ditado e a pergunta rápida, nas duas linhas', () => {
    render(<ShortcutsEditor />)
    gravar('Ditado por voz', 'y')
    gravar('Perguntar (pergunta rápida)', 'y')
    expect(screen.getByText(/Já é o atalho de "Perguntar \(pergunta rápida\)"/)).toBeTruthy()
    expect(screen.getByText(/Já é o atalho de "Ditado por voz"/)).toBeTruthy()
  })

  it('"Restaurar padrão" só aparece no que foi mudado', () => {
    render(<ShortcutsEditor />)
    expect(screen.queryByRole('button', { name: /Restaurar o padrão de/ })).toBeNull()
    gravar('Ditado por voz', 'y')
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar o padrão de Ditado por voz' }))
    expect(screen.queryByRole('button', { name: /Restaurar o padrão de/ })).toBeNull()
  })

  it('troca o foco e o zoom dos painéis; o foco pede uma seta e vale para as quatro', () => {
    render(<ShortcutsEditor />)
    expect(botao('Foco entre painéis da gaveta').textContent).toBe('Alt+Shift+setas')
    expect(screen.queryByText(/Conflito/)).toBeNull()

    gravar('Foco entre painéis da gaveta', 'y')
    expect(screen.getByRole('alert').textContent).toContain('Use uma seta')
    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp', altKey: true, ctrlKey: true })
    expect(botao('Foco entre painéis da gaveta').textContent).toBe('Ctrl+Alt+setas')
    gravar('Ampliar o painel da gaveta', 'y')
    expect(JSON.parse(localStorage.getItem('felixo:agent-shortcuts')!)).toMatchObject({
      'drawer-focus': 'Mod+Alt+ArrowLeft',
      'drawer-zoom': 'Mod+Shift+Y',
    })
  })

  it('a lista dos atalhos fixos é só leitura', () => {
    render(<FixedShortcutsList />)
    expect(screen.getByText('Busca no canvas')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
