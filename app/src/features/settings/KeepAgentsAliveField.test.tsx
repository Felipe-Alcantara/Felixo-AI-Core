// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KeepAgentsAliveField } from './KeepAgentsAliveField'

const MB = 1024 * 1024
const NAME = 'Manter os agentes vivos quando o app atualiza ou trava'

function stubBridge(setEnabled: (value: boolean) => Promise<unknown>) {
  const state = { ok: true, enabled: false, sizeBytes: 250 * MB, progress: null as { done: number; total: number } | null, problem: '', sessions: 0 }
  const ptyHost = { status: vi.fn(async () => ({ ...state })), setEnabled: vi.fn(setEnabled) }
  window.felixo = { ptyHost } as unknown as Window['felixo']
  return { state, ptyHost }
}

const toggle = () => screen.getByRole('switch', { name: NAME }) as HTMLButtonElement

afterEach(() => {
  cleanup()
  delete window.felixo
})

describe('manter os agentes vivos', () => {
  it('nasce desligada, diz o tamanho antes, mostra o andamento e fica ligada', async () => {
    let finish: (value: unknown) => void = () => {}
    const { state, ptyHost } = stubBridge(() => new Promise((resolve) => (finish = resolve)))
    render(<KeepAgentsAliveField />)
    expect(await screen.findByText(/cerca de 250 MB/)).toBeTruthy()
    expect(toggle().getAttribute('aria-checked')).toBe('false')

    state.progress = { done: 100, total: 400 }
    fireEvent.click(toggle())
    expect(ptyHost.setEnabled).toHaveBeenCalledWith(true)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copiando os arquivos… 25%'))
    expect(toggle().disabled).toBe(true)

    state.progress = null
    state.enabled = true
    finish({ ...state })
    await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('a falha mantém desligada e diz o motivo', async () => {
    stubBridge(async () => ({ ok: false, message: 'Falta espaço no disco para a cópia.', enabled: false }))
    render(<KeepAgentsAliveField />)
    await screen.findByText(/cerca de 250 MB/)

    fireEvent.click(toggle())

    expect((await screen.findByRole('alert')).textContent).toBe('Falta espaço no disco para a cópia.')
    expect(toggle().getAttribute('aria-checked')).toBe('false')
  })
})
