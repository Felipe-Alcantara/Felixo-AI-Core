// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MockTerminalSessionStore } from '../canvas/terminal/mock-terminal-session-store'
import { PerformanceModeProvider } from '../shared/performance/PerformanceModeProvider'
import { ThemeProvider } from '../shared/theme/ThemeProvider'
import { encaixar } from '../canvas/components/janelas-encaixadas'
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

type Preparo = { falha?: boolean; terminal?: typeof agente; outros?: (typeof agente)[]; vivas?: object[]; atualizou?: boolean }

function abrir({ falha = false, terminal = agente, outros = [], vivas = [{ sessionId: 'canvas:terminal-a', lastOutputAt: 1 }], atualizou = false }: Preparo = {}) {
  const ouvintes = new Set<(evento: object) => void>()
  const saidas = new Set<(evento: object) => void>()
  const canvas = {
    list: vi.fn(async () => (falha ? { ok: false, message: 'disco' } : { ok: true, nodes: [terminal, ...outros, nota] })),
    listEdges: vi.fn(async () => ({ ok: true, edges: [{ id: 'e1', source: 'note-b', target: 'terminal-a' }] })),
    save: vi.fn(async (node: unknown) => ({ ok: true, node })),
    delete: vi.fn(async () => ({ ok: true })),
    deleteEdge: vi.fn(async () => ({ ok: true })),
    onNodeUpdated: () => () => {},
    getFileLinkPrompt: async () => ({ ok: false }),
  }
  const pty = {
    onData: (ouvir: (evento: object) => void) => {
      saidas.add(ouvir)
      return () => saidas.delete(ouvir)
    },
    onExit: () => () => {},
    onSession: (ouvir: (evento: object) => void) => {
      ouvintes.add(ouvir)
      return () => ouvintes.delete(ouvir)
    },
    liveSessions: async () => ({ ok: true, sessions: vivas }),
    kill: vi.fn(async () => ({ ok: true, killed: true })),
    spawn: vi.fn(),
  }
  const agentsAfterUpdate = { get: async () => ({ ok: true, enabled: true, continueNow: atualizou }), done: vi.fn(async () => ({ ok: true })) }
  const sync = vi.fn(async () => ({ shortcutOk: true }))
  window.felixo = { platform: 'win32', canvas, pty, agentsAfterUpdate, windowDock: { sync, onEvent: () => () => {} }, devtools: { mockPty: true } } as unknown as typeof window.felixo
  Element.prototype.scrollTo ??= () => {}
  const tela = render(<ThemeProvider><PerformanceModeProvider><ModoTexto /></PerformanceModeProvider></ThemeProvider>)
  const emitir = (data: string) => act(async () => saidas.forEach((ouvir) => ouvir({ sessionId: 'canvas:terminal-a', data })))
  return { canvas, pty, sync, tela, emitir, trocarConversa: (evento: object) => act(async () => ouvintes.forEach((ouvir) => ouvir(evento))) }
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
const pedidos = vi.spyOn(MockTerminalSessionStore.prototype, 'sendText')
const coladas = vi.spyOn(MockTerminalSessionStore.prototype, 'pasteText')
// O jsdom não toca som.
vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue()
vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})

const trabalhando = () => ({ workMark: { state: 'working', at: Date.now() - 60_000 } })

afterEach(() => {
  cleanup()
  subidas.mockClear()
  pedidos.mockClear()
  coladas.mockClear()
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

  it('depois de atualizar, quem estava no meio do trabalho volta e recebe sozinho o pedido para continuar', async () => {
    abrir({ terminal: comConversa('terminal-continua', trabalhando()), vivas: [], atualizou: true })
    await waitFor(() => expect(pedidos).toHaveBeenCalledWith('terminal-continua', expect.stringMatching(/continue de onde parou[\s\S]*\r$/), { kind: 'collaboration' }))
    expect(pedidos).toHaveBeenCalledTimes(1)
    expect(subidas).toHaveBeenCalledWith('terminal-continua', expect.objectContaining({ resumeAgentSession: true }))
    expect(await screen.findByText(/App atualizado.*1 de 1.*Revisor/)).toBeTruthy()
  })

  it('numa abertura comum, avisa quem parou no meio e só manda seguir com "continuar"', async () => {
    abrir({ terminal: comConversa('terminal-interrompido', trabalhando()), vivas: [] })
    expect(await screen.findByText(/No meio do trabalho quando o app fechou: Revisor/)).toBeTruthy()
    await waitFor(() => expect(subidas).toHaveBeenCalled())
    expect(pedidos).not.toHaveBeenCalled()
    await digitar('continuar')
    await waitFor(() => expect(pedidos).toHaveBeenCalledWith('terminal-interrompido', expect.stringContaining('continue de onde parou'), { kind: 'collaboration' }))
  })

  it('"dispensar" tira o aviso, apaga o ponto e não manda nada', async () => {
    const { canvas, tela } = abrir({ terminal: comConversa('terminal-dispensado', trabalhando()), vivas: [] })
    await screen.findByText(/No meio do trabalho/)
    await digitar('dispensar')
    expect(screen.queryByText(/No meio do trabalho/)).toBeNull()
    expect(pedidos).not.toHaveBeenCalled()
    tela.unmount()
    const salvos = canvas.save.mock.calls.map(([node]) => node as { data: { workMark?: unknown } })
    expect(salvos.length).toBeGreaterThan(0)
    expect(salvos.at(-1)?.data.workMark).toBeUndefined()
  })

  it('"continuar" sem ninguém no meio do trabalho leva à conversa que voltou', async () => {
    abrir({ terminal: comConversa('terminal-volta'), vivas: [] })
    await waitFor(() => expect(subidas).toHaveBeenCalledTimes(1))
    await digitar('continuar')
    await waitFor(() => expect(document.querySelector('[data-modo-texto-conversa="terminal-volta"]')).toBeTruthy())
    expect(pedidos).not.toHaveBeenCalled()
  })

  it('"continuar" com vários agentes, e nenhum no meio do trabalho, diz como abrir a conversa', async () => {
    abrir({ terminal: comConversa('terminal-um'), outros: [comConversa('terminal-dois')], vivas: [] })
    await waitFor(() => expect(subidas).toHaveBeenCalledTimes(2))
    await digitar('continuar')
    expect(screen.getByText(/as conversas já voltaram. Digite o número do agente/)).toBeTruthy()
  })

  it('com o aviso na tela, "continuar" dentro da conversa vale para todos, e não como mensagem deste agente', async () => {
    abrir({ terminal: comConversa('terminal-a1', trabalhando()), outros: [comConversa('terminal-a2', trabalhando())], vivas: [] })
    await waitFor(() => expect(screen.getByText(/No meio do trabalho quando o app fechou/)).toBeTruthy())
    await digitar('1')
    const mensagem = await screen.findByLabelText(/Mensagem para/)
    fireEvent.change(mensagem, { target: { value: 'continuar' } })
    fireEvent.keyDown(mensagem, { key: 'Enter' })
    await waitFor(() => expect(pedidos).toHaveBeenCalledTimes(2))
    expect(coladas).not.toHaveBeenCalled()
  })

  it('ao entrar, solta a janela de outro programa que estava encaixada na mesa', async () => {
    encaixar('painel-1', { id: '77', title: 'Bloco de notas', app: 'notepad' })
    const { sync } = abrir()
    await waitFor(() => expect(sync).toHaveBeenLastCalledWith(expect.objectContaining({ windows: [] })))
  })

  it('guarda o ponto de quem trabalha sem ter sido aberto aqui, para a próxima abertura continuar', async () => {
    const { canvas, tela, emitir } = abrir({ terminal: comConversa() })
    await screen.findByText(/rodando\s+Revisor/)
    await emitir('\x1b]0;◐ Revisando\x07')
    await screen.findByText(/trabalhando\s+Revisor/)
    tela.unmount()
    expect(canvas.save).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ workMark: expect.objectContaining({ state: 'working' }) }),
    }))
  })

  it('o número abre a conversa do agente, e o que se digita ali vai para ele', async () => {
    abrir()
    await screen.findByText(/rodando\s+Revisor/)
    await digitar('1')
    const mensagem = await screen.findByLabelText('Mensagem para Revisor')
    await act(async () => { fireEvent.change(mensagem, { target: { value: 'parar 1' } }) })
    await act(async () => { fireEvent.keyDown(mensagem, { key: 'Enter' }) })
    expect(coladas).toHaveBeenCalledWith('terminal-a', 'parar 1', expect.objectContaining({ submit: true }))

    await act(async () => { fireEvent.keyDown(mensagem, { key: 'Escape' }) })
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
