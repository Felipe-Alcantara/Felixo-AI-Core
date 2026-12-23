import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { dizer } from '../dizer'
import type { Diagrama } from '../modelo'
import { FORMATOS, detectar, ler, type Formato } from '.'

const arquivo = (nome: string) => readFileSync(fileURLToPath(new URL(`../__fixtures__/${nome}`, import.meta.url)), 'utf8').replaceAll('\r\n', '\n')

/** A ordem de escrita varia entre os formatos; a topologia, não. */
function normalizar(d: Diagrama | null) {
  if (!d) return null
  const porChave = <T extends object>(lista: T[]) =>
    lista.map((x) => JSON.stringify(x, Object.keys(x).sort())).sort()
  return { ...d, nos: porChave(d.nos), grupos: porChave(d.grupos), ligacoes: porChave(d.ligacoes) }
}
const erros = (formato: Formato, fonte: string) => ler(formato, fonte).erros.map((e) => `${e.linha}: ${dizer(e.mensagem)}`)
const ligacoes = (fonte: string) => {
  const lido = ler('ascii', fonte)
  expect(lido.erros).toEqual([])
  return lido.diagrama!.ligacoes
}

describe('as três fontes', () => {
  it('viram exatamente o mesmo modelo', () => {
    const [dsl, ascii, json] = FORMATOS.map((f) => {
      const { diagrama, erros } = ler(f, arquivo(`loja-online.${f}`))
      expect(erros, f).toEqual([])
      return normalizar(diagrama)
    })
    expect(dsl!.nos).toHaveLength(6)
    expect(dsl!.grupos).toHaveLength(1)
    expect(dsl!.ligacoes).toHaveLength(5)
    expect(ascii).toEqual(dsl)
    expect(json).toEqual(dsl)
  })

  it.each(FORMATOS)('%s é reconhecido pelo conteúdo', (f) => {
    expect(detectar(arquivo(`loja-online.${f}`))).toBe(f)
  })

  it('a extensão do arquivo vale mais que o conteúdo', () => {
    expect(detectar('{ "nos": [] }', 'C:\\projeto\\App.DSL')).toBe('dsl')
    expect(detectar('servico a', 'nota.md')).toBe('dsl')
  })

  it('os exemplos do guia funcionam', () => {
    const guia = readFileSync(fileURLToPath(new URL('../GUIA-FORMATO.md', import.meta.url)), 'utf8').replaceAll('\r\n', '\n')
    const blocos = [...guia.matchAll(/```(?:json)?\n([\s\S]*?)```/g)].map((m) => m[1])
    expect(blocos.map((b) => detectar(b))).toEqual(FORMATOS)
    for (const b of blocos) expect(ler(detectar(b), b).erros).toEqual([])
  })

  it.each(FORMATOS)('%s vazio explica o que falta', (f) => {
    expect(erros(f, f === 'json' ? '{}' : '')).toEqual(['1: O diagrama está vazio. Escreva pelo menos uma caixa.'])
  })
})

describe('DSL', () => {
  it('aceita grupo dentro de grupo, acento nos comandos e caixa sem nome', () => {
    const { diagrama } = ler('dsl', 'título T\ndireção baixo\ngrupo a "A" {\ngrupo b {\nserviço x\n}\n}')
    expect(diagrama).toEqual({
      titulo: 'T',
      direcao: 'baixo',
      nos: [{ id: 'x', nome: 'x', tipo: 'servico', grupo: 'b' }],
      grupos: [{ id: 'a', nome: 'A' }, { id: 'b', nome: 'b', grupo: 'a' }],
      ligacoes: [],
    })
  })

  it.each([
    ['servico a\na -> b', /^2: A ligação usa "b", que não existe/],
    ['servico a\nservico a', /^2: O id "a" já foi usado na linha 1/],
    ['servico a\n\ngrupo g "G" {\nservico b', /^3: O grupo "g" abriu aqui e não fechou/],
    ['servico a\n}', /^2: Este "}" não fecha/],
    ['servico a Nome sem aspas', /^1: Caixa incompleta/],
    ['servico a\nbanana x', /^2: Não entendi "banana"/],
    ['servico a\nservico b\na --> b', /^3: Ligação mal escrita/],
    ['direcao cima\nservico a', /^1: Direção "cima" não existe/],
    ['grupo g {\nservico a\n}\ng -> a', /^4: "g" e "a" estão um dentro do outro/],
  ])('diz a linha e o conserto: %j', (fonte, esperado) => {
    expect(erros('dsl', fonte)).toHaveLength(1)
    expect(erros('dsl', fonte)[0]).toMatch(esperado)
  })
})

describe('JSON', () => {
  it.each([
    ['{\n "nos": [\n  { "id": "a" }\n  { "id": "b" }\n ]\n}', /^4: Faltou uma vírgula/],
    ['{\n "nos": [\n  { "id": "a" },\n ]\n}', /^4: Faltou um valor/],
    ['{\n "nos": [\n  { "nome": "A" }\n ]\n}', /^3: Faltou "id"/],
    ['{\n "nos": [{ "id": "a",\n "label": "A" }]\n}', /^3: O campo "label" não existe/],
    ['{\n "nos": [{ "id": "a",\n "tipo": "banco" }]\n}', /^2: Tipo "banco" não existe/],
    ['{\n "nos": [{ "id": "a" }],\n "ligacoes": [\n  { "de": "a", "para": "z" }\n ]\n}', /^4: A ligação usa "z"/],
    ['{\n "nos": [{ "id": 3 }]\n}', /^2: "id" precisa ser um texto/],
    ['{\n "grupos": [{ "id": "g", "grupo": "g" }],\n "nos": [{ "id": "a" }]\n}', /^2: O grupo "g" está dentro dele mesmo/],
    ['[]', /^1: O arquivo precisa ser um objeto/],
  ])('diz a linha e o conserto: %j', (fonte, esperado) => {
    expect(erros('json', fonte)).toHaveLength(1)
    expect(erros('json', fonte)[0]).toMatch(esperado)
  })
})

describe('ASCII', () => {
  it('lê molduras Unicode, seta para a esquerda e traço pontilhado', () => {
    expect(
      ligacoes(`
┌─────┐           ┌─────┐
│ A   │◄──volta───│ B   │
│     │           │     │
│     │...ida....>│     │
└─────┘           └─────┘`),
    ).toEqual([
      { de: 'a', para: 'b', rotulo: 'ida', tracejada: true },
      { de: 'b', para: 'a', rotulo: 'volta' },
    ])
  })

  it('segue cantos, cruzamentos e rótulo ao lado do traço vertical', () => {
    expect(
      ligacoes(`
+---+     +---+
| A |--+  | B |
+---+  |  +---+
       |    |
+---+  |    |     +---+
| C |--|----|---->| D |
+---+  |    |     +---+
       |    | grava
       |    v
       |  +---+
       +->| E |
          +---+`),
    ).toEqual([
      { de: 'a', para: 'e' },
      { de: 'b', para: 'e', rotulo: 'grava' },
      { de: 'c', para: 'd' },
    ])
  })

  it('uma origem pode abrir em vários destinos', () => {
    expect(
      ligacoes(`
+---+         +---+
| A |---+---->| B |
+---+   |     +---+
        |
        |     +---+
        +---->| C |
              +---+`),
    ).toEqual([
      { de: 'a', para: 'b' },
      { de: 'a', para: 'c' },
    ])
  })

  it('liga em grupos e lê grupo dentro de grupo', () => {
    const { diagrama, erros } = ler(
      'ascii',
      `
+---+     +-- Fora (f) --------+
| A |---->|  +-- Dentro ----+  |
+---+     |  |  +--------+  |  |
          |  |  | Miolo  |  |  |
          |  |  | (m)    |  |  |
          |  |  +--------+  |  |
          |  +--------------+  |
          +--------------------+`,
    )
    expect(erros).toEqual([])
    expect(diagrama!.grupos).toEqual([{ id: 'f', nome: 'Fora' }, { id: 'dentro', nome: 'Dentro', grupo: 'f' }])
    expect(diagrama!.nos).toContainEqual({ id: 'm', nome: 'Miolo', tipo: 'servico', grupo: 'dentro' })
    expect(diagrama!.ligacoes).toEqual([{ de: 'a', para: 'f' }])
  })

  it.each([
    ['+-----+\n| A   |\n| b  |\n+-----+', /^3: A lateral direita da caixa que abre na linha 1 .*coluna 7/],
    ['+-----+\n| A   |\n+----+', /^3: A lateral direita/],
    ['+-----+\n| A   |', /^3: A lateral esquerda|^1: Esta caixa abre e não fecha/],
    ['+---+\n| A |---  B\n+---+', /^2: O texto "B" está solto/],
    ['+---+\n| A |---->\n+---+', /^2: A ligação que sai de "A" para no meio/],
    ['+---+   +---+\n| A |---| B |\n+---+   +---+', /^2: A ligação que sai de "A" não tem ponta de seta/],
    ['+---+    +---+\n| A |<-->| B |\n+---+    +---+', /^2: .*ponta dos dois lados/],
    ['+---+\n|   |\n+---+', /^1: Esta caixa está vazia/],
    ['+---+\n| A |\n+---+\n\n ----', /^5: Há um traço solto na coluna 2/],
    ['+---+\n|\tA |\n+---+', /^2: Esta linha tem TAB/],
    ['+--------+\n| A      |\n| (um x) |\n+--------+', /^1: Tipo "um" não existe/],
  ])('diz a linha e o conserto: %j', (fonte, esperado) => {
    expect(erros('ascii', fonte)[0]).toMatch(esperado)
  })
})
