// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultAutomations } from '../../shared/data/automations'
import { useAutomations } from '../hooks/useAutomations'
import { AutomationsModal } from './AutomationsModal'

const nada = () => {}

/** O modal ligado à lista real do chat, como o ChatWorkspace faz. */
function AutomacoesDoChat() {
  const { automations, customAutomations, addCustomAutomation, removeCustomAutomation } = useAutomations()
  return (
    <AutomationsModal
      isOpen
      automations={automations}
      customAutomations={customAutomations}
      onClose={nada}
      onApplyAutomation={nada}
      onAddAutomation={addCustomAutomation}
      onRemoveAutomation={removeCustomAutomation}
    />
  )
}

describe('Automações do chat', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('prompt do catálogo editado aparece uma vez, na versão editada, e dá para restaurar o padrão', async () => {
    const [preset] = defaultAutomations
    const editado = { ...preset, prompt: 'texto editado', isDefault: false }
    const excluir = vi.fn(async () => ({ ok: true }))
    // O Node 25 traz um `localStorage` global sem métodos, por cima do jsdom.
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    vi.stubGlobal('felixo', {
      automations: {
        list: async () => ({ ok: true, automations: [editado] }),
        save: async () => ({ ok: true }),
        delete: excluir,
      },
    })

    render(<AutomacoesDoChat />)

    await screen.findByText('texto editado')
    expect(screen.getAllByRole('heading', { name: preset.name })).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar padrão' }))

    await waitFor(() => expect(screen.queryByText('texto editado')).toBeNull())
    expect(screen.getAllByRole('heading', { name: preset.name })).toHaveLength(1)
    expect(excluir).toHaveBeenCalledWith(preset.id)
  })
})
