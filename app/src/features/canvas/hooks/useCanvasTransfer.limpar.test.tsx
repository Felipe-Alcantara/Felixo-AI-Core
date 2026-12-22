// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useCanvasTransfer } from './useCanvasTransfer'

let calls: string[]
let archiveResult: { ok: boolean; message?: string }

beforeEach(() => {
  calls = []
  archiveResult = { ok: true }
  ;(window as unknown as { felixo: unknown }).felixo = {
    canvas: { clear: async () => (calls.push('canvas:clear'), { ok: true }) },
    pty: { clearArchive: async () => (calls.push('pty:archive-clear'), archiveResult) },
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as unknown as { felixo?: unknown }).felixo
})

function setup(locked = false) {
  const { result } = renderHook(() =>
    useCanvasTransfer({
      nodes: [],
      edges: [],
      store: { clear: () => calls.push('store.clear') },
      cancelPendingSaves: () => {},
      persistNode: () => {},
      setNodes: () => {},
      setEdges: () => {},
      onReset: () => {},
      locked,
    }),
  )
  return result
}

it('pedir o Limpar só abre a confirmação; sem a caixa, o histórico fica', async () => {
  const result = setup()

  act(() => result.current.requestClear())
  expect(result.current.isConfirmingClear).toBe(true)
  expect(calls).toEqual([])

  await act(() => result.current.clearAll(false))
  expect(result.current.isConfirmingClear).toBe(false)
  expect(calls).toEqual(['canvas:clear', 'store.clear'])
})

it('com a caixa marcada, apaga o histórico depois de encerrar os terminais e avisa se falhar', async () => {
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
  archiveResult = { ok: false, message: 'arquivo preso' }
  const result = setup()

  await act(() => result.current.clearAll(true))

  expect(calls).toEqual(['canvas:clear', 'store.clear', 'pty:archive-clear'])
  expect(alert).toHaveBeenCalledWith('arquivo preso')
  expect(result.current.isClearing).toBe(false)
})

it('canvas travado não abre a confirmação nem limpa', async () => {
  vi.spyOn(window, 'alert').mockImplementation(() => {})
  const result = setup(true)

  act(() => result.current.requestClear())
  await act(() => result.current.clearAll(true))

  expect(result.current.isConfirmingClear).toBe(false)
  expect(calls).toEqual([])
})
