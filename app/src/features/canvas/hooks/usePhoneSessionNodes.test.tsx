// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import { usePhoneSessionNodes } from './usePhoneSessionNodes'

let waiting: { id: string; title: string }[]
let announce: () => void
let answered: (terminal: { nodeId: string }) => void
const placed = vi.fn(async (id: string) => {
  waiting = waiting.filter((session) => session.id !== id)
  return { ok: true }
})

function mount(options: { ready?: boolean; nodes?: { type: string; data: object }[] } = {}) {
  const nodes = [...(options.nodes ?? [])]
  const addNode = vi.fn((type: string, data?: object) => {
    nodes.push({ type, data: data ?? {} })
    return `${type}-${nodes.length}`
  })
  const removeNode = vi.fn()
  const hook = renderHook(({ ready }) => usePhoneSessionNodes({ ready, nodes: nodes as never, addNode: addNode as never, removeNode }), {
    initialProps: { ready: options.ready ?? true },
  })
  return { ...hook, addNode, nodes, removeNode }
}

beforeEach(() => {
  setLocale('pt-BR')
  waiting = [{ id: 'a', title: 'Arrume o login' }]
  window.felixo = {
    phoneSessions: {
      list: async () => ({ ok: true, sessions: waiting }),
      placed,
      onSession: (callback: () => void) => ((announce = callback), () => {}),
      onAnswered: (callback: typeof answered) => ((answered = callback), () => {}),
    },
  } as unknown as typeof window.felixo
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('blocos das sessões do celular', () => {
  it('a conversa que esperava o canvas abrir vira bloco, uma vez só', async () => {
    const { addNode } = mount()
    await act(async () => {})
    expect(addNode.mock.calls).toEqual([['phone-session', { label: 'Celular · Arrume o login', phoneSessionId: 'a' }]])
    expect(placed).toHaveBeenCalledWith('a')
    await act(async () => announce())
    expect(addNode).toHaveBeenCalledTimes(1)
  })

  it('duas mensagens coladas não criam dois blocos', async () => {
    waiting = []
    const { addNode } = mount()
    await act(async () => {})
    waiting = [{ id: 'b', title: 'Oi' }]
    await act(async () => { announce(); announce() })
    expect(addNode).toHaveBeenCalledTimes(1)
  })

  it('antes de os blocos salvos carregarem, espera: a carga apagaria o bloco novo', async () => {
    const { addNode, rerender } = mount({ ready: false })
    await act(async () => {})
    expect(addNode).not.toHaveBeenCalled()
    rerender({ ready: true })
    await act(async () => {})
    expect(addNode).toHaveBeenCalledTimes(1)
  })

  it('conversa que já tem bloco não ganha outro', async () => {
    const { addNode } = mount({ nodes: [{ type: 'phone-session', data: { phoneSessionId: 'a' } }] })
    await act(async () => {})
    expect(addNode).not.toHaveBeenCalled()
    expect(placed).toHaveBeenCalledWith('a')
  })

  it('mensagem só com imagem: o bloco nasce sem título inventado', async () => {
    waiting = [{ id: 'c', title: '' }]
    const { addNode } = mount()
    await act(async () => {})
    expect(addNode.mock.calls[0][1]).toEqual({ label: 'Celular', phoneSessionId: 'c' })
  })

  it('duas conversas esperando viram dois blocos, um depois do outro', async () => {
    waiting = [{ id: 'a', title: 'Um' }, { id: 'b', title: 'Dois' }]
    let afterFirst = 0
    placed.mockImplementationOnce(async (id) => {
      afterFirst = addNode.mock.calls.length
      waiting = waiting.filter((session) => session.id !== id)
      return { ok: true }
    })
    const { addNode } = mount()
    await act(async () => {})
    // Um por vez: o lugar livre do segundo depende de o primeiro já estar no canvas.
    expect(afterFirst).toBe(1)
    expect(addNode).toHaveBeenCalledTimes(2)
  })

  it('respondida a pergunta, o bloco do terminal sai: reaberto, ele poria outro servidor no ar', async () => {
    const { removeNode } = mount()
    await act(async () => answered({ nodeId: 'terminal-1' }))
    expect(removeNode.mock.calls).toEqual([['terminal-1']])
  })

  it('título comprido é cortado', async () => {
    waiting = [{ id: 'd', title: 'x'.repeat(200) }]
    const { addNode } = mount()
    await act(async () => {})
    expect((addNode.mock.calls[0][1] as { label: string }).label).toBe(`Celular · ${'x'.repeat(59)}…`)
  })
})
