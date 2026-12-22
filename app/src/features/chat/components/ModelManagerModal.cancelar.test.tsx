// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ModelManagerModal } from './ModelManagerModal'

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

const openia = {
  id: 'openia',
  name: 'Openia',
  provider: 'openia',
  command: 'openia',
  detected: false,
  installCommand: 'pip install openia',
  loginCommand: 'openia',
  installUrl: '',
  authUrl: '',
  isLauncher: true,
  models: [],
}

describe('ModelManagerModal: cancelar a instalação', () => {
  it('oferece Cancelar enquanto instala e mostra o resultado do cancelamento', async () => {
    let terminar: (result: unknown) => void = () => {}
    const installOfficial = vi.fn(() => new Promise((resolve) => (terminar = resolve)))
    const cancelInstallOfficial = vi.fn(async () => {
      terminar({ ok: false, cancelled: true, message: 'Instalação de Openia cancelada.' })
      return { ok: true }
    })
    ;(window as unknown as { felixo: unknown }).felixo = {
      cli: { listOfficial: async () => ({ ok: true, clis: [openia] }), installOfficial, cancelInstallOfficial },
    }
    render(
      <ModelManagerModal
        isOpen
        models={[]}
        onClose={() => {}}
        onAddModel={() => {}}
        onClearModels={() => {}}
        onRemoveModel={() => {}}
      />,
    )

    const instalar = await screen.findByRole('button', { name: 'Instalar Openia' })
    await act(async () => {
      fireEvent.click(instalar)
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar a instalação de Openia' }))
    })

    expect(cancelInstallOfficial).toHaveBeenCalledWith({ id: 'openia' })
    expect(screen.getByText('Instalação de Openia cancelada.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancelar a instalação de Openia' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Instalar Openia' })).toBeTruthy()
  })
})
