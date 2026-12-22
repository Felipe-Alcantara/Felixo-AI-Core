// @vitest-environment jsdom
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileNode } from './FileNode'

afterEach(() => cleanup())

describe('Bloco de arquivo com áudio ou vídeo', () => {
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
