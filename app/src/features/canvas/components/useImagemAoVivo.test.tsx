// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarShimsDeLayout } from '../../shared/test-support/jsdom-shims'
import { MesaPane } from './MesaPane'

instalarShimsDeLayout()

/** Uma captura de mentira: a faixa avisa o fim como a de verdade. */
function capturaFalsa() {
  const faixa = Object.assign(new EventTarget(), { stop: vi.fn() })
  return { faixa, stream: { getTracks: () => [faixa], getVideoTracks: () => [faixa] } as unknown as MediaStream }
}

const availability = vi.fn(async (): Promise<{ available: boolean; picker?: boolean }> => ({ available: false }))
const liveChoose = vi.fn(async () => {})
const liveRaise = vi.fn(async () => ({ ok: false, message: 'Use o Alt+Tab.' }))
const getDisplayMedia = vi.fn()
let avisarTela: (event: { type: 'host-hidden' }) => void = () => {}
const windowDock = {
  availability,
  liveChoose,
  liveRaise,
  liveSources: async () => ({ ok: true, windows: [{ id: 'window:255:0', title: 'projeto.ts' }] }),
  onEvent: (callback: typeof avisarTela) => {
    avisarTela = callback
    return () => {}
  },
}

function Painel({ telaCheia = true, collapsed = false }: { telaCheia?: boolean; collapsed?: boolean }) {
  const nada = () => {}
  return (
    <MesaPane
      id="vazio:1"
      title="Painel vazio"
      empty
      telaCheia={telaCheia}
      solo={false}
      focused={false}
      collapsed={collapsed}
      zoomed={false}
      dragging={false}
      full={false}
      soloHeading={{ id: 't', expand: null, size: null, windowItems: null, viewItems: null, close: null }}
      onFocus={nada}
      onClosePane={nada}
      onToggleZoom={nada}
      onDragPane={nada}
      onShortcut={nada}
      onEscape={nada}
    />
  )
}

const assentar = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
const video = () => document.querySelector('video')
let visibilidade: DocumentVisibilityState = 'visible'

async function escolherOEditor() {
  await assentar()
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar janela ao vivo' }))
  await assentar()
  fireEvent.click(screen.getByRole('menuitem', { name: 'projeto.ts' }))
  await assentar()
}

async function mostrar() {
  const captura = capturaFalsa()
  getDisplayMedia.mockResolvedValueOnce(captura.stream)
  await escolherOEditor()
  return captura
}

beforeEach(() => {
  visibilidade = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibilidade })
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia } })
  window.felixo = { platform: 'linux', windowDock } as unknown as Window['felixo']
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('imagem ao vivo no painel vazio', () => {
  it('oferece onde não dá para encaixar, mostra sem som e o clique tenta trazer a janela', async () => {
    render(<Painel />)
    const { faixa } = await mostrar()
    expect(liveChoose).toHaveBeenCalledWith('window:255:0')
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: { frameRate: { max: 15 } }, audio: false })
    expect(video()?.muted).toBe(true)
    expect(screen.getByRole('group', { name: 'Janela projeto.ts, ao vivo' })).toBeTruthy()
    expect(faixa.stop).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Trazer a janela projeto.ts para a frente' }))
    await assentar()
    expect(liveRaise).toHaveBeenCalledWith('window:255:0')
    expect(screen.getByRole('status').textContent).toBe('Use o Alt+Tab.')
  })

  it.each([
    ['o botão Parar', () => fireEvent.click(screen.getByRole('button', { name: 'Parar imagem ao vivo' }))],
    ['o Felixo minimizado ou na bandeja', () => avisarTela({ type: 'host-hidden' })],
    [
      'a página escondida',
      () => {
        visibilidade = 'hidden'
        fireEvent(document, new Event('visibilitychange'))
      },
    ],
  ])('para a captura com %s e volta a oferecer', async (_caso, parar) => {
    render(<Painel />)
    const { faixa } = await mostrar()
    act(() => void parar())
    expect(faixa.stop).toHaveBeenCalled()
    expect(video()).toBeNull()
    await assentar()
    expect(screen.getByRole('button', { name: 'Mostrar janela ao vivo' })).toBeTruthy()
  })

  it('sair da tela cheia, recolher ou fechar o painel solta a captura', async () => {
    const tela = render(<Painel />)
    const naTelaCheia = await mostrar()
    tela.rerender(<Painel telaCheia={false} />)
    expect(naTelaCheia.faixa.stop).toHaveBeenCalled()
    tela.rerender(<Painel />)
    await assentar()
    expect(video()).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe('A imagem ao vivo parou.')

    const aoRecolher = await mostrar()
    tela.rerender(<Painel collapsed />)
    expect(aoRecolher.faixa.stop).toHaveBeenCalled()
    tela.rerender(<Painel />)

    const aoFechar = await mostrar()
    tela.unmount()
    expect(aoFechar.faixa.stop).toHaveBeenCalled()
  })

  it('janela fechada devolve o painel vazio, e a captura que chega tarde é solta', async () => {
    const tela = render(<Painel />)
    const { faixa } = await mostrar()
    act(() => void faixa.dispatchEvent(new Event('ended')))
    expect(video()).toBeNull()
    expect(screen.getByText('Painel vazio', { selector: 'p' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()

    const atrasada = capturaFalsa()
    let entregar: (stream: MediaStream) => void = () => {}
    getDisplayMedia.mockImplementationOnce(() => new Promise<MediaStream>((resolve) => (entregar = resolve)))
    await escolherOEditor()
    tela.unmount()
    await act(async () => entregar(atrasada.stream))
    expect(atrasada.faixa.stop).toHaveBeenCalled()
  })

  it('no seletor do sistema é um botão só, e cancelar explica', async () => {
    availability.mockResolvedValueOnce({ available: false, picker: true })
    getDisplayMedia.mockRejectedValueOnce(new DOMException('cancelado', 'NotAllowedError'))
    render(<Painel />)
    await assentar()
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar janela ao vivo' }))
    await assentar()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(liveChoose).toHaveBeenCalledWith(undefined)
    expect(screen.getByRole('alert').textContent).toMatch(/A imagem não começou/)
  })
})
