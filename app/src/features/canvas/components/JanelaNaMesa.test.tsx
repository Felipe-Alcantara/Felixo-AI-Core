// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarShimsDeLayout } from '../../shared/test-support/jsdom-shims'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { MesaPane } from './MesaPane'
import { cantoLivre, medirJanela, posicionarAvisos, soltarAusentes } from './janelas-encaixadas'

instalarShimsDeLayout()

const sync = vi.fn<(state: { windows: { id: string; rect: object | null }[]; shortcut: string }) => Promise<{ shortcutOk: boolean }>>()
const notify = vi.fn()
let avisarTela: (event: { type: 'closed'; id: string }) => void = () => {}

const windowDock = {
  availability: async () => ({ available: true }),
  list: async () => ({
    ok: true,
    windows: [
      { id: '1', title: 'projeto.ts', app: 'Visual Studio Code' },
      { id: '2', title: 'Prompt de Comando', app: 'cmd', unavailable: 'Aberta como administrador' },
    ],
  }),
  sync,
  onEvent: (callback: typeof avisarTela) => {
    avisarTela = callback
    return () => {}
  },
}

function Painel({ telaCheia = true, onAddBeside }: { telaCheia?: boolean; onAddBeside?: () => void }) {
  const nada = () => {}
  return (
    <MesaPane
      id="vazio:1"
      title="Painel vazio"
      empty
      telaCheia={telaCheia}
      solo={false}
      focused={false}
      collapsed={false}
      zoomed={false}
      dragging={false}
      full={false}
      soloHeading={{ id: 't', expand: null, size: null, windowItems: null, viewItems: null, close: null }}
      onFocus={nada}
      onClosePane={nada}
      onToggleZoom={nada}
      onDragPane={nada}
      onShortcut={nada}
      onAddBeside={onAddBeside}
      onEscape={nada}
    />
  )
}

/** Espera o envio agrupado (um por quadro) e as respostas das promessas. */
const assentar = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)))
const ultimoEnvio = () => sync.mock.calls.at(-1)?.[0]

async function encaixarOEditor() {
  await assentar()
  fireEvent.click(screen.getByRole('button', { name: 'Encaixar janela' }))
  await assentar()
  fireEvent.click(screen.getByRole('menuitem', { name: 'projeto.ts' }))
  await assentar()
}

beforeEach(() => {
  sync.mockResolvedValue({ shortcutOk: true })
  window.felixo = { platform: 'win32', windowDock, desktopAttention: { notify } } as unknown as Window['felixo']
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 10, y: 40, left: 10, top: 40, width: 600, height: 400, right: 610, bottom: 440 } as DOMRect)
})

afterEach(async () => {
  act(() => soltarAusentes([]))
  await assentar()
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  sync.mockReset()
  notify.mockReset()
  delete window.felixo
})

describe('janela de outro programa no painel vazio', () => {
  it('lista por programa, mostra o motivo de quem não dá e encaixa com o retângulo do painel', async () => {
    render(<Painel />)
    await assentar()
    fireEvent.click(screen.getByRole('button', { name: 'Encaixar janela' }))
    await assentar()
    expect(screen.getByRole('group', { name: 'Visual Studio Code' })).toBeTruthy()
    const admin = screen.getByRole('menuitem', { name: 'Prompt de Comando' })
    expect(admin.getAttribute('aria-disabled')).toBe('true')
    expect(admin.getAttribute('aria-description')).toBe('Aberta como administrador')

    fireEvent.click(screen.getByRole('menuitem', { name: 'projeto.ts' }))
    await assentar()
    expect(ultimoEnvio()).toEqual({ windows: [{ id: '1', rect: { x: 10, y: 40, width: 600, height: 400 } }], shortcut: 'Mod+Alt+Shift+M' })
    expect(screen.getByRole('heading', { name: 'projeto.ts' })).toBeTruthy()
    expect(screen.getByText(/Ctrl\+Alt\+Shift\+M/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Soltar janela' }))
    await assentar()
    expect(ultimoEnvio()?.windows).toEqual([])
    expect(screen.getByText('Painel vazio', { selector: 'p' })).toBeTruthy()
  })

  it('com a janela por cima do "+" do meio, o cabeçalho ganha o de dividir', async () => {
    const dividir = () => document.querySelector('[data-felixo-header-menu="dividir"]')
    render(<Painel onAddBeside={vi.fn()} />)
    expect(dividir()).toBeNull()
    await encaixarOEditor()
    expect(dividir()).toBeTruthy()
  })

  it('fora da tela cheia a encaixada minimiza e volta com ela', async () => {
    const tela = render(<Painel />)
    await encaixarOEditor()
    tela.rerender(<Painel telaCheia={false} />)
    await assentar()
    expect(ultimoEnvio()?.windows).toEqual([{ id: '1', rect: null }])
    tela.rerender(<Painel />)
    await assentar()
    expect(ultimoEnvio()?.windows[0].rect).not.toBeNull()
  })

  it('programa fechado devolve o painel vazio, e painel removido solta a janela', async () => {
    render(<Painel />)
    await encaixarOEditor()
    act(() => avisarTela({ type: 'closed', id: '1' }))
    await assentar()
    expect(screen.getByText('Painel vazio', { selector: 'p' })).toBeTruthy()

    await encaixarOEditor()
    act(() => soltarAusentes(['outro']))
    await assentar()
    expect(ultimoEnvio()?.windows).toEqual([])
  })

  it('na gaveta lateral só explica, com o texto do que o sistema oferece em tela cheia', () => {
    const tela = render(<Painel telaCheia={false} />)
    expect(screen.getByText(/Em tela cheia dá para encaixar/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Encaixar janela' })).toBeNull()
    window.felixo = { platform: 'linux', windowDock } as unknown as Window['felixo']
    tela.rerender(<Painel telaCheia={false} />)
    expect(screen.getByText(/Em tela cheia dá para encaixar ou ver ao vivo, aqui,/)).toBeTruthy()
  })

  it('no macOS só pede a Acessibilidade no clique, explica e passa a encaixar quando ela chega', async () => {
    let liberada = false
    const requestPermission = vi.fn(async () => ({ granted: liberada }))
    const openPermission = vi.fn(async () => {})
    const availability = async () => ({ available: liberada, accessibility: liberada })
    window.felixo = { platform: 'darwin', windowDock: { ...windowDock, availability, requestPermission, openPermission } } as unknown as Window['felixo']
    instalarLocalStorageEmMemoria()
    render(<Painel />)
    await assentar()
    expect(requestPermission).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: 'Mostrar janela ao vivo' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Encaixar janela' }))
    await assentar()
    expect(screen.getByRole('status').textContent).toMatch(/permissão de Acessibilidade\. Libere/)
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Ajustes do Sistema' }))
    expect(openPermission).toHaveBeenCalledTimes(1)

    // De volta dos Ajustes, o painel confere de novo sozinho.
    liberada = true
    act(() => void window.dispatchEvent(new Event('focus')))
    await assentar()
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Encaixar janela' }))
    await assentar()
    expect(screen.getByRole('menuitem', { name: 'projeto.ts' })).toBeTruthy()
  })

  it('no macOS diz que a permissão foi desligada quando ela já esteve liberada', async () => {
    instalarLocalStorageEmMemoria()
    localStorage.setItem('felixo.mesa.acessibilidade', '1')
    const requestPermission = vi.fn()
    const availability = async () => ({ available: false, accessibility: false })
    window.felixo = { platform: 'darwin', windowDock: { ...windowDock, availability, requestPermission } } as unknown as Window['felixo']
    render(<Painel />)
    await assentar()
    expect(screen.getByRole('status').textContent).toMatch(/desligada.*remova o Felixo AI Core da lista/s)
    expect(requestPermission).not.toHaveBeenCalled()
  })

  it('no GNOME sem a extensão explica, oferece instalar e passa a mandar entrar de novo', async () => {
    let instalada = false
    const availability = async () =>
      instalada
        ? { available: false, extension: 'inactive' as const, reason: 'Saia da sessão e entre de novo.' }
        : { available: false, extension: 'missing' as const, reason: 'Encaixar precisa de uma extensão.' }
    const gnomeExtension = vi.fn(async () => {
      instalada = true
      return { ok: true }
    })
    window.felixo = { platform: 'linux', windowDock: { ...windowDock, availability, gnomeExtension, liveSources: async () => ({ ok: true, windows: [] }) } } as unknown as Window['felixo']
    render(<Painel />)
    await assentar()
    expect(screen.getByText('Encaixar precisa de uma extensão.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mostrar janela ao vivo' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Instalar extensão do GNOME' }))
    await assentar()
    expect(gnomeExtension).toHaveBeenCalledWith('install')
    expect(screen.getByText('Saia da sessão e entre de novo.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remover extensão do GNOME' })).toBeTruthy()
  })

  it('o aviso vai para um canto livre e, sem canto, sai pelo sistema uma vez', () => {
    const tela = { width: 1200, height: 800 }
    const aviso = { width: 280, height: 120 }
    expect(cantoLivre([{ x: 600, y: 400, width: 600, height: 400 }], aviso, tela)).toBe('inferior-esquerdo')
    expect(cantoLivre([{ x: 0, y: 40, width: 1200, height: 760 }], aviso, tela)).toBeNull()

    const pilha = document.body.appendChild(document.createElement('div'))
    pilha.className = 'felixo-notice-stack'
    pilha.innerHTML = '<div><p>Atualização pronta</p><button>Fechar</button></div>'
    pilha.getBoundingClientRect = () => ({ width: 200, height: 100 }) as DOMRect
    vi.stubGlobal('innerWidth', 600)
    vi.stubGlobal('innerHeight', 400)
    medirJanela('vazio:2', { x: 0, y: 0, width: 600, height: 400 })
    posicionarAvisos(document)
    posicionarAvisos(document)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith({ title: 'Felixo AI Core', body: 'Atualização pronta', whileFocused: true })
    // Com canto livre a pilha é levada para ele; sem janela à vista, volta ao lugar de sempre.
    medirJanela('vazio:2', { x: 300, y: 0, width: 300, height: 400 })
    posicionarAvisos(document)
    expect(document.body.dataset.felixoAvisos).toBe('inferior-esquerdo')
    medirJanela('vazio:2', null)
    posicionarAvisos(document)
    expect(document.body.dataset.felixoAvisos).toBeUndefined()
    vi.unstubAllGlobals()
    pilha.remove()
  })
})
