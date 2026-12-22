import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\r\n/g, '\n')
const regra = (seletor: string) => css.split(`\n${seletor} {\n`)[1]?.split('}')[0] ?? ''

// Medido no app em 21/12/2026; o jsdom não faz layout, então aqui só se fixa a regra.
describe('o CSS do app não estraga o xterm', () => {
  it('zera o espaçamento herdado do body, que cortava as últimas colunas', () => {
    expect(regra('.xterm')).toContain('letter-spacing: 0;')
  })

  it('mantém a barra nativa à vista só com histórico para rolar, apesar do `.invisible` do Tailwind', () => {
    const barra = regra('.xterm:not([data-sem-historico]) .xterm-scrollable-element > .invisible.fade.vertical')
    expect(barra).toContain('visibility: visible;')
    expect(barra).toContain('opacity: 1;')
  })
})
