import { describe, expect, it } from 'vitest'
import {
  buildRows,
  formatSize,
  readViewPrefs,
  sortEntries,
  visibleRange,
  VIEW_PREFS_KEY,
  writeViewPrefs,
  type DirectoryEntry,
  type Listing,
  type ViewPrefs,
} from './folder-view'

const item = (name: string, extra: Partial<DirectoryEntry> = {}): DirectoryEntry => ({
  name,
  path: `/raiz/${name}`,
  isDirectory: false,
  size: 1,
  modifiedAt: 1,
  hidden: false,
  ...extra,
})
const pasta = (name: string, extra: Partial<DirectoryEntry> = {}) =>
  item(name, { isDirectory: true, size: null, ...extra })
const nomes = (entries: DirectoryEntry[]) => entries.map((entry) => entry.name)

const prefs: ViewPrefs & { query: string } = {
  view: 'tree',
  sortKey: 'name',
  descending: false,
  showHidden: false,
  query: '',
}

describe('ordem', () => {
  const entries = [
    item('script10.sh', { size: 5, modifiedAt: 3 }),
    item('script2.sh', { size: 50, modifiedAt: 1 }),
    item('leia.md', { size: 7, modifiedAt: 2 }),
    pasta('zeta', { modifiedAt: 1 }),
    pasta('alfa', { modifiedAt: 9 }),
  ]

  it('por nome, data, tamanho e tipo, com as pastas sempre primeiro', () => {
    expect(nomes(sortEntries(entries, 'name', false))).toEqual(['alfa', 'zeta', 'leia.md', 'script2.sh', 'script10.sh'])
    expect(nomes(sortEntries(entries, 'name', true))).toEqual(['zeta', 'alfa', 'script10.sh', 'script2.sh', 'leia.md'])
    expect(nomes(sortEntries(entries, 'date', true))).toEqual(['alfa', 'zeta', 'script10.sh', 'leia.md', 'script2.sh'])
    expect(nomes(sortEntries(entries, 'size', false))).toEqual(['alfa', 'zeta', 'script10.sh', 'leia.md', 'script2.sh'])
    expect(nomes(sortEntries(entries, 'type', false))).toEqual(['alfa', 'zeta', 'leia.md', 'script2.sh', 'script10.sh'])
  })
})

describe('linhas', () => {
  const listings = new Map<string, Listing>([
    ['', { status: 'ok', dirPath: '/raiz', entries: [pasta('docs'), item('.env', { hidden: true }), item('índice.md')] }],
    ['docs', { status: 'ok', dirPath: '/raiz/docs', entries: [item('guia.md'), item('outro.txt')] }],
  ])
  const chaves = (rows: ReturnType<typeof buildRows>) => rows.map((row) => row.key)

  it('a árvore desce só nas pastas abertas e cada item sabe a sua pasta', () => {
    expect(chaves(buildRows(listings, '', new Set(), prefs))).toEqual(['docs', 'índice.md'])
    const abertas = buildRows(listings, '', new Set(['docs']), prefs)
    expect(chaves(abertas)).toEqual(['docs', 'docs/guia.md', 'docs/outro.txt', 'índice.md'])
    expect(abertas[1]).toMatchObject({ depth: 1, dirPath: '/raiz/docs', relativePath: 'docs/guia.md' })
    expect(buildRows(listings, '', new Set(['outra']), prefs)).toHaveLength(2)
  })

  it('ocultos só aparecem quando pedidos', () => {
    expect(chaves(buildRows(listings, '', new Set(), { ...prefs, showHidden: true }))).toContain('.env')
  })

  it('o filtro ignora acento e caixa e mantém a pasta de quem casou', () => {
    expect(chaves(buildRows(listings, '', new Set(), { ...prefs, query: 'INDICE' }))).toEqual(['índice.md'])
    expect(chaves(buildRows(listings, '', new Set(['docs']), { ...prefs, query: 'guia' }))).toEqual(['docs', 'docs/guia.md'])
    expect(buildRows(listings, '', new Set(['docs']), { ...prefs, query: 'nada' })).toEqual([])
  })

  it('pasta ainda não lida aparece como carregando', () => {
    expect(buildRows(new Map(), '', new Set(), prefs)).toMatchObject([{ kind: 'loading' }])
  })
})

describe('pasta grande', () => {
  it('desenha só a fatia à vista, sem passar das pontas', () => {
    expect(visibleRange(0, 600, 32, 50_000)).toEqual({ start: 0, end: 29 })
    expect(visibleRange(32_000, 600, 32, 50_000)).toEqual({ start: 990, end: 1029 })
    // A lista encolheu (filtro) com a moldura ainda rolada lá embaixo.
    expect(visibleRange(32_000, 600, 32, 30)).toEqual({ start: 20, end: 30 })
    expect(visibleRange(-200, 600, 32, 3)).toEqual({ start: 0, end: 3 })
    expect(visibleRange(0, 600, 32, 0)).toEqual({ start: 0, end: 0 })
  })
})

describe('escolha lembrada', () => {
  it('guarda a vista e a ordem, e ignora o que não entende', () => {
    const data = new Map<string, string>()
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    }
    expect(readViewPrefs(storage)).toEqual({ view: 'list', sortKey: 'name', descending: false, showHidden: false })
    writeViewPrefs(storage, { view: 'grid', sortKey: 'size', descending: true, showHidden: true })
    expect(readViewPrefs(storage)).toEqual({ view: 'grid', sortKey: 'size', descending: true, showHidden: true })
    data.set(VIEW_PREFS_KEY, '{"view":"mosaico"}')
    expect(readViewPrefs(storage).view).toBe('list')
    data.set(VIEW_PREFS_KEY, 'não é json')
    expect(readViewPrefs(storage).view).toBe('list')
  })
})

it('escreve o tamanho na unidade que cabe', () => {
  expect(formatSize(0, 'pt-BR')).toBe('0 B')
  expect(formatSize(1536, 'pt-BR')).toBe('1,5 KB')
  expect(formatSize(5 * 1024 * 1024, 'en')).toBe('5 MB')
})
