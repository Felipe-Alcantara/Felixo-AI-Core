// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '../../shared/theme/ThemeProvider'
import type { ChatSession } from '../types'
import { ChatWorkspace } from './ChatWorkspace'

const CRIADA = '2026-01-01T00:00:00.000Z'

function conversa(extra: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 'velha',
    title: 'Plano velho',
    messages: [{ id: 1, role: 'user', content: 'plano de maio', createdAt: '10:00' }],
    createdAt: CRIADA,
    updatedAt: CRIADA,
    ...extra,
  }
}

/** Monta a tela com a conversa só no banco: não vem na lista, só na busca. */
async function abrirPelaBusca(encontrada: ChatSession) {
  const chats = {
    list: vi.fn(async (params?: { query?: string }) => ({
      ok: true,
      sessions: params?.query ? [encontrada] : [],
    })),
    save: vi.fn(async (session: ChatSession) => ({ ok: true, session })),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { chats, versions: {} }
  render(
    <ThemeProvider>
      <ChatWorkspace onBack={() => {}} />
    </ThemeProvider>,
  )

  fireEvent.click(screen.getByText('Pesquisar'))
  fireEvent.change(screen.getByPlaceholderText('Pesquisar chats...'), {
    target: { value: 'plano' },
  })
  await act(() => vi.advanceTimersByTimeAsync(300))
  fireEvent.click(screen.getByText('Plano', { selector: 'mark' }).closest('button') as HTMLElement)
  // Passa do atraso de 500ms com que a conversa aberta é salva.
  await act(() => vi.advanceTimersByTimeAsync(1000))

  return chats
}

describe('ChatWorkspace: conversa aberta pela busca', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // O Node 25 traz um `localStorage` global sem métodos por cima do jsdom.
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    Element.prototype.scrollIntoView = () => {}
    Element.prototype.scrollTo = () => {}
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('arquivada aberta só para ler não é salva, então segue arquivada', async () => {
    const chats = await abrirPelaBusca(conversa({ archived: true }))

    expect(chats.save).not.toHaveBeenCalled()
  })

  it('antiga, fora das carregadas, é salva sem perder a data de criação', async () => {
    const chats = await abrirPelaBusca(conversa())

    expect(chats.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'velha', createdAt: CRIADA }),
    )
  })
})
