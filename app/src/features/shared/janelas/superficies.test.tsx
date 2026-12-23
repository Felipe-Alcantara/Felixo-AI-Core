// @vitest-environment jsdom
import { useState } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SuperficieDestacavel } from './SuperficieDestacavel'
import { useSuperficie } from './superficie-contexto'
import { eAtalhoDeDestacar, eAtalhoDeVoltar } from './atalhos-de-janela'
import {
  auxIdDaSuperficie,
  destacarSuperficie,
  devolverSuperficie,
  esquecerSuperficiesSem,
  ESPERA_PARA_ESQUECER_MS,
  marcarPorCima,
  recarregarSuperficiesParaTeste,
  superficiesDestacadas,
} from './superficies'
import { instalarLocalStorageEmMemoria } from '../test-support/jsdom-storage'

function janelaFalsa() {
  const doc = document.implementation.createHTMLDocument('aux')
  const ouvintes = new Map<string, () => void>()
  const win = {
    document: doc,
    closed: false,
    focus: vi.fn(),
    navigator: { clipboard: { writeText: vi.fn() } },
    addEventListener: (tipo: string, fn: () => void) => ouvintes.set(tipo, fn),
    removeEventListener: (tipo: string) => ouvintes.delete(tipo),
    close: vi.fn(() => {
      win.closed = true
      ouvintes.get('pagehide')?.()
    }),
    // A ordem do navegador: `beforeunload` com a página viva, depois `pagehide`.
    fecharPeloX: () => {
      ouvintes.get('beforeunload')?.()
      ouvintes.get('pagehide')?.()
    },
  }
  return win
}

function Conteudo() {
  const [texto, setTexto] = useState('')
  const superficie = useSuperficie()
  return (
    <div>
      <input aria-label="campo" value={texto} onChange={(event) => setTexto(event.target.value)} />
      <button type="button" onClick={superficie?.destacar}>
        destacar
      </button>
    </div>
  )
}

const memoria = () => JSON.parse(localStorage.getItem('felixo.canvas.superficies-destacadas') ?? '[]')

beforeEach(() => {
  vi.useFakeTimers()
  instalarLocalStorageEmMemoria()
  recarregarSuperficiesParaTeste()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('registro das destacadas', () => {
  it('lembra quem está destacado e o "por cima", e ignora lixo salvo', () => {
    destacarSuperficie('tool:agentUsage')
    marcarPorCima('tool:agentUsage', true)
    expect(memoria()).toEqual([{ id: 'tool:agentUsage', porCima: true }])
    devolverSuperficie('tool:agentUsage')
    expect(memoria()).toEqual([])
    localStorage.setItem('felixo.canvas.superficies-destacadas', '[{"id":""},5,{"id":"minimap"}]')
    recarregarSuperficiesParaTeste()
    expect(superficiesDestacadas()).toEqual([{ id: 'minimap', porCima: false }])
  })

  it('o X só esquece depois de um tempo: sair do app não apaga a lembrança', () => {
    destacarSuperficie('node:1')
    devolverSuperficie('node:1', { peloX: true })
    expect(superficiesDestacadas()).toEqual([])
    expect(memoria()).toHaveLength(1)
    vi.advanceTimersByTime(ESPERA_PARA_ESQUECER_MS)
    expect(memoria()).toEqual([])
  })

  it('esquece o bloco que não existe mais e deixa o resto', () => {
    destacarSuperficie('node:sumiu')
    destacarSuperficie('node:fica')
    destacarSuperficie('minimap')
    esquecerSuperficiesSem(new Set(['fica']))
    expect(superficiesDestacadas().map((item) => item.id)).toEqual(['node:fica', 'minimap'])
  })

  it('o id da janela cabe no formato aceito pelo processo principal e não colide', () => {
    const longo = 'node:0f8e3c1a-9b7d-4e2f-8a6c-1234567890ab'
    for (const id of [longo, `${longo}x`, 'tool:agentUsage', 'minimap', 'node:Ação']) {
      expect(auxIdDaSuperficie(id)).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/)
    }
    expect(auxIdDaSuperficie(longo)).not.toBe(auxIdDaSuperficie(`${longo}x`))
  })
})

describe('atalhos', () => {
  const tecla = (key: string, extra: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...extra }) as KeyboardEvent

  it('Ctrl/⌘+W volta ao canvas; no terminal o Ctrl+W continua sendo do shell', () => {
    expect(eAtalhoDeVoltar(tecla('w', { ctrlKey: true }))).toBe(true)
    expect(eAtalhoDeVoltar(tecla('w', { metaKey: true }))).toBe(true)
    expect(eAtalhoDeVoltar(tecla('w', { ctrlKey: true }), { terminal: true })).toBe(false)
    expect(eAtalhoDeVoltar(tecla('W', { ctrlKey: true, shiftKey: true }), { terminal: true })).toBe(true)
    expect(eAtalhoDeVoltar(tecla('w', { metaKey: true }), { terminal: true })).toBe(true)
    expect(eAtalhoDeVoltar(tecla('w'))).toBe(false)
  })

  it('Ctrl/⌘+Shift+O destaca', () => {
    expect(eAtalhoDeDestacar(tecla('O', { ctrlKey: true, shiftKey: true }))).toBe(true)
    expect(eAtalhoDeDestacar(tecla('o', { metaKey: true, shiftKey: true }))).toBe(true)
    expect(eAtalhoDeDestacar(tecla('o', { ctrlKey: true }))).toBe(false)
  })
})

describe('SuperficieDestacavel', () => {
  const montar = () => {
    const janela = janelaFalsa()
    const abrir = vi.fn(() => janela as unknown as Window)
    const tela = render(
      <SuperficieDestacavel id="tool:x" titulo="Painel X" abrir={abrir}>
        <Conteudo />
      </SuperficieDestacavel>,
    )
    return { janela, abrir, tela }
  }

  it('leva o conteúdo para a janela e traz de volta sem perder o estado', () => {
    const { janela, tela } = montar()
    const campo = tela.getByLabelText('campo') as HTMLInputElement
    fireEvent.change(campo, { target: { value: 'digitado' } })
    const focar = vi.spyOn(HTMLElement.prototype, 'focus')
    fireEvent.click(tela.getByText('destacar'))
    act(() => vi.runOnlyPendingTimers())
    expect(janela.document.body.contains(campo)).toBe(true)
    expect(janela.document.title).toBe('Painel X')
    // O foco vai para o conteúdo, não para a barra da janela (o documento do teste não move o activeElement).
    expect(focar.mock.contexts).toEqual([campo])
    expect(campo.value).toBe('digitado')
    const voltar = [...janela.document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Voltar ao canvas')!
    act(() => {
      voltar.click()
    })
    expect(tela.container.contains(campo)).toBe(true)
    expect(campo.value).toBe('digitado')
    expect(janela.close).toHaveBeenCalled()
    expect(superficiesDestacadas()).toEqual([])
  })

  it('fechar pelo X devolve o conteúdo', () => {
    const { janela, tela } = montar()
    fireEvent.click(tela.getByText('destacar'))
    act(() => vi.runOnlyPendingTimers())
    act(() => janela.fecharPeloX())
    expect(tela.container.contains(tela.getByLabelText('campo'))).toBe(true)
    expect(superficiesDestacadas()).toEqual([])
  })

  it('ao reabrir, o "Manter por cima" lembrado é pedido com a janela já aberta', () => {
    const abrir = vi.fn(() => janelaFalsa() as unknown as Window)
    const pedidos: [boolean, number][] = []
    vi.stubGlobal('felixo', {
      auxWindows: {
        capabilities: () => Promise.resolve({ onTop: true, motivo: '' }),
        // O processo principal só aplica a uma janela que já existe: conta quantas tinham sido abertas.
        setOnTop: (_id: string, onTop: boolean) => Promise.resolve(Boolean(pedidos.push([onTop, abrir.mock.calls.length]))),
      },
    })
    destacarSuperficie('tool:x')
    marcarPorCima('tool:x', true)
    render(
      <SuperficieDestacavel id="tool:x" titulo="X" abrir={abrir}>
        <Conteudo />
      </SuperficieDestacavel>,
    )
    act(() => vi.runOnlyPendingTimers())
    expect(pedidos).toEqual([[true, 1]])
    vi.unstubAllGlobals()
  })

  it('janela negada devolve o conteúdo; desmontar fecha a janela e mantém a lembrança', () => {
    const negada = render(
      <SuperficieDestacavel id="tool:y" titulo="Y" abrir={() => null}>
        <Conteudo />
      </SuperficieDestacavel>,
    )
    fireEvent.click(negada.getByText('destacar'))
    act(() => vi.runOnlyPendingTimers())
    expect(superficiesDestacadas()).toEqual([])
    expect(negada.container.querySelector('input')).toBeTruthy()
    negada.unmount()

    const { janela, tela } = montar()
    fireEvent.click(tela.getByText('destacar'))
    act(() => vi.runOnlyPendingTimers())
    tela.unmount()
    expect(janela.close).toHaveBeenCalled()
    expect(memoria()).toEqual([{ id: 'tool:x', porCima: false }])
  })

  it('tira o <webview> antes de mover, de fechar a janela e de o app recarregar', () => {
    // O histórico é lido com o <webview> ainda no lugar: depois disso o guest já não existe.
    const guardados: boolean[] = []
    let pagina: Element
    vi.stubGlobal('felixo', { webviewHistory: { keep: () => guardados.push(pagina.isConnected) } })
    const comPagina = (elemento: HTMLDivElement | null) => {
      if (!elemento || elemento.querySelector('webview')) return
      pagina = elemento.appendChild(Object.assign(document.createElement('webview'), { getWebContentsId: () => 42 }))
    }
    const janela = janelaFalsa()
    const tela = render(
      <SuperficieDestacavel id="node:web2" titulo="Web" abrir={() => janela as unknown as Window}>
        <Conteudo />
        <div ref={comPagina} />
      </SuperficieDestacavel>,
    )
    const encaixe = tela.container.querySelector('webview')!.parentElement as HTMLDivElement
    const paginas = () => encaixe.querySelectorAll('webview').length
    fireEvent.click(tela.getByText('destacar'))
    act(() => vi.runOnlyPendingTimers())
    expect(paginas()).toBe(0)
    expect(guardados).toEqual([true])
    comPagina(encaixe)
    // Recarregar a interface: a principal avisa antes, e a página sai junto.
    window.dispatchEvent(new Event('beforeunload'))
    expect(paginas()).toBe(0)
    expect(guardados).toEqual([true])
    comPagina(encaixe)
    act(() => janela.fecharPeloX())
    expect(paginas()).toBe(0)
    expect(guardados).toEqual([true, true])
    // De volta ao canvas, recarregar não mexe em página que não está em janela.
    comPagina(encaixe)
    window.dispatchEvent(new Event('beforeunload'))
    expect(paginas()).toBe(1)
  })

  it('pede confirmação quando mover perde algo, e desiste se a pessoa negar', () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const tela = render(
      <SuperficieDestacavel id="node:web" titulo="Web" aviso="A página vai recarregar." abrir={() => janelaFalsa() as unknown as Window}>
        <Conteudo />
      </SuperficieDestacavel>,
    )
    fireEvent.click(tela.getByText('destacar'))
    expect(confirmar).toHaveBeenCalledWith('A página vai recarregar.')
    expect(superficiesDestacadas()).toEqual([])
  })
})
