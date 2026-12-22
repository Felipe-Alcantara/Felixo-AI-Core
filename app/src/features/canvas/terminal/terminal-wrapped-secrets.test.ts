/**
 * Do fluxo gravado da CLI real até o texto da passagem: a leitura do terminal
 * (`readTranscript`) e a redação do main (`redactWrappedSecrets`), com segredos
 * falsos que a própria CLI partiu em várias linhas.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { replayFixture, type TerminalFixture } from './__fixtures__/terminal-output/replay-fixture'
import { readTranscript } from './terminal-buffer-reader'

const require = createRequire(import.meta.url)
const { redactSecrets, redactWrappedSecrets } = require('../../../../electron/services/secret-redaction.cjs') as {
  redactSecrets: (text: string) => string
  redactWrappedSecrets: (text: string) => string
}

// Os segredos falsos repetem este miolo: qualquer pedaço dele no texto é vazamento.
const PEDACO = /FALSO|abcdefg|hij01|23456789|KLMNOP|QRSTuv|vwxyz/

describe('segredo partido pela quebra da CLI (Claude Code gravado)', () => {
  it.each([100, 50])('em %i colunas, nada dos segredos chega à passagem', async (cols) => {
    const fixture = JSON.parse(
      readFileSync(join(__dirname, '__fixtures__', 'wrapped-secrets', `claude-${cols}.json`), 'utf8'),
    ) as TerminalFixture
    const transcript = readTranscript(await replayFixture(fixture))
    // A gravação tem os segredos partidos, e linha a linha a cauda passava.
    expect(redactSecrets(transcript)).toMatch(PEDACO)

    const texto = redactWrappedSecrets(transcript)
    expect(texto.split('\n').filter((linha) => PEDACO.test(linha))).toEqual([])
    for (const trecho of ['guarde este [oculto] por favor', 'O token novo é', 'vale por trinta dias', 'https://api.example.com/v1', 'no meio da']) {
      expect(texto.replace(/\s+/g, ' ')).toContain(trecho)
    }
    // O parágrafo sem segredo, também quebrado pela CLI, sai como entrou.
    const final = transcript.slice(transcript.indexOf('Fim da resposta'))
    expect(texto).toContain(final)
  })
})
