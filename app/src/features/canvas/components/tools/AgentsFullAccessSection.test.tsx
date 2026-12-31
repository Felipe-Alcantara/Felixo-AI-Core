// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../../i18n/i18n-store'
import { instalarLocalStorageEmMemoria } from '../../../shared/test-support/jsdom-storage'
import { loadAgentsFullAccess, saveAgentsFullAccess } from '../../services/agents-full-access-preference'
import { AgentsFullAccessSection } from './AgentsFullAccessSection'

const configure = vi.fn()
const click = () => act(async () => { fireEvent.click(screen.getByRole('switch')) })

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  setLocale('pt-BR')
  saveAgentsFullAccess(true)
  window.felixo = { phoneSessions: { configure } } as unknown as Window['felixo']
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  delete window.felixo
})

describe('acesso total e as sessões do celular', () => {
  it('desligar vale também para o celular', async () => {
    configure.mockResolvedValue({ ok: true })
    render(<AgentsFullAccessSection />)
    await click()
    expect(configure).toHaveBeenCalledWith({ fullAccess: false })
    expect(loadAgentsFullAccess()).toBe(false)
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
  })

  it('"Voltar" na pergunta sobre conversas abertas deixa o acesso total ligado', async () => {
    configure.mockResolvedValue({ ok: true, cancelled: true })
    render(<AgentsFullAccessSection />)
    await click()
    expect(loadAgentsFullAccess()).toBe(true)
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
  })

  it('sem as sessões do celular (ou com elas fora do ar) a preferência muda como sempre', async () => {
    configure.mockRejectedValue(new Error('caiu'))
    render(<AgentsFullAccessSection />)
    await click()
    expect(loadAgentsFullAccess()).toBe(false)
  })
})
