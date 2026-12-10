// @vitest-environment jsdom
import { createRequire } from 'node:module'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeConfigOption } from '../../../shared/types/claude-terminal-defaults'
import { ClaudeConfigDefaultsSection } from './ClaudeConfigDefaultsSection'

const { describeOptions } = createRequire(import.meta.url)('../../../../../electron/services/claude-config-catalog.cjs') as {
  describeOptions: () => ClaudeConfigOption[]
}

beforeEach(() => {
  ;(window as unknown as { felixo: unknown }).felixo = {
    claudeTerminalDefaults: { get: vi.fn(async () => ({ ok: true, options: describeOptions(), global: {}, accounts: {} })), set: vi.fn() },
    cliAccounts: { list: vi.fn(async () => ({ ok: true, accounts: [] })) },
  }
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('ClaudeConfigDefaultsSection', () => {
  it('agrupa as opções em Aparência, Conversa, Notificações e IDE e chama o tema de "Tema do Claude"', async () => {
    render(<ClaudeConfigDefaultsSection />)

    expect(await screen.findByText('Tema do Claude')).toBeTruthy()
    const groups = Array.from(document.querySelectorAll('[data-claude-option-group]'))
    expect(groups.map((group) => group.getAttribute('data-claude-option-group'))).toEqual(['Aparência', 'Conversa', 'Notificações', 'IDE'])
    expect(within(groups[0] as HTMLElement).getByText('Tema do Claude')).toBeTruthy()
    expect(within(groups[3] as HTMLElement).getByText('Conectar ao IDE sozinho (terminal externo)')).toBeTruthy()
    expect(screen.queryByText('Tema')).toBeNull()
  })

  it('não mostra mais a lista "Só leitura" nem as opções que o app não consegue aplicar', async () => {
    render(<ClaudeConfigDefaultsSection />)
    await screen.findByText('Tema do Claude')

    expect(screen.queryByText('Só leitura')).toBeNull()
    expect(screen.queryByText('Explicar pedidos de permissão')).toBeNull()
    expect(screen.queryByText('Copiar ao selecionar')).toBeNull()
    // Modo fast e Remote Control continuam no padrão global: sair dele apagaria a escolha de quem já os ligou.
    expect(screen.getByText('Remote Control em todas as sessões')).toBeTruthy()
    expect(screen.getByText('Modo fast (só no Opus)')).toBeTruthy()
  })

  it('a busca filtra por rótulo ou grupo, sem acento, e diz quando nada casa', async () => {
    render(<ClaudeConfigDefaultsSection />)
    await screen.findByText('Tema do Claude')
    const search = screen.getByRole('searchbox', { name: 'Buscar opção do Claude' })

    fireEvent.change(search, { target: { value: 'notificacoes' } })
    expect(Array.from(document.querySelectorAll('[data-claude-option-group]')).map((group) => group.getAttribute('data-claude-option-group'))).toEqual([
      'Notificações',
    ])
    expect(screen.queryByText('Tema do Claude')).toBeNull()

    fireEvent.change(search, { target: { value: 'EDITOR' } })
    expect(screen.queryByText('Modo do editor')).toBeTruthy()

    fireEvent.change(search, { target: { value: 'zzzxyz' } })
    expect(screen.getByRole('status').textContent).toContain('Nenhuma opção encontrada')
    expect(document.querySelectorAll('[data-claude-option-group]')).toHaveLength(0)
  })
})
