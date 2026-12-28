// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAutoAcceptGranted } from './useAutoAcceptGranted'

type Request = { id: string; liberado?: boolean }

async function montar(requests: Request[], accept: (request: Request) => Promise<boolean>) {
  const hook = renderHook(({ lista }) => useAutoAcceptGranted(lista, accept), { initialProps: { lista: requests } })
  const mostrar = async (lista: Request[]) => {
    hook.rerender({ lista })
    await act(async () => {})
  }
  await act(async () => {})
  return { visiveis: () => hook.result.current.map((request) => request.id), mostrar }
}

describe('useAutoAcceptGranted', () => {
  afterEach(cleanup)

  it('atende uma vez só o que está liberado e deixa o resto para a pessoa', async () => {
    const accept = vi.fn(async () => true)
    const { visiveis, mostrar } = await montar([{ id: 'a', liberado: true }, { id: 'b', liberado: false }, { id: 'c' }], accept)
    // O main reenvia a mesma lista a cada mudança na pasta.
    await mostrar([{ id: 'a', liberado: true }, { id: 'b' }])
    expect(accept.mock.calls).toEqual([[{ id: 'a', liberado: true }]])
    expect(visiveis()).toEqual(['b'])
  })

  it('o que esperava segue sozinho quando a pessoa libera', async () => {
    const accept = vi.fn(async () => true)
    const { visiveis, mostrar } = await montar([{ id: 'a', liberado: false }], accept)
    expect(visiveis()).toEqual(['a'])
    await mostrar([{ id: 'a', liberado: true }])
    expect(accept).toHaveBeenCalledTimes(1)
    expect(visiveis()).toEqual([])
  })

  it('o que não deu para atender aparece para a pessoa, e não é tentado de novo', async () => {
    const accept = vi.fn(async (request: Request) => {
      if (request.id === 'quebra') throw new Error('IPC')
      return false
    })
    const { visiveis, mostrar } = await montar([{ id: 'fechado', liberado: true }, { id: 'quebra', liberado: true }], accept)
    expect(visiveis()).toEqual(['fechado', 'quebra'])
    await mostrar([{ id: 'fechado', liberado: true }])
    expect(accept).toHaveBeenCalledTimes(2)
  })
})
