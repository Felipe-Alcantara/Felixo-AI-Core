// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeState } from '../../services/__fixtures__/account-chain-fixtures'
import { AccountChainSection } from './AccountChainSection'

const updateSettings = vi.hoisted(() => vi.fn(async () => ({ ok: true })))

vi.mock('../../hooks/useAccountChain', () => ({
  useAccountChain: () => ({
    snapshot: { status: 'ready', message: null, state: makeState({ settings: { enabled: true, strategy: 'manual', maxHopsPerLineage: 3, proactiveEnabled: false, proactiveThresholdPercent: 90, updatedAt: null } }) },
    store: { updateSettings, updateMembers: vi.fn() },
  }),
  useClockTick: () => 0,
}))

afterEach(() => {
  cleanup()
  updateSettings.mockClear()
})

const campo = () => screen.getByLabelText('Teto de trocas por linhagem') as HTMLInputElement

describe('teto de trocas por linhagem', () => {
  it('mostra o valor gravado e salva o novo ao sair do campo', () => {
    render(<AccountChainSection />)
    expect(campo().value).toBe('3')
    fireEvent.change(campo(), { target: { value: '5' } })
    fireEvent.blur(campo())
    expect(updateSettings).toHaveBeenCalledWith({ maxHops: 5 })
  })

  it('fora de 1 a 10 não salva e volta ao valor gravado', () => {
    render(<AccountChainSection />)
    fireEvent.change(campo(), { target: { value: '11' } })
    fireEvent.blur(campo())
    expect(updateSettings).not.toHaveBeenCalled()
    expect(campo().value).toBe('3')
  })
})
