import type { Terminal } from '@xterm/xterm'
import { providerIdentity } from '../../shared/brand/provider-identity'
import { translate } from '../../i18n/i18n-store'

/**
 * A barra de rolagem do app para o Claude Code e o Codex em tela cheia.
 *
 * Os dois ligam a tela alternativa e o mouse. O xterm não guarda histórico nessa
 * tela, então a barra dele não existe ali: quem rola a conversa é a própria CLI,
 * com a roda do mouse e as mesmas teclas. A barra fica nos 14 px que o encaixe do
 * xterm já reserva para a barra nativa, dentro do elemento do terminal: não tira
 * coluna nenhuma da CLI e acompanha o terminal na gaveta e nas janelas soltas.
 *
 * Nenhuma das CLIs diz em que ponto da conversa a pessoa está. A tela só permite
 * saber quatro coisas (`AgentScrollPosition`). No meio, o Claude grava a conversa
 * num arquivo: o trecho da tela é procurado nele e o puxador vai para lá, como
 * estimativa (`locateScreen`). Sem arquivo ou sem trecho (e no Codex), o puxador
 * fica no centro e a dica diz que o ponto exato não é informado.
 *
 * Medido em 21/12/2026 num PTY real, com o Claude Code 2.1.354 e o Codex
 * 0.180.0-alpha.19: cada evento da roda anda uma linha, PageUp e PageDown andam
 * meia página, Ctrl+Home vai ao começo e Ctrl+End ao fim, com ou sem rascunho na
 * linha de entrada. A noturna repete a medição do Claude (`scripts/claude-terminal-modes.cjs`).
 */
export const AGENT_SCROLL_INPUT = {
  start: '\u001b[1;5H',
  end: '\u001b[1;5F',
  pageUp: '\u001b[5~',
  pageDown: '\u001b[6~',
} as const

/** `all`: a conversa inteira cabe na tela. */
export type AgentScrollPosition = 'all' | 'start' | 'middle' | 'end'

const POSITION: Record<AgentScrollPosition, { now: number; text: string }> = {
  all: { now: 100, get text() {
    return translate('agentes.rolagem.inteira')
  } },
  start: { now: 0, get text() {
    return translate('agentes.rolagem.comeco')
  } },
  middle: { now: 50, get text() {
    return translate('agentes.rolagem.meio')
  } },
  end: { now: 100, get text() {
    return translate('agentes.rolagem.fim')
  } },
}

/**
 * O aviso que a CLI desenha enquanto a conversa está rolada para cima. Claude:
 * "Jump to bottom (ctrl+end) ↓", "3 new messages ↓", "…: fn+↓ to scroll" no macOS.
 * Codex: "↓ Back to bottom · esc". A seta (ou o "to scroll") é exigida: texto que
 * só cita a expressão não conta.
 *
 * shortcut: vale o que está escrito na tela; se a CLI trocar a frase, a barra
 * continua rolando, mas fica parada em "fim". Trocar a expressão aqui.
 */
const CLAUDE_NOTICE = '(?:Jump to bottom|\\d+ new messages?)'
const SCROLLED_UP = new RegExp(
  `${CLAUDE_NOTICE}(?:\\s*\\([^)]*\\))?\\s*↓|${CLAUDE_NOTICE}:\\s*[^\\n]{1,24}\\s+to scroll|↓ Back to bottom`,
)

/** O cabeçalho com que as duas CLIs abrem a conversa: no alto da tela, é o começo dela. */
const CONVERSATION_BANNER = /Claude Code v\d|OpenAI Codex \(v\d/
const BANNER_ROWS = 5

export function readAgentScrollPosition(viewport: string): AgentScrollPosition {
  const atStart = CONVERSATION_BANNER.test(viewport.split('\n').slice(0, BANNER_ROWS).join('\n'))
  if (SCROLLED_UP.test(viewport)) return atStart ? 'start' : 'middle'
  return atStart ? 'all' : 'end'
}

/** Só letras e números: some a marcação do Markdown, o recuo e o marcador que a CLI desenha. */
export function comparableText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

// Linha curta se repete numa conversa; o limite de tentativas segura o custo de cada redesenho.
const MIN_LINE_CHARS = 16
const MAX_LINE_TRIES = 12
// O arquivo de uma conversa longa passa de centenas de MB: ir e voltar não o relê a cada vez.
const REREAD_AFTER_MS = 15_000

/**
 * Em que fração (0 a 1) da conversa a tela começa: a primeira linha dela que aparece uma única vez
 * no arquivo da sessão (já em `comparableText`). `null` sem linha assim, como numa tela só com saída
 * de ferramenta.
 *
 * shortcut: conta os caracteres do que foi dito, e não as linhas desenhadas (saída de ferramenta não
 * entra); é estimativa, e a barra diz isso.
 */
export function locateScreen(screen: string, conversation: string): number | null {
  let tries = 0
  for (const line of screen.split('\n')) {
    const wanted = comparableText(line)
    if (wanted.length < MIN_LINE_CHARS) continue
    const at = conversation.indexOf(wanted)
    if (at >= 0 && conversation.indexOf(wanted, at + 1) === -1) return at / conversation.length
    tries += 1
    if (tries === MAX_LINE_TRIES) break
  }
  return null
}

/** As CLIs que rolam a própria conversa. Em outra, as teclas poderiam significar outra coisa. */
export function scrollsOwnConversation(command: string | undefined): boolean {
  return ['claude', 'codex'].includes(providerIdentity(command).id)
}

/** `lines` eventos da roda (negativo sobe), na célula `col`,`row`, no formato SGR que as duas CLIs ligam. */
export function wheelInput(lines: number, col: number, row: number): string {
  return `\u001b[<${lines < 0 ? 64 : 65};${col};${row}M`.repeat(Math.abs(lines))
}

/**
 * Marca o elemento do xterm enquanto não há histórico para rolar; o index.css esconde a barra nativa por ela.
 * O xterm deixa a classe `fade` na barra quando o histórico acaba (ao entrar numa CLI em tela cheia, por
 * exemplo), e a nossa regra que a mantém à vista desenhava uma segunda barra ao lado da do agente.
 */
export function marcarSemHistorico(terminal: Pick<Terminal, 'element' | 'buffer' | 'onWriteParsed' | 'onResize'>): void {
  const marcar = () => void terminal.element?.toggleAttribute('data-sem-historico', terminal.buffer.active.baseY === 0)
  terminal.onWriteParsed(marcar)
  terminal.onResize(marcar)
  marcar()
}

const REPEAT_DELAY_MS = 350
const REPEAT_EVERY_MS = 90

export type AgentScrollbarHost = {
  /** A barra existe agora: agente vivo na tela alternativa. */
  isActive: () => boolean
  readScreen: () => string
  /** Rola `lines` linhas (negativo sobe). */
  scrollLines: (lines: number) => void
  send: (input: string) => void
  /** Depois do gesto, quem digitava continua digitando. */
  focus: () => void
  /** A conversa inteira, do arquivo da sessão; ausente na CLI cujo arquivo o app não lê. */
  readConversation?: () => Promise<string | null>
}

/** Só a conversa do Claude o app lê: é dela que sai o ponto no meio. O id é lido na hora, porque muda ao reabrir. */
export function claudeConversationReader(session: { command?: string; ptySessionId: string }): AgentScrollbarHost['readConversation'] {
  if (providerIdentity(session.command).id !== 'claude') return undefined
  return async () => {
    const read = await window.felixo?.pty?.readConversation?.({ sessionId: session.ptySessionId })
    return read?.ok ? (read.text ?? null) : null
  }
}

export type AgentScrollbar = { refresh: () => void; dispose: () => void }

/**
 * Desenha a barra dentro de `element` (o elemento do xterm) e a mantém em dia a
 * cada `refresh`. Arrastar o puxador rola uma linha por pixel, e encostá-lo numa
 * ponta vai ao começo ou ao fim; clicar na trilha anda meia página, e segurar
 * repete. A roda do mouse sobre a barra segue para o xterm, como no resto da tela.
 */
export function attachAgentScrollbar(element: HTMLElement, host: AgentScrollbarHost): AgentScrollbar {
  const bar = element.ownerDocument.createElement('div')
  bar.className = 'felixo-agent-scrollbar'
  bar.hidden = true
  bar.setAttribute('role', 'scrollbar')
  bar.setAttribute('aria-label', translate('agentes.rolagem.rotulo'))
  bar.setAttribute('aria-orientation', 'vertical')
  bar.setAttribute('aria-valuemin', '0')
  bar.setAttribute('aria-valuemax', '100')
  const thumb = element.ownerDocument.createElement('div')
  thumb.className = 'felixo-agent-scrollbar__thumb'
  bar.appendChild(thumb)
  element.appendChild(bar)

  let position: AgentScrollPosition | null = null
  let drag: { lastY: number; top: number } | null = null
  let repeat: ReturnType<typeof setTimeout> | undefined
  // Em `comparableText`. undefined: não pedida nesta subida; null: a caminho ou sem arquivo.
  let conversation: string | null | undefined
  let reading = 0
  let readAt = 0
  // Ponto estimado no meio da conversa, em %, e o que já está desenhado.
  let estimate: number | null = null
  let drawn: number | null = null

  const forgetConversation = () => {
    conversation = undefined
    reading += 1
  }

  const loadConversation = () => {
    if (!host.readConversation) return
    conversation = null
    readAt = Date.now()
    const asked = ++reading
    void host.readConversation().then(
      (text) => {
        if (asked !== reading) return
        conversation = text ? comparableText(text) : null
        refresh()
      },
      () => {},
    )
  }

  const refresh = () => {
    bar.hidden = !host.isActive()
    // Durante o arrasto o puxador é da mão da pessoa; a posição volta a valer ao soltar.
    if (bar.hidden || drag) return
    const screen = host.readScreen()
    const next = readAgentScrollPosition(screen)
    if (next === 'middle') {
      if (conversation === undefined) loadConversation()
      const at = conversation ? locateScreen(screen, conversation) : null
      // Tela sem trecho localizável mantém o último ponto em vez de saltar para o centro.
      if (at !== null) estimate = Math.min(99, Math.max(1, Math.round(at * 100)))
    } else {
      estimate = null
      // No fim a conversa cresce: a próxima subida lê o arquivo de novo.
      if (next !== 'start' && Date.now() - readAt >= REREAD_AFTER_MS) forgetConversation()
    }
    if (next === position && estimate === drawn) return
    position = next
    drawn = estimate
    const { now, text } =
      estimate === null
        ? POSITION[next]
        : { now: estimate, text: translate('agentes.rolagem.cerca', { estimate }) }
    bar.dataset.position = next
    if (estimate === null) bar.style.removeProperty('--felixo-scroll-at')
    else bar.style.setProperty('--felixo-scroll-at', String(estimate / 100))
    bar.setAttribute('aria-valuenow', String(now))
    bar.setAttribute('aria-valuetext', text)
    bar.title = text
  }

  const stop = () => {
    clearTimeout(repeat)
    if (drag) {
      drag = null
      thumb.style.top = ''
      delete bar.dataset.dragging
      refresh()
    }
  }

  const pageTowards = (clientY: number, delay: number) => {
    const box = thumb.getBoundingClientRect()
    // O puxador chegou ao ponteiro (ou à ponta): nada mais a andar.
    if (clientY >= box.top && clientY <= box.bottom) return
    host.send(clientY < box.top ? AGENT_SCROLL_INPUT.pageUp : AGENT_SCROLL_INPUT.pageDown)
    repeat = setTimeout(() => pageTowards(clientY, REPEAT_EVERY_MS), delay)
  }

  bar.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    // Sem os eventos de mouse compatíveis: o gesto não pode virar clique na CLI nem seleção do xterm.
    event.preventDefault()
    event.stopPropagation()
    try {
      bar.setPointerCapture(event.pointerId)
    } catch {
      // Ponteiro que o navegador já soltou: o gesto segue pelos eventos da própria barra.
    }
    host.focus()
    if (event.target !== thumb) {
      pageTowards(event.clientY, REPEAT_DELAY_MS)
      return
    }
    drag = { lastY: event.clientY, top: thumb.offsetTop }
    bar.dataset.dragging = 'true'
    thumb.style.top = `${drag.top}px`
  })

  bar.addEventListener('pointermove', (event) => {
    if (!drag) return
    const max = Math.max(0, bar.clientHeight - thumb.offsetHeight)
    const before = drag.top
    // Fora da trilha o puxador fica na ponta e só volta a andar quando o ponteiro volta até ele.
    const delta = Math.round(event.clientY - drag.lastY)
    const top = Math.min(max, Math.max(0, before + delta))
    drag = { top, lastY: drag.lastY + (top - before) }
    if (top === before) return
    thumb.style.top = `${top}px`
    if (top === 0) host.send(AGENT_SCROLL_INPUT.start)
    else if (top === max) host.send(AGENT_SCROLL_INPUT.end)
    else host.scrollLines(top - before)
  })

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) bar.addEventListener(type, stop)
  // A CLI pediu o movimento do mouse (`?1003`): sobre a barra, ele não é dela.
  for (const type of ['mousedown', 'mousemove', 'mouseup', 'click'] as const) {
    bar.addEventListener(type, (event) => event.stopPropagation())
  }

  refresh()
  return {
    refresh,
    dispose: () => {
      stop()
      forgetConversation()
      bar.remove()
    },
  }
}
