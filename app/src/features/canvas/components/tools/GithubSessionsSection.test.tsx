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

  it.each([
    ['com a conta padrão conectada', [FELIPE, TRABALHO], 'Conectado como felipe-a'],
    ['com contas, mas nenhuma padrão', [TRABALHO], 'Conectado, sem conta padrão'],
    ['com a conta padrão fora do login', [{ ...FELIPE, loggedIn: false }, TRABALHO], 'A conta padrão saiu do login'],
    ['sem conta', [], 'Nenhuma conta conectada'],
  ])('diz de relance o estado: %s', async (_nome, contas, titulo) => {
    montar(contas)
    expect(await screen.findByText(titulo)).toBeTruthy()
  })

  it('falha ao listar não vira "nenhuma conta": mostra o erro, e tentar de novo o tira da tela', async () => {
    const { api } = montar([])
    cleanup()
    api.list.mockResolvedValueOnce({ ok: false, message: 'Sem acesso à lista.' } as never)
    render(<GithubSessionsSection />)
    expect((await screen.findByRole('alert')).textContent).toBe('Sem acesso à lista.')
    expect(screen.queryByText('Nenhuma conta conectada')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Nenhuma conta conectada')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    ['ausente', { conectado: false, escrita: false }, 'Não instalado'],
    ['só leitura', { conectado: true, escrita: false }, 'Só leitura'],
    ['com escrita', { conectado: true, escrita: true }, 'Lê e escreve'],
  ])('mostra o que o GitHub MCP deixa fazer: %s', async (_nome, estado, selo) => {
    montar([FELIPE])
    cleanup()
    window.felixo!.githubMcp = { status: vi.fn(async () => ({ ok: true, ...estado })), setWrite: vi.fn() } as never
    render(<GithubSessionsSection />)
    expect(await screen.findByText(selo)).toBeTruthy()
    expect(screen.getAllByText('Liberado')).toHaveLength(2)
  })

  it('relê o GitHub MCP quando ele muda no catálogo, com o tópico ainda montado', async () => {
    montar([FELIPE])
    cleanup()
    const status = vi.fn(async () => ({ ok: true, conectado: true, escrita: false }))
    window.felixo!.githubMcp = { status, setWrite: vi.fn() } as never
    render(<GithubSessionsSection />)
    expect(await screen.findByText('Só leitura')).toBeTruthy()
    status.mockResolvedValue({ ok: true, conectado: true, escrita: true })
    act(() => void window.dispatchEvent(new Event('felixo:mcp-servers-changed')))
    expect(await screen.findByText('Lê e escreve')).toBeTruthy()
  })

  it('o erro de uma ação continua na tela depois de a lista ser relida, sem virar falha da lista', async () => {
    const { api } = montar([])
    api.login.mockResolvedValueOnce({ ok: false, message: 'O código expirou.' } as never)
    fireEvent.click(await screen.findByRole('button', { name: 'Entrar no GitHub.com' }))
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
    expect((await screen.findByRole('alert')).textContent).toBe('O código expirou.')
    expect(screen.getByText('Nenhuma conta conectada')).toBeTruthy()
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
