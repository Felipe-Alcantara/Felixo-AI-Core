import { describe, expect, it } from 'vitest'
import { parseDiff } from './git-diff'

const DIFF = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1111111..2222222 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -10,4 +10,5 @@ function exemplo() {',
  ' contexto antes',
  '-linha removida',
  '+linha nova A',
  '+linha nova B',
  ' contexto depois',
].join('\n')

describe('parseDiff', () => {
  it('numera cada lado conforme o tipo da linha', () => {
    const linhas = parseDiff(DIFF)
    const conteudo = linhas.filter((linha) => linha.kind !== 'meta' && linha.kind !== 'hunk')

    expect(conteudo.map((linha) => [linha.kind, linha.oldNumber, linha.newNumber])).toEqual([
      // O trecho começa na linha 10 dos dois lados.
      ['context', 10, 10],
      // Removida só existe no lado antigo.
      ['removed', 11, null],
      // Adicionadas só no lado novo, e seguem da 11 porque a removida não
      // ocupa posição lá.
      ['added', null, 11],
      ['added', null, 12],
      // O contexto seguinte já reflete o descompasso entre os dois lados.
      ['context', 12, 13],
    ])
  })

  it('classifica cabeçalhos como metadado, sem numerá-los', () => {
    const linhas = parseDiff(DIFF)
    const meta = linhas.filter((linha) => linha.kind === 'meta')

    expect(meta).toHaveLength(4)
    expect(meta.every((linha) => linha.oldNumber === null && linha.newNumber === null)).toBe(true)
    expect(linhas.filter((linha) => linha.kind === 'hunk')).toHaveLength(1)
  })

  it('remove o marcador da coluna e preserva o conteúdo da linha', () => {
    const linhas = parseDiff(DIFF)
    const adicionadas = linhas.filter((linha) => linha.kind === 'added')

    expect(adicionadas.map((linha) => linha.text)).toEqual(['linha nova A', 'linha nova B'])
  })

  it('lê um segundo trecho a partir do próprio cabeçalho', () => {
    const comDoisTrechos = [
      '@@ -1,2 +1,2 @@',
      '-um',
      '+dois',
      '@@ -50,1 +50,2 @@',
      ' cinquenta',
      '+cinquenta e um',
    ].join('\n')

    const linhas = parseDiff(comDoisTrechos)
    const ultima = linhas[linhas.length - 1]

    // Sem reler o cabeçalho a numeração continuaria de 2, e não de 50.
    expect(ultima).toMatchObject({ kind: 'added', newNumber: 51 })
  })

  it('trata o aviso de arquivo sem quebra final como metadado', () => {
    const linhas = parseDiff(['@@ -1 +1 @@', '-a', '+b', '\\ No newline at end of file'].join('\n'))

    expect(linhas[linhas.length - 1].kind).toBe('meta')
  })

  it('dentro do trecho, linha que começa com "-- " ou "++ " é conteúdo, não cabeçalho', () => {
    // Um comentário SQL removido sai do git como "--- comentário".
    const linhas = parseDiff('@@ -1,2 +1,2 @@\n--- antigo\n+++ novo\n fim\n')

    expect(linhas.map((linha) => [linha.kind, linha.text])).toEqual([
      ['hunk', '@@ -1,2 +1,2 @@'],
      ['removed', '-- antigo'],
      ['added', '++ novo'],
      // A quebra de linha final do diff não vira uma linha a mais.
      ['context', 'fim'],
    ])
  })

  it('o cabeçalho do arquivo seguinte volta a ser metadado', () => {
    const linhas = parseDiff(['@@ -1 +1 @@', '-a', '+b', 'diff --git a/x b/x', '--- a/x', '+++ b/x'].join('\n'))

    expect(linhas.slice(3).map((linha) => linha.kind)).toEqual(['meta', 'meta', 'meta'])
  })

  it('devolve lista vazia quando não há diff', () => {
    expect(parseDiff(null)).toEqual([])
    expect(parseDiff('')).toEqual([])
  })
})
