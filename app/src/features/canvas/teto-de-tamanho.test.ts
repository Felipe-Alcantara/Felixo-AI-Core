import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Dois arquivos faz-tudo: o teto é o tamanho de 22/12/2026 com folga para correção. Ele só desce.
const TETOS: [arquivo: string, teto: number][] = [
  ['components/CanvasView.tsx', 3470],
  ['terminal/terminal-session-store.ts', 3840],
]

describe('teto de tamanho', () => {
  it.each(TETOS)('%s não passa de %i linhas', (arquivo, teto) => {
    const linhas = readFileSync(join(__dirname, arquivo), 'utf8').split('\n').length - 1
    expect(
      linhas,
      `${arquivo} passou do teto de linhas. Leve a lógica nova para um módulo ou hook próprio, com teste; ` +
        'não corte comentário nem junte linhas para caber. Ao extrair um trecho, baixe o teto.',
    ).toBeLessThanOrEqual(teto)
  })
})
