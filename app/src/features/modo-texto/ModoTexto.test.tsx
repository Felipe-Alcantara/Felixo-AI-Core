// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MockTerminalSessionStore } from '../canvas/terminal/mock-terminal-session-store'
import { PerformanceModeProvider } from '../shared/performance/PerformanceModeProvider'
import { ThemeProvider } from '../shared/theme/ThemeProvider'
import { ModoTexto } from './ModoTexto'
import { terminalRunRegistry } from '../canvas/services/terminal-run-registry'
import { esquecerModoInterfaceParaTestes, lerModoInterface, trocarModoInterface } from './modo-interface'

const agente = {
  id: 'terminal-a', type: 'terminal', parentId: null, position: { x: 10, y: 20 }, width: 400, height: 300,
  data: { label: 'Revisor', command: 'claude', args: ['--model', 'opus'], orderIndex: 0 },
}
const nota = { id: 'note-b', type: 'note', parentId: null, position: { x: 500, y: 20 }, width: 180, height: 130, data: { text: 'Pão', orderIndex: 1 } }

const conversa = (sessionId: string) => ({
  version: 1, provider: 'claude', sessionId, cwd: 'C:/projeto', capturedAt: 1, source: 'cli-history', resumeMethod: 'exact-id',
})
const VELHA = conversa('11111111-1111-4111-8111-111111111111')
const NOVA = conversa('22222222-2222-4222-8222-222222222222')
// O registro de quem já subiu vale para o arquivo inteiro: quem sobe ou para usa um id só dele.
const comConversa = (id = 'terminal-a', extra: object = {}) => ({ ...agente, id, data: { ...agente.data, cwd: 'C:/projeto', agentSession: VELHA, ...extra } })

type Preparo = { falha?: boolean; terminal?: typeof agente; vivas?: object[] }

function abrir({ falha = false, terminal = agente, vivas = [{ sessionId: 'canvas:terminal-a', lastOutputAt: 1 }] }: Preparo = {}) {
  const ouvintes = new Set<(evento: object) => void>()
  const canvas = {
    list: vi.fn(async () => (falha ? { ok: false, message: 'disco' } : { ok: true, nodes: [terminal, nota] })),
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
    onSession: (ouvir: (evento: object) => void) => {
      ouvintes.add(ouvir)
      return () => ouvintes.delete(ouvir)
    },
    liveSessions: async () => ({ ok: true, sessions: vivas }),
    kill: vi.fn(async () => ({ ok: true, killed: true })),
    spawn: vi.fn(),
  }
  window.felixo = { platform: 'win32', canvas, pty, devtools: { mockPty: true } } as unknown as typeof window.felixo
  Element.prototype.scrollTo ??= () => {}
  const tela = render(<ThemeProvider><PerformanceModeProvider><ModoTexto /></PerformanceModeProvider></ThemeProvider>)
  return { canvas, pty, tela, trocarConversa: (evento: object) => act(async () => ouvintes.forEach((ouvir) => ouvir(evento))) }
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

const subidas = vi.spyOn(MockTerminalSessionStore.prototype, 'ensure')

afterEach(() => {
  cleanup()
  subidas.mockClear()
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
    expect(subidas).not.toHaveBeenCalled()
    expect(canvas.save).not.toHaveBeenCalled()
  })

  it('abrir o app no modo texto sobe os agentes salvos, cada um na conversa dele, sem abrir a tela', async () => {
    abrir({ terminal: comConversa('terminal-sobe'), vivas: [] })
    await waitFor(() => expect(subidas).toHaveBeenCalledWith('terminal-sobe', expect.objectContaining({ resumeAgentSession: true, agentSession: VELHA })))
    expect(subidas).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Linha de comando')).toBeTruthy()
  })

  it('quem espera uma escolha da pessoa não sobe sozinho, e o modo texto diz como resolver', async () => {
    const resumeFailure = { reason: 'expired', at: 1, sessionId: VELHA.sessionId }
    abrir({ terminal: comConversa('terminal-escolha', { resumeFailure }), vivas: [] })
    expect(await screen.findByText(/Revisor.*"abrir 1"/)).toBeTruthy()
    expect(subidas).not.toHaveBeenCalled()
  })

  it('quem a pessoa parou não volta sozinho ao reentrar no modo', async () => {
    terminalRunRegistry.markStarted('terminal-parado')
    abrir({ terminal: comConversa('terminal-parado'), vivas: [] })
    await screen.findByText(/parado\s+Revisor/)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
    expect(subidas).not.toHaveBeenCalled()
  })

  it('grava a conversa nova de um agente que não foi aberto aqui (/clear, /resume)', async () => {
    const { canvas, tela, trocarConversa } = abrir({ terminal: comConversa() })
    await screen.findByText(/rodando\s+Revisor/)
    await trocarConversa({ ptySessionId: 'canvas:terminal-a', ...NOVA })
    tela.unmount()
    expect(canvas.save).toHaveBeenCalledWith(expect.objectContaining({
      id: 'terminal-a',
      data: expect.objectContaining({ agentSession: expect.objectContaining({ sessionId: NOVA.sessionId }) }),
    }))
  })

  it('na entrada, acerta a conversa que mudou durante a troca de modo', async () => {
    const { canvas, tela } = abrir({ terminal: comConversa(), vivas: [{ sessionId: 'canvas:terminal-a', lastOutputAt: 1, agentSession: NOVA }] })
    await screen.findByText(/rodando\s+Revisor/)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
    tela.unmount()
    expect(canvas.save).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ agentSession: expect.objectContaining({ sessionId: NOVA.sessionId }) }),
    }))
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
