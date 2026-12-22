// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { BootMarker } from './BootMarker'
import { RendererRecoveryBoundary } from './RendererRecoveryBoundary'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function Quebra(): never {
  throw new Error('quebrou na primeira pintura')
}

it('erro na primeira pintura: a tela "Carregando a interface…" sai da frente da tela de erro', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // A mesma ordem do main.tsx. O `index.html` só esconde a tela de carregamento com este marcador.
  render(
    <RendererRecoveryBoundary>
      <BootMarker>
        <Quebra />
      </BootMarker>
    </RendererRecoveryBoundary>,
  )
  expect(screen.getByRole('heading', { name: 'A interface não conseguiu carregar' })).toBeTruthy()
  expect(document.documentElement.dataset.felixoAppReady).toBe('true')
})
