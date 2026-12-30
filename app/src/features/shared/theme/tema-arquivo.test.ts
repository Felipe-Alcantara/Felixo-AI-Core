import { describe, expect, it } from 'vitest'
import mare from './exemplos/mare.felixo-theme.json'
import papel from './exemplos/papel.felixo-theme.json'
import {
  conferirTema,
  CORES_DO_TEMA,
  CORES_DO_TERMINAL,
  escreverArquivoDeTema,
  lerArquivoDeTema,
  nomeDoArquivoDeTema,
  TEMA_AUTOR_MAXIMO,
  TEMA_BYTES_MAXIMO,
  TEMA_NOME_MAXIMO,
} from './tema-arquivo'

const minimo = { format: 'felixo-theme', version: 1, name: 'Teste', base: 'dark', colors: { background: '#101010' } }

describe('arquivo de tema', () => {
  it('os dois exemplos passam sem aviso, com todas as chaves, e o que se exporta se importa igual', () => {
    for (const exemplo of [mare, papel]) {
      const leitura = conferirTema(exemplo)
      expect(leitura).toMatchObject({ ok: true, avisos: [] })
      if (!leitura.ok) continue
      expect(Object.keys(leitura.tema.colors)).toEqual([...CORES_DO_TEMA])
      expect(Object.keys(leitura.tema.terminal)).toEqual([...CORES_DO_TERMINAL])
      expect(lerArquivoDeTema(escreverArquivoDeTema(leitura.tema))).toEqual(leitura)
    }
  })

  it('só aceita #rrggbb em chave conhecida; o resto fica de fora com aviso', () => {
    const leitura = conferirTema({
      ...minimo,
      css: 'body{display:none}',
      colors: {
        background: '#ABCDEF',
        text: 'red',
        accent: '#fff',
        border: '#11223344',
        surface: 'url(https://exemplo.com/x)',
        error: '#112233;}*{display:none}',
        success: 12,
        '--marca': '#112233',
        __proto__x: '#112233',
      },
      terminal: { red: '#010203', bold: '#ffffff' },
    })
    expect(leitura).toMatchObject({ ok: true, tema: { colors: { background: '#abcdef' }, terminal: { red: '#010203' }, author: '' } })
    if (!leitura.ok) return
    expect(Object.keys(leitura.tema.colors)).toEqual(['background'])
    expect(leitura.tema).not.toHaveProperty('css')
    const onde = (tipo: string) => leitura.avisos.filter((aviso) => aviso.tipo === tipo).map((aviso) => aviso.onde)
    expect(onde('invalida')).toEqual(['colors.text', 'colors.accent', 'colors.border', 'colors.surface', 'colors.error', 'colors.success'])
    expect(onde('desconhecida')).toEqual(['colors.--marca', 'colors.__proto__x', 'terminal.bold', 'css'])
  })

  it('uma quebra de linha depois da cor não passa', () => {
    expect(conferirTema({ ...minimo, colors: { background: '#101010\n', text: '#ffffff' } })).toMatchObject({
      ok: true,
      tema: { colors: { text: '#ffffff' } },
      avisos: [{ tipo: 'invalida', onde: 'colors.background' }],
    })
  })

  it.each([
    ['json', '{ "format": '],
    ['formato', '[]'],
    ['formato', 'null'],
    ['formato', JSON.stringify({ ...minimo, format: 'vscode' })],
    ['versao', JSON.stringify({ ...minimo, version: 2 })],
    ['base', JSON.stringify({ ...minimo, base: 'sepia' })],
    ['nome', JSON.stringify({ ...minimo, name: ' \u202e\n ' })],
    ['semCores', JSON.stringify({ ...minimo, colors: { background: 'preto' } })],
    ['grande', JSON.stringify({ ...minimo, lixo: 'x'.repeat(TEMA_BYTES_MAXIMO) })],
  ])('recusa inteiro o arquivo com problema de %s', (erro, conteudo) => {
    expect(lerArquivoDeTema(conteudo)).toEqual({ ok: false, erro })
  })

  it('nome e autor viram uma linha, sem caractere invisível, com limite', () => {
    const leitura = conferirTema({ ...minimo, name: `Noite\u202e\n${'a'.repeat(100)}`, author: 'b'.repeat(100) })
    expect(leitura).toMatchObject({ ok: true, avisos: [{ tipo: 'cortado', onde: 'name' }, { tipo: 'cortado', onde: 'author' }] })
    if (!leitura.ok) return
    expect(leitura.tema.name).toHaveLength(TEMA_NOME_MAXIMO)
    expect(leitura.tema.name).toMatch(/^Noite a+$/)
    expect(leitura.tema.author).toHaveLength(TEMA_AUTOR_MAXIMO)
  })

  it('aceita o arquivo salvo com BOM', () => {
    expect(lerArquivoDeTema(`\uFEFF${JSON.stringify(minimo)}`)).toMatchObject({ ok: true })
  })

  it('o nome do arquivo exportado nunca vira caminho', () => {
    expect(nomeDoArquivoDeTema('../../Maré Alta: 2/..')).toBe('mare-alta-2.felixo-theme.json')
    expect(nomeDoArquivoDeTema('夜')).toBe('tema.felixo-theme.json')
  })
})
