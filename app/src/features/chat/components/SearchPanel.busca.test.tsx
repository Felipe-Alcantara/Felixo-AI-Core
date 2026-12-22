// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatSession } from '../types'
import { SearchPanel } from './SearchPanel'

const AT = '2026-09-20T12:00:00.000Z'

function session(id: string, title: string, extra: Partial<ChatSession> = {}): ChatSession {
  return { id, title, messages: [], createdAt: AT, updatedAt: AT, ...extra }
}

function abrirPainel(list: (params?: { query?: string }) => Promise<unknown>) {
  ;(window as unknown as { felixo: unknown }).felixo = { chats: { list } }
  const onSelectSession = vi.fn()
  render(
    <SearchPanel
      sessions={[session('recente', 'Plano recente')]}
      isOpen
      onClose={() => {}}
      onSelectSession={onSelectSession}
      onDeleteSession={() => {}}
    />,
  )
  return { onSelectSession }
}

function digitar(termo: string) {
  fireEvent.change(screen.getByPlaceholderText('Pesquisar chats...'), {
    target: { value: termo },
  })
}

afterEach(cleanup)

describe('SearchPanel: busca no banco', () => {
  it('mostra o que não estava carregado; a arquivada vem marcada e sem lixeira', async () => {
    const arquivada = session('velha', 'Plano velho', { archived: true })
    const list = vi.fn(async () => ({
      ok: true,
      sessions: [session('recente', 'Plano recente'), arquivada],
    }))
    const { onSelectSession } = abrirPainel(list)

    digitar('plano')

    expect(await screen.findByText('Arquivada')).toBeTruthy()
    expect(list).toHaveBeenCalledWith({ query: 'plano', limit: 100 })
    expect(screen.getByLabelText('Excluir conversa "Plano recente"')).toBeTruthy()
    expect(screen.queryByLabelText('Excluir conversa "Plano velho"')).toBeNull()

    fireEvent.click(screen.getByText('Arquivada').closest('button') as HTMLButtonElement)
    expect(onSelectSession).toHaveBeenCalledWith(arquivada)
  })

  it('avisa quando a busca completa falha e segue com as carregadas', async () => {
    abrirPainel(async () => ({ ok: false, message: 'Banco fechado.' }))

    digitar('recente')

    expect(await screen.findByText(/A busca completa falhou/)).toBeTruthy()
    expect(screen.getByLabelText('Excluir conversa "Plano recente"')).toBeTruthy()
  })

  it('não diz "Nenhum chat encontrado" enquanto o banco não respondeu', async () => {
    abrirPainel(async () => ({ ok: true, sessions: [] }))

    digitar('xyz')

    expect(screen.queryByText('Nenhum chat encontrado.')).toBeNull()
    expect(await screen.findByText('Nenhum chat encontrado.')).toBeTruthy()
  })
})
