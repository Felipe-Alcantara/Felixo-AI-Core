import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  File as FileIcon,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  LayoutGrid,
  List,
  ListTree,
  Loader2,
  Play,
  SquarePen,
  TerminalSquare,
} from 'lucide-react'
import { OpenInVsCodeButton } from '../OpenInVsCodeButton'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { buildRunCommand, type RunFileOptions } from '../../services/run-file-command'
import {
  canRunProjectFile,
  isBinaryFileName,
  resolveProjectFileClick,
} from '../../services/project-file-action'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'
import {
  buildRows,
  fileExtension,
  formatSize,
  isImageFile,
  readViewPrefs,
  visibleRange,
  writeViewPrefs,
  type BrowserRow,
  type DirectoryEntry,
  type Listing,
  type SortKey,
  type ViewMode,
  type ViewPrefs,
} from './folder-view'

type EntryRow = Extract<BrowserRow, { kind: 'entry' }>

type FolderBrowserProps = {
  /** Projeto registrado ou pasta aberta no seletor: o limite da navegação. */
  root: { name: string; path: string }
  /** "Voltar" na raiz: sai do navegador para a lista de projetos. */
  onExit: () => void
  /** Fecha o painel depois de uma ação que leva ao canvas. */
  onClose: () => void
  onRunFile: (options: RunFileOptions) => void
  onOpenFileInCanvas: (filePath: string, fileName: string) => void
}

const ROW_HEIGHT = 32
const TILE_HEIGHT = 112
const TILE_MIN_WIDTH = 104
const NONE: ReadonlySet<string> = new Set()

const VIEWS: { view: ViewMode; icon: typeof List; label: 'pastas.vistaArvore' | 'pastas.vistaLista' | 'pastas.vistaIcones' }[] = [
  { view: 'tree', icon: ListTree, label: 'pastas.vistaArvore' },
  { view: 'list', icon: List, label: 'pastas.vistaLista' },
  { view: 'grid', icon: LayoutGrid, label: 'pastas.vistaIcones' },
]

const SORTS: { key: SortKey; label: 'pastas.nome' | 'pastas.data' | 'pastas.tamanho' | 'pastas.tipo' }[] = [
  // Na ordem das colunas da lista: o cabeçalho e o campo "Ordenar por" saem daqui.
  { key: 'name', label: 'pastas.nome' },
  { key: 'size', label: 'pastas.tamanho' },
  { key: 'date', label: 'pastas.data' },
  { key: 'type', label: 'pastas.tipo' },
]

// Colunas da lista: somem da direita para a esquerda conforme o painel estreita (o tooltip da linha mantém os dados).
const SIZE_COLUMN = 'hidden w-16 shrink-0 text-right @min-[260px]:block'
const DATE_COLUMN = 'hidden w-18 shrink-0 text-right @min-[320px]:block'
const TYPE_COLUMN = 'hidden w-20 shrink-0 truncate @min-[380px]:block'

const ACTION =
  'felixo-btn flex shrink-0 items-center gap-1 rounded-sm bg-white/8 px-2 py-1 text-xs text-zinc-100 hover:bg-white/16'
const TOGGLE =
  'felixo-btn flex items-center gap-1 rounded-sm px-2 py-1 text-xs hover:bg-white/10 aria-pressed:bg-white/14 aria-pressed:text-zinc-100 text-zinc-400'

/**
 * Navegador de arquivos do painel Projetos: árvore, lista com detalhes ou grade
 * de ícones sobre a mesma pasta, com caminho clicável, ordem, filtro e as ações
 * de arquivo numa barra com nome. Só o que está à vista vira elemento na tela.
 */
export function FolderBrowser({ root, onExit, onClose, onRunFile, onOpenFileInCanvas }: FolderBrowserProps) {
  const { t, locale } = useI18n()
  const [prefs, setPrefs] = useState<ViewPrefs>(() => readViewPrefs(window.localStorage))
  const [current, setCurrent] = useState('')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(NONE)
  const [listings, setListings] = useState<ReadonlyMap<string, Listing>>(new Map())
  const [query, setQuery] = useState('')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const clickedKey = useRef<string | null>(null)

  const changePrefs = (change: Partial<ViewPrefs>) => {
    const next = { ...prefs, ...change }
    setPrefs(next)
    writeViewPrefs(window.localStorage, next)
  }

  const load = useCallback(
    (relativePath: string) => {
      const store = (listing: Listing) => setListings((previous) => new Map(previous).set(relativePath, listing))
      const failed = translate('projetos.falhaListar')
      return (
        window.felixo?.projects
          ?.listDirectory({ rootPath: root.path, subPath: relativePath })
          .then((result) =>
            store(
              result?.ok && Array.isArray(result.entries)
                ? { status: 'ok', dirPath: result.path ?? root.path, entries: result.entries }
                : { status: 'error', message: result?.message ?? failed },
            ),
          )
          // Rejeição do IPC: sem isto o "Carregando…" ficava preso e a rejeição escapava.
          .catch((error) => store({ status: 'error', message: mensagemDeFalha(error, failed) }))
      )
    },
    [root.path],
  )

  useEffect(() => {
    void load(current)
  }, [current, load])

  const navigate = (relativePath: string) => {
    // O erro de abrir arquivo/editor era da pasta anterior: não fica sobre a listagem nova.
    setActionError(null)
    setSelectedKey(null)
    setQuery('')
    setCurrent(relativePath)
    const scroller = listRef.current?.closest('.overflow-auto')
    if (scroller) scroller.scrollTop = 0
  }

  const goUp = () => {
    if (!current) onExit()
    else navigate(current.split('/').slice(0, -1).join('/'))
  }

  const toggle = (relativePath: string) => {
    const next = new Set(expanded)
    if (next.has(relativePath)) next.delete(relativePath)
    else {
      next.add(relativePath)
      void load(relativePath)
    }
    setExpanded(next)
  }

  const rows = useMemo(
    () => buildRows(listings, current, prefs.view === 'tree' ? expanded : NONE, { ...prefs, query }),
    [listings, current, expanded, prefs, query],
  )
  const listing = listings.get(current)
  const selected = rows.find((row): row is EntryRow => row.kind === 'entry' && row.key === selectedKey)

  const fileLabel = (entry: DirectoryEntry) => `${entry.name} · ${root.name}`

  /** O processo principal autoriza o arquivo (projeto ou pasta aberta) antes de o bloco nascer. */
  const openInCanvas = async (entry: DirectoryEntry) => {
    setActionError(null)
    const result = await window.felixo?.textFiles?.openInProject({ path: entry.path })
    if (result?.ok && result.path) {
      onOpenFileInCanvas(result.path, result.name ?? entry.name)
      onClose()
    } else {
      setActionError(result?.message ?? translate('projetos.falhaAbrirArquivo'))
    }
  }

  /** Editar e rodar são a mesma coisa para o canvas: um bloco de terminal com comando e pasta. */
  const editInTerminal = async ({ entry, dirPath }: EntryRow) => {
    setActionError(null)
    const result = await window.felixo?.textFiles?.resolveEditor()
    if (!result?.ok || !result.editor) {
      setActionError(result?.message ?? translate('projetos.semEditor'))
      return
    }
    onRunFile({
      command: result.editor.command,
      args: [...result.editor.args, entry.name],
      cwd: dirPath,
      label: fileLabel(entry),
    })
    onClose()
  }

  const run = ({ entry, dirPath }: EntryRow) => {
    const { command, args, fallbackCommand } = buildRunCommand(entry.name)
    onRunFile({
      command,
      args,
      cwd: dirPath,
      label: fileLabel(entry),
      ...(fallbackCommand ? { fallbackCommand } : {}),
    })
    onClose()
  }

  // Entrar numa pasta troca a lista no primeiro clique: o segundo de um duplo clique cai num item que a pessoa não
  // escolheu (e que o duplo clique rodaria). Só vale o duplo clique que começou no mesmo item.
  const clickRow = (row: EntryRow, detail: number) => {
    if (detail > 1 && clickedKey.current !== row.key) return
    clickedKey.current = row.key
    setActionError(null)
    if (!row.entry.isDirectory) setSelectedKey(row.key)
    else if (prefs.view !== 'tree') navigate(row.relativePath)
    else {
      setSelectedKey(row.key)
      toggle(row.relativePath)
    }
  }

  const openRow = (row: EntryRow) => {
    if (clickedKey.current !== row.key) return
    if (row.entry.isDirectory) navigate(row.relativePath)
    else if (resolveProjectFileClick(row.entry.name) === 'run') run(row)
    else void editInTerminal(row)
  }

  const typeLabel = (entry: DirectoryEntry) => {
    if (entry.isDirectory) return t('pastas.tipoPasta')
    const ext = fileExtension(entry.name).toUpperCase()
    if (!ext) return t('pastas.tipoSemExtensao')
    return t(isImageFile(entry.name) ? 'pastas.tipoImagem' : 'pastas.tipoArquivo', { ext })
  }
  const sizeLabel = (entry: DirectoryEntry) => (entry.size === null ? '—' : formatSize(entry.size, locale))
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: '2-digit' }), [locale])
  const fullDateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }), [locale])

  const rowTitle = (entry: DirectoryEntry) => {
    const details = [typeLabel(entry), entry.isDirectory ? null : sizeLabel(entry), fullDateFormat.format(entry.modifiedAt)]
    const action = entry.isDirectory
      ? null
      : t(resolveProjectFileClick(entry.name) === 'run' ? 'projetos.rodarNum' : 'projetos.abrirEditor', { name: entry.name })
    return [entry.name, details.filter(Boolean).join(' · '), action && t('pastas.duploClique', { acao: action })]
      .filter(Boolean)
      .join('\n')
  }

  const viewport = useViewport(listRef, `${prefs.view}:${listing?.status}:${rows.length}`)
  const columns = prefs.view === 'grid' ? Math.max(2, Math.floor((viewport.width || 4 * TILE_MIN_WIDTH) / TILE_MIN_WIDTH)) : 1
  const rowHeight = prefs.view === 'grid' ? TILE_HEIGHT : ROW_HEIGHT
  const lineCount = Math.ceil(rows.length / columns)
  const { start, end } = visibleRange(viewport.top, viewport.height, rowHeight, lineCount)
  const windowed = rows.slice(start * columns, end * columns)

  const segments = current ? current.split('/') : []
  const crumbs = [root.name, ...segments]

  const renderRow = (row: BrowserRow) => {
    const indent = { paddingLeft: 8 + row.depth * 14 }
    if (row.kind !== 'entry') {
      return (
        <li key={row.key} role="none" className="flex h-8 items-center gap-2 text-xs text-zinc-500" style={indent}>
          {row.kind === 'loading' && <Loader2 size={12} className="animate-spin" />}
          {row.kind === 'loading' && t('projetos.carregando')}
          {row.kind === 'empty' && t('projetos.pastaVazia')}
          {row.kind === 'error' && (
            <span className="truncate text-theme-error" title={row.message}>
              {row.message}
            </span>
          )}
        </li>
      )
    }

    const { entry } = row
    const tree = prefs.view === 'tree'
    return (
      <li key={row.key} role={tree ? 'none' : undefined} className="h-8">
        <button
          type="button"
          role={tree ? 'treeitem' : undefined}
          aria-level={tree ? row.depth + 1 : undefined}
          aria-expanded={tree && entry.isDirectory ? row.expanded : undefined}
          aria-selected={tree ? row.key === selectedKey : undefined}
          aria-current={!tree && row.key === selectedKey ? 'true' : undefined}
          onClick={(event) => clickRow(row, event.detail)}
          onDoubleClick={() => openRow(row)}
          title={rowTitle(entry)}
          className={`felixo-btn flex h-full w-full items-center gap-2 rounded-sm pr-2 text-left text-sm text-zinc-100 ${row.key === selectedKey ? 'bg-white/12' : 'hover:bg-white/5'} ${entry.hidden ? 'opacity-60' : ''}`}
          style={indent}
        >
          {tree &&
            (entry.isDirectory ? (
              row.expanded ? (
                <ChevronDown size={13} className="shrink-0 text-zinc-500" />
              ) : (
                <ChevronRight size={13} className="shrink-0 text-zinc-500" />
              )
            ) : (
              <span className="w-[13px] shrink-0" />
            ))}
          <EntryIcon entry={entry} size={14} />
          <span className="min-w-0 flex-1 truncate">{entry.name}</span>
          {prefs.view === 'list' && (
            <>
              <span className={`${SIZE_COLUMN} text-[11px] text-zinc-500`}>{sizeLabel(entry)}</span>
              <span className={`${DATE_COLUMN} text-[11px] text-zinc-500`}>{dateFormat.format(entry.modifiedAt)}</span>
              <span className={`${TYPE_COLUMN} text-[11px] text-zinc-500`}>{typeLabel(entry)}</span>
            </>
          )}
        </button>
      </li>
    )
  }

  const renderTile = (row: BrowserRow) => {
    if (row.kind !== 'entry') return null
    const { entry } = row
    return (
      <li key={row.key} className="min-w-0 p-0.5">
        <button
          type="button"
          onClick={(event) => clickRow(row, event.detail)}
          onDoubleClick={() => openRow(row)}
          aria-current={row.key === selectedKey ? 'true' : undefined}
          title={rowTitle(entry)}
          className={`felixo-btn flex h-full w-full flex-col items-center gap-1 rounded-sm p-1 ${row.key === selectedKey ? 'bg-white/12' : 'hover:bg-white/5'} ${entry.hidden ? 'opacity-60' : ''}`}
        >
          <span className="flex h-14 w-full items-center justify-center overflow-hidden">
            {!entry.isDirectory && isImageFile(entry.name) ? (
              <Thumbnail rootPath={root.path} entry={entry} />
            ) : (
              <EntryIcon entry={entry} size={40} />
            )}
          </span>
          <span className="line-clamp-2 w-full break-all text-center text-xs text-zinc-100">{entry.name}</span>
        </button>
      </li>
    )
  }

  return (
    <div className="@container">
      <div className="sticky -top-3 z-10 -mx-3 -mt-3 flex flex-col gap-2 border-b border-white/10 bg-zinc-900 px-3 pb-2 pt-3">
        <div className="flex items-start gap-1">
          <button
            type="button"
            onClick={goUp}
            className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
            title={t('projetos.voltar')}
            aria-label={t('projetos.voltarAnterior')}
          >
            <ArrowLeft size={14} />
          </button>
          <nav aria-label={t('pastas.caminho')} className="min-w-0 flex-1">
            <ol className="flex flex-wrap items-center">
              {crumbs.map((label, index) => (
                <li key={segments.slice(0, index).join('/')} className="flex min-w-0 items-center">
                  {index > 0 && <ChevronRight size={12} className="shrink-0 text-zinc-600" />}
                  <button
                    type="button"
                    onClick={() => navigate(segments.slice(0, index).join('/'))}
                    aria-current={index === crumbs.length - 1 ? 'page' : undefined}
                    title={index === 0 ? root.path : label}
                    className="felixo-btn max-w-48 truncate rounded-sm px-1 py-0.5 text-xs text-zinc-400 hover:bg-white/10 hover:text-zinc-100 aria-[current=page]:font-medium aria-[current=page]:text-zinc-100"
                  >
                    {label}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <div role="group" aria-label={t('pastas.vista')} className="flex gap-0.5">
            {VIEWS.map(({ view, icon: Icon, label }) => (
              <button
                key={view}
                type="button"
                onClick={() => changePrefs({ view })}
                aria-pressed={prefs.view === view}
                className={TOGGLE}
              >
                <Icon size={13} />
                {t(label)}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-1">
            <select
              value={prefs.sortKey}
              onChange={(event) => changePrefs({ sortKey: event.target.value as SortKey })}
              aria-label={t('pastas.ordenarPor')}
              title={t('pastas.ordenarPor')}
              className="rounded-sm border border-white/10 bg-zinc-800 px-1 py-1 text-xs text-zinc-200"
            >
              {SORTS.map(({ key, label }) => (
                <option key={key} value={key}>
                  {t(label)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => changePrefs({ descending: !prefs.descending })}
              className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
              aria-label={t(prefs.descending ? 'pastas.decrescente' : 'pastas.crescente')}
              title={t(prefs.descending ? 'pastas.decrescente' : 'pastas.crescente')}
            >
              {prefs.descending ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
            </button>
            <button
              type="button"
              onClick={() => changePrefs({ showHidden: !prefs.showHidden })}
              aria-pressed={prefs.showHidden}
              title={t('pastas.ocultosDica')}
              className={TOGGLE}
            >
              {prefs.showHidden ? <Eye size={13} /> : <EyeOff size={13} />}
              {t('pastas.ocultos')}
            </button>
          </div>
        </div>

        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          // Esc limpa o filtro; sem filtro, segue para o painel (que fecha).
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !query) return
            event.preventDefault()
            setQuery('')
          }}
          aria-label={t('pastas.filtrar')}
          placeholder={t('pastas.filtrar')}
          className="w-full rounded-sm border border-white/10 bg-zinc-800 px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-500"
        />

        {prefs.view === 'list' && (
          <div className="flex items-center gap-2 pr-2 text-[11px] text-zinc-500">
            {SORTS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() =>
                  changePrefs(prefs.sortKey === key ? { descending: !prefs.descending } : { sortKey: key, descending: false })
                }
                className={`felixo-btn rounded-sm hover:text-zinc-100 ${prefs.sortKey === key ? 'font-medium text-zinc-200' : ''} ${
                  { name: 'min-w-0 flex-1 pl-2 text-left', size: SIZE_COLUMN, date: DATE_COLUMN, type: `${TYPE_COLUMN} text-left` }[key]
                }`}
              >
                {t(label)}
              </button>
            ))}
          </div>
        )}
      </div>

      {listing === undefined && (
        <div className="flex items-center gap-2 px-2 py-3 text-xs text-zinc-500">
          <Loader2 size={12} className="animate-spin" />
          {t('projetos.carregando')}
        </div>
      )}
      {listing?.status === 'error' && (
        <div role="alert" className="px-2 py-2 text-xs text-theme-error">
          {listing.message}
        </div>
      )}
      {listing?.status === 'ok' && rows.length === 0 && (
        <div className="px-2 py-2 text-xs text-zinc-500">
          {listing.entries.length === 0
            ? t('projetos.pastaVazia')
            : t(query.trim() ? 'pastas.nadaFiltro' : 'pastas.soOcultos')}
        </div>
      )}

      <ul
        ref={listRef}
        role={prefs.view === 'tree' ? 'tree' : undefined}
        aria-label={root.name}
        hidden={listing?.status !== 'ok'}
        className={`my-1 ${prefs.view === 'grid' ? 'grid content-start' : ''}`}
        style={{
          height: lineCount * rowHeight,
          paddingTop: start * rowHeight,
          ...(prefs.view === 'grid'
            ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: rowHeight }
            : {}),
        }}
      >
        {listing?.status === 'ok' && windowed.map(prefs.view === 'grid' ? renderTile : renderRow)}
      </ul>

      <div className="sticky -bottom-3 z-10 -mx-3 -mb-3 border-t border-white/10 bg-zinc-900 px-3 py-2">
        {actionError && (
          <p role="alert" className="mb-1 text-xs text-theme-error">
            {actionError}
          </p>
        )}
        <p className="mb-1 truncate text-xs text-zinc-400">
          {selected
            ? selected.entry.name
            : `${t('pastas.itens', { total: rows.filter((row) => row.kind === 'entry').length })} · ${t('pastas.dicaSelecionar')}`}
        </p>
        <div className="flex flex-wrap gap-1">
          {selected?.entry.isDirectory && (
            <button type="button" onClick={() => navigate(selected.relativePath)} className={ACTION}>
              <FolderOpen size={13} />
              {t('pastas.entrar')}
            </button>
          )}
          {selected && !selected.entry.isDirectory && (
            <>
              {!isBinaryFileName(selected.entry.name) && (
                <button
                  type="button"
                  onClick={() => void editInTerminal(selected)}
                  className={ACTION}
                  title={t('projetos.abrirEditor', { name: selected.entry.name })}
                  aria-label={t('projetos.abrirEditor', { name: selected.entry.name })}
                >
                  <TerminalSquare size={13} />
                  {t('pastas.acaoEditor')}
                </button>
              )}
              {canRunProjectFile(selected.entry.name) && (
                <button
                  type="button"
                  onClick={() => run(selected)}
                  className={ACTION}
                  title={t('projetos.rodarNum', { name: selected.entry.name })}
                  aria-label={t('projetos.rodar', { name: selected.entry.name })}
                >
                  <Play size={13} />
                  {t('pastas.acaoRodar')}
                </button>
              )}
              <button
                type="button"
                onClick={() => void openInCanvas(selected.entry)}
                className={ACTION}
                title={t('projetos.abrirBloco', { name: selected.entry.name })}
                aria-label={t('projetos.abrirCanvas', { name: selected.entry.name })}
              >
                <SquarePen size={13} />
                {t('pastas.acaoCanvas')}
              </button>
            </>
          )}
          {/* Sem seleção, o VS Code abre a pasta em que se está. */}
          {(selected || listing?.status === 'ok') && (
            <OpenInVsCodeButton
              path={selected ? selected.entry.path : listing?.status === 'ok' ? listing.dirPath : root.path}
              label={t('projetos.abrirVscode', { name: selected ? selected.entry.name : (segments.at(-1) ?? root.name) })}
              size={13}
              className={ACTION}
            >
              {t('pastas.acaoVscode')}
            </OpenInVsCodeButton>
          )}
        </div>
      </div>
    </div>
  )
}

function EntryIcon({ entry, size }: { entry: DirectoryEntry; size: number }) {
  const Icon = entry.isDirectory ? Folder : isImageFile(entry.name) ? ImageIcon : FileIcon
  return <Icon size={size} className={`shrink-0 ${entry.isDirectory ? 'text-zinc-300' : 'text-zinc-500'}`} />
}

// Miniaturas já pedidas: rolar a grade de volta não pede de novo. O teto é pelo total de texto guardado.
const thumbnails = new Map<string, string | null>()
let thumbnailChars = 0

function Thumbnail({ rootPath, entry }: { rootPath: string; entry: DirectoryEntry }) {
  const key = `${entry.path}|${entry.modifiedAt}|${entry.size}`
  const [loaded, setLoaded] = useState<{ key: string; url: string | null }>()
  const url = thumbnails.get(key) ?? (loaded?.key === key ? loaded.url : null)

  useEffect(() => {
    if (thumbnails.has(key)) return undefined
    let alive = true
    void window.felixo?.projects
      ?.thumbnail?.({ rootPath, path: entry.path })
      .then((result) => {
        const next = result?.ok ? (result.dataUrl ?? null) : null
        if (thumbnailChars > 20_000_000) {
          thumbnails.clear()
          thumbnailChars = 0
        }
        thumbnails.set(key, next)
        thumbnailChars += next?.length ?? 0
        if (alive) setLoaded({ key, url: next })
      })
      // Sem miniatura fica o ícone: não há o que a pessoa fazer com o erro.
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [key, rootPath, entry.path])

  return url ? (
    <img src={url} alt="" className="max-h-full max-w-full object-contain" />
  ) : (
    <EntryIcon entry={entry} size={40} />
  )
}

/** Onde a lista está em relação à moldura que rola, para desenhar só o que aparece. */
function useViewport(listRef: RefObject<HTMLElement | null>, contentKey: string) {
  const [viewport, setViewport] = useState({ top: 0, height: 600, width: 0 })

  useEffect(() => {
    const list = listRef.current
    const scroller = list?.closest<HTMLElement>('.overflow-auto')
    if (!list || !scroller) return undefined
    const measure = () => {
      const next = {
        top: Math.round(scroller.getBoundingClientRect().top - list.getBoundingClientRect().top),
        height: scroller.clientHeight || 600,
        width: list.clientWidth,
      }
      setViewport((previous) =>
        previous.top === next.top && previous.height === next.height && previous.width === next.width ? previous : next,
      )
    }
    const frame = window.requestAnimationFrame(measure)
    scroller.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(scroller)
    return () => {
      window.cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [listRef, contentKey])

  return viewport
}
