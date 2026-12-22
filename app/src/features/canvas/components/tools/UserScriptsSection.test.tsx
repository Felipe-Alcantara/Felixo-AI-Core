// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UserScript } from '../../types'
import { UserScriptsSection } from './UserScriptsSection'

const script: UserScript = {
  id: 'us-a',
  nome: 'Sem banner',
  match: ['*://*/*'],
  alcance: 'TODAS as páginas web',
  mundo: 'isolado',
  codigo: "GM_addStyle('.x{display:none}')",
  noInicio: false,
  ativo: true,
  instaladoEm: '2026-12-22T12:00:00.000Z',
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('UserScriptsSection', () => {
  it('lista, mostra o código, desliga e só remove depois de confirmar', async () => {
    const api = {
      list: vi.fn(async () => ({ ok: true, scripts: [script] })),
      setActive: vi.fn(async () => ({ ok: true, scripts: [{ ...script, ativo: false }] })),
      remove: vi.fn(async () => ({ ok: true, scripts: [] })),
    }
    Object.assign(window, { felixo: { userscripts: api } })
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<UserScriptsSection />)

    expect(await screen.findByText('TODAS as páginas web')).toBeTruthy()
    expect(screen.getByText('Isolado da página')).toBeTruthy()
    expect(screen.queryByText(script.codigo)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ver o código de Sem banner' }))
    expect(screen.getByText(script.codigo)).toBeTruthy()

    const chave = screen.getByRole('switch', { name: 'Ligar o script Sem banner' })
    expect(chave.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(chave)
    await waitFor(() => expect(chave.getAttribute('aria-checked')).toBe('false'))
    expect(api.setActive).toHaveBeenCalledWith({ id: 'us-a', ativo: false })

    fireEvent.click(screen.getByRole('button', { name: 'Remover o script Sem banner' }))
    expect(api.remove).not.toHaveBeenCalled()
    confirmar.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Remover o script Sem banner' }))
    expect(await screen.findByText('Nenhum script instalado.')).toBeTruthy()
  })

  it('mostra o motivo quando o app recusa', async () => {
    Object.assign(window, { felixo: { userscripts: { list: async () => ({ ok: false, message: 'Falha ao tratar o script.' }) } } })
    render(<UserScriptsSection />)
    expect((await screen.findByRole('alert')).textContent).toBe('Falha ao tratar o script.')
  })
})
