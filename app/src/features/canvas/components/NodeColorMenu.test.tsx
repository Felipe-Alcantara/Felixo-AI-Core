// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { NodeColorMenu } from './NodeColorMenu'

it('a roda fora do menu o fecha, mesmo quando o alvo é a janela, e sobre ele não', () => {
  const onClose = vi.fn()
  render(<NodeColorMenu x={0} y={0} current={undefined} onSelect={() => {}} onClose={onClose} />)

  screen.getByRole('menu').dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
  expect(onClose).not.toHaveBeenCalled()

  document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
  expect(onClose).toHaveBeenCalledTimes(1)

  // `window` não é um nó: `contains(window)` lança erro.
  window.dispatchEvent(new WheelEvent('wheel'))
  expect(onClose).toHaveBeenCalledTimes(2)
})
