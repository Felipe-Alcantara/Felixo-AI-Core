// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useFileNodeDocument } from './useFileNodeDocument'

/** A ponte de arquivos: o observador do processo principal é um por arquivo, sem contagem. */
function ponte() {
  return {
    read: vi.fn().mockResolvedValue({ ok: true, content: '' }),
    resolve: vi.fn().mockResolvedValue({ ok: false }),
    watch: vi.fn().mockResolvedValue({ ok: true }),
    unwatch: vi.fn().mockResolvedValue({ ok: true }),
    onChanged: vi.fn(() => () => {}),
  }
}

describe('useFileNodeDocument', () => {
  afterEach(() => {
    cleanup()
    delete (window as { felixo?: unknown }).felixo
  })

  // O mesmo bloco é desenhado na principal e em cada tela extra do canvas.
  it.each([
    ['textFiles', { filePath: '/projeto/README.md' }],
    ['canvasFiles', { fileName: 'bloco.md' }],
  ])('fechar uma vista não desliga o observador das outras (%s)', (nome, fonte) => {
    const arquivos = ponte()
    ;(window as { felixo?: unknown }).felixo = { [nome]: arquivos }
    const principal = renderHook(() => useFileNodeDocument(fonte))
    const telaExtra = renderHook(() => useFileNodeDocument(fonte))

    telaExtra.unmount()
    expect(arquivos.unwatch).not.toHaveBeenCalled()

    principal.unmount()
    expect(arquivos.unwatch).toHaveBeenCalledTimes(1)
  })
})
