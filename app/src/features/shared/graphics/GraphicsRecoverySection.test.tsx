// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GraphicsRecommendationBanner } from './GraphicsRecommendationBanner'
import { GraphicsRecoverySection } from './GraphicsRecoverySection'
import { resetGpuStatusStoreForTests } from './gpu-status-store'
import type { GraphicsConfig } from './use-graphics-config'

type Mode = 'auto' | 'hardware' | 'software'

function config(overrides: Partial<GraphicsConfig> = {}): GraphicsConfig {
  return {
    mode: 'auto',
    softwareRenderingActive: false,
    automatic: true,
    automaticLowEnd: false,
    reason: 'hardware-default',
    source: 'default',
    platform: 'win32',
    totalMemoryBytes: null,
    cpuCount: null,
    persistedMode: null,
    recommendation: null,
    ...overrides,
  }
}

/** O processo principal relê o arquivo a cada consulta: `setMode` muda só o modo salvo, nunca o desta abertura. */
function ligar(initial: GraphicsConfig, setModeResult: { ok: boolean; message?: string } = { ok: true }) {
  let current = initial
  const graphics = {
    getConfig: vi.fn(async () => ({ ok: true, config: current })),
    setMode: vi.fn(async (mode: Mode) => {
      if (setModeResult.ok) current = { ...current, persistedMode: mode, recommendation: null }
      return setModeResult
    }),
    dismissRecommendation: vi.fn(async () => {
      current = { ...current, recommendation: null }
      return { ok: true }
    }),
  }
  const relaunch = vi.fn(async () => ({ ok: true }))
  window.felixo = { graphics, relaunch } as unknown as typeof window.felixo
  return { graphics, relaunch }
}

beforeEach(() => {
  // O jsdom não tem layout nem rolagem: o menu do FelixoSelect rola a opção ativa para a vista.
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  resetGpuStatusStoreForTests()
  window.felixo = undefined
})

describe('bloco de Renderização', () => {
  it('mostra o modo salvo no seletor e, se difere, o desta abertura com Reiniciar agora', async () => {
    ligar(config({ mode: 'hardware', persistedMode: 'software', source: 'cli' }))
    render(<GraphicsRecoverySection showRecommendation={false} />)

    const seletor = await screen.findByRole('combobox', { name: 'Modo gráfico' })
    await waitFor(() => expect(seletor.textContent).toContain('Modo compatível (sem GPU)'))
    const aviso = screen.getByRole('status')
    expect(aviso.textContent).toContain('Modo desta abertura: GPU normal')
    expect(aviso.textContent).toContain('O modo salvo (Modo compatível (sem GPU)) vale a partir da próxima abertura')
    expect(screen.getByRole('button', { name: 'Reiniciar agora' })).toBeTruthy()
  })

  it('não mostra aviso nem Reiniciar agora quando o salvo é o desta abertura', async () => {
    ligar(config({ mode: 'software', persistedMode: 'software', softwareRenderingActive: true }))
    render(<GraphicsRecoverySection showRecommendation={false} />)

    await screen.findByText('Esta abertura está usando rasterização por software.')
    expect(screen.queryByText(/Modo desta abertura/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reiniciar agora' })).toBeNull()
  })

  it('sem arquivo salvo o seletor mostra Automático, e o desta abertura vem à parte quando diferente', async () => {
    ligar(config({ mode: 'hardware', persistedMode: null, source: 'environment' }))
    render(<GraphicsRecoverySection showRecommendation={false} />)

    const seletor = await screen.findByRole('combobox', { name: 'Modo gráfico' })
    await waitFor(() => expect(screen.getByText(/Modo desta abertura: GPU normal/)).toBeTruthy())
    expect(seletor.textContent).toContain('Automático')
  })

  it('grava ao mudar o seletor, sem botão Salvar, e passa a pedir o reinício', async () => {
    const { graphics, relaunch } = ligar(config({ mode: 'auto', persistedMode: 'auto' }))
    render(<GraphicsRecoverySection showRecommendation={false} />)

    expect(screen.queryByRole('button', { name: /Salvar modo gráfico/ })).toBeNull()
    fireEvent.click(await screen.findByRole('combobox', { name: 'Modo gráfico' }))
    fireEvent.click(screen.getByRole('option', { name: 'GPU normal' }))

    await waitFor(() => expect(graphics.setMode).toHaveBeenCalledWith('hardware'))
    const reiniciar = await screen.findByRole('button', { name: 'Reiniciar agora' })
    expect(screen.getByText(/O modo salvo \(GPU normal\)/)).toBeTruthy()
    fireEvent.click(reiniciar)
    await waitFor(() => expect(relaunch).toHaveBeenCalledWith({ confirmed: false }))
  })

  it('falha ao salvar: mostra o motivo e o seletor segue no modo que estava salvo', async () => {
    const { graphics } = ligar(config({ persistedMode: 'auto' }), { ok: false, message: 'Pasta de dados do app indisponível.' })
    render(<GraphicsRecoverySection showRecommendation={false} />)

    fireEvent.click(await screen.findByRole('combobox', { name: 'Modo gráfico' }))
    fireEvent.click(screen.getByRole('option', { name: 'Modo compatível (sem GPU)' }))

    await screen.findByText('Pasta de dados do app indisponível.')
    expect(graphics.setMode).toHaveBeenCalledWith('software')
    expect(screen.getByRole('combobox', { name: 'Modo gráfico' }).textContent).toContain('Automático')
    expect(screen.queryByRole('button', { name: 'Reiniciar agora' })).toBeNull()
  })
})

describe('banner de recomendação de modo compatível', () => {
  const recomendacao: NonNullable<GraphicsConfig['recommendation']> = {
    reason: 'gpu-process-crashed',
    disabledFeatures: [],
    detectedAt: null,
  }

  it('não aparece sem recomendação pendente', async () => {
    const { graphics } = ligar(config())
    const { container } = render(<GraphicsRecommendationBanner />)
    await waitFor(() => expect(graphics.getConfig).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
  })

  it('aceitar grava o modo compatível e deixa o Reiniciar agora à mão', async () => {
    const { graphics } = ligar(config({ recommendation: recomendacao }))
    render(<GraphicsRecommendationBanner />)

    fireEvent.click(await screen.findByRole('button', { name: 'Usar modo compatível' }))
    await waitFor(() => expect(graphics.setMode).toHaveBeenCalledWith('software'))
    expect((await screen.findByRole('status')).textContent).toContain('Modo compatível salvo')
    expect(screen.getByRole('button', { name: 'Reiniciar agora' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Modo compatível recomendado' })).toBeNull()
  })

  it('manter a GPU normal só descarta a recomendação, sem trocar o modo', async () => {
    const { graphics } = ligar(config({ recommendation: recomendacao }))
    render(<GraphicsRecommendationBanner />)

    fireEvent.click(await screen.findByRole('button', { name: 'Manter GPU normal' }))
    await waitFor(() => expect(graphics.dismissRecommendation).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Modo compatível recomendado' })).toBeNull())
    expect(graphics.setMode).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Reiniciar agora' })).toBeNull()
  })
})
