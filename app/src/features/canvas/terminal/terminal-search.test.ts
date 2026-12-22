import { describe, expect, it, vi } from 'vitest'
import { Terminal } from '@xterm/xterm'
import {
  compileTerminalSearch,
  createTerminalSearch,
  findInBuffer,
  isTerminalSearchShortcut,
  pickTerminalMatch,
  requestTerminalSearch,
  subscribeTerminalSearchRequest,
  terminalSearchSnippet,
  type TerminalSearchOptions,
} from './terminal-search'

/** Um xterm de verdade: a quebra automática e o caractere largo só existem no buffer real. */
async function terminalCom(texto: string, cols = 20, rows = 6): Promise<Terminal> {
  const terminal = new Terminal({ cols, rows, scrollback: 100, allowProposedApi: true })
  await new Promise<void>((resolve) => terminal.write(texto, resolve))
  return terminal
}

async function procurar(texto: string, termo: string, options: TerminalSearchOptions = {}, limit?: number) {
  const terminal = await terminalCom(texto)
  const pattern = compileTerminalSearch(termo, options)!
  return findInBuffer(terminal.buffer.active, terminal.cols, pattern, options.wholeWord, limit)
}

const posicoes = ({ matches }: Awaited<ReturnType<typeof procurar>>) => matches.map(({ row, col, length }) => [row, col, length])

describe('findInBuffer', () => {
  it('acha o termo que a largura do terminal partiu em duas linhas, com o tamanho em células', async () => {
    const achados = await procurar('aaaaaaaaaaaaaaaaaERRO fim\r\nerro', 'erro')
    expect(posicoes(achados)).toEqual([[0, 17, 4], [2, 0, 4]])
  })

  it('conta o caractere largo como duas colunas', async () => {
    expect(posicoes(await procurar('日本 erro 日本', 'erro'))).toEqual([[0, 5, 4]])
    expect(posicoes(await procurar('日本 erro 日本', '本 erro 日'))).toEqual([[0, 2, 10]])
  })

  it('maiúsculas, palavra inteira e expressão regular', async () => {
    const texto = 'Erro erros\r\nerro.ts é(erro)'
    expect((await procurar(texto, 'erro')).matches).toHaveLength(4)
    expect((await procurar(texto, 'Erro', { caseSensitive: true })).matches).toHaveLength(1)
    expect((await procurar(texto, 'erro', { wholeWord: true })).matches).toHaveLength(3)
    expect((await procurar(texto, 'erros?\\b', { regex: true })).matches).toHaveLength(4)
    expect((await procurar(texto, '.ts')).matches).toHaveLength(1)
    // Casa vazio não é ocorrência, e a expressão que não compila não derruba nada.
    expect((await procurar(texto, 'x*', { regex: true })).matches).toEqual([])
    expect(compileTerminalSearch('(', { regex: true })).toBeNull()
  })

  it('no teto ficam as ocorrências mais recentes', async () => {
    const achados = await procurar('a 1\r\na 2\r\na 3', 'a', {}, 2)
    expect(achados.capped).toBe(true)
    expect(achados.matches.map((match) => match.line)).toEqual(['a 2', 'a 3'])
  })

  it('o trecho corta a linha comprida em volta da ocorrência', () => {
    const line = `${'x'.repeat(100)}alvo${'y'.repeat(100)}`
    expect(terminalSearchSnippet({ line, index: 100 })).toBe(`…${'x'.repeat(30)}alvo${'y'.repeat(56)}…`)
    expect(terminalSearchSnippet({ line: '  alvo  ', index: 2 })).toBe('alvo')
  })
})

describe('pickTerminalMatch', () => {
  const matches = [{ row: 1, col: 0 }, { row: 5, col: 2 }, { row: 9, col: 0 }]

  it('próxima, anterior e a volta ao começo', () => {
    expect(pickTerminalMatch(matches, { row: 5, col: 2 }, 1)).toBe(2)
    expect(pickTerminalMatch(matches, { row: 9, col: 0 }, 1)).toBe(0)
    expect(pickTerminalMatch(matches, { row: 5, col: 2 }, -1)).toBe(0)
    expect(pickTerminalMatch(matches, { row: 1, col: 0 }, -1)).toBe(2)
  })

  it('ao digitar, fica na atual, vai à seguinte ou à mais perto acima', () => {
    expect(pickTerminalMatch(matches, { row: 5, col: 2 }, 0)).toBe(1)
    expect(pickTerminalMatch(matches, { row: 6, col: 0 }, 0)).toBe(2)
    expect(pickTerminalMatch(matches, { row: 20, col: 0 }, 0)).toBe(2)
  })
})

/** O buffer é o do xterm; o que precisa de tela (seleção, rolagem, decoração) é anotado. */
async function buscaSobre(texto: string) {
  const xterm = await terminalCom(texto, 20, 2)
  let selecao: { x: number; y: number } | undefined
  const marcadores: { dispose: ReturnType<typeof vi.fn> }[] = []
  const tela = {
    buffer: xterm.buffer,
    cols: xterm.cols,
    rows: xterm.rows,
    select: vi.fn((x: number, y: number) => {
      selecao = { x, y }
    }),
    getSelectionPosition: () => (selecao ? { start: selecao, end: selecao } : undefined),
    clearSelection: vi.fn(() => {
      selecao = undefined
    }),
    scrollToLine: vi.fn(),
    registerMarker: vi.fn(() => {
      const marcador = { dispose: vi.fn() }
      marcadores.push(marcador)
      return marcador as never
    }),
    registerDecoration: vi.fn(),
    onResize: vi.fn(() => ({ dispose: vi.fn() })),
  }
  return { tela, marcadores, busca: createTerminalSearch(tela) }
}

describe('createTerminalSearch', () => {
  it('seleciona, conta, destaca e rola até a ocorrência fora da vista', async () => {
    const { tela, busca, marcadores } = await buscaSobre('erro um\r\nnada\r\nnada\r\nerro dois\r\nfim')
    // O que está à vista primeiro: a última.
    expect(busca.run('erro', {}, 0)).toEqual({ current: 2, total: 2, capped: false })
    expect(tela.select).toHaveBeenLastCalledWith(0, 3, 4)
    expect(tela.scrollToLine).not.toHaveBeenCalled()
    expect(tela.registerDecoration).toHaveBeenCalledTimes(2)

    expect(busca.run('erro', {}, 1).current).toBe(1)
    expect(tela.scrollToLine).toHaveBeenLastCalledWith(0)
    expect(busca.run('erro', {}, -1).current).toBe(2)
    // Cada passada refaz os destaques, sem acumular os de antes.
    expect(marcadores.filter((marcador) => marcador.dispose.mock.calls.length === 0)).toHaveLength(2)

    // O resultado clicado na Busca leva à ocorrência mais perto daquela linha.
    expect(busca.run('erro', {}, 0, { row: 0, col: 0 }).current).toBe(1)

    busca.close()
    expect(tela.getSelectionPosition()).toBeUndefined()
    expect(marcadores.every((marcador) => marcador.dispose.mock.calls.length === 1)).toBe(true)
  })

  it('sem ocorrência, termo vazio ou expressão inválida, limpa a seleção', async () => {
    const { tela, busca } = await buscaSobre('erro')
    busca.run('erro', {}, 0)
    expect(busca.run('outra', {}, 0)).toEqual({ current: 0, total: 0, capped: false })
    expect(tela.getSelectionPosition()).toBeUndefined()
    expect(busca.run('(', { regex: true }, 0).invalid).toBe(true)
    expect(busca.run('', {}, 0).invalid).toBeUndefined()
  })
})

describe('atalho e pedido da Busca', () => {
  const tecla = { key: 'F', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }

  it('Ctrl+Shift+F no Windows e no Linux, Cmd+F no macOS; Ctrl+F segue para a CLI', () => {
    expect(isTerminalSearchShortcut({ ...tecla, ctrlKey: true, shiftKey: true }, 'win32')).toBe(true)
    expect(isTerminalSearchShortcut({ ...tecla, key: 'f', ctrlKey: true }, 'linux')).toBe(false)
    expect(isTerminalSearchShortcut({ ...tecla, key: 'f', metaKey: true }, 'darwin')).toBe(true)
    expect(isTerminalSearchShortcut({ ...tecla, key: 'f', ctrlKey: true }, 'darwin')).toBe(false)
  })

  it('o pedido espera o painel abrir e é entregue uma vez só', () => {
    const abrir = vi.fn()
    requestTerminalSearch('a', { query: 'erro', near: { row: 3, col: 0 } })
    subscribeTerminalSearchRequest('b', abrir)()
    expect(abrir).not.toHaveBeenCalled()
    const sair = subscribeTerminalSearchRequest('a', abrir)
    subscribeTerminalSearchRequest('a', abrir)()
    expect(abrir).toHaveBeenCalledTimes(1)
    requestTerminalSearch('a', { query: 'outra', near: { row: 1, col: 0 } })
    expect(abrir).toHaveBeenCalledTimes(2)
    sair()
  })
})
