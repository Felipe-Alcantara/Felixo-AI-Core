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

  // `seguirJanela` também solta o quadro que ficou pedido na janela anterior (campos privados do RenderDebouncer).
  it('o pacote ainda guarda o quadro pendente em _renderDebouncer._animationFrame, pedido pela janela do terminal', () => {
    expect(pacote).toMatch(/this\._renderDebouncer=new /)
    expect(pacote).toMatch(/this\._animationFrame\|\|\(this\._animationFrame=this\._coreBrowserService\.window\.requestAnimationFrame\(/)
    expect(pacote).toMatch(/_innerRefresh\(\)\{if\(this\._animationFrame=void 0/)
  })
})

