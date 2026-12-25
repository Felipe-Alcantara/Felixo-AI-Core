// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PerformanceModeProvider } from '../shared/performance/PerformanceModeProvider'
import { ThemeProvider } from '../shared/theme/ThemeProvider'
import { ModoTexto } from './ModoTexto'
import { esquecerModoInterfaceParaTestes, lerModoInterface, trocarModoInterface } from './modo-interface'

const agente = {
  id: 'terminal-a', type: 'terminal', parentId: null, position: { x: 10, y: 20 }, width: 400, height: 300,
  data: { label: 'Revisor', command: 'claude', args: ['--model', 'opus'], orderIndex: 0 },
}
const nota = { id: 'note-b', type: 'note', parentId: null, position: { x: 500, y: 20 }, width: 180, height: 130, data: { text: 'Pão', orderIndex: 1 } }

function abrir({ falha = false } = {}) {
  const canvas = {
    list: vi.fn(async () => (falha ? { ok: false, message: 'disco' } : { ok: true, nodes: [agente, nota] })),
    listEdges: vi.fn(async () => ({ ok: true, edges: [{ id: 'e1', source: 'note-b', target: 'terminal-a' }] })),
    save: vi.fn(async (node: unknown) => ({ ok: true, node })),
    delete: vi.fn(async () => ({ ok: true })),
    deleteEdge: vi.fn(async () => ({ ok: true })),
    onNodeUpdated: () => () => {},
    getFileLinkPrompt: async () => ({ ok: false }),
  }
  const pty = {
    onData: () => () => {},
    onExit: () => () => {},
    onSession: () => () => {},
    liveSessions: async () => ({ ok: true, sessions: [{ sessionId: 'canvas:terminal-a', lastOutputAt: 1 }] }),
    kill: vi.fn(async () => ({ ok: true, killed: true })),
    spawn: vi.fn(),
  }
  window.felixo = { platform: 'win32', canvas, pty } as unknown as typeof window.felixo
  Element.prototype.scrollTo ??= () => {}
  const tela = render(<ThemeProvider><PerformanceModeProvider><ModoTexto /></PerformanceModeProvider></ThemeProvider>)
  return { canvas, pty, tela }
}

async function digitar(texto: string) {
  const entrada = screen.getByLabelText('Linha de comando')
  await act(async () => {
    fireEvent.change(entrada, { target: { value: texto } })
  })
  await act(async () => {
    fireEvent.keyDown(entrada, { key: 'Enter' })
  })
}

afterEach(() => {
  cleanup()
  window.felixo = undefined
  window.localStorage.clear()
  window.sessionStorage.clear()
  esquecerModoInterfaceParaTestes()
})

describe('ModoTexto', () => {
  it('lista os agentes com o estado de quem já estava de pé, sem subir processo nem gravar nada', async () => {
    const { canvas, pty } = abrir()
    await waitFor(() => expect(screen.getByText(/1\s+rodando\s+Revisor\s+Claude opus/)).toBeTruthy())
    expect(pty.spawn).not.toHaveBeenCalled()
    expect(canvas.save).not.toHaveBeenCalled()
  })

  it('remover só acontece com um "sim" escrito, e leva processo, bloco e conexões', async () => {
    const { canvas, pty } = abrir()
    await screen.findByText(/rodando\s+Revisor/)
    await digitar('remover 1')
    await digitar('')
    expect(canvas.delete).not.toHaveBeenCalled()
    expect(pty.kill).not.toHaveBeenCalled()

    await digitar('remover 1')
    await digitar('sim')
    await waitFor(() => expect(canvas.delete).toHaveBeenCalledWith('terminal-a'))
    expect(pty.kill).toHaveBeenCalledWith({ sessionId: 'canvas:terminal-a', force: true })
    expect(canvas.deleteEdge).toHaveBeenCalledWith('e1')
    expect(canvas.delete).toHaveBeenCalledTimes(1)
  })

  it('escrever numa nota acrescenta e grava o bloco inteiro, com a posição', async () => {
    const { canvas, tela } = abrir()
    await screen.findByText(/rodando\s+Revisor/)
    await digitar('bloco 2 escrever Leite')
    // Sair do modo entrega o que ainda esperava o debounce.
    tela.unmount()
    expect(canvas.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-b', position: { x: 500, y: 20 }, data: expect.objectContaining({ text: 'Pão\nLeite' }) }))
  })

  it('sem conseguir ler os blocos, diz isso e não cria nem grava', async () => {
    const { canvas } = abrir({ falha: true })
    expect(await screen.findByText(/Não foi possível ler os blocos salvos/)).toBeTruthy()
    await digitar('nota nova x')
    await digitar('agente novo')
    expect(canvas.save).not.toHaveBeenCalled()
    expect(screen.queryByText('AGENTE NOVO')).toBeNull()
  })

  it('"grafico" volta ao canvas e a escolha fica gravada', async () => {
    trocarModoInterface('texto')
    abrir()
    await screen.findByText(/rodando\s+Revisor/)
    await digitar('gráfico')
    expect(lerModoInterface()).toBe('grafico')
    esquecerModoInterfaceParaTestes()
    expect(lerModoInterface()).toBe('grafico')
  })
})
