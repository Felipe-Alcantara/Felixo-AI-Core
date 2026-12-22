// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReopenCanvasFiles } from './ReopenCanvasFiles'

const list = vi.fn()

function abrir(namesInUse: unknown[] = []) {
  const onReopen = vi.fn()
  window.felixo = { canvasFiles: { list } } as unknown as typeof window.felixo
  render(<ReopenCanvasFiles namesInUse={() => namesInUse} onReopen={onReopen} />)
  fireEvent.click(screen.getByRole('button', { name: 'Reabrir arquivo do canvas…' }))
  return onReopen
}

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('reabrir arquivo de bloco removido', () => {
  it('lista só os .md sem bloco, do mais novo ao mais antigo, e reabre com o nome no rótulo', async () => {
    list.mockResolvedValue({
      ok: true,
      files: ['antigo-1700000000000.md', 'em-uso-1750000000000.md', 'nota-1790000000000.md', 'solto.md'],
    })
    const onReopen = abrir(['em-uso-1750000000000.md', undefined])

    const itens = await screen.findAllByRole('listitem')
    expect(itens.map((item) => item.querySelector('button')?.title)).toEqual([
      'nota-1790000000000.md',
      'antigo-1700000000000.md',
      'solto.md',
    ])

    fireEvent.click(screen.getByRole('button', { name: /^antigo/ }))
    expect(onReopen).toHaveBeenLastCalledWith('antigo-1700000000000.md', 'antigo')
    // Bloco criado sem nome tem o próprio arquivo como rótulo: volta igual.
    fireEvent.click(screen.getByRole('button', { name: /^nota/ }))
    expect(onReopen).toHaveBeenLastCalledWith('nota-1790000000000.md', 'nota-1790000000000.md')
  })

  it('diz quando todo arquivo já tem bloco', async () => {
    list.mockResolvedValue({ ok: true, files: ['nota-1790000000000.md'] })
    abrir(['nota-1790000000000.md'])

    expect(await screen.findByText('Nenhum arquivo sem bloco.')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('mostra a falha em vez de uma lista vazia', async () => {
    list.mockResolvedValue({ ok: false, message: 'Pasta sem permissão.' })
    abrir()

    expect((await screen.findByRole('alert')).textContent).toBe('Pasta sem permissão.')
  })
})
