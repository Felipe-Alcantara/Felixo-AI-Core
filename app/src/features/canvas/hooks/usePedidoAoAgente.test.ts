// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { usePedidoAoAgente } from './usePedidoAoAgente'

const terminais = [
  { id: 't1', position: { x: 0, y: 0 }, data: { label: 'Revisor' } },
  { id: 't2', position: { x: 0, y: 0 }, data: { command: 'codex' } },
]

describe('usePedidoAoAgente', () => {
  it('lista os terminais pelo nome e envia com Enter ao escolhido', async () => {
    const sendText = vi.fn(async () => ({ delivered: true }))
    const { result } = renderHook(() => usePedidoAoAgente({ sendText } as never))
    const pedido = result.current(terminais)
    expect(pedido.agents).toEqual([{ id: 't1', label: 'Revisor' }, { id: 't2', label: 'codex' }])
    await expect(pedido.onSendToAgent('t2', 'desenhe')).resolves.toBe(true)
    expect(sendText).toHaveBeenCalledWith('t2', expect.stringMatching(/^desenhe[\s\S]*\r$/), { kind: 'manual-prompt' })
  })

  it('diz que não chegou quando o terminal recusa ou falha', async () => {
    const recusa = renderHook(() => usePedidoAoAgente({ sendText: async () => ({ delivered: false }) } as never))
    await expect(recusa.result.current([]).onSendToAgent('t1', 'oi')).resolves.toBe(false)
    const falha = renderHook(() => usePedidoAoAgente({ sendText: async () => { throw new Error('fechado') } } as never))
    await expect(falha.result.current([]).onSendToAgent('t1', 'oi')).resolves.toBe(false)
  })
})
