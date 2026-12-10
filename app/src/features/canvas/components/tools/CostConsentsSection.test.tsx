// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../../shared/test-support/jsdom-storage'
import { COST_CONSENT_STORAGE_KEY, costConsent } from '../../services/usage-cost-consent'
import { CostConsentsSection } from './CostConsentsSection'

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  ;(window as unknown as { felixo: unknown }).felixo = {
    cliAccounts: { list: vi.fn(async () => ({ ok: true, accounts: [{ id: 'abc', providerId: 'claude', label: 'trabalho' }] })) },
  }
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('avisos de custo desligados', () => {
  it('nomeia cada escolha (com o nome da conta) e "Voltar a perguntar" desfaz só aquela', async () => {
    window.localStorage.setItem(
      COST_CONSENT_STORAGE_KEY,
      JSON.stringify(['imagem:flux', 'ditado:https://api.openai.com/v1 whisper-1', 'claude-api:abc']),
    )
    render(<CostConsentsSection />)
    expect(screen.getByText('Geração de imagem com flux')).toBeTruthy()
    expect(screen.getByText('Ditado pela nuvem com whisper-1 (https://api.openai.com/v1)')).toBeTruthy()
    const claude = (await screen.findByText('Claude API na conta trabalho')).closest('li')!

    fireEvent.click(within(claude).getByRole('button', { name: 'Voltar a perguntar' }))
    expect(screen.queryByText('Claude API na conta trabalho')).toBeNull()
    expect(costConsent.has('claude-api:abc')).toBe(false)
    expect(costConsent.has('imagem:flux')).toBe(true)
  })

  it('sem nada desligado, diz que o app sempre pergunta', () => {
    render(<CostConsentsSection />)
    expect(screen.getByText(/O app pergunta antes de todo gasto/)).toBeTruthy()
  })
})
