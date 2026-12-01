// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GithubSessionsSection } from './GithubSessionsSection'
import type { GithubSession } from '../../../shared/types/github-sessions'

const FELIPE: GithubSession = {
  id: 's1', login: 'felipe-a', name: 'Felipe Martins', avatarUrl: null,
  commitName: 'Felipe Martins', commitEmail: '1+felipe-a@users.noreply.github.com', loggedIn: true, isGlobal: true,
}
const TRABALHO: GithubSession = { ...FELIPE, id: 's2', login: 'felipe-trabalho', name: 'Felipe (Empresa)', isGlobal: false }

function montar(sessions: GithubSession[], installed = true) {
  let avisarCodigo: (p: { code: string; url: string }) => void = () => {}
  const api = {
    list: vi.fn(async () => ({
      ok: true,
      sessions,
      globalSessionId: sessions.find((s) => s.isGlobal)?.id ?? null,
      gh: { installed },
    })),
    login: vi.fn(() => new Promise<{ ok: boolean }>(() => {})),
    onLoginCode: vi.fn((cb: typeof avisarCodigo) => {
      avisarCodigo = cb
      return () => {}
    }),
    cancelLogin: vi.fn(async () => ({ ok: true })),
    setGlobal: vi.fn(async () => ({ ok: true })),
    updateCommitIdentity: vi.fn(async () => ({ ok: true })),
    logout: vi.fn(async () => ({ ok: true })),
    installGh: vi.fn(async () => ({ ok: true, message: 'ok' })),
  }
  window.felixo = { githubSessions: api } as unknown as typeof window.felixo
  render(<GithubSessionsSection />)
  return { api, avisarCodigo: (p: { code: string; url: string }) => avisarCodigo(p) }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('GithubSessionsSection', () => {
  it('lista as contas com a global marcada', async () => {
    montar([FELIPE, TRABALHO])
    expect(await screen.findByText('felipe-a')).toBeTruthy()
    expect(screen.getByText('felipe-trabalho')).toBeTruthy()
    expect(screen.getByText('Conta padrão')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Usar felipe-trabalho como padrão' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Adicionar outra conta' })).toBeTruthy()
  })

  it('usar como global chama setGlobal com o id', async () => {
    const { api } = montar([FELIPE, TRABALHO])
    fireEvent.click(await screen.findByRole('button', { name: 'Usar felipe-trabalho como padrão' }))
    await waitFor(() => expect(api.setGlobal).toHaveBeenCalledWith('s2'))
  })

  it('clicar em Entrar chama login e o evento de código mostra o código', async () => {
    const { api, avisarCodigo } = montar([])
    fireEvent.click(await screen.findByRole('button', { name: 'Entrar no GitHub.com' }))
    expect(api.login).toHaveBeenCalledTimes(1)
    act(() => avisarCodigo({ code: 'ABCD-1234', url: 'https://github.com/login/device' }))
    expect(await screen.findByText('ABCD-1234')).toBeTruthy()
    expect(screen.getByText('Aguardando autorização no navegador…')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(api.cancelLogin).toHaveBeenCalled()
  })

  it('sem gh mostra Instalar GitHub CLI no lugar de Entrar', async () => {
    const { api } = montar([], false)
    const botao = await screen.findByRole('button', { name: 'Instalar GitHub CLI' })
    expect(screen.queryByRole('button', { name: 'Entrar no GitHub.com' })).toBeNull()
    fireEvent.click(botao)
    await waitFor(() => expect(api.installGh).toHaveBeenCalled())
  })

  it('sair com terminais vivos pede confirmação nomeando as pastas', async () => {
    const { api } = montar([FELIPE])
    api.logout
      .mockResolvedValueOnce({ ok: false, requiresConfirmation: true, sessions: [{ sessionId: 't1', cwd: 'C:/proj' }] } as never)
      .mockResolvedValueOnce({ ok: true } as never)
    fireEvent.click(await screen.findByRole('button', { name: 'Mais ações de felipe-a' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sair desta conta' }))
    expect(await screen.findByText(/C:\/proj/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Sair da conta' }))
    await waitFor(() => expect(api.logout).toHaveBeenCalledTimes(2))
    expect(api.logout).toHaveBeenLastCalledWith('s1', { confirmed: true, acknowledgedSessionIds: ['t1'] })
  })
})
