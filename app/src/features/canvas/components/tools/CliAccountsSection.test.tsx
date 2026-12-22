// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CliAccountsSection } from './CliAccountsSection'

const atualizarCadeia = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../services/account-chain-client', () => ({ getSharedAccountChainStore: () => ({ refresh: atualizarCadeia }) }))

const conta = <T extends { id: string; providerId: string; label: string }>(extra: T & { secretConfigured?: boolean }) => ({ createdAt: '2026-12-10T00:00:00.000Z', ...extra })

function stubBridge() {
  let accounts = [
    conta({ id: 'a', providerId: 'codex', label: 'pessoal' }),
    conta({ id: 'b', providerId: 'openia', label: 'chave', secretConfigured: true }),
    conta({ id: 'g', providerId: 'github', label: 'octocat' }),
  ]
  const cliAccounts = {
    list: vi.fn(async () => ({ ok: true, accounts })),
    rename: vi.fn(async ({ accountId, label }: { accountId: string; label: string }) => {
      accounts = accounts.map((item) => (item.id === accountId ? { ...item, label } : item))
      return { ok: true }
    }),
    setSecret: vi.fn(async () => ({ ok: true })),
    remove: vi.fn(async (accountId: string, options?: { confirmed?: boolean }) => {
      if (!options?.confirmed) return { ok: true, requiresConfirmation: true, sessions: [] }
      accounts = accounts.filter((item) => item.id !== accountId)
      return { ok: true, removed: true }
    }),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { cliAccounts }
  return cliAccounts
}

const linha = async (nome: string) => (await screen.findByText(nome)).closest('li') as HTMLElement

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('Contas das CLIs', () => {
  it('lista as contas das CLIs; as do GitHub têm o tópico delas', async () => {
    stubBridge()
    render(<CliAccountsSection />)
    expect(await screen.findByText('pessoal')).toBeTruthy()
    expect(screen.getByText('chave')).toBeTruthy()
    expect(screen.queryByText('octocat')).toBeNull()
  })

  it('renomear envia o nome novo e mostra a lista atualizada', async () => {
    const bridge = stubBridge()
    render(<CliAccountsSection />)
    fireEvent.click(within(await linha('pessoal')).getByRole('button', { name: 'Renomear' }))
    fireEvent.change(screen.getByLabelText('Novo nome da conta pessoal'), { target: { value: 'casa' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('casa')).toBeTruthy()
    expect(bridge.rename).toHaveBeenCalledWith({ accountId: 'a', label: 'casa' })
  })

  it('abrir a lista e mudar uma conta relê a cadeia de contas, que fica logo abaixo', async () => {
    stubBridge()
    atualizarCadeia.mockClear()
    render(<CliAccountsSection />)
    fireEvent.click(within(await linha('pessoal')).getByRole('button', { name: 'Renomear' }))
    expect(atualizarCadeia).toHaveBeenCalledTimes(1)
    fireEvent.change(screen.getByLabelText('Novo nome da conta pessoal'), { target: { value: 'casa' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await screen.findByText('casa')
    expect(atualizarCadeia).toHaveBeenCalledTimes(2)
  })

  it('nome recusado mostra o motivo e mantém o que a pessoa digitou', async () => {
    const bridge = stubBridge()
    bridge.rename.mockResolvedValueOnce({ ok: false, message: 'Já existe uma conta com esse nome.' } as never)
    render(<CliAccountsSection />)
    fireEvent.click(within(await linha('pessoal')).getByRole('button', { name: 'Renomear' }))
    fireEvent.change(screen.getByLabelText('Novo nome da conta pessoal'), { target: { value: 'chave' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Já existe uma conta com esse nome.')
    expect((screen.getByLabelText('Novo nome da conta pessoal') as HTMLInputElement).value).toBe('chave')
  })

  it('trocar chave só existe na conta que guarda chave, e o campo é de senha', async () => {
    const bridge = stubBridge()
    render(<CliAccountsSection />)
    expect(within(await linha('pessoal')).queryByRole('button', { name: 'Trocar chave' })).toBeNull()
    fireEvent.click(within(await linha('chave')).getByRole('button', { name: 'Trocar chave' }))
    const campo = screen.getByLabelText('Nova chave da conta chave') as HTMLInputElement
    expect(campo.type).toBe('password')
    fireEvent.change(campo, { target: { value: 'sk-nova' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(bridge.setSecret).toHaveBeenCalledWith({ accountId: 'b', secret: 'sk-nova' }))
    await waitFor(() => expect(screen.queryByLabelText('Nova chave da conta chave')).toBeNull())
  })

  it('remover pergunta antes; recusar não apaga nada', async () => {
    const bridge = stubBridge()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<CliAccountsSection />)
    fireEvent.click(within(await linha('pessoal')).getByRole('button', { name: 'Remover' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(bridge.remove).toHaveBeenCalledTimes(1)
    expect(screen.getByText('pessoal')).toBeTruthy()

    await waitFor(() => expect((within(screen.getByText('pessoal').closest('li') as HTMLElement).getByRole('button', { name: 'Remover' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(within(await linha('pessoal')).getByRole('button', { name: 'Remover' }))
    await waitFor(() => expect(screen.queryByText('pessoal')).toBeNull())
  })
})
