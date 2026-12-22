// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { useCanvasTransfer } from './useCanvasTransfer'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete window.felixo
})

/** O `fileOpen` do preload com um arquivo pendente, como o main o entrega. */
async function openFromSystem({ ready = true, locked = false, confirm = true } = {}) {
  let pending: { name: string; content: string } | null = { name: 'backup.fxcanvas', content: '{}' }
  const importBundle = vi.fn(async () => ({ ok: true, nodes: [], edges: [] }))
  window.felixo = {
    fileOpen: {
      getPending: async () => {
        const file = pending
        pending = null
        return file
      },
      onOpened: () => () => {},
    },
    canvas: { validateImport: async () => ({ ok: true }), importBundle },
  } as unknown as Window['felixo']
  const asked = vi.spyOn(window, 'confirm').mockReturnValue(confirm)
  const alerted = vi.spyOn(window, 'alert').mockImplementation(() => {})

  renderHook(() =>
    useCanvasTransfer({
      nodes: [],
      edges: [],
      store: { clear: () => {} },
      cancelPendingSaves: () => {},
      persistNode: () => {},
      setNodes: () => {},
      setEdges: () => {},
      onReset: () => {},
      ready,
      locked,
    }),
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return { asked, alerted, importBundle, pending: () => pending }
}

it('arquivo aberto pelo sistema só substitui o canvas depois do OK, com o nome na pergunta', async () => {
  const aceito = await openFromSystem()
  expect(aceito.asked).toHaveBeenCalledWith(expect.stringContaining('"backup.fxcanvas"'))
  expect(aceito.importBundle).toHaveBeenCalledWith('{}')

  cleanup()
  vi.restoreAllMocks()
  const recusado = await openFromSystem({ confirm: false })
  expect(recusado.importBundle).not.toHaveBeenCalled()
})

it('não pede o arquivo antes de o canvas carregar, e o canvas travado recusa', async () => {
  const carregando = await openFromSystem({ ready: false })
  expect(carregando.pending()).not.toBeNull()

  cleanup()
  vi.restoreAllMocks()
  const travado = await openFromSystem({ locked: true })
  expect(travado.alerted).toHaveBeenCalled()
  expect(travado.asked).not.toHaveBeenCalled()
  expect(travado.importBundle).not.toHaveBeenCalled()
})
