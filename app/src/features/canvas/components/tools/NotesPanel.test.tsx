// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotesPanel } from './NotesPanel'

const nada = () => {}

describe('NotesPanel: notas salvas', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('fechar o app dentro do debounce grava a edição pendente', async () => {
    const nota = { id: 'n1', title: 'Ideia', content: 'antes', projectIds: [], createdAt: '', updatedAt: '' }
    const save = vi.fn(async () => ({ ok: true }))
    vi.stubGlobal('felixo', { notes: { list: async () => ({ ok: true, notes: [nota] }), save } })
    render(
      <NotesPanel
        nodes={[]}
        onFocusNode={nada}
        onAddNote={nada}
        onAddDrawing={nada}
        onAddExcalidrawDrawing={nada}
        onAddDiagram={nada}
        onClose={nada}
      />,
    )

    fireEvent.change(await screen.findByDisplayValue('antes'), { target: { value: 'última edição' } })
    window.dispatchEvent(new Event('pagehide'))

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', content: 'última edição' }))
  })
})
