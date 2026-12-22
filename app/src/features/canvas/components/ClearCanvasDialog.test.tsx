// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { ClearCanvasDialog } from './ClearCanvasDialog'

// O jsdom não implementa o modal do `<dialog>`.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function close() {
    this.open = false
  }
})
afterEach(cleanup)

function open() {
  const onCancel = vi.fn()
  const onConfirm = vi.fn()
  render(createElement(ClearCanvasDialog, { onCancel, onConfirm }))
  const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Apagar também o histórico salvo dos terminais',
  })
  return { onCancel, onConfirm, checkbox }
}

it('abre com a caixa desmarcada e o foco em Cancelar', () => {
  const { onCancel, onConfirm, checkbox } = open()

  expect(checkbox.checked).toBe(false)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }))
  fireEvent.click(screen.getByRole('button', { name: 'Limpar canvas' }))
  expect(onConfirm).toHaveBeenCalledWith(false)
  expect(onCancel).not.toHaveBeenCalled()
})

it('só pede para apagar o histórico quando a pessoa marca, e o Esc desiste', () => {
  const { onCancel, onConfirm, checkbox } = open()

  fireEvent.click(checkbox)
  fireEvent.click(screen.getByRole('button', { name: 'Limpar canvas' }))
  expect(onConfirm).toHaveBeenCalledWith(true)

  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(onCancel).toHaveBeenCalledOnce()
})
