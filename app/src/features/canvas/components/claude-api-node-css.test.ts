import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cssDoEstilo } from '../../shared/test-support/css-do-estilo'

const css = cssDoEstilo('colorido')
const node = readFileSync(new URL('./ClaudeApiNode.tsx', import.meta.url), 'utf8')

// Variável CSS que não existe falha calada: a borda cai em `currentcolor`.
describe('tokens do bloco do Claude por chave', () => {
  it('só usa variáveis --f-* declaradas em index.css', () => {
    const used = new Set([...node.matchAll(/(?:var\(|-\()(--f-[a-z0-9-]+)/g)].map((match) => match[1]))
    expect(used.size).toBeGreaterThan(0)
    expect([...used].filter((name) => !new RegExp(`${name}\\s*:`).test(css))).toEqual([])
  })
})
