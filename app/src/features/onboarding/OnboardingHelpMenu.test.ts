// @vitest-environment jsdom
// `.test.ts` com createElement: a guarda de fronteiras trata todo `.tsx` desta pasta como código do app.
import { createElement, createRef } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { OnboardingHelpMenu } from './OnboardingHelpMenu'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('"Atalhos do teclado" fecha o menu e só no quadro seguinte abre a folha', () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const frames: FrameRequestCallback[] = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame))
  const calls: string[] = []
  render(
    createElement(OnboardingHelpMenu, {
      id: 'ajuda',
      triggerRef: createRef<HTMLButtonElement>(),
      onClose: (reason) => calls.push(reason),
      onOpenShortcuts: () => calls.push('folha'),
    }),
  )

  fireEvent.click(screen.getByRole('button', { name: 'Atalhos do teclado' }))
  // Nesta ordem o foco já voltou ao botão Ajuda quando a folha o guarda para devolver.
  expect(calls).toEqual(['acao'])
  frames.forEach((frame) => frame(0))
  expect(calls).toEqual(['acao', 'folha'])
})
