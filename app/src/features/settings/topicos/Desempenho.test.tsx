// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PerformanceModeProvider } from '../../shared/performance/PerformanceModeProvider'
import { resetGpuStatusStoreForTests } from '../../shared/graphics/gpu-status-store'
import { Desempenho } from './Desempenho'

function ligar(recommendation: unknown = null) {
  const graphics = {
    getConfig: vi.fn(async () => ({
      ok: true,
      config: {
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
        recommendation,
      },
    })),
    setMode: vi.fn(async () => ({ ok: true })),
    dismissRecommendation: vi.fn(async () => ({ ok: true })),
  }
  window.felixo = { graphics, relaunch: vi.fn() } as unknown as typeof window.felixo
}

function abrir() {
  return render(
    <PerformanceModeProvider>
      <Desempenho />
    </PerformanceModeProvider>,
  )
}

afterEach(() => {
  cleanup()
  resetGpuStatusStoreForTests()
  window.felixo = undefined
})

describe('tópico Desempenho', () => {
  it('mostra o Modo Performance com o que vale na hora, o que vale só em terminais novos e o Mini Map', () => {
    ligar()
    const { container } = abrir()

    expect(container.querySelector('[data-settings-id="modo-performance"]')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Modo Performance' })).toBeTruthy()
    expect(screen.getByText('Na hora, sem reabrir nada:')).toBeTruthy()
    expect(screen.getByText('Só em terminais novos:')).toBeTruthy()
    expect(screen.getByText(/o Mini Map some/)).toBeTruthy()
    expect(container.querySelector('[data-settings-id="modo-performance"] [data-settings-when="agora"]')).toBeTruthy()
  })

  it('esconde a Renderização atrás de "Mostrar opções avançadas" e a mostra, com o selo, ao abrir', async () => {
    ligar()
    const { container } = abrir()

    // A âncora da busca existe mesmo fechada; o conteúdo avançado não.
    expect(container.querySelector('[data-settings-id="renderizacao"]')).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: 'Modo gráfico' })).toBeNull()
    const botao = screen.getByRole('button', { name: 'Mostrar opções avançadas' })
    expect(botao.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(botao)
    expect(await screen.findByRole('combobox', { name: 'Modo gráfico' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ocultar opções avançadas' }).getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-settings-id="renderizacao"] [data-settings-when="reabrir-app"]')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Ocultar opções avançadas' }))
    expect(screen.queryByRole('combobox', { name: 'Modo gráfico' })).toBeNull()
  })

  it('põe a recomendação de modo compatível no topo, mesmo com o avançado fechado', async () => {
    ligar({ reason: 'gpu-feature-disabled', disabledFeatures: ['webgl'], detectedAt: null })
    const { container } = abrir()

    const banner = await screen.findByRole('region', { name: 'Modo compatível recomendado' })
    expect(container.firstElementChild?.firstElementChild).toBe(banner)
    expect(banner.textContent).toContain('recusou webgl')
    await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Modo gráfico' })).toBeNull())
  })
})
