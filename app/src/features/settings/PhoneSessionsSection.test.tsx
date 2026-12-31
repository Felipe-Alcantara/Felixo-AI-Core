// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveAgentsFullAccess } from '../canvas/services/agents-full-access-preference'
import { takePendingTerminal } from '../canvas/services/pending-terminal'
import { setLocale } from '../i18n/i18n-store'
import { instalarLocalStorageEmMemoria } from '../shared/test-support/jsdom-storage'
import type { PhoneFolder, PhoneSessionsStatus } from '../shared/types/phone-sessions'
import { PhoneSessionsSection } from './PhoneSessionsSection'

const FOLDER: PhoneFolder = {
  path: 'P:\\Github', projects: 3, state: 'running', reason: null, message: '', memoryMb: 240, open: 0, accessPending: false,
}
let status: PhoneSessionsStatus
let changed: () => void
const bridge = {
  status: vi.fn(async () => structuredClone(status)),
  configure: vi.fn(async (patch: object) => {
    Object.assign(status, patch)
    return { ok: true } as { ok: true; cancelled?: boolean } | { ok: false; message: string }
  }),
  pickFolder: vi.fn(async () => ({ ok: true })),
  retry: vi.fn(async () => ({ ok: true })),
  onChanged: (callback: () => void) => ((changed = callback), () => {}),
}

async function show(patch: Partial<PhoneSessionsStatus> = {}) {
  Object.assign(status, patch)
  render(<PhoneSessionsSection />)
  await act(async () => {})
}
const toggle = () => screen.getByRole('switch', { name: 'Sessões do celular' })

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  setLocale('pt-BR')
  status = {
    ok: true, enabled: false, accountId: null, fullAccess: false, version: '2.1.358', versionOk: true, minimumVersion: '2.1.321', folders: [], suggestions: [],
  }
  window.felixo = {
    phoneSessions: bridge,
    cliAccounts: { list: async () => ({ ok: true, accounts: [{ id: 'c1', label: 'Trabalho' }, { id: 'c2', label: 'Por chave', authKind: 'api-key' }] }) },
  } as unknown as Window['felixo']
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  delete window.felixo
})

describe('sessões do celular nas Configurações', () => {
  it('nasce desligada e só com a explicação; ligar leva junto o acesso total de agora', async () => {
    saveAgentsFullAccess(true)
    await show()
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByText('Pastas que o celular pode abrir')).toBeNull()

    await act(async () => { fireEvent.click(toggle()) })
    expect(bridge.configure).toHaveBeenCalledWith({ enabled: true, fullAccess: true })
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Pastas que o celular pode abrir')).toBeTruthy()
  })

  it('sugere pastas, dizendo quantos projetos cada uma cobre', async () => {
    await show({ enabled: true, suggestions: [{ path: 'P:\\Github', projects: 3 }, { path: 'D:\\solto', projects: 1 }] })
    const item = screen.getByText('P:\\Github').closest('li') as HTMLElement
    expect(within(item).getByText('3 projetos')).toBeTruthy()
    expect(within(screen.getByText('D:\\solto').closest('li') as HTMLElement).getByText('1 projeto')).toBeTruthy()
    await act(async () => { fireEvent.click(within(item).getByRole('button', { name: 'Adicionar P:\\Github' })) })
    expect(bridge.configure).toHaveBeenCalledWith({ addFolder: 'P:\\Github' })
  })

  it('cada pasta mostra os projetos, o estado e a memória medida; dá para remover e escolher outra', async () => {
    await show({ enabled: true, folders: [{ ...FOLDER, open: 2 }] })
    const item = screen.getByText('P:\\Github').closest('li') as HTMLElement
    expect(item.textContent).toContain('3 projetos')
    expect(item.textContent).toContain('No ar')
    expect(item.textContent).toContain('240 MB de memória')
    expect(item.textContent).toContain('2 conversas abertas')
    await act(async () => { fireEvent.click(within(item).getByRole('button', { name: 'Remover P:\\Github' })) })
    expect(bridge.configure).toHaveBeenCalledWith({ removeFolder: 'P:\\Github' })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Escolher pasta…' })) })
    expect(bridge.pickFolder).toHaveBeenCalled()
  })

  it.each([
    ['trust', 'O Claude quer saber se você confia nesta pasta.'],
    ['consent', 'O Claude quer saber se pode ligar o Remote Control.'],
  ] as const)('%s: abre um terminal com a mesma pergunta, na mesma conta', async (reason, text) => {
    const terminalArgs = ['remote-control', '--spawn', 'same-dir']
    await show({ enabled: true, accountId: 'c1', folders: [{ ...FOLDER, state: 'blocked', reason, terminalArgs }] })
    expect(screen.getByRole('alert').textContent).toContain(text)
    fireEvent.click(screen.getByRole('button', { name: 'Responder no terminal' }))
    expect(takePendingTerminal()).toEqual({
      command: 'claude', args: terminalArgs, cwd: 'P:\\Github', accountId: 'c1', providerId: 'claude', label: 'Sessões do celular', launchMode: 'launcher',
    })
  })

  it.each([
    [{ state: 'blocked', reason: 'login', message: 'You must be logged in' }, 'Entre no Claude com uma conta de plano pago'],
    [{ state: 'retrying', reason: null, message: 'fetch failed' }, 'fetch failed'],
    [{ state: 'retrying', reason: 'folder', message: 'A pasta não foi encontrada.' }, 'A pasta não foi encontrada.'],
  ] as const)('falha %o diz o motivo e deixa tentar de novo', async (extra, text) => {
    await show({ enabled: true, folders: [{ ...FOLDER, ...extra } as PhoneFolder] })
    expect(screen.getByRole('alert').textContent).toContain(text)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' })) })
    expect(bridge.retry).toHaveBeenCalledWith('P:\\Github')
  })

  it('Claude antigo ou ausente: diz a versão que falta', async () => {
    await show({ enabled: true, versionOk: false, version: '2.1.200' })
    expect(screen.getByRole('alert').textContent).toContain('2.1.321')
    expect(screen.getByRole('alert').textContent).toContain('2.1.200')
    cleanup()
    await show({ version: null })
    expect(screen.getByRole('alert').textContent).toContain('Não encontrei o Claude Code')
  })

  it('mostra em qual modo o Claude do celular está, e o risco do acesso total', async () => {
    await show({ enabled: true, fullAccess: false })
    expect(screen.getByText(/pergunta no celular antes de agir/)).toBeTruthy()
    status.fullAccess = true
    status.folders = [{ ...FOLDER, accessPending: true }]
    await act(async () => changed())
    expect(screen.getByText(/age sem perguntar.*executa comandos neste computador/)).toBeTruthy()
    expect(screen.getByText(/quando as conversas abertas nela acabarem/)).toBeTruthy()
    expect(screen.getByText(/não dorme.*bateria/)).toBeTruthy()
  })

  it('troca a conta só entre as que têm login', async () => {
    await show({ enabled: true })
    const select = screen.getByLabelText('Conta do Claude') as HTMLSelectElement
    expect([...select.options].map((option) => option.textContent)).toEqual(['Login do sistema', 'Trabalho'])
    await act(async () => { fireEvent.change(select, { target: { value: 'c1' } }) })
    expect(bridge.configure).toHaveBeenCalledWith({ accountId: 'c1' })
  })

  it('"Voltar" na pergunta deixa como estava; recusa mostra o motivo', async () => {
    await show({ enabled: true })
    bridge.configure.mockResolvedValueOnce({ ok: true, cancelled: true })
    await act(async () => { fireEvent.click(toggle()) })
    expect(toggle().getAttribute('aria-checked')).toBe('true')

    bridge.pickFolder.mockResolvedValueOnce({ ok: false, message: 'Esta pasta não existe mais.' } as never)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Escolher pasta…' })) })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Esta pasta não existe mais.'))
  })
})
