// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const estado = vi.hoisted(() => ({
  store: {
    restart: vi.fn(),
    getTranscript: vi.fn(() => ({ text: 'historico', screenOnly: false })),
    getShellHistory: vi.fn(() => ({ text: '' })),
    fit: vi.fn(),
    moveTo: vi.fn<(id: string, container: HTMLElement) => boolean>(() => true),
    focus: vi.fn(),
    copy: vi.fn(async () => ''),
    release: vi.fn(),
    getSearch: vi.fn(() => ({
      run: vi.fn(() => ({ current: 1, total: 2, capped: false })),
      close: vi.fn(),
    })),
  },
  snapshot: { activity: 'idle', generation: 1 } as Record<string, unknown> | undefined,
  reportDrawerWidth: vi.fn(),
  reportSurfaceDrag: vi.fn(),
  larguraDaGaveta: undefined as number | undefined,
}))

// Sessão, superfícies e xterm vivem em outros arquivos: o teste olha só os controles da gaveta.
vi.mock('../terminal/terminal-session-context', () => ({
  useTerminalSessions: () => estado.store,
  useSessionSnapshot: () => estado.snapshot,
}))
vi.mock('../hooks/canvas-surfaces-context', () => ({
  useCanvasSurfaces: () => ({ occupancy: { panel: 0, drawer: estado.larguraDaGaveta ?? 480, toolbar: 288, inspector: 0 }, reportDrawerWidth: estado.reportDrawerWidth, reportSurfaceDrag: estado.reportSurfaceDrag, viewport: { width: 1280, height: 800 } }),
}))
vi.mock('./terminal-fit-lifecycle', () => ({ attachTerminalFitLifecycle: () => () => {} }))
vi.mock('./TerminalArchivePanel', () => ({
  TerminalArchivePanel: ({ ptySessionId, onClose }: { ptySessionId: string; onClose: () => void }) => (
    <div role="region" aria-label="Histórico arquivado do terminal" data-pty={ptySessionId}>
      <button type="button" onClick={onClose}>Voltar ao terminal</button>
    </div>
  ),
}))

import { TerminalDrawer, type TerminalDrawerPane } from './TerminalDrawer'
import { TERMINAL_RESTART_WAITING_CLI_VERSION } from '../services/terminal-resume-banner'
import { janelasLembradas, lembrarJanela, prepararReabertura, reiniciarReaberturaParaTeste } from './detached-windows-memory'
import { fecharJanelaDoTerminal } from './terminal-detach'
import { pedirTelaCheia } from './janelas-encaixadas'
import { presetMosaic } from './terminal-mosaic'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { instalarShimsDeLayout } from '../../shared/test-support/jsdom-shims'

instalarShimsDeLayout()

function painel(extra: Partial<TerminalDrawerPane> = {}): TerminalDrawerPane {
  return { sessionId: 'no-1', title: 'Agente', ...extra }
}

const acoes = () => ({
  onFocusPane: vi.fn(),
  onSwapPanes: vi.fn(),
  onClosePane: vi.fn(),
  onLayoutChange: vi.fn(),
  onToggleZoom: vi.fn(),
  onClose: vi.fn(),
})

function montar(pane: TerminalDrawerPane = painel()) {
  const props = acoes()
  render(<TerminalDrawer panes={[pane]} focusedId={pane.sessionId} layout="colunas" zoomed={false} {...props} />)
  return props
}

async function clicar(nome: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: nome }))
  })
  await act(async () => {
    await Promise.resolve()
  })
}

const MENU = 'Mais opções do terminal'

/** A opção do menu "⋯" que está aberto, qualquer que seja o papel dela (comum, liga e desliga, escolha). */
const opcao = (nome: string) => document.querySelector<HTMLElement>(`[role^="menuitem"][aria-label="${nome}"]`)

/** Abre o menu "⋯" e escolhe a opção: o caminho de quem usa a gaveta. */
async function escolher(nome: string, menu = MENU) {
  await clicar(menu)
  const item = opcao(nome)
  if (!item) throw new Error(`"${nome}" não está no menu`)
  await act(async () => {
    fireEvent.click(item)
  })
  await act(async () => {
    await Promise.resolve()
  })
  expect(screen.queryByRole('menu')).toBeNull()
}

/** Lê uma opção do menu sem escolher nada. */
async function lerOpcao<T>(nome: string, ler: (item: HTMLElement | null) => T, menu = MENU): Promise<T> {
  await clicar(menu)
  const lido = ler(opcao(nome))
  await clicar(menu)
  return lido
}

describe('TerminalDrawer (controles)', () => {
  let storage: Storage
  beforeEach(() => {
    storage = instalarLocalStorageEmMemoria()
    Object.values(estado.store).forEach((fn) => fn.mockClear())
    estado.reportDrawerWidth.mockClear()
    estado.snapshot = { activity: 'idle', generation: 1 }
  })
  afterEach(() => cleanup())

  it('Reiniciar fica indisponível, com o motivo, enquanto a versão da CLI não chega', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onRestart = vi.fn()
    montar(painel({ onRestart, restartUnavailable: TERMINAL_RESTART_WAITING_CLI_VERSION() }))

    await clicar(MENU)
    const item = opcao('Reiniciar terminal')!
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(item.textContent).toContain(TERMINAL_RESTART_WAITING_CLI_VERSION())
    await act(async () => {
      fireEvent.click(item)
    })

    expect(confirmar).not.toHaveBeenCalled()
    expect(onRestart).not.toHaveBeenCalled()
    confirmar.mockRestore()
  })

  it.each(['exited', 'error'])('processo "%s" avisa no painel, e Reiniciar relança e devolve o foco', async (activity) => {
    const onRestart = vi.fn()
    estado.snapshot = { activity, generation: 1 }
    montar(painel({ onRestart }))
    expect(screen.getByText('Este terminal encerrou.')).toBeTruthy()
    estado.store.focus.mockClear()

    await clicar('Reiniciar')
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })

    expect(onRestart).toHaveBeenCalledTimes(1)
    expect(estado.store.focus).toHaveBeenCalledWith('no-1')
  })

  describe('foco quando a sessão nasce depois da gaveta', () => {
    const gaveta = () => <TerminalDrawer panes={[painel()]} focusedId="no-1" layout="colunas" zoomed={false} {...acoes()} />
    const nascer = (rerender: (ui: React.ReactElement) => void) => {
      estado.store.focus.mockClear()
      estado.snapshot = { activity: 'idle', generation: 1 }
      rerender(gaveta())
    }

    it('vai para o terminal assim que ele existe', () => {
      estado.snapshot = undefined
      const { rerender } = render(gaveta())
      nascer(rerender)
      expect(estado.store.focus).toHaveBeenCalledWith('no-1')
    })

    it('não é tirado de onde a pessoa já o levou', () => {
      const busca = document.body.appendChild(document.createElement('input'))
      try {
        estado.snapshot = undefined
        const { rerender } = render(gaveta())
        busca.focus()
        nascer(rerender)
        expect(estado.store.focus).not.toHaveBeenCalled()
      } finally {
        busca.remove()
      }
    })
  })

  it('o Reiniciar do aviso respeita a opção indisponível', async () => {
    const onRestart = vi.fn()
    estado.snapshot = { activity: 'exited', generation: 1 }
    montar(painel({ onRestart, restartUnavailable: TERMINAL_RESTART_WAITING_CLI_VERSION() }))

    expect(screen.getByRole('button', { name: 'Reiniciar' }).getAttribute('aria-disabled')).toBe('true')
    await clicar('Reiniciar')

    expect(onRestart).not.toHaveBeenCalled()
  })

  it('agente trabalhando não mostra o aviso de encerrado', () => {
    estado.snapshot = { activity: 'working', generation: 1 }
    montar()

    expect(screen.queryByText('Este terminal encerrou.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reiniciar' })).toBeNull()
  })

  describe('Abrir em outra janela', () => {
    function janelaFalsa() {
      class Observador {
        observe() {}
        disconnect() {}
      }
      const ouvintes = new Map<string, Set<() => void>>()
      return {
        document: document.implementation.createHTMLDocument('aux'),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
        ResizeObserver: Observador,
        focus: vi.fn(),
        close: vi.fn(),
        addEventListener: (nome: string, fn: () => void) => {
          if (!ouvintes.has(nome)) ouvintes.set(nome, new Set())
          ouvintes.get(nome)?.add(fn)
        },
        removeEventListener: (nome: string, fn: () => void) => ouvintes.get(nome)?.delete(fn),
        emitir: (nome: string) => ouvintes.get(nome)?.forEach((fn) => fn()),
      }
    }

    afterEach(() => {
      // A janela vive além do painel: o teste seguinte começa sem nenhuma aberta.
      fecharJanelaDoTerminal('no-1')
      vi.restoreAllMocks()
    })

    it('destaca o terminal: avisa no painel, e Trazer de volta devolve o xterm e fecha a janela', async () => {
      const janela = janelaFalsa()
      const abrir = vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window)
      montar()

      await escolher('Abrir em outra janela')

      expect(abrir).toHaveBeenCalledWith('about:blank', 'felixo-aux-t-no-1')
      expect(screen.getByText('Este terminal está em outra janela.')).toBeTruthy()
      // Com o terminal fora, abrir de novo não vale: a opção diz o motivo e não age.
      expect(await lerOpcao('Abrir em outra janela', (item) => [item?.getAttribute('aria-disabled'), item?.textContent])).toEqual([
        'true',
        expect.stringContaining('Já está em outra janela'),
      ])

      await clicar('Trazer de volta')

      // A ida é o encaixe na janela (attach); a volta leva o xterm ao painel, no documento principal.
      expect(estado.store.moveTo).toHaveBeenCalledTimes(1)
      expect(estado.store.moveTo.mock.calls[0][1].ownerDocument).toBe(document)
      expect(janela.close).toHaveBeenCalledTimes(1)
      expect(screen.queryByText('Este terminal está em outra janela.')).toBeNull()
      expect(await lerOpcao('Abrir em outra janela', (item) => item?.getAttribute('aria-disabled'))).toBeNull()
    })

    it('fechar a janela pelo X devolve o terminal ao painel sozinho', async () => {
      const janela = janelaFalsa()
      vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window)
      montar()
      await escolher('Abrir em outra janela')

      await act(async () => {
        janela.emitir('pagehide')
      })

      expect(estado.store.moveTo).toHaveBeenCalledWith('no-1', expect.any(HTMLElement))
      expect(screen.queryByText('Este terminal está em outra janela.')).toBeNull()
    })

    it('picture-in-picture abre a janela pip-<sessão> e o botão do cabeçalho vira Trazer de volta', async () => {
      const janela = janelaFalsa()
      const abrir = vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window)
      montar()

      await escolher('Picture-in-picture')

      expect(abrir).toHaveBeenCalledWith('about:blank', 'felixo-aux-pip-no-1')
      expect(screen.getByText('Este terminal está em picture-in-picture.')).toBeTruthy()
      await clicar(MENU)
      await act(async () => {
        fireEvent.click(opcao('Picture-in-picture')!)
      })
      expect(opcao('Picture-in-picture')?.textContent).toContain('Já está em picture-in-picture')
      expect(abrir).toHaveBeenCalledTimes(1)
      await clicar(MENU)

      await clicar('Trazer o terminal de volta')

      expect(janela.close).toHaveBeenCalledTimes(1)
      expect(await lerOpcao('Picture-in-picture', (item) => item?.getAttribute('aria-disabled'))).toBeNull()
    })

    it('no Wayland, o painel diz que o picture-in-picture não fica por cima; a janela comum já diz na barra dela', async () => {
      const motivo = 'No Wayland o sistema não deixa o app manter uma janela por cima.'
      const comFelixo = window as unknown as { felixo?: unknown }
      const antes = comFelixo.felixo
      comFelixo.felixo = { auxWindows: { capabilities: async () => ({ onTop: false, motivo }), setOnTop: async () => false } }
      try {
        vi.spyOn(window, 'open').mockImplementation(() => janelaFalsa() as unknown as Window)
        montar()

        await escolher('Picture-in-picture')
        expect(screen.getByText(motivo)).toBeTruthy()

        await clicar('Trazer de volta')
        await escolher('Abrir em outra janela')
        expect(screen.queryByText(motivo)).toBeNull()
      } finally {
        fecharJanelaDoTerminal('no-1')
        comFelixo.felixo = antes
      }
    })

    it('janela negada pelo sistema: o terminal fica no painel', async () => {
      vi.spyOn(window, 'open').mockReturnValue(null)
      montar()

      await escolher('Abrir em outra janela')

      expect(screen.queryByText('Este terminal está em outra janela.')).toBeNull()
      expect(estado.store.moveTo).not.toHaveBeenCalled()
    })

    // Medido no app em 21/12/2026: clicar no canvas (gaveta sem fixar), dar zoom em outro painel ou trocar o
    // agente do painel fechava o picture-in-picture, que existe justamente para ficar à vista sem a gaveta.
    it('a janela sobrevive ao painel: gaveta fechada não a fecha, e o painel que volta mostra que ela está aberta', async () => {
      const janela = janelaFalsa()
      vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window)
      montar()
      await escolher('Picture-in-picture')

      cleanup()

      expect(janela.close).not.toHaveBeenCalled()
      expect(estado.store.release).not.toHaveBeenCalled()
      expect(estado.store.moveTo).not.toHaveBeenCalled()

      // A gaveta abre de novo com o mesmo agente: o terminal continua na janela, e o painel sabe.
      montar()
      expect(screen.getByText('Este terminal está em picture-in-picture.')).toBeTruthy()
      await clicar('Trazer o terminal de volta')
      expect(estado.store.moveTo).toHaveBeenCalledTimes(1)
      expect(estado.store.moveTo.mock.calls[0][1].ownerDocument).toBe(document)
      expect(janela.close).toHaveBeenCalledTimes(1)
    })

    it('sem painel, o X da janela tira o xterm dela (fica solto) em vez de mover para um painel que não existe', async () => {
      const janela = janelaFalsa()
      vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window)
      montar()
      await escolher('Picture-in-picture')
      cleanup()

      await act(async () => {
        janela.emitir('pagehide')
      })

      expect(estado.store.release).toHaveBeenCalledWith('no-1')
      expect(estado.store.moveTo).not.toHaveBeenCalled()
    })

    describe('reabrir a janela da execução anterior', () => {
      const proximoQuadro = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 10))))
      const prepararMemoria = (modo: 'janela' | 'pip') => {
        reiniciarReaberturaParaTeste()
        lembrarJanela('no-1', modo)
        prepararReabertura(new Set(['no-1']))
      }
      afterEach(() => {
        estado.snapshot = { activity: 'idle', generation: 1 }
        reiniciarReaberturaParaTeste()
      })

      it('o painel destaca o terminal sozinho, no modo em que estava, uma vez só', async () => {
        const janela = janelaFalsa()
        const abrir = vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window)
        prepararMemoria('pip')

        montar()
        await proximoQuadro()

        expect(abrir).toHaveBeenCalledTimes(1)
        expect(abrir).toHaveBeenCalledWith('about:blank', 'felixo-aux-pip-no-1')
        expect(screen.getByText('Este terminal está em picture-in-picture.')).toBeTruthy()
        expect(janelasLembradas()).toEqual([{ sessionId: 'no-1', modo: 'pip' }])
      })

      it('espera o terminal existir: agente aguardando a retomada não ganha janela vazia', async () => {
        const abrir = vi.spyOn(window, 'open').mockReturnValue(janelaFalsa() as unknown as Window)
        prepararMemoria('janela')
        estado.snapshot = undefined

        montar()
        await proximoQuadro()

        expect(abrir).not.toHaveBeenCalled()
      })

      it('sem nada lembrado, nenhum painel abre janela sozinho', async () => {
        const abrir = vi.spyOn(window, 'open').mockReturnValue(janelaFalsa() as unknown as Window)
        reiniciarReaberturaParaTeste()

        montar()
        await proximoQuadro()

        expect(abrir).not.toHaveBeenCalled()
      })
    })
  })

  describe('Mosaico', () => {
    function montarMosaico(ids: string[], preset: 'colunas' | 'grade' = 'colunas', extra: Record<string, unknown> = {}) {
      const props = {
        onFocusPane: vi.fn(),
        onSwapPanes: vi.fn(),
        onClosePane: vi.fn(),
        onLayoutChange: vi.fn(),
        onToggleZoom: vi.fn(),
        onClose: vi.fn(),
        onResizeSplit: vi.fn(),
        onAddPane: vi.fn(),
        onMovePane: vi.fn(),
        ...extra,
      }
      render(
        <TerminalDrawer
          panes={ids.map((id) => painel({ sessionId: id, title: `Agente ${id}` }))}
          tree={presetMosaic(ids, preset)!}
          focusedId={ids[0]}
          layout={preset}
          zoomed={false}
          addablePanes={[{ id: 'z', title: 'Agente z' }, { id: 'y', title: 'Agente y' }]}
          {...props}
        />,
      )
      return props
    }
    const clicarNoPainel = (id: string, nome: string) =>
      act(async () => {
        fireEvent.click(document.querySelector(`[data-felixo-pane-drag="${id}"] [aria-label="${nome}"]`)!)
      })
    const caixa = (id: string) => (document.querySelector(`[data-felixo-mosaic-pane="${id}"]`) as HTMLElement).style

    it('cada agente ocupa o seu retângulo do mosaico, em porcentagem, sem célula vazia', () => {
      montarMosaico(['a', 'b'], 'colunas')
      expect(caixa('a')).toMatchObject({ left: '0%', top: '0%', width: '50%', height: '100%' })
      expect(caixa('b')).toMatchObject({ left: '50%', top: '0%', width: '50%', height: '100%' })
      cleanup()

      montarMosaico(['a', 'b', 'c'], 'grade')
      // Grade com 3: dois em cima e o terceiro na linha de baixo inteira.
      expect(caixa('a')).toMatchObject({ width: '50%', height: '50%' })
      expect(caixa('c')).toMatchObject({ left: '0%', top: '50%', width: '100%', height: '50%' })
    })

    it('a divisória tem nome e o teclado grava a nova proporção (5%, Shift 15%, Home ao meio)', () => {
      const props = montarMosaico(['a', 'b'])
      const divisoria = screen.getByRole('separator', { name: 'Redimensionar entre Agente a e Agente b' })
      expect(divisoria.getAttribute('aria-valuenow')).toBe('50')

      fireEvent.keyDown(divisoria, { key: 'ArrowRight' })
      expect(props.onResizeSplit).toHaveBeenLastCalledWith('', 0.55)
      fireEvent.keyDown(divisoria, { key: 'ArrowLeft', shiftKey: true })
      expect(props.onResizeSplit.mock.lastCall?.[1]).toBeCloseTo(0.35)
      fireEvent.keyDown(divisoria, { key: 'Home' })
      expect(props.onResizeSplit).toHaveBeenLastCalledWith('', 0.5)
      // A seta da outra direção não é desta divisória (lado a lado: só esquerda e direita).
      props.onResizeSplit.mockClear()
      fireEvent.keyDown(divisoria, { key: 'ArrowDown' })
      expect(props.onResizeSplit).not.toHaveBeenCalled()
    })

    it('o + do painel lista os agentes fora da gaveta e o escolhido divide aquele painel', async () => {
      const props = montarMosaico(['a', 'b'])
      const mais = screen.getAllByRole('button', { name: 'Abrir outro bloco ao lado deste' })
      expect(mais).toHaveLength(2)

      await act(async () => {
        fireEvent.click(mais[1])
      })
      const opcoes = screen.getAllByRole('menuitem')
      // Em ordem alfabética.
      expect(opcoes.map((opcao) => opcao.textContent)).toEqual(['Agente y', 'Agente z'])

      await act(async () => {
        fireEvent.click(opcoes[1])
      })
      expect(props.onAddPane).toHaveBeenCalledWith('z', 'b', expect.objectContaining({ x: 0, y: 0 }))
      expect(screen.queryByRole('menu')).toBeNull()
    })

    it('o menu do + fecha com Esc e devolve o foco ao botão', async () => {
      montarMosaico(['a', 'b'])
      const mais = screen.getAllByRole('button', { name: 'Abrir outro bloco ao lado deste' })[0]
      await act(async () => {
        fireEvent.click(mais)
      })
      const menu = screen.getByRole('menu', { name: 'Blocos para abrir ao lado' })
      await act(async () => {
        fireEvent.keyDown(menu, { key: 'Escape' })
      })
      expect(screen.queryByRole('menu')).toBeNull()
      expect(document.activeElement).toBe(mais)
    })

    it('cada painel mostra três controles e a barra, três: a divisão e a janela ficam no menu dela', async () => {
      const props = montarMosaico(['a', 'b'])
      const botoes = (raiz: string) => [...document.querySelectorAll(`${raiz} button`)].map((botao) => botao.getAttribute('aria-label'))
      expect(botoes('[data-felixo-pane-drag="a"]')).toEqual(['Abrir outro bloco ao lado deste', MENU, 'Fechar painel'])
      expect(botoes('[data-felixo-drawer-toolbar]')).toEqual(['Maximizar terminal', 'Mais opções da gaveta', 'Fechar terminal'])

      expect(await lerOpcao('Painéis em colunas', (item) => item?.getAttribute('aria-checked'), 'Mais opções da gaveta')).toBe('true')
      await escolher('Painéis em grade 2×2', 'Mais opções da gaveta')
      expect(props.onLayoutChange).toHaveBeenCalledWith('grade', expect.objectContaining({ x: 0, y: 0 }))
    })

    it('nota e painel vazio dividem o mosaico com os agentes; o + oferece blocos e "Painel vazio"', async () => {
      const props = { ...acoes(), onAddPane: vi.fn(), onAddEmptyPane: vi.fn(), onFillPane: vi.fn() }
      render(
        <TerminalDrawer
          panes={[
            painel({ sessionId: 'a', title: 'Agente a' }),
            painel({ sessionId: 'nota', title: 'Ideias', tipo: 'bloco', kind: 'Nota' }),
            painel({ sessionId: 'vazio:1', title: 'Painel vazio', tipo: 'vazio' }),
          ]}
          tree={presetMosaic(['a', 'nota', 'vazio:1'], 'colunas')!}
          focusedId="a"
          layout="colunas"
          zoomed={false}
          addablePanes={[{ id: 'z', title: 'Agente z' }, { id: 'p', title: 'Docs', kind: 'Página Web' }]}
          {...props}
        />,
      )
      expect(screen.getByRole('heading', { name: '3 painéis' })).toBeTruthy()
      expect(screen.getByRole('group', { name: 'Nota Ideias' })).toBeTruthy()

      await act(async () => {
        fireEvent.click(document.querySelector('[data-felixo-pane-drag="nota"] [aria-label="Abrir outro bloco ao lado deste"]')!)
      })
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Agente z', 'Docs', 'Painel vazio'])
      await act(async () => {
        fireEvent.click(screen.getByRole('menuitem', { name: 'Painel vazio' }))
      })
      expect(props.onAddEmptyPane).toHaveBeenCalledWith('nota', expect.objectContaining({ x: 0, y: 0 }))

      await clicar('Pôr um bloco neste painel')
      await act(async () => {
        fireEvent.click(screen.getByRole('menuitem', { name: 'Docs' }))
      })
      expect(props.onFillPane).toHaveBeenCalledWith('vazio:1', 'p')

      await clicarNoPainel('vazio:1', 'Fechar painel')
      expect(props.onClosePane).toHaveBeenCalledWith('vazio:1')
    })

    it('o zoom sai do menu do painel e, ligado, a volta fica à vista', async () => {
      const props = montarMosaico(['a', 'b'])
      await clicarNoPainel('b', MENU)
      await act(async () => {
        fireEvent.click(opcao('Zoom do painel')!)
      })
      expect(props.onToggleZoom).toHaveBeenCalledTimes(1)
      cleanup()

      const comZoom = montarMosaico(['a', 'b'], 'colunas', { zoomed: true })
      await clicar('Voltar do zoom do painel')
      expect(comZoom.onToggleZoom).toHaveBeenCalledTimes(1)
    })

    it('o zoom e o foco obedecem à tecla trocada nas Configurações', () => {
      localStorage.setItem('felixo:agent-shortcuts', JSON.stringify({ 'drawer-zoom': 'Alt+J', 'drawer-focus': 'Mod+Alt+ArrowLeft' }))
      const props = montarMosaico(['a', 'b'])
      const gaveta = document.querySelector('[data-felixo-pane-drag="a"]') as HTMLElement
      fireEvent.keyDown(gaveta, { key: 'Z', code: 'KeyZ', altKey: true, shiftKey: true })
      expect(props.onToggleZoom).not.toHaveBeenCalled()
      fireEvent.keyDown(gaveta, { key: 'j', code: 'KeyJ', altKey: true })
      expect(props.onToggleZoom).toHaveBeenCalledTimes(1)
      fireEvent.keyDown(gaveta, { key: 'ArrowRight', code: 'ArrowRight', altKey: true, ctrlKey: true })
      expect(props.onFocusPane).toHaveBeenLastCalledWith('b')
    })

    it('estreita demais para o arranjo (painel abaixo do piso): empilha e avisa', () => {
      // A gaveta do teste tem 480 px: três colunas dariam 160 px cada.
      montarMosaico(['a', 'b', 'c'], 'colunas')
      expect(screen.getByText('empilhados: maximize para lado a lado')).toBeTruthy()
      expect(caixa('a')).toMatchObject({ left: '0%', width: '100%' })
      expect(caixa('c')).toMatchObject({ left: '0%', width: '100%' })
      // Empilhado, não há divisória para arrastar (a árvore guardada continua a mesma).
      expect(screen.queryByRole('separator', { name: /Redimensionar entre/ })).toBeNull()
    })

    it('arrastar a divisória até o fim para no piso, sem empilhar o mosaico no meio do arrasto', () => {
      // 1184 px (gaveta maximizada): o piso exato, arredondado no desenho, dava 239,997 px e empilhava tudo.
      const largura = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1184)
      try {
        const props = montarMosaico(['a', 'b', 'c'], 'colunas')
        const corpo = document.querySelector('[data-felixo-mosaic]') as HTMLElement
        corpo.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1184, height: 600, right: 1184, bottom: 600, x: 0, y: 0, toJSON: () => ({}) })
        const divisoria = () => screen.getByRole('separator', { name: 'Redimensionar entre Agente a e Agente b' })
        const ponteiro = (tipo: 'pointerDown' | 'pointerMove' | 'pointerUp', clientX: number) => {
          const evento = createEvent[tipo](divisoria())
          Object.defineProperties(evento, { button: { value: 0 }, clientX: { value: clientX }, clientY: { value: 300 } })
          fireEvent(divisoria(), evento)
        }

        for (const clientX of [0, 1184]) {
          ponteiro('pointerDown', 592)
          ponteiro('pointerMove', clientX)
          expect(screen.queryByText('empilhados: maximize para lado a lado')).toBeNull()
          ponteiro('pointerUp', clientX)
          const proporcao = props.onResizeSplit.mock.lastCall![1] as number
          // O lado de dois painéis (b e c) guarda dois pisos.
          expect(proporcao * 1184).toBeGreaterThanOrEqual(239)
          expect(((1 - proporcao) * 1184) / 2).toBeGreaterThanOrEqual(239)
        }
      } finally {
        largura.mockRestore()
      }
    })

    describe('arrastar o cabeçalho para dividir', () => {
      // O jsdom não mede: cada painel finge ocupar 400×300 a partir de (0, 0).
      const medir = () =>
        document.querySelectorAll<HTMLElement>('[data-felixo-mosaic-pane]').forEach((caixa) => {
          caixa.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => ({}) })
        })
      const transferencia = (dados: Record<string, string> = {}) => ({
        types: ['application/x-felixo-pane'],
        dropEffect: 'none',
        effectAllowed: 'all',
        setData: (tipo: string, valor: string) => void (dados[tipo] = valor),
        getData: (tipo: string) => dados[tipo] ?? '',
      })
      // O jsdom não tem DragEvent: o evento genérico não leva coordenadas, então elas entram à mão.
      const arrastar = (tipo: 'dragOver' | 'drop' | 'dragEnd', alvo: HTMLElement, dataTransfer: object, clientX = 0, clientY = 0) => {
        const evento = createEvent[tipo](alvo, { dataTransfer })
        Object.defineProperties(evento, { clientX: { value: clientX }, clientY: { value: clientY } })
        fireEvent(alvo, evento)
      }
      const cabecalho = (id: string) => document.querySelector(`[data-felixo-pane-drag="${id}"]`) as HTMLElement
      const caixaDe = (id: string) => document.querySelector(`[data-felixo-mosaic-pane="${id}"]`) as HTMLElement

      it('um agente arrastado da lista divide o painel solo pela borda, com a prévia', () => {
        const onDropNode = vi.fn()
        montarMosaico(['a'], 'colunas', { draggedNode: 'c', onDropNode })
        medir()

        arrastar('dragOver', caixaDe('a'), transferencia(), 390, 150)
        const previa = caixaDe('a').querySelector('[data-felixo-pane-drop]') as HTMLElement
        expect(previa.getAttribute('data-felixo-pane-drop')).toBe('right')
        expect(previa.textContent).toBe('Dividir: à direita')

        arrastar('drop', caixaDe('a'), transferencia(), 390, 150)
        expect(onDropNode).toHaveBeenCalledWith('c', 'a', 'right', false, expect.anything())
      })

      it('em gaveta estreita, onde duas colunas não cabem, a borda direita avisa que vai para baixo', () => {
        const largura = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
        try {
          const onDropNode = vi.fn()
          montarMosaico(['a'], 'colunas', { draggedNode: 'c', onDropNode })
          medir()
          arrastar('dragOver', caixaDe('a'), transferencia(), 390, 150)
          expect(caixaDe('a').querySelector('[data-felixo-pane-drop]')?.textContent).toBe('Dividir: embaixo')
          arrastar('drop', caixaDe('a'), transferencia(), 390, 150)
          expect(onDropNode).toHaveBeenCalledWith('c', 'a', 'bottom', false, expect.anything())
        } finally {
          largura.mockRestore()
        }
      })

      it('solto no meio, o agente da lista ocupa o painel; o que já está na gaveta só muda de lugar', () => {
        const onDropNode = vi.fn()
        const props = montarMosaico(['a', 'b'], 'colunas', { draggedNode: 'c', onDropNode })
        medir()
        arrastar('dragOver', caixaDe('b'), transferencia(), 200, 150)
        expect(caixaDe('b').querySelector('[data-felixo-pane-drop]')?.textContent).toBe('Abrir aqui')
        arrastar('drop', caixaDe('b'), transferencia(), 200, 150)
        expect(onDropNode).toHaveBeenCalledWith('c', 'b', 'center', false, expect.anything())
        expect(props.onSwapPanes).not.toHaveBeenCalled()
        cleanup()

        const semUso = vi.fn()
        const jaNaGaveta = montarMosaico(['a', 'b'], 'colunas', { draggedNode: 'a', onDropNode: semUso })
        medir()
        arrastar('dragOver', caixaDe('b'), transferencia(), 200, 150)
        arrastar('drop', caixaDe('b'), transferencia(), 200, 150)
        expect(jaNaGaveta.onSwapPanes).toHaveBeenCalledWith('a', 'b')
        expect(semUso).not.toHaveBeenCalled()
      })

      it('na borda de outro painel mostra a metade onde ele vai ficar e, ao soltar, divide aquele painel', () => {
        const props = montarMosaico(['a', 'b'], 'colunas')
        medir()
        const dt = transferencia()
        fireEvent.dragStart(cabecalho('a'), { dataTransfer: dt })

        arrastar('dragOver', caixaDe('b'), dt, 200, 290)
        const previa = caixaDe('b').querySelector('[data-felixo-pane-drop]') as HTMLElement
        expect(previa.getAttribute('data-felixo-pane-drop')).toBe('bottom')
        expect(previa.textContent).toBe('Dividir: embaixo')
        expect(previa.style).toMatchObject({ bottom: '0px', height: '50%', width: '100%' })

        arrastar('drop', caixaDe('b'), dt, 200, 290)
        expect(props.onMovePane).toHaveBeenCalledWith('a', 'b', 'bottom', expect.anything())
        expect(props.onSwapPanes).not.toHaveBeenCalled()
        expect(document.querySelector('[data-felixo-pane-drop]')).toBeNull()
      })

      it('na borda da gaveta inteira mostra a faixa de fora a fora e, ao soltar, move para lá', () => {
        const props = montarMosaico(['a', 'b'], 'colunas')
        medir()
        const corpo = document.querySelector('[data-felixo-mosaic]') as HTMLElement
        corpo.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => ({}) })
        const dt = transferencia()
        fireEvent.dragStart(cabecalho('a'), { dataTransfer: dt })

        arrastar('dragOver', caixaDe('b'), dt, 200, 295)
        const previas = document.querySelectorAll<HTMLElement>('[data-felixo-pane-drop]')
        expect(previas).toHaveLength(1)
        expect(previas[0].textContent).toBe('Gaveta inteira: embaixo')
        expect(previas[0].style).toMatchObject({ left: '0%', top: '50%', width: '100%', height: '50%' })

        arrastar('drop', caixaDe('b'), dt, 200, 295)
        expect(props.onMovePane).toHaveBeenCalledWith('a', null, 'bottom', expect.objectContaining({ width: expect.any(Number) }))
        expect(document.querySelector('[data-felixo-pane-drop]')).toBeNull()
      })

      it('na borda da gaveta o próprio painel também vale: descer reto dá a ele a linha inteira', () => {
        const props = montarMosaico(['a', 'b'], 'colunas')
        medir()
        const corpo = document.querySelector('[data-felixo-mosaic]') as HTMLElement
        corpo.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => ({}) })
        const dt = transferencia()
        fireEvent.dragStart(cabecalho('a'), { dataTransfer: dt })

        // No próprio cabeçalho é onde o arrasto começa: um tremor ali não rearranja.
        arrastar('dragOver', cabecalho('a'), dt, 200, 5)
        expect(document.querySelector('[data-felixo-pane-drop]')).toBeNull()

        arrastar('dragOver', caixaDe('a'), dt, 200, 295)
        expect(document.querySelector('[data-felixo-pane-drop]')?.textContent).toBe('Gaveta inteira: embaixo')
        arrastar('drop', caixaDe('a'), dt, 200, 295)
        expect(props.onMovePane).toHaveBeenCalledWith('a', null, 'bottom', expect.anything())
      })

      it('no meio de outro painel troca os dois, como antes', () => {
        const props = montarMosaico(['a', 'b'], 'colunas')
        medir()
        const dt = transferencia()
        fireEvent.dragStart(cabecalho('a'), { dataTransfer: dt })
        arrastar('dragOver', caixaDe('b'), dt, 200, 150)
        expect(caixaDe('b').querySelector('[data-felixo-pane-drop]')?.textContent).toBe('Trocar de lugar')

        arrastar('drop', caixaDe('b'), dt, 200, 150)
        expect(props.onSwapPanes).toHaveBeenCalledWith('a', 'b')
        expect(props.onMovePane).not.toHaveBeenCalled()
      })

      it('sobre o próprio painel não há o que soltar, e soltar o arrasto apaga a prévia', () => {
        const props = montarMosaico(['a', 'b'], 'colunas')
        medir()
        const dt = transferencia()
        fireEvent.dragStart(cabecalho('a'), { dataTransfer: dt })
        arrastar('dragOver', caixaDe('a'), dt, 5, 150)
        expect(document.querySelector('[data-felixo-pane-drop]')).toBeNull()

        arrastar('dragOver', caixaDe('b'), dt, 5, 150)
        expect(document.querySelector('[data-felixo-pane-drop]')).not.toBeNull()
        arrastar('dragEnd', cabecalho('a'), dt, 5, 150)
        expect(document.querySelector('[data-felixo-pane-drop]')).toBeNull()
        expect(props.onMovePane).not.toHaveBeenCalled()
      })
    })

    // Medido no app em 21/12/2026: maximizada, a gaveta tinha 1016 px na tela (CSS), mas o mosaico decidia
    // empilhar pela largura antiga (488 px); o aviso "maximize para lado a lado" não se cumpria.
    it('empilhar segue a largura real do mosaico: maximizar (ou alargar) desfaz o empilhamento', async () => {
      const avisos: Array<() => void> = []
      const original = globalThis.ResizeObserver
      globalThis.ResizeObserver = class {
        constructor(callback: () => void) {
          avisos.push(callback)
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver
      try {
        montarMosaico(['a', 'b', 'c'], 'colunas')
        expect(screen.getByText('empilhados: maximize para lado a lado')).toBeTruthy()

        const corpo = document.querySelector('[data-felixo-mosaic]') as HTMLElement
        Object.defineProperty(corpo, 'clientWidth', { configurable: true, value: 1200 })
        await act(async () => avisos.forEach((aviso) => aviso()))

        expect(screen.queryByText('empilhados: maximize para lado a lado')).toBeNull()
        expect(caixa('a')).toMatchObject({ left: '0%', width: '33.333%' })
      } finally {
        globalThis.ResizeObserver = original
      }
    })

    it('a gaveta fica fora das teclas do canvas: Delete num botão dela não apaga o bloco selecionado', () => {
      montarMosaico(['a', 'b'])
      // `nokey` é o que o React Flow respeita, como nos diálogos (modal-dialogs-keys.test.ts).
      expect(screen.getAllByRole('button', { name: 'Fechar painel' })[0].closest('.nokey')).not.toBeNull()
    })

    it('tela cheia cobre a janela; o Esc volta ao tamanho de antes e só o segundo Esc fecha', async () => {
      const props = montarMosaico(['a', 'b'])
      const regiao = document.querySelector('[data-canvas-terminal-drawer]') as HTMLElement

      await escolher('Tela cheia', 'Mais opções da gaveta')
      expect(regiao.classList.contains('felixo-terminal-drawer--fullscreen')).toBe(true)
      // A saída fica à vista, no lugar do Maximizar (que ali não muda nada), e o menu marca a opção.
      expect(screen.getByRole('button', { name: 'Sair da tela cheia' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Maximizar terminal' })).toBeNull()
      expect(await lerOpcao('Tela cheia', (item) => item?.getAttribute('aria-checked'), 'Mais opções da gaveta')).toBe('true')

      await act(async () => {
        fireEvent.keyDown(regiao, { key: 'Escape' })
      })
      expect(regiao.classList.contains('felixo-terminal-drawer--fullscreen')).toBe(false)
      expect(props.onClose).not.toHaveBeenCalled()
    })
  })

  describe('Cabeçalho e menu "⋯"', () => {
    it('à vista ficam o nome, o estado e no máximo quatro controles', async () => {
      const props = { onFocusPane: vi.fn(), onSwapPanes: vi.fn(), onClosePane: vi.fn(), onLayoutChange: vi.fn(), onToggleZoom: vi.fn(), onClose: vi.fn() }
      render(<TerminalDrawer panes={[painel()]} focusedId="no-1" layout="colunas" zoomed={false} onAddPane={vi.fn()} {...props} />)

      const cabecalho = document.querySelector('[data-felixo-pane-drag="no-1"]') as HTMLElement
      expect([...cabecalho.querySelectorAll('button')].map((botao) => botao.getAttribute('aria-label'))).toEqual([
        'Abrir outro bloco ao lado deste',
        'Maximizar terminal',
        MENU,
        'Fechar terminal',
      ])
      expect(cabecalho.textContent).toBe('Agenteaguardando')
    })

    it('nenhuma função some: o menu traz todas, em grupos com nome', async () => {
      montar(painel({ onPassResponsibility: vi.fn(), onOpenFilePreview: vi.fn() }))
      await clicar(MENU)

      const grupos = screen.getAllByRole('group').map((grupo) => [
        grupo.getAttribute('aria-label'),
        [...grupo.querySelectorAll('[role^="menuitem"]')].map((item) => item.getAttribute('aria-label')),
      ])
      expect(grupos).toEqual([
        ['Janela', ['Abrir em outra janela', 'Picture-in-picture', 'Fixar terminal', 'Recolher terminal']],
        ['Sessão', ['Buscar no terminal', 'Copiar seleção ou tela', 'Histórico arquivado', 'Passar responsabilidade', 'Reiniciar terminal']],
        ['Visualização', ['Tela cheia', 'Ver arquivo renderizado']],
      ])
    })

    it('setas, Home e End andam com volta, e o Esc fecha só o menu, sem fechar a gaveta', async () => {
      const props = montar()
      await clicar(MENU)
      const foco = () => document.activeElement?.getAttribute('aria-label')
      const tecla = (key: string) => act(async () => void fireEvent.keyDown(document.activeElement!, { key }))
      expect(foco()).toBe('Abrir em outra janela')
      await tecla('ArrowDown')
      expect(foco()).toBe('Picture-in-picture')
      await tecla('Home')
      await tecla('ArrowUp')
      expect(foco()).toBe('Tela cheia')

      await tecla('Escape')
      expect(screen.queryByRole('menu')).toBeNull()
      expect(foco()).toBe(MENU)
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(props.onClose).not.toHaveBeenCalled()
    })

    it('Delete no menu não chega ao canvas, que apagaria o bloco selecionado', async () => {
      const doCanvas = vi.fn()
      document.addEventListener('keydown', doCanvas)
      try {
        montar()
        await clicar(MENU)
        fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
        expect(doCanvas).not.toHaveBeenCalled()
      } finally {
        document.removeEventListener('keydown', doCanvas)
      }
    })

    it('aberto pelo mouse, o menu devolve o foco ao terminal: a digitação segue', async () => {
      montar()
      const terminal = document.createElement('textarea')
      document.querySelector('[data-felixo-terminal-mount]')!.append(terminal)
      terminal.focus()
      // O navegador só move o foco para o botão se o mousedown não for cancelado.
      expect(fireEvent.mouseDown(screen.getByRole('button', { name: MENU }))).toBe(false)

      await escolher('Fixar terminal')
      expect(document.activeElement).toBe(terminal)
      expect(await lerOpcao('Fixar terminal', (item) => item?.getAttribute('aria-checked'))).toBe('true')
      expect(document.activeElement).toBe(terminal)
    })

    it('clicar fora fecha o menu, e clicar numa opção não conta como clique fora da gaveta', async () => {
      const props = montar()
      await clicar(MENU)
      fireEvent.mouseDown(opcao('Tela cheia')!)
      await act(async () => {
        fireEvent.pointerDown(document.body)
      })
      expect(screen.queryByRole('menu')).toBeNull()
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(props.onClose).not.toHaveBeenCalled()
    })

    it('copiar confirma no lugar do estado', async () => {
      estado.store.copy.mockResolvedValueOnce('texto')
      montar()
      await escolher('Copiar seleção ou tela')
      expect(estado.store.copy).toHaveBeenCalledWith('no-1')
      expect(document.querySelector('.felixo-pane-status')?.textContent).toBe('copiado')
    })
  })

  describe('Assunto e motivo do bloqueio no cabeçalho', () => {
    const inicial = estado.snapshot
    afterEach(() => {
      estado.snapshot = inicial
    })

    it('mostra o assunto da conversa e por que o agente parou', () => {
      estado.snapshot = { activity: 'waiting_approval', blockKind: 'auth', subject: 'Corrigir o login', generation: 1 }
      montar()
      expect(document.querySelector('.felixo-pane-status')?.textContent).toBe('precisa de login')
      expect(screen.getByTitle('Corrigir o login').textContent).toBe('Corrigir o login')
    })
  })

  describe('Recolher e Expandir', () => {
    it('Recolher vira Expandir, recolhe a gaveta e lembra a escolha', async () => {
      montar()
      expect(screen.queryByRole('button', { name: 'Expandir terminal' })).toBeNull()

      await escolher('Recolher terminal')

      expect(screen.getByRole('button', { name: 'Expandir terminal' }).getAttribute('aria-expanded')).toBe('false')
      expect(storage.length).toBeGreaterThan(0)
      // Recolhida, sobra o trilho: Maximizar e o menu (com o Fixar) saem.
      expect(screen.queryByRole('button', { name: /Maximizar terminal|Restaurar largura/ })).toBeNull()
      expect(screen.queryByRole('button', { name: MENU })).toBeNull()
    })

    it('Expandir traz a gaveta de volta com os controles', async () => {
      montar()
      await escolher('Recolher terminal')

      await clicar('Expandir terminal')

      expect(screen.getByRole('button', { name: MENU })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Maximizar terminal' })).toBeTruthy()
    })

    it('pedido de tela cheia (Janela de outro programa) vale para a gaveta que abre em seguida, uma vez só', () => {
      pedirTelaCheia()
      montar()
      const emTelaCheia = () => document.querySelector('.felixo-terminal-drawer--fullscreen') !== null
      expect(emTelaCheia()).toBe(true)

      cleanup()
      montar()
      expect(emTelaCheia()).toBe(false)
    })

    it('pedido de tela cheia com a gaveta recolhida a expande', async () => {
      montar()
      await escolher('Recolher terminal')
      act(() => pedirTelaCheia())

      const gaveta = document.querySelector('[data-canvas-terminal-drawer]') as HTMLElement
      expect(gaveta.classList.contains('felixo-terminal-drawer--fullscreen')).toBe(true)
      expect(screen.queryByRole('button', { name: 'Expandir terminal' })).toBeNull()
    })

    it('recolher em tela cheia sai da tela cheia, em vez de deixar a janela inteira vazia', async () => {
      montar()
      await escolher('Tela cheia')

      await escolher('Recolher terminal')

      const gaveta = document.querySelector('[data-canvas-terminal-drawer]') as HTMLElement
      expect(gaveta.classList.contains('felixo-terminal-drawer--fullscreen')).toBe(false)
    })

    it('a escolha de recolher sobrevive ao fechar e abrir a gaveta', async () => {
      montar()
      await escolher('Recolher terminal')
      cleanup()

      montar()

      expect(screen.getByRole('button', { name: 'Expandir terminal' })).toBeTruthy()
    })
  })

  describe('Arrasto da borda', () => {
    it('avisa as superfícies do começo até soltar', () => {
      estado.reportSurfaceDrag.mockClear()
      montar()
      expect(estado.reportSurfaceDrag).not.toHaveBeenCalled()

      fireEvent.mouseDown(screen.getByRole('separator', { name: /Redimensionar terminal/ }))
      expect(estado.reportSurfaceDrag.mock.calls).toEqual([[true]])

      fireEvent.mouseUp(window)
      expect(estado.reportSurfaceDrag.mock.calls).toEqual([[true], [false]])
    })
  })

  describe('Maximizar e Restaurar', () => {
    it('Maximizar ocupa a janela quase toda e vira Restaurar largura; clicar de novo desfaz', async () => {
      montar()
      const botao = screen.getByRole('button', { name: 'Maximizar terminal' })
      expect(botao.getAttribute('aria-pressed')).toBe('false')

      await clicar('Maximizar terminal')

      expect(screen.getByRole('button', { name: 'Restaurar largura' }).getAttribute('aria-pressed')).toBe('true')
      expect(estado.reportDrawerWidth).toHaveBeenLastCalledWith(window.innerWidth - 120)

      await clicar('Restaurar largura')

      expect(screen.getByRole('button', { name: 'Maximizar terminal' }).getAttribute('aria-pressed')).toBe('false')
      expect(estado.reportDrawerWidth).toHaveBeenLastCalledWith(expect.any(Number))
      expect(estado.reportDrawerWidth).not.toHaveBeenLastCalledWith(window.innerWidth - 120)
    })

    it('recolher um terminal maximizado tira o maximizado', async () => {
      montar()
      await clicar('Maximizar terminal')

      await escolher('Recolher terminal')
      await clicar('Expandir terminal')

      expect(screen.getByRole('button', { name: 'Maximizar terminal' }).getAttribute('aria-pressed')).toBe('false')
    })
  })

  it('a margem do encaixe fica fora da largura e da altura que o xterm lê', () => {
    montar()
    // Com border-box, o FitAddon contava a margem e punha a última coluna sob a barra de rolagem.
    expect(document.querySelector('[data-felixo-terminal-mount]')?.classList.contains('box-content')).toBe(true)
  })

  describe('Histórico arquivado', () => {
    it('abre o painel do arquivo deste terminal por cima, deixa o xterm vivo inerte e marca o botão', async () => {
      montar()
      expect(await lerOpcao('Histórico arquivado', (item) => item?.getAttribute('aria-checked'))).toBe('false')
      expect(screen.queryByRole('region', { name: 'Histórico arquivado do terminal' })).toBeNull()

      await escolher('Histórico arquivado')

      const regiao = await screen.findByRole('region', { name: 'Histórico arquivado do terminal' })
      expect(regiao.getAttribute('data-pty')).toBe('canvas:no-1')
      expect(await lerOpcao('Histórico arquivado', (item) => item?.getAttribute('aria-checked'))).toBe('true')
      expect(document.querySelector('[data-felixo-terminal-mount]')?.hasAttribute('inert')).toBe(true)
    })

    it('clicar no botão de novo fecha o painel', async () => {
      montar()
      await escolher('Histórico arquivado')
      await screen.findByRole('region', { name: 'Histórico arquivado do terminal' })

      await escolher('Histórico arquivado')

      expect(screen.queryByRole('region', { name: 'Histórico arquivado do terminal' })).toBeNull()
      expect(document.querySelector('[data-felixo-terminal-mount]')?.hasAttribute('inert')).toBe(false)
    })

    it('"Voltar ao terminal" fecha o painel e devolve o foco ao terminal vivo', async () => {
      montar()
      await escolher('Histórico arquivado')
      await screen.findByRole('region', { name: 'Histórico arquivado do terminal' })
      estado.store.focus.mockClear()

      await clicar('Voltar ao terminal')

      expect(screen.queryByRole('region', { name: 'Histórico arquivado do terminal' })).toBeNull()
      expect(estado.store.focus).toHaveBeenCalledWith('no-1')
    })

    it('recolhida, a gaveta não mostra o painel do arquivo', async () => {
      montar()
      await escolher('Histórico arquivado')
      await screen.findByRole('region', { name: 'Histórico arquivado do terminal' })

      await escolher('Recolher terminal')

      expect(screen.queryByRole('region', { name: 'Histórico arquivado do terminal' })).toBeNull()
    })
  })

  describe('Busca no terminal', () => {
    const barra = () => screen.queryByRole('search')
    const atalho = () => fireEvent.keyDown(document.querySelector('[data-felixo-terminal-mount]')!, { key: 'F', ctrlKey: true, shiftKey: true })

    it('Ctrl+Shift+F abre a barra com o foco no campo, sem deixar a tecla chegar ao terminal; Esc fecha só a barra', async () => {
      const busca = { run: vi.fn(() => ({ current: 3, total: 17, capped: false })), close: vi.fn() }
      estado.store.getSearch.mockReturnValue(busca)
      montar()
      const noTerminal = vi.fn()
      document.querySelector('[data-felixo-terminal-mount]')!.addEventListener('keydown', noTerminal)

      await act(async () => {
        atalho()
      })
      const campo = screen.getByRole('textbox', { name: 'Buscar no terminal' })
      expect(document.activeElement).toBe(campo)
      expect(noTerminal).not.toHaveBeenCalled()

      fireEvent.change(campo, { target: { value: 'erro' } })
      expect(busca.run).toHaveBeenLastCalledWith('erro', {}, 0)
      expect(screen.getByRole('status').textContent).toBe('3 de 17')
      fireEvent.keyDown(campo, { key: 'Enter' })
      expect(busca.run).toHaveBeenLastCalledWith('erro', {}, 1)
      fireEvent.keyDown(campo, { key: 'Enter', shiftKey: true })
      expect(busca.run).toHaveBeenLastCalledWith('erro', {}, -1)
      fireEvent.click(screen.getByRole('button', { name: 'Palavra inteira' }))
      expect(busca.run).toHaveBeenLastCalledWith('erro', { wholeWord: true }, 0)

      estado.store.focus.mockClear()
      await act(async () => {
        fireEvent.keyDown(campo, { key: 'Escape' })
      })
      expect(barra()).toBeNull()
      expect(busca.close).toHaveBeenCalled()
      expect(estado.store.focus).toHaveBeenCalledWith('no-1')
      // O Esc foi da barra: a gaveta continua aberta.
      expect(document.querySelector('[data-canvas-terminal-drawer]')).not.toBeNull()
    })

    it('o menu "⋯" também abre a barra', async () => {
      montar()
      await escolher('Buscar no terminal')
      expect(barra()).not.toBeNull()
    })
  })

  describe('Ver arquivo em modo renderizado', () => {
    it('só existe quando quem monta a gaveta sabe abrir o bloco de arquivo', async () => {
      montar()
      expect(await lerOpcao('Ver arquivo renderizado', (item) => item)).toBeNull()
    })

    it('abre o arquivo que o editor do terminal está editando', async () => {
      const onOpenFilePreview = vi.fn()
      montar(painel({ onOpenFilePreview, restartOptions: { command: 'nano', args: ['notas.md'], cwd: '/tmp/proj' } } as Partial<TerminalDrawerPane>))

      await escolher('Ver arquivo renderizado')

      expect(onOpenFilePreview).toHaveBeenCalledWith('/tmp/proj/notas.md', 'notas.md')
    })

    it('acha o arquivo no histórico do shell quando o editor foi digitado à mão', async () => {
      const onOpenFilePreview = vi.fn()
      estado.store.getShellHistory.mockReturnValue({ text: '$ vim /etc/hosts' })
      montar(painel({ onOpenFilePreview, restartOptions: { cwd: '/tmp' } } as Partial<TerminalDrawerPane>))

      await escolher('Ver arquivo renderizado')

      expect(onOpenFilePreview).toHaveBeenCalledWith('/etc/hosts', 'hosts')
      estado.store.getShellHistory.mockReturnValue({ text: '' })
    })

    it('sem nenhum arquivo aberto no editor, diz isso e não abre nada', async () => {
      const onOpenFilePreview = vi.fn()
      montar(painel({ onOpenFilePreview, restartOptions: { command: 'bash', args: [], cwd: '/tmp' } } as Partial<TerminalDrawerPane>))

      await escolher('Ver arquivo renderizado')

      expect(onOpenFilePreview).not.toHaveBeenCalled()
      expect(screen.getByText('Não achei nenhum arquivo aberto com nano/vim neste terminal.')).toBeTruthy()
    })
  })
})

describe('clique fora e arraste da lista', () => {
  it('pegar o nome de um agente não fecha a gaveta; um clique nele fecha como qualquer outro', () => {
    const onOutsideClickClose = vi.fn()
    render(<TerminalDrawer panes={[painel()]} focusedId="no-1" layout="colunas" zoomed={false} {...acoes()} onOutsideClickClose={onOutsideClickClose} />)
    const fora = document.body.appendChild(document.createElement('div'))
    fora.innerHTML = '<button data-felixo-drag-source>Agente</button><button>Outro</button>'
    const [nome, outro] = Array.from(fora.querySelectorAll('button'))

    fireEvent.mouseDown(nome)
    expect(onOutsideClickClose).not.toHaveBeenCalled()
    // Um arraste não devolve o `mouseup`; o clique devolve.
    fireEvent.mouseUp(nome)
    expect(onOutsideClickClose).toHaveBeenCalledTimes(1)

    fireEvent.mouseDown(outro)
    expect(onOutsideClickClose).toHaveBeenCalledTimes(2)
    fora.remove()
  })
})

// Painel de ferramenta (Prompts) aberto por cima da gaveta que cobre o canvas.
describe('painel aberto por cima dos terminais', () => {
  beforeEach(() => {
    cleanup() // o bloco de cima deixa a gaveta dele montada
    instalarLocalStorageEmMemoria()
    estado.snapshot = { activity: 'idle', generation: 1 }
  })
  afterEach(() => cleanup())

  it('gaveta cobrindo o canvas não fecha no clique fora, nem com um painel só', async () => {
    const onOutsideClickClose = vi.fn()
    render(<TerminalDrawer panes={[painel()]} focusedId="no-1" layout="colunas" zoomed={false} {...acoes()} onOutsideClickClose={onOutsideClickClose} />)
    await clicar('Maximizar terminal')

    fireEvent.mouseDown(document.body)

    expect(onOutsideClickClose).not.toHaveBeenCalled()
  })

  it('a largura que muda (o painel que abre estreita a gaveta) não tira o foco de quem está fora dela', () => {
    const gaveta = () => <TerminalDrawer panes={[painel()]} focusedId="no-1" layout="colunas" zoomed={false} {...acoes()} />
    const { rerender } = render(gaveta())
    const campo = document.body.appendChild(document.createElement('input'))
    campo.focus()
    estado.store.focus.mockClear()

    estado.larguraDaGaveta = 400
    rerender(gaveta())

    expect(estado.store.focus).not.toHaveBeenCalled()
    estado.larguraDaGaveta = undefined
    campo.remove()
  })
})
