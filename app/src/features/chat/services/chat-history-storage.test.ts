import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ChatMessage, ChatSession } from '../types'
import {
  createChatSessionFromMessages,
  deleteChatSessionFromBackend,
  searchChatSessionsInBackend,
} from './chat-history-storage'

function installChatsBridge(deleteChat: (chatId: string) => Promise<unknown>) {
  vi.stubGlobal('window', { felixo: { chats: { delete: deleteChat } } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('deleteChatSessionFromBackend', () => {
  it('pede ao backend para arquivar a conversa pelo id', async () => {
    const deleteChat = vi.fn(async () => ({ ok: true, deleted: true }))
    installChatsBridge(deleteChat)

    await expect(deleteChatSessionFromBackend('chat-1')).resolves.toEqual({
      status: 'archived',
    })
    expect(deleteChat).toHaveBeenCalledWith('chat-1')
  })

  it('trata conversa que o backend já não lista como excluída', async () => {
    // `deleted: false` com `ok: true` quer dizer que não havia o que arquivar:
    // outra janela já arquivou, ou a conversa nunca chegou a ser salva.
    installChatsBridge(async () => ({ ok: true, deleted: false }))

    await expect(deleteChatSessionFromBackend('chat-1')).resolves.toEqual({
      status: 'archived',
    })
  })

  it('devolve o motivo quando o backend recusa', async () => {
    installChatsBridge(async () => ({ ok: false, message: 'Banco somente leitura.' }))

    await expect(deleteChatSessionFromBackend('chat-1')).resolves.toEqual({
      status: 'failed',
      message: 'Banco somente leitura.',
    })
  })

  it('usa uma mensagem padrão quando o backend recusa sem motivo', async () => {
    installChatsBridge(async () => ({ ok: false }))

    await expect(deleteChatSessionFromBackend('chat-1')).resolves.toEqual({
      status: 'failed',
      message: 'Não foi possível excluir a conversa.',
    })
  })

  it('não deixa a falha da ponte IPC escapar como exceção', async () => {
    installChatsBridge(async () => {
      throw new Error('IPC fechado.')
    })

    await expect(deleteChatSessionFromBackend('chat-1')).resolves.toEqual({
      status: 'failed',
      message: 'IPC fechado.',
    })
  })

  it('sem backend (modo web) a exclusão é só local', async () => {
    vi.stubGlobal('window', {})

    await expect(deleteChatSessionFromBackend('chat-1')).resolves.toEqual({
      status: 'local-only',
    })
  })
})

describe('searchChatSessionsInBackend', () => {
  const at = '2026-01-01T00:00:00.000Z'
  const row = { id: 'chat-1', title: 'Antiga', messages: [], createdAt: at, updatedAt: at }

  it('manda o termo e mantém a marca de arquivada', async () => {
    const list = vi.fn(async () => ({ ok: true, sessions: [{ ...row, archived: true }] }))
    vi.stubGlobal('window', { felixo: { chats: { list } } })

    await expect(searchChatSessionsInBackend('relatório')).resolves.toEqual([
      { ...row, archived: true },
    ])
    expect(list).toHaveBeenCalledWith({ query: 'relatório', limit: 100 })
  })

  it('falha vira erro, para a tela não dar a busca como completa', async () => {
    vi.stubGlobal('window', {
      felixo: { chats: { list: async () => ({ ok: false, message: 'Banco fechado.' }) } },
    })

    await expect(searchChatSessionsInBackend('a')).rejects.toThrow('Banco fechado.')
  })

  it('sem backend (modo web) devolve null', async () => {
    vi.stubGlobal('window', {})

    await expect(searchChatSessionsInBackend('a')).resolves.toBeNull()
  })
})

describe('createChatSessionFromMessages com conversa arquivada', () => {
  const at = '2026-01-01T00:00:00.000Z'
  const pergunta: ChatMessage = { id: 1, role: 'user', content: 'oi', createdAt: '10:00' }
  const arquivada: ChatSession = {
    id: 'chat-1',
    title: 'oi',
    messages: [pergunta],
    createdAt: at,
    updatedAt: at,
    archived: true,
  }

  it('só ler não gera nada para salvar (salvar desarquivaria)', () => {
    expect(createChatSessionFromMessages('chat-1', [pergunta], arquivada)).toBeNull()
  })

  it('mensagem nova devolve a conversa à lista, com a data de criação', () => {
    const session = createChatSessionFromMessages(
      'chat-1',
      [pergunta, { ...pergunta, id: 2, content: 'continua' }],
      arquivada,
    )

    expect(session?.createdAt).toBe(at)
    expect(session?.archived).toBeUndefined()
  })
})
