// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

/**
 * Trava de atualização: o app corrige o documento que o xterm guarda para o
 * "soltar o botão" (`_core._document`, ver `seguirJanela`). É um campo privado:
 * se uma versão nova o renomear, o clique numa janela destacada volta a quebrar
 * sem nenhum erro. Este teste reprova antes.
 */
describe('xterm: documento dos eventos de mouse', () => {
  const pacote = readFileSync(createRequire(import.meta.url).resolve('@xterm/xterm'), 'utf8')

  it('o pacote publicado ainda guarda o documento em _document e o usa no mouseup', () => {
    expect(pacote).toMatch(/this\._document=\w+\.ownerDocument/)
    expect(pacote).toMatch(/this\._document\.addEventListener\("mouseup"/)
  })
})
