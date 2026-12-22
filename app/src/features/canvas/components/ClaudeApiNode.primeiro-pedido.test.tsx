// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { NodeProps } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const conversa = vi.hoisted(() => ({ send: vi.fn(), warm: vi.fn() }))

// React Flow e o processo do Claude ficam de fora: o teste olha a caixa de mensagem e o que é enviado.
vi.mock('@xyflow/react', () => ({
  NodeResizer: () => null,
  useReactFlow: () => ({ deleteElements: vi.fn() }),
}))
vi.mock('../services/claude-api-conversation-store', () => {
  const vazia = { items: [], status: 'idle', streamingText: '', permissions: [], costUsd: 0 }
  return {
    claudeApiConversations: { ...conversa, has: () => true, subscribe: () => () => {}, get: () => vazia },
  }
})
vi.mock('../services/claude-api-cost-notice', () => ({
  claudeApiCostNotice: { needed: () => false, acknowledge: vi.fn() },
}))
vi.mock('./NodeHeader', () => ({ NodeHeader: () => null }))

import { ClaudeApiNode } from './ClaudeApiNode'

afterEach(cleanup)

describe('bloco da API com o primeiro pedido do preset', () => {
  it('não envia sozinho: o pedido fica na caixa, fora do contexto, e sai uma vez só', () => {
    const onDataChange = vi.fn()
    const data = { apiAccountId: 'c1', apiCwd: '/repo', apiInitialText: 'contexto', apiFirstRequest: 'faça isto', onDataChange }
    render(<ClaudeApiNode {...({ id: 'api-1', data } as unknown as NodeProps)} />)

    const caixa = screen.getByRole('textbox', { name: 'Mensagem para o Claude' }) as HTMLTextAreaElement
    expect(caixa.value).toBe('faça isto')
    expect(conversa.send).not.toHaveBeenCalled()

    fireEvent.keyDown(caixa, { key: 'Enter' })

    expect(conversa.send).toHaveBeenCalledWith('api-1', 'faça isto', expect.objectContaining({ systemContext: 'contexto' }), { images: [] })
    expect(onDataChange).toHaveBeenCalledWith('api-1', { apiFirstRequest: undefined })
    expect(caixa.value).toBe('')
  })
})
