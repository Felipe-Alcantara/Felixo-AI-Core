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

  it('o Claude começa em acesso total e só pergunta se a caixa dele for marcada', async () => {
    render(<OrchestratorSettingsSection />)
    const doClaude = (await screen.findByRole('checkbox', { name: /também no Claude/ })) as HTMLInputElement
    expect(doClaude.checked).toBe(false)
    fireEvent.click(doClaude)
    await waitFor(async () => expect((await loadOrchestratorSettings()).requireConfirmationForClaude).toBe(true))

    // Sem a confirmação geral não há o que escolher para o Claude.
    fireEvent.click(screen.getByRole('checkbox', { name: /Pedir confirmação em ações sensíveis/ }))
    expect(screen.queryByRole('checkbox', { name: /também no Claude/ })).toBeNull()
  })

  it('desligar a confirmação avisa do acesso total', async () => {
    render(<OrchestratorSettingsSection />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Pedir confirmação em ações sensíveis/ }))
    expect(screen.getByText(/Acesso total ativo/)).toBeTruthy()
    await waitFor(async () =>
      expect((await loadOrchestratorSettings()).requireConfirmationForSensitiveActions).toBe(false),
    )
  })
})
