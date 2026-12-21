import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * O diálogo de Configurações abre com um pop-in (cresce de 0,92 para 1 com fade). Estes testes leem o
 * `index.css` porque o jsdom não anima: um teste só de classe (`felixo-anim-dialog-in` presente) passou o
 * tempo todo em que a animação era invisível, e é por isso que o conserto de 10/12/2026 não resolveu.
 */
const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function block(header: string): string {
  const start = css.indexOf(header)
  expect(start, `não achei ${header}`).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = css.indexOf('{', start); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1)
  }
  throw new Error(`bloco sem fim: ${header}`)
}

const CLASSES = ['felixo-anim-dialog-in', 'felixo-anim-dialog-out', 'felixo-anim-backdrop-in', 'felixo-anim-backdrop-out']

describe('pop-in do diálogo de Configurações (CSS)', () => {
  it('nasce pequeno e transparente e termina no tamanho cheio', () => {
    const entrada = block('@keyframes felixo-dialog-in')
    expect(entrada).toMatch(/0%\s*\{[^}]*opacity:\s*0;[^}]*transform:\s*scale\(0\.92\)/)
    expect(entrada).toMatch(/100%\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*scale\(1\)/)
  })

  it('entra em 160 a 240 ms (MOTION.md) e sem a curva que gasta o movimento nos primeiros 50 ms', () => {
    const regra = block('.felixo-anim-dialog-in {')
    const duracao = /felixo-dialog-in\s+(\d+)ms/.exec(regra)
    expect(duracao).not.toBeNull()
    expect(Number(duracao?.[1])).toBeGreaterThanOrEqual(160)
    expect(Number(duracao?.[1])).toBeLessThanOrEqual(240)
    // `cubic-bezier(0.2, 0.8, 0.2, 1)` (--f-core-ease) termina 77% do caminho em 50 ms: o movimento some.
    expect(regra).not.toContain('--f-core-ease')
    expect(block('@keyframes felixo-dialog-in')).toContain('animation-timing-function: ease-out')
  })

  it('sai suave: encolhe um pouco e some, no mesmo tempo que o JS espera para desmontar', () => {
    const saida = block('@keyframes felixo-dialog-out')
    expect(saida).toMatch(/to\s*\{[^}]*opacity:\s*0;[^}]*transform:\s*scale\(0\.9[4-8]\)/)
    expect(block('.felixo-anim-dialog-out {')).toMatch(/felixo-dialog-out\s+160ms/)
  })

  it('o cartão dos grupos usa a tinta do tema, tem hover e foco, e o alto contraste reforça a borda', () => {
    const cartao = block('.felixo-settings-card {')
    expect(cartao).toContain('border: 1px solid rgb(var(--f-ink-rgb)')
    expect(cartao).toMatch(/border-radius:\s*1[2-6]px/)
    expect(block('.felixo-settings-card:hover {')).toContain('--f-ink-rgb')
    expect(block('.felixo-settings-card:focus-within {')).toContain('--f-ink-rgb')
    // A caixa antiga vem direto no cartão ou na coluna ao lado do selo (`SettingRow`): as duas perdem a borda.
    expect(block(".felixo-settings-card > .rounded-2xl.border,\n.felixo-settings-card-body > .rounded-2xl.border {")).toContain('border: 0')
    expect(block(":root[data-theme='high_contrast'] .felixo-settings-card {")).toContain('rgba(125, 211, 252')
  })

  it('o cartão só transiciona cor e perde a transição em reduced motion e no Modo Performance', () => {
    expect(block('.felixo-settings-card {')).toMatch(/transition:\s*border-color[^;]*,\s*background-color/)
    expect(block('@media (prefers-reduced-motion: reduce)')).toMatch(/\.felixo-settings-card\s*\{\s*transition:\s*none/)
    expect(css).toMatch(/:root\[data-performance-mode='on'\] \.felixo-settings-card\s*\{\s*transition:\s*none/)
  })

  it('reduced motion e Modo Performance cortam as quatro classes, nos dois blocos', () => {
    const reduced = block('@media (prefers-reduced-motion: reduce)')
    for (const nome of CLASSES) {
      expect(reduced, `${nome} no reduced motion`).toContain(`.${nome}`)
      expect(css, `${nome} no Modo Performance`).toContain(`:root[data-performance-mode='on'] .${nome}`)
    }
  })
})
