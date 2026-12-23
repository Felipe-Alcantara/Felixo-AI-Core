/**
 * Regras do navegador de arquivos que não dependem da tela: ordem, filtro,
 * linhas da árvore, janela visível de uma pasta grande e a escolha lembrada.
 */

/** Um item de `projects:list-directory`. */
export type DirectoryEntry = {
  name: string
  isDirectory: boolean
  path: string
  /** `null` em pasta. */
  size: number | null
  modifiedAt: number
  hidden: boolean
}
export type ViewMode = 'tree' | 'list' | 'grid'
export type SortKey = 'name' | 'date' | 'size' | 'type'
export type ViewPrefs = {
  view: ViewMode
  sortKey: SortKey
  descending: boolean
  showHidden: boolean
}

export type Listing =
  | { status: 'ok'; dirPath: string; entries: DirectoryEntry[] }
  | { status: 'error'; message: string }

export type BrowserRow =
  | {
      kind: 'entry'
      key: string
      depth: number
      entry: DirectoryEntry
      /** Pasta que contém o item: é o `cwd` de quem roda ou edita. */
      dirPath: string
      /** Caminho a partir da raiz, com `/`. */
      relativePath: string
      expanded: boolean
    }
  | { kind: 'loading' | 'empty'; key: string; depth: number }
  | { kind: 'error'; key: string; depth: number; message: string }

export const VIEW_PREFS_KEY = 'felixo:file-browser'

const DEFAULT_PREFS: ViewPrefs = { view: 'list', sortKey: 'name', descending: false, showHidden: false }

export function readViewPrefs(storage: Pick<Storage, 'getItem'>): ViewPrefs {
  try {
    const saved = JSON.parse(storage.getItem(VIEW_PREFS_KEY) ?? '{}') as Partial<ViewPrefs>
    return {
      view: (['tree', 'list', 'grid'] as const).find((view) => view === saved.view) ?? DEFAULT_PREFS.view,
      sortKey:
        (['name', 'date', 'size', 'type'] as const).find((key) => key === saved.sortKey) ?? DEFAULT_PREFS.sortKey,
      descending: saved.descending === true,
      showHidden: saved.showHidden === true,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function writeViewPrefs(storage: Pick<Storage, 'setItem'>, prefs: ViewPrefs): void {
  try {
    storage.setItem(VIEW_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Sem armazenamento a escolha vale só até fechar o painel.
  }
}

/** Extensão em minúsculas, sem o ponto; o ponto inicial de `.gitignore` não conta. */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** As mesmas extensões que o processo principal aceita em `projects:thumbnail`. */
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'ico', 'svg'])

export function isImageFile(name: string): boolean {
  return IMAGE_EXTENSIONS.has(fileExtension(name))
}

// Um comparador só: `numeric` põe `script2` antes de `script10`; `base` ignora acento e caixa.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Pastas sempre primeiro; o nome desempata. Pasta não tem tamanho, então ali vale o nome. */
export function sortEntries(
  entries: readonly DirectoryEntry[],
  sortKey: SortKey,
  descending: boolean,
): DirectoryEntry[] {
  const direction = descending ? -1 : 1
  const byKey = (a: DirectoryEntry, b: DirectoryEntry) => {
    if (sortKey === 'date') return a.modifiedAt - b.modifiedAt
    if (sortKey === 'size') return (a.size ?? 0) - (b.size ?? 0)
    if (sortKey === 'type' && !a.isDirectory) return collator.compare(fileExtension(a.name), fileExtension(b.name))
    return 0
  }
  return [...entries].sort(
    (a, b) =>
      Number(b.isDirectory) - Number(a.isDirectory) ||
      direction * byKey(a, b) ||
      (sortKey === 'name' ? direction : 1) * collator.compare(a.name, b.name),
  )
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Linhas na ordem da tela. Lista e grade usam só a pasta atual (`expanded`
 * vazio); a árvore desce nas pastas abertas. Com filtro, uma pasta fica quando o
 * nome dela casa ou quando algo aberto dentro dela casa.
 */
export function buildRows(
  listings: ReadonlyMap<string, Listing>,
  base: string,
  expanded: ReadonlySet<string>,
  options: ViewPrefs & { query: string },
): BrowserRow[] {
  const query = plain(options.query.trim())

  function walk(relativeDir: string, depth: number): BrowserRow[] {
    const listing = listings.get(relativeDir)
    if (!listing) return [{ kind: 'loading', key: `loading:${relativeDir}`, depth }]
    if (listing.status === 'error') {
      return [{ kind: 'error', key: `error:${relativeDir}`, depth, message: listing.message }]
    }

    const visible = options.showHidden ? listing.entries : listing.entries.filter((entry) => !entry.hidden)
    const rows: BrowserRow[] = []
    for (const entry of sortEntries(visible, options.sortKey, options.descending)) {
      const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
      const isOpen = entry.isDirectory && expanded.has(relativePath)
      const children = isOpen ? walk(relativePath, depth + 1) : []
      const matches = !query || plain(entry.name).includes(query)
      if (!matches && !children.some((row) => row.kind === 'entry')) continue
      rows.push({
        kind: 'entry',
        key: relativePath,
        depth,
        entry,
        dirPath: listing.dirPath,
        relativePath,
        expanded: isOpen,
      })
      for (const child of children) rows.push(child)
    }
    if (rows.length === 0 && depth > 0 && !query) return [{ kind: 'empty', key: `empty:${relativeDir}`, depth }]
    return rows
  }

  return walk(base, 0)
}

/** Fatia a desenhar de uma lista de linhas de altura fixa: só o que está à vista, com folga. */
export function visibleRange(
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  count: number,
  overscan = 10,
): { start: number; end: number } {
  const start = Math.max(0, Math.min(Math.floor(scrollTop / rowHeight) - overscan, count - overscan))
  const end = Math.min(count, Math.max(start, Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan))
  return { start, end }
}

export function formatSize(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1
  return `${value.toLocaleString(locale, { maximumFractionDigits: digits })} ${units[unit]}`
}
