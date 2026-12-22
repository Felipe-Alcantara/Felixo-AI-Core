// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerWebpageOpener } from '../../../shared/links/link-chooser-store'
import { acompanharPrevia, usePreviaDoRemotion } from '../../hooks/usePreviaDoRemotion'
import { RemotionProjeto } from './RemotionProjeto'

function montar(estado: Record<string, unknown> = {}) {
  const api = {
    estado: vi.fn(async (): Promise<Record<string, unknown>> => ({ ok: true, pasta: null, renderiza: true, criando: false, studio: null, ...estado })),
    criar: vi.fn(async () => ({ ok: true, pasta: '/videos/video-remotion', message: 'Remotion pronto.' })),
    cancelar: vi.fn(async () => ({ ok: true })),
    abrirStudio: vi.fn(async () => ({ ok: true, url: 'http://127.0.0.1:3000' })),
    pararStudio: vi.fn(async () => ({ ok: true })),
    abrirPasta: vi.fn(async () => ({ ok: true })),
    onProgresso: vi.fn(() => () => {}),
  }
  window.felixo = { remotion: api } as unknown as typeof window.felixo
  return api
}

const clicar = async (elemento: HTMLElement) => {
  await act(async () => {
    fireEvent.click(elemento)
  })
}

describe('projeto de vídeo do Remotion', () => {
  afterEach(() => {
    cleanup()
    acompanharPrevia(null)
    delete window.felixo
  })

  it('pergunta a licença antes de criar, com o preço e o link para empresa maior', async () => {
    const api = montar()
    await act(async () => void render(<RemotionProjeto />))
    const criar = screen.getByRole('button', { name: 'Escolher pasta e criar projeto' })

    expect((criar as HTMLButtonElement).disabled).toBe(true)
    await clicar(screen.getByRole('radio', { name: 'Sim' }))
    expect(screen.getByRole('link', { name: 'Ver preços e comprar' }).getAttribute('href')).toBe('https://www.remotion.pro/license')
    await clicar(criar)

    expect(api.criar).toHaveBeenCalledWith(true)
    expect(screen.getByRole('status').textContent).toBe('Remotion pronto.')
  })

  it('abre a prévia num bloco Página Web', async () => {
    montar({ pasta: '/videos/video-remotion' })
    const abrirPagina = vi.fn(() => ({ id: 'bloco' }))
    const desregistrar = registerWebpageOpener(abrirPagina)
    await act(async () => void render(<RemotionProjeto />))

    await clicar(screen.getByRole('button', { name: 'Abrir prévia no canvas' }))

    expect(abrirPagina).toHaveBeenCalledWith('http://127.0.0.1:3000')
    desregistrar()
  })

  it('reaberta durante a criação, percebe sozinha quando o projeto fica pronto', async () => {
    vi.useFakeTimers()
    try {
      const api = montar({ criando: true })
      await act(async () => void render(<RemotionProjeto />))
      expect(screen.getByRole('progressbar')).toBeTruthy()

      api.estado.mockResolvedValue({ ok: true, pasta: '/videos/video-remotion', renderiza: true, criando: false, studio: null })
      await act(async () => void (await vi.advanceTimersByTimeAsync(2000)))

      expect(screen.queryByRole('progressbar')).toBeNull()
      expect((screen.getByRole('button', { name: 'Abrir prévia no canvas' }) as HTMLButtonElement).disabled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('no Windows ARM só avisa que não renderiza', async () => {
    montar({ renderiza: false })
    await act(async () => void render(<RemotionProjeto />))

    expect(screen.getByText(/não renderiza/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('encerra o Studio quando o último bloco da prévia sai do canvas', () => {
    const api = montar()
    const bloco = (url: string) => ({ type: 'webpage', data: { url } })
    acompanharPrevia('http://127.0.0.1:3000')
    const { rerender } = renderHook(({ nodes }) => usePreviaDoRemotion(nodes), { initialProps: { nodes: [bloco('https://exemplo.org')] } })
    // Antes de o bloco nascer não há o que encerrar.
    expect(api.pararStudio).not.toHaveBeenCalled()

    rerender({ nodes: [bloco('http://127.0.0.1:3000/Titulo'), bloco('http://127.0.0.1:3000')] })
    rerender({ nodes: [bloco('http://127.0.0.1:3000')] })
    expect(api.pararStudio).not.toHaveBeenCalled()
    rerender({ nodes: [bloco('https://exemplo.org')] })

    expect(api.pararStudio).toHaveBeenCalledOnce()
  })
})
