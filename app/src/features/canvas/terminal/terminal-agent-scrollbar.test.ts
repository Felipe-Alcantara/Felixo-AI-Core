// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AGENT_SCROLL_INPUT,
  attachAgentScrollbar,
  comparableText,
  locateScreen,
  marcarSemHistorico,
  readAgentScrollPosition,
  scrollsOwnConversation,
  wheelInput,
  type AgentScrollbar,
} from './terminal-agent-scrollbar'
import { TerminalSessionStore } from './terminal-session-store'

// Trechos de tela medidos em 21/12/2026: Claude Code 2.1.354 e Codex 0.180.0-alpha.19, 100 colunas.
const CLAUDE_INICIO = ['', ' ▐▛███▛█   Claude Code v2.1.354', '▝▜██████▀  Opus 5.6', '', '❯ conte de 1 a 150']
const CLAUDE_AVISO = '  6                                  Jump to bottom (ctrl+end) ↓ '
const CODEX_INICIO = ['', '  >_ OpenAI Codex (v0.180.0-alpha.19)', '     ~/projeto', '', '› conte']
const CODEX_AVISO = '                                       ↓ Back to bottom · esc'
const LINHAS = ['136', '137', '138', '139', '140', '141']
const tela = (...linhas: string[]) => linhas.join('\n')

describe('marcarSemHistorico', () => {
  it('esconde a barra nativa quando o histórico some (CLI em tela cheia) e a devolve quando volta', () => {
    const element = document.createElement('div')
    const active = { baseY: 0 }
    const ouvintes: (() => void)[] = []
    const on = (ouvinte: () => void) => (ouvintes.push(ouvinte), { dispose: () => {} })
    marcarSemHistorico({ element, buffer: { active }, onWriteParsed: on, onResize: on } as unknown as Parameters<typeof marcarSemHistorico>[0])
    const escrever = (baseY: number) => { active.baseY = baseY; ouvintes[0]() }

    expect(element.hasAttribute('data-sem-historico')).toBe(true)
    escrever(40)
    expect(element.hasAttribute('data-sem-historico')).toBe(false)
    escrever(0)
    expect(element.hasAttribute('data-sem-historico')).toBe(true)
  })
})

describe('readAgentScrollPosition', () => {
  it.each([
    ['Claude', CLAUDE_INICIO, CLAUDE_AVISO],
    ['Codex', CODEX_INICIO, CODEX_AVISO],
  ])('%s: distingue começo, meio, fim e conversa que cabe na tela', (_cli, inicio, aviso) => {
    expect(readAgentScrollPosition(tela(...inicio, ...LINHAS, aviso))).toBe('start')
    expect(readAgentScrollPosition(tela(...LINHAS, aviso))).toBe('middle')
    expect(readAgentScrollPosition(tela(...LINHAS, '›'))).toBe('end')
    expect(readAgentScrollPosition(tela(...inicio, '›'))).toBe('all')
  })

  it.each([
    '1 new message ↓',
    '3 new messages (ctrl+End) ↓',
    'Jump to bottom (click) ↓',
    'Jump to bottom: fn+↓ to scroll',
  ])('reconhece a variação do aviso do Claude: %s', (aviso) => {
    expect(readAgentScrollPosition(tela(...LINHAS, aviso))).toBe('middle')
  })

  it.each(['Jump to bottom é o nome do botão', 'você tem 3 new messages na caixa', 'clique em Back to bottom'])(
    'texto que só cita o aviso não conta: %s',
    (texto) => expect(readAgentScrollPosition(tela(...LINHAS, texto))).toBe('end'),
  )

  it('a conversa que cita o cabeçalho no meio da tela não vira começo', () => {
    expect(readAgentScrollPosition(tela(...LINHAS, 'uso o Claude Code v2.1.354', CLAUDE_AVISO))).toBe('middle')
  })
})

describe('scrollsOwnConversation e wheelInput', () => {
  it('vale para o Claude e o Codex, com caminho e extensão, e para mais ninguém', () => {
    for (const command of ['claude', 'codex', 'C:\\npm\\codex.cmd', '/usr/bin/claude']) {
      expect(scrollsOwnConversation(command)).toBe(true)
    }
    for (const command of ['bash', 'gemini', 'codex-outro', undefined]) expect(scrollsOwnConversation(command)).toBe(false)
  })

  it('manda um evento da roda por linha, para cima e para baixo', () => {
    expect(wheelInput(-2, 25, 8)).toBe('\x1b[<64;25;8M\x1b[<64;25;8M')
    expect(wheelInput(1, 25, 8)).toBe('\x1b[<65;25;8M')
  })
})

describe('attachAgentScrollbar', () => {
  const ALTURA = 400
  const PUXADOR = 40
  let screen = ''
  let active = true
  let sent: string[] = []
  let lines: number[] = []
  let bar: AgentScrollbar
  let terminal: HTMLElement
  const barra = () => terminal.querySelector<HTMLElement>('.felixo-agent-scrollbar')!
  const puxador = () => terminal.querySelector<HTMLElement>('.felixo-agent-scrollbar__thumb')!
  const ponteiro = (alvo: HTMLElement, type: string, clientY: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY })
    alvo.dispatchEvent(event)
    return event
  }

  beforeEach(() => {
    vi.useFakeTimers()
    screen = tela(...LINHAS)
    active = true
    sent = []
    lines = []
    terminal = document.body.appendChild(document.createElement('div'))
    bar = attachAgentScrollbar(terminal, {
      isActive: () => active,
      readScreen: () => screen,
      scrollLines: (value) => lines.push(value),
      send: (input) => sent.push(input),
      focus: () => {},
    })
    // O jsdom não faz layout: a barra tem 400 px e o puxador, 40, no fim dela.
    Object.defineProperty(barra(), 'clientHeight', { value: ALTURA })
    Object.defineProperty(puxador(), 'offsetHeight', { value: PUXADOR })
    Object.defineProperty(puxador(), 'offsetTop', { value: ALTURA - PUXADOR })
    puxador().getBoundingClientRect = () => ({ top: ALTURA - PUXADOR, bottom: ALTURA }) as DOMRect
  })

  afterEach(() => {
    bar.dispose()
    terminal.remove()
    vi.useRealTimers()
  })

  it('aparece sozinha com o agente em tela cheia, diz onde a conversa está e some sem ele', () => {
    expect(barra().hidden).toBe(false)
    expect(barra().dataset.position).toBe('end')

    screen = tela(...LINHAS, CODEX_AVISO)
    bar.refresh()
    expect(barra().dataset.position).toBe('middle')
    expect(barra().getAttribute('aria-valuetext')).toContain('não informa o ponto exato')

    active = false
    bar.refresh()
    expect(barra().hidden).toBe(true)
  })

  it('arrastar o puxador rola uma linha por pixel, e as pontas levam ao começo e ao fim', () => {
    ponteiro(puxador(), 'pointerdown', 380)
    ponteiro(puxador(), 'pointermove', 370)
    ponteiro(puxador(), 'pointermove', 375)
    expect(lines).toEqual([-10, 5])

    ponteiro(puxador(), 'pointermove', -50)
    expect(sent).toEqual([AGENT_SCROLL_INPUT.start])
    // Além da ponta não repete, e a volta só anda quando o ponteiro alcança o puxador.
    ponteiro(puxador(), 'pointermove', -80)
    ponteiro(puxador(), 'pointermove', 10)
    expect(sent).toHaveLength(1)
    ponteiro(puxador(), 'pointermove', 900)
    expect(sent).toEqual([AGENT_SCROLL_INPUT.start, AGENT_SCROLL_INPUT.end])
  })

  it('durante o arrasto a tela não puxa o puxador; ao soltar, a posição volta a valer', () => {
    ponteiro(puxador(), 'pointerdown', 380)
    ponteiro(puxador(), 'pointermove', 300)
    screen = tela(...LINHAS, CLAUDE_AVISO)
    bar.refresh()
    expect(barra().dataset.position).toBe('end')
    expect(puxador().style.top).toBe('280px')

    ponteiro(puxador(), 'pointerup', 300)
    expect(barra().dataset.position).toBe('middle')
    expect(puxador().style.top).toBe('')
  })

  it('clicar na trilha anda meia página e segurar repete até soltar', () => {
    ponteiro(barra(), 'pointerdown', 100)
    expect(sent).toEqual([AGENT_SCROLL_INPUT.pageUp])
    vi.advanceTimersByTime(600)
    expect(sent.length).toBeGreaterThan(2)

    ponteiro(barra(), 'pointerup', 100)
    const total = sent.length
    vi.advanceTimersByTime(2000)
    expect(sent).toHaveLength(total)
  })

  it('o gesto na barra não chega ao terminal, mas a roda do mouse chega', () => {
    const recebidos: string[] = []
    for (const type of ['mousedown', 'mousemove', 'mouseup', 'wheel']) terminal.addEventListener(type, () => recebidos.push(type))

    expect(ponteiro(puxador(), 'pointerdown', 380).defaultPrevented).toBe(true)
    for (const type of ['mousedown', 'mousemove', 'mouseup', 'wheel']) ponteiro(barra(), type, 380)
    expect(recebidos).toEqual(['wheel'])
  })
})

describe('ponto estimado no meio, pelo arquivo da conversa', () => {
  // Como o arquivo grava: com o Markdown, e o parágrafo em uma linha só.
  const fala = (n: number) => `- **Passo ${n}**: conferir o item número ${n} da lista de publicação antes de seguir`
  const CONVERSA = Array.from({ length: 20 }, (_, i) => fala(i + 1)).join('\n')
  // Como a CLI desenha: sem a marcação e quebrado pela largura.
  const naTela = (n: number) => tela(`● Passo ${n}: conferir o item número ${n} da lista`, '  de publicação antes de seguir')

  it('acha o trecho da tela apesar da marcação e da quebra, e ignora linha repetida ou de fora', () => {
    const conversa = comparableText(CONVERSA)
    const meio = locateScreen(tela(naTela(11), naTela(12)), conversa)!
    expect(meio).toBeGreaterThan(0.45)
    expect(meio).toBeLessThan(0.55)
    expect(locateScreen(tela('⎿  saída de um comando qualquer', '❯ ok', naTela(2)), conversa)).toBeLessThan(0.1)
    expect(locateScreen('de publicação antes de seguir', conversa)).toBeNull()
    expect(locateScreen('um texto que não está na conversa', conversa)).toBeNull()
  })

  it('leva o puxador ao ponto, mantém o último sem trecho e lê o arquivo de novo depois do fim', async () => {
    vi.useFakeTimers()
    const terminal = document.body.appendChild(document.createElement('div'))
    let screen = tela(...LINHAS)
    const readConversation = vi.fn(async () => CONVERSA)
    const bar = attachAgentScrollbar(terminal, {
      isActive: () => true,
      readScreen: () => screen,
      scrollLines: () => {},
      send: () => {},
      focus: () => {},
      readConversation,
    })
    const barra = terminal.querySelector<HTMLElement>('.felixo-agent-scrollbar')!
    const mostrar = async (...linhas: string[]) => {
      screen = tela(...linhas)
      bar.refresh()
      await Promise.resolve()
    }
    const ponto = () => Number(barra.style.getPropertyValue('--felixo-scroll-at'))

    expect(readConversation).not.toHaveBeenCalled()
    await mostrar(naTela(11), CLAUDE_AVISO)
    expect(ponto()).toBeCloseTo(0.5, 1)
    expect(barra.getAttribute('aria-valuetext')).toMatch(/^Cerca de \d+% da conversa \(estimativa/)

    await mostrar('⎿  só a saída de uma ferramenta na tela', CLAUDE_AVISO)
    expect(ponto()).toBeCloseTo(0.5, 1)
    await mostrar(naTela(3), CLAUDE_AVISO)
    expect(ponto()).toBeLessThan(0.2)
    await mostrar(...LINHAS)
    expect(barra.style.getPropertyValue('--felixo-scroll-at')).toBe('')
    expect(barra.getAttribute('aria-valuetext')).toBe('No fim da conversa')
    // Ida e volta em seguida aproveitam o texto; passado um tempo, o arquivo é lido de novo.
    await mostrar(naTela(18), CLAUDE_AVISO)
    expect(ponto()).toBeGreaterThan(0.8)
    expect(readConversation).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 16_000)
    await mostrar(...LINHAS)
    await mostrar(naTela(18), CLAUDE_AVISO)
    expect(readConversation).toHaveBeenCalledTimes(2)

    bar.dispose()
    terminal.remove()
    vi.useRealTimers()
  })

  it.each([
    ['sem arquivo', async () => null],
    ['com a leitura falhando', async () => Promise.reject(new Error('sem acesso'))],
  ])('%s, o puxador fica no centro e a dica diz que o ponto não é informado', async (_caso, readConversation) => {
    const terminal = document.body.appendChild(document.createElement('div'))
    const bar = attachAgentScrollbar(terminal, {
      isActive: () => true,
      readScreen: () => tela(naTela(11), CLAUDE_AVISO),
      scrollLines: () => {},
      send: () => {},
      focus: () => {},
      readConversation,
    })
    await Promise.resolve()
    bar.refresh()
    const barra = terminal.querySelector<HTMLElement>('.felixo-agent-scrollbar')!
    expect(barra.dataset.position).toBe('middle')
    expect(barra.style.getPropertyValue('--felixo-scroll-at')).toBe('')
    expect(barra.getAttribute('aria-valuetext')).toContain('não informa o ponto exato')
    bar.dispose()
    terminal.remove()
  })
})

describe('TerminalSessionStore: a barra vive no elemento do xterm', () => {
  function montar(command: string) {
    const store = new TerminalSessionStore()
    const interno = store as unknown as Record<string, unknown>
    for (const metodo of ['bindLinkContextMenu', 'bindFileDrop', 'bindImagePaste', 'bindMouseSelection', 'seguirJanela', 'fit']) {
      interno[metodo] = vi.fn()
    }
    let aoEscrever = () => {}
    const buffer = { active: { type: 'normal', viewportY: 0, getLine: () => undefined } }
    const terminal = {
      element: document.createElement('div'),
      buffer,
      cols: 100,
      rows: 30,
      modes: { mouseTrackingMode: 'any' },
      input: vi.fn(),
      focus: vi.fn(),
      onWriteParsed: (ouvinte: () => void) => void (aoEscrever = ouvinte),
    }
    ;(interno.sessions as Map<string, unknown>).set('s', { id: 's', command, terminal, snapshot: { activity: 'idle' } })
    const casa = document.body.appendChild(document.createElement('div'))
    store.attach('s', casa)
    const telaCheia = () => {
      buffer.active.type = 'alternate'
      aoEscrever()
    }
    return { store, terminal, casa, telaCheia, barra: () => terminal.element.querySelector<HTMLElement>('.felixo-agent-scrollbar') }
  }

  afterEach(() => void (document.body.innerHTML = ''))

  it.each(['claude', 'codex'])('%s: aparece ao entrar na tela cheia e vai junto quando o terminal muda de lugar', (command) => {
    const { store, casa, telaCheia, barra } = montar(command)
    expect(barra()?.hidden).toBe(true)
    telaCheia()
    expect(casa.contains(barra())).toBe(true)
    expect(barra()?.hidden).toBe(false)

    const outra = document.body.appendChild(document.createElement('div'))
    store.moveTo('s', outra)
    expect(outra.querySelectorAll('.felixo-agent-scrollbar')).toHaveLength(1)
  })

  it('não existe em outra CLI', () => expect(montar('gemini').barra()).toBeNull())

  it.each([
    ['claude', 1],
    ['codex', 0],
  ])('%s: a conversa do arquivo só é pedida para o Claude', (command, pedidos) => {
    const readConversation = vi.fn(async () => ({ ok: false }))
    const anterior = window.felixo
    window.felixo = { pty: { readConversation } } as unknown as typeof window.felixo
    const { terminal, telaCheia } = montar(command)
    terminal.buffer.active.getLine = (() => ({ translateToString: () => CLAUDE_AVISO })) as unknown as () => undefined
    telaCheia()
    expect(readConversation).toHaveBeenCalledTimes(pedidos)
    window.felixo = anterior
  })

  it('sem o mouse ligado, arrastar não escreve a roda como texto', () => {
    const { terminal, telaCheia, barra } = montar('codex')
    telaCheia()
    const puxador = barra()!.querySelector<HTMLElement>('.felixo-agent-scrollbar__thumb')!
    Object.defineProperty(barra()!, 'clientHeight', { value: 400 })
    Object.defineProperty(puxador, 'offsetHeight', { value: 40 })
    Object.defineProperty(puxador, 'offsetTop', { value: 200 })
    const mover = (type: string, clientY: number) => puxador.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientY }))
    mover('pointerdown', 210)
    mover('pointermove', 208)
    expect(terminal.input).toHaveBeenLastCalledWith(wheelInput(-2, 25, 10), true)

    terminal.modes.mouseTrackingMode = 'none'
    terminal.input.mockClear()
    mover('pointermove', 200)
    expect(terminal.input).not.toHaveBeenCalled()
  })
})
