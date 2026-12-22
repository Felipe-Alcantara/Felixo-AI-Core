// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  loadOrchestratorSettings,
  onOrchestratorSettingsPublished,
} from '../../../shared/orchestrator/orchestrator-settings-storage'
import { instalarLocalStorageEmMemoria } from '../../../shared/test-support/jsdom-storage'
import { OrchestratorSettingsSection } from './OrchestratorSettingsFields'

beforeEach(() => instalarLocalStorageEmMemoria())
afterEach(cleanup)

describe('orquestrador nas Configurações', () => {
  it('grava ao mudar e avisa quem está com as opções abertas', async () => {
    const chat = vi.fn()
    const parar = onOrchestratorSettingsPublished(chat)
    render(<OrchestratorSettingsSection />)

    fireEvent.change(await screen.findByLabelText('Workflow padrão'), { target: { value: 'revisar' } })
    await waitFor(async () => expect((await loadOrchestratorSettings()).defaultWorkflow).toBe('revisar'))
    await waitFor(() => expect(chat).toHaveBeenCalledWith(expect.objectContaining({ defaultWorkflow: 'revisar' })))
    parar()
  })

  it('só mostra limite que o app faz valer: não há campo de tokens de contexto', async () => {
    render(<OrchestratorSettingsSection />)
    expect(await screen.findByLabelText(/Teto de custo/)).toBeTruthy()
    expect(screen.queryByLabelText(/Tokens de contexto/)).toBeNull()
  })

  it('desligar a confirmação avisa do acesso total', async () => {
    render(<OrchestratorSettingsSection />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Pedir confirmação/ }))
    expect(screen.getByText(/Acesso total ativo/)).toBeTruthy()
    await waitFor(async () =>
      expect((await loadOrchestratorSettings()).requireConfirmationForSensitiveActions).toBe(false),
    )
  })
})
