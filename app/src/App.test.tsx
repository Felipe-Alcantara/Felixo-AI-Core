// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { CanvasAgentQuestion } from './features/canvas/types'

// As duas telas de verdade são pesadas e não importam aqui: o que se prova é o que o App monta por cima delas.
vi.mock('./features/canvas/components/CanvasView', () => ({
  CanvasView: ({ onOpenChat }: { onOpenChat: () => void }) => (
    <button type="button" onClick={onOpenChat}>Abrir o chat</button>
  ),
}))
vi.mock('./features/chat/components/ChatWorkspace', () => ({
  ChatWorkspace: () => <textarea aria-label="Mensagem" />,
}))

const pergunta: CanvasAgentQuestion = {
  id: 'p1',
  acao: 'perguntar',
  pergunta: 'Qual banco usar?',
  opcoes: [{ label: 'SQLite' }, { label: 'Postgres' }],
  estado: 'pendente',
  pedidoEm: '2026-11-24T12:00:00.000Z',
  origem: '/projeto',
}

describe('App: pergunta rápida', () => {
  afterEach(() => cleanup())

  it('chamada de fora com o chat na tela volta ao canvas, onde a caixa mora', async () => {
    let chamar: () => void = () => {}
    ;(window as unknown as { felixo: unknown }).felixo = {
      quickQuestion: {
        onOpen: (callback: typeof chamar) => {
          chamar = callback
          return () => {}
        },
      },
    }

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir o chat' }))
    await screen.findByRole('textbox', { name: 'Mensagem' })
    await act(async () => chamar())

    expect(await screen.findByRole('button', { name: 'Abrir o chat' })).toBeTruthy()
  })
})

describe('App: pergunta de agente', () => {
  afterEach(() => cleanup())

  it('aparece para quem está no chat, e a resposta devolve o foco ao campo', async () => {
    let avisar: (data: { requests: CanvasAgentQuestion[] }) => void = () => {}
    let fila: CanvasAgentQuestion[] = []
    const answerQuestion = vi.fn(async () => {
      fila = []
      return { ok: true }
    })
    ;(window as unknown as { felixo: unknown }).felixo = {
      canvas: {
        listQuestions: async () => ({ ok: true, requests: fila }),
        onQuestions: (callback: typeof avisar) => {
          avisar = callback
          return () => {}
        },
        answerQuestion,
      },
    }

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir o chat' }))
    const campo = await screen.findByRole('textbox', { name: 'Mensagem' })
    campo.focus()

    await act(async () => {
      fila = [pergunta]
      avisar({ requests: fila })
    })
    const dialogo = screen.getByRole('dialog', { name: 'Qual banco usar?' })
    expect(document.activeElement).toBe(dialogo)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Postgres' }))
    })
    expect(answerQuestion).toHaveBeenCalledWith({ id: 'p1', indice: 1 })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(campo)
  })
})
