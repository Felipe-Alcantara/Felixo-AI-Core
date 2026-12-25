import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// O jsdom não calcula sobreposição: aqui ficam presas as três camadas que o app desenha.
const css = readFileSync(new URL('../../../index.css', import.meta.url), 'utf8')
const camada = (seletor: RegExp) => Number(new RegExp(`${seletor.source}[^{}]*\\{[^}]*z-index:\\s*(\\d+)`).exec(css)?.[1])

describe('camadas da gaveta que cobre o canvas', () => {
  const telaCheia = camada(/\n\.felixo-terminal-drawer\.felixo-terminal-drawer--fullscreen/)
  const painel = camada(/body:has\(\.felixo-terminal-drawer--fullscreen, \[data-felixo-terminal-drawer-maximized="true"\]\) \[data-felixo-canvas-panel\]/)

  it('o painel de ferramenta fica acima da gaveta (z 30 com foco, ou tela cheia)', () => {
    expect(painel).toBeGreaterThan(Math.max(30, telaCheia))
  })

  it('avisos, aprovações e diálogos (z 40 em diante) ficam acima da tela cheia e do painel', () => {
    expect(telaCheia).toBeLessThan(40)
    expect(painel).toBeLessThan(40)
  })
})
