// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RelaunchButton } from './RelaunchButton'

type Relaunch = NonNullable<NonNullable<typeof window.felixo>['relaunch']>

function ligar(relaunch: Relaunch | undefined) {
  window.felixo = { relaunch } as unknown as typeof window.felixo
}

afterEach(() => {
  cleanup()
  window.felixo = undefined
})

describe('botão Reiniciar agora', () => {
  it('não aparece fora do app Electron', () => {
    ligar(undefined)
    const { container } = render(<RelaunchButton />)
    expect(container.innerHTML).toBe('')
  })

  it('reinicia direto, sem confirmação, quando não há terminal vivo', async () => {
    const relaunch = vi.fn<Relaunch>(async () => ({ ok: true }))
    ligar(relaunch)
    render(<RelaunchButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Reiniciar agora' }))
    await waitFor(() => expect(relaunch).toHaveBeenCalledWith({ confirmed: false }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('com terminal vivo diz quantos serão encerrados e só reinicia depois de confirmar', async () => {
    const relaunch = vi
      .fn<Relaunch>()
      .mockResolvedValueOnce({ ok: false, needsConfirmation: true, liveTerminals: 2 })
      .mockResolvedValueOnce({ ok: true })
    ligar(relaunch)
    render(<RelaunchButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Reiniciar agora' }))
    const aviso = await screen.findByRole('alertdialog', { name: 'Confirmar reinício do Felixo' })
    expect(aviso.textContent).toContain('Há 2 terminais ativos')
    expect(relaunch).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Reiniciar mesmo assim' }))
    await waitFor(() => expect(relaunch).toHaveBeenLastCalledWith({ confirmed: true }))
  })

  it('Cancelar na confirmação volta ao botão sem reiniciar', async () => {
    const relaunch = vi.fn<Relaunch>(async () => ({ ok: false, needsConfirmation: true, liveTerminals: 1 }))
    ligar(relaunch)
    render(<RelaunchButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Reiniciar agora' }))
    expect((await screen.findByRole('alertdialog')).textContent).toContain('Há 1 terminal ativo')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('button', { name: 'Reiniciar agora' })).toHaveProperty('disabled', false)
    expect(relaunch).toHaveBeenCalledTimes(1)
  })

  it('a confirmação leva o foco ao Cancelar; o Esc cancela só ela e devolve o foco ao botão', async () => {
    ligar(vi.fn<Relaunch>(async () => ({ ok: false, needsConfirmation: true, liveTerminals: 1 })))
    render(<RelaunchButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Reiniciar agora' }))
    await screen.findByRole('alertdialog')
    const cancelar = screen.getByRole('button', { name: 'Cancelar' })
    expect(document.activeElement).toBe(cancelar)
    // `false` = o Esc saiu com preventDefault: o diálogo de Configurações não fecha junto.
    expect(fireEvent.keyDown(cancelar, { key: 'Escape' })).toBe(false)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reiniciar agora' })))
  })

  it('mostra o motivo e libera o botão quando o reinício falha', async () => {
    ligar(vi.fn<Relaunch>(async () => ({ ok: false, message: 'Não deu.' })))
    render(<RelaunchButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Reiniciar agora' }))
    expect((await screen.findByRole('status')).textContent).toBe('Não deu.')
    expect(screen.getByRole('button', { name: 'Reiniciar agora' })).toHaveProperty('disabled', false)
  })
})
