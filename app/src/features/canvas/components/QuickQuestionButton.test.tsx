// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_PRESETS } from '../services/agent-preset'
import { QuickQuestionButton } from './QuickQuestionButton'

describe('QuickQuestionButton', () => {
  afterEach(() => cleanup())
  // O jsdom não implementa a rolagem que o menu pede ao abrir.
  Element.prototype.scrollIntoView = () => {}

  it('oferece a conta criada depois que o app abriu (a lista é relida ao abrir a caixa)', async () => {
    let contas: Array<{ id: string; label: string }> = []
    const list = vi.fn(async () => ({ ok: true, accounts: contas }))
    ;(window as unknown as { felixo: unknown }).felixo = { cliAccounts: { list } }
    const caixa = (open: boolean) => (
      <QuickQuestionButton open={open} onOpenChange={() => {}} presets={NATIVE_PRESETS} shortcutLabel="Ctrl+Shift+Space" onSaveNote={() => {}} onContinueAsAgent={() => {}} />
    )

    const { rerender } = render(caixa(false))
    await act(async () => {})
    contas = [{ id: 'c1', label: 'Conta nova' }]
    await act(async () => rerender(caixa(true)))
    fireEvent.click(await screen.findByRole('combobox', { name: 'Conta da pergunta rápida' }))

    expect(screen.getByRole('option', { name: /Conta nova/ })).toBeTruthy()
  })
})
