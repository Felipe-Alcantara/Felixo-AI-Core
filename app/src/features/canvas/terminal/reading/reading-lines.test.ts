import { describe, expect, it } from 'vitest'

import { createHeadlessTerminal, writeTo } from '../__fixtures__/terminal-output/replay-fixture'
import { createTerminalLineReader } from './reading-lines'

const COLS = 20

/** As linhas lógicas de uma tela escrita sem quebra entre as linhas, que o xterm marca como continuação. */
async function linesOf(...rows: string[]): Promise<string[]> {
  const terminal = await createHeadlessTerminal(COLS, 10)
  await writeTo(terminal, rows.map((row, index) => (index < rows.length - 1 ? row.padEnd(COLS) : row)).join(''))
  return createTerminalLineReader().read(terminal.buffer.active, COLS).lines.map((line) => line.text.trimEnd()).filter(Boolean)
}

describe('continuação marcada pelo ConPTY do Windows', () => {
  it('uma linha quebrada pela largura volta a ser uma', async () => {
    expect(await linesOf(`${'a'.repeat(COLS)}bbb`)).toEqual([`${'a'.repeat(COLS)}bbb`])
  })

  it('depois de linha em branco, a fala da pessoa começa uma linha', async () => {
    expect(await linesOf('', '› oi')).toEqual(['› oi'])
  })

  it('depois de uma régua, a caixa de digitação começa uma linha', async () => {
    expect(await linesOf('─'.repeat(COLS), '❯ ')).toEqual(['─'.repeat(COLS), '❯'])
  })

  it('linha recuada depois de uma preenchida com espaços é outra linha', async () => {
    expect(await linesOf('blocos em', '  Markdown')).toEqual(['blocos em', '  Markdown'])
  })
})
