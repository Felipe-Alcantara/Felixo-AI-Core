// Busca no texto que o xterm ainda guarda, na gaveta e na Busca do canvas.
//
// Própria, e não o `@xterm/addon-search`: não pede dependência nova, e a gaveta
// e a Busca leem o buffer do mesmo jeito. Só alcança o buffer ativo: com um app
// na tela alternativa, é a tela dele.
import type { IBuffer, IDisposable, IMarker, Terminal } from '@xterm/xterm'

export type TerminalSearchOptions = { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean }

export type TerminalSearchPosition = { row: number; col: number }

/** `col` e `length` em células (o que o `terminal.select` pede); `line` e `index`, para o trecho. */
export type TerminalSearchMatch = TerminalSearchPosition & { length: number; line: string; index: number }

export type TerminalSearchResult = {
  /** Posição da ocorrência em destaque, a partir de 1; 0 sem ocorrência. */
  current: number
  total: number
  /** Há mais ocorrências que o teto: ficaram as mais recentes. */
  capped: boolean
  /** Expressão regular que não compila. */
  invalid?: boolean
}

/** Cada ocorrência destacada é uma decoração do xterm: sem teto, procurar "a" criaria dezenas de milhares. */
export const TERMINAL_SEARCH_LIMIT = 1000

/** Atrás das ocorrências; a atual leva por cima a cor de seleção do xterm. */
const HIGHLIGHT_COLOR = '#6b5410'
const WORD_CHAR = /[\p{L}\p{N}_]/u
const NOTHING: TerminalSearchResult = { current: 0, total: 0, capped: false }

export function compileTerminalSearch(query: string, options: TerminalSearchOptions = {}): RegExp | null {
  try {
    const source = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(source, options.caseSensitive ? 'g' : 'gi')
  } catch {
    return null
  }
}

function isWholeWord(text: string, index: number, length: number) {
  const before = Array.from(text.slice(Math.max(0, index - 2), index)).pop() ?? ''
  const after = String.fromCodePoint(text.codePointAt(index + length) ?? 32)
  return !WORD_CHAR.test(before) && !WORD_CHAR.test(after)
}

/** Célula inicial e final de cada caractere do texto: caractere largo ocupa duas células e um só índice. */
function cellOffsets(buffer: IBuffer, start: number, end: number, cols: number) {
  const from: number[] = []
  const to: number[] = []
  for (let row = start; row <= end; row += 1) {
    const line = buffer.getLine(row)
    for (let x = 0; x < cols; x += 1) {
      const cell = line?.getCell(x)
      const width = cell?.getWidth() ?? 1
      if (width === 0) continue
      const chars = cell?.getChars() || ' '
      for (let unit = 0; unit < chars.length; unit += 1) {
        from.push(row * cols + x)
        to.push(row * cols + x + width)
      }
    }
  }
  return { from, to }
}

/** Ocorrências de cima para baixo. A linha que a tela quebrou conta como uma só. */
export function findInBuffer(
  buffer: IBuffer,
  cols: number,
  pattern: RegExp,
  wholeWord = false,
  limit = TERMINAL_SEARCH_LIMIT,
): { matches: TerminalSearchMatch[]; capped: boolean } {
  const matches: TerminalSearchMatch[] = []
  let capped = false
  // De baixo para cima: no teto ficam as mais recentes, e a busca para cedo.
  for (let end = buffer.length - 1, start: number; end >= 0 && !capped; end = start - 1) {
    start = end
    while (start > 0 && buffer.getLine(start)?.isWrapped) start -= 1
    let line = ''
    for (let row = start; row <= end; row += 1) {
      line += buffer.getLine(row)?.translateToString(row === end, 0, cols) ?? ''
    }
    const found = Array.from(line.matchAll(pattern)).filter(
      (match) => match[0] !== '' && (!wholeWord || isWholeWord(line, match.index, match[0].length)),
    )
    if (found.length === 0) continue
    // Só as linhas com ocorrência pagam a leitura célula a célula.
    const cells = cellOffsets(buffer, start, end, cols)
    for (let i = found.length - 1; i >= 0; i -= 1) {
      if (matches.length >= limit) {
        capped = true
        break
      }
      const { index } = found[i]
      const offset = cells.from[index]
      matches.push({
        row: Math.floor(offset / cols),
        col: offset % cols,
        length: cells.to[index + found[i][0].length - 1] - offset,
        line,
        index,
      })
    }
  }
  return { matches: matches.reverse(), capped }
}

/** Para onde ir a partir de `anchor`: `step` 1 é a próxima, -1 a anterior, 0 a atual ou a seguinte. */
export function pickTerminalMatch(
  matches: TerminalSearchPosition[],
  anchor: TerminalSearchPosition,
  step: -1 | 0 | 1,
): number {
  const compare = (match: TerminalSearchPosition) => match.row - anchor.row || match.col - anchor.col
  if (step === -1) {
    const index = matches.findLastIndex((match) => compare(match) < 0)
    return index < 0 ? matches.length - 1 : index
  }
  const index = matches.findIndex((match) => compare(match) >= step)
  if (index >= 0) return index
  // Nada daqui para baixo: a próxima dá a volta; quem acabou de digitar fica na mais perto, acima.
  return step === 1 ? 0 : matches.length - 1
}

/** O trecho em volta da ocorrência, para a lista da Busca do canvas. */
export function terminalSearchSnippet({ line, index }: Pick<TerminalSearchMatch, 'line' | 'index'>, size = 90) {
  const start = Math.max(0, index - 30)
  const snippet = line.slice(start, start + size).trim()
  return `${start > 0 ? '…' : ''}${snippet}${start + size < line.length ? '…' : ''}`
}

type SearchableTerminal = Pick<
  Terminal,
  | 'buffer'
  | 'cols'
  | 'rows'
  | 'select'
  | 'getSelectionPosition'
  | 'clearSelection'
  | 'scrollToLine'
  | 'registerMarker'
  | 'registerDecoration'
  | 'onResize'
>

export type TerminalSearch = ReturnType<typeof createTerminalSearch>

export function createTerminalSearch(terminal: SearchableTerminal) {
  let markers: IMarker[] = []
  let current: TerminalSearchPosition | undefined
  let query = ''
  let options: TerminalSearchOptions = {}
  let resize: IDisposable | undefined

  const clearHighlights = () => {
    markers.forEach((marker) => marker.dispose())
    markers = []
  }

  const highlight = ({ row, col, length }: TerminalSearchMatch) => {
    const buffer = terminal.buffer.active
    const { cols } = terminal
    for (let offset = row * cols + col, end = offset + length; offset < end; ) {
      const x = offset % cols
      const width = Math.min(end - offset, cols - x)
      const marker = terminal.registerMarker(Math.floor(offset / cols) - buffer.baseY - buffer.cursorY)
      if (marker) {
        markers.push(marker)
        terminal.registerDecoration({ marker, x, width, backgroundColor: HIGHLIGHT_COLOR })
      }
      offset += width
    }
  }

  const find = (pattern: RegExp, wholeWord?: boolean) =>
    findInBuffer(terminal.buffer.active, terminal.cols, pattern, wholeWord)

  /** `near` leva à ocorrência mais perto daquela linha (o resultado clicado na Busca). */
  const run = (
    nextQuery: string,
    nextOptions: TerminalSearchOptions,
    step: -1 | 0 | 1,
    near?: TerminalSearchPosition,
  ): TerminalSearchResult => {
    query = nextQuery
    options = nextOptions
    clearHighlights()
    const pattern = query ? compileTerminalSearch(query, options) : null
    const { matches, capped } = pattern ? find(pattern, options.wholeWord) : { matches: [], capped: false }
    if (matches.length === 0) {
      current = undefined
      terminal.clearSelection()
      return query && !pattern ? { ...NOTHING, invalid: true } : NOTHING
    }
    // Mudar as linhas apaga a seleção do xterm: repõe depois que ele terminou de encaixar.
    resize ??= terminal.onResize(() => queueMicrotask(() => {
      if (resize && current) run(query, options, 0, current)
    }))

    const buffer = terminal.buffer.active
    let index: number
    if (near) {
      const distance = (match: TerminalSearchMatch) => Math.abs(match.row - near.row) * terminal.cols + Math.abs(match.col - near.col)
      index = matches.reduce((best, match, i) => (distance(match) < distance(matches[best]) ? i : best), 0)
    } else {
      const selected = terminal.getSelectionPosition()?.start
      // Sem seleção nem busca anterior, parte do que está à vista.
      const visible = { row: buffer.viewportY + (step === -1 ? terminal.rows : 0), col: step === 1 ? -1 : 0 }
      index = pickTerminalMatch(matches, selected ? { row: selected.y, col: selected.x } : (current ?? visible), step)
    }

    const match = matches[index]
    current = { row: match.row, col: match.col }
    // Na tela alternativa o xterm não decora, e o marcador cairia no buffer normal.
    if (buffer.type === 'normal') matches.forEach(highlight)
    if (match.row < buffer.viewportY || match.row >= buffer.viewportY + terminal.rows) {
      terminal.scrollToLine(Math.max(0, match.row - Math.floor(terminal.rows / 2)))
    }
    terminal.select(match.col, match.row, match.length)
    return { current: index + 1, total: matches.length, capped }
  }

  return {
    find,
    run,
    /** Tira os destaques e a seleção: com ela de pé, o Ctrl+C copiaria em vez de interromper o agente. */
    close() {
      resize?.dispose()
      resize = undefined
      current = undefined
      clearHighlights()
      terminal.clearSelection()
    },
  }
}

export function isTerminalSearchShortcut(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
  platform: string,
): boolean {
  if (event.altKey || event.key.toLowerCase() !== 'f') return false
  return platform === 'darwin'
    ? event.metaKey && !event.ctrlKey && !event.shiftKey
    : event.ctrlKey && event.shiftKey && !event.metaKey
}

// O clique num resultado da Busca do canvas pede ao painel da gaveta, aberto agora ou logo depois.
export type TerminalSearchRequest = { query: string; near: TerminalSearchPosition }

const pending = new Map<string, TerminalSearchRequest>()
const listeners = new Set<() => void>()

export function requestTerminalSearch(sessionId: string, request: TerminalSearchRequest) {
  pending.set(sessionId, request)
  listeners.forEach((listener) => listener())
}

/** Entrega (uma vez) o pedido deste agente, o que já esperava ou o que chegar. */
export function subscribeTerminalSearchRequest(sessionId: string, open: (request: TerminalSearchRequest) => void) {
  const take = () => {
    const request = pending.get(sessionId)
    if (!request) return
    pending.delete(sessionId)
    open(request)
  }
  listeners.add(take)
  take()
  return () => {
    listeners.delete(take)
  }
}
