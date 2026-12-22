// @vitest-environment jsdom
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileNode } from './FileNode'

afterEach(() => cleanup())

describe('Bloco de arquivo com áudio ou vídeo', () => {
  it('avisa quando o vídeo toca só o som, o que não vira erro do reprodutor', async () => {
    window.felixo = {
      textFiles: { mediaUrl: vi.fn(async () => ({ ok: true, url: 'app://felixo/__midia/1' })) },
    } as unknown as Window['felixo']
    let container!: HTMLElement
    await act(async () => {
      ;({ container } = render(
        <ReactFlowProvider>
          <FileNode {...({ id: 'v', data: { filePath: '/p/corte.mov' } } as unknown as NodeProps)} />
        </ReactFlowProvider>,
      ))
    })
    const video = container.querySelector('video')!
    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 640 })
    fireEvent.loadedMetadata(video)
    expect(screen.queryByRole('alert')).toBeNull()

    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 0 })
    fireEvent.loadedMetadata(video)
    expect(screen.getByRole('alert').textContent).toContain('Só o som toca aqui')
  })

  it('oferece abrir no sistema e mostra o motivo quando o sistema não abre', async () => {
    const openInSystem = vi.fn(async () => ({ ok: true }) as { ok: boolean; message?: string })
    window.felixo = {
      textFiles: { mediaUrl: vi.fn(async () => ({ ok: true, url: 'app://felixo/__midia/1' })), openInSystem },
    } as unknown as Window['felixo']
    await act(async () => {
      render(
        <ReactFlowProvider>
          <FileNode {...({ id: 'v', data: { filePath: '/p/corte.mov' } } as unknown as NodeProps)} />
        </ReactFlowProvider>,
      )
    })
    const clicar = () =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Abrir no sistema' }))
      })

    await clicar()
    expect(openInSystem).toHaveBeenCalledWith({ path: '/p/corte.mov' })
    expect(screen.getByRole('status').textContent).toBe('Arquivo aberto no sistema.')

    openInSystem.mockResolvedValueOnce({ ok: false, message: 'O sistema não conseguiu abrir o arquivo.' })
    await clicar()
    expect(screen.getByRole('status').textContent).toBe('O sistema não conseguiu abrir o arquivo.')
  })
})
