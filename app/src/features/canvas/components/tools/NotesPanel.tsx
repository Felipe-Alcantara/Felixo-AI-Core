import { useCallback, useEffect, useState } from 'react'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import type { Node } from '@xyflow/react'
import { Network, Notebook, Pencil, PenTool, Plus, StickyNote, Trash2 } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import { createDebouncedSaveQueue } from '../../services/debounced-save-queue'
import type { CanvasNodeData } from '../../types'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

type CanvasNote = {
  id: string
  title: string
  content: string
  projectIds: string[]
  createdAt: string
  updatedAt: string
}

type NotesPanelProps = {
  /** All canvas nodes; the panel lists the ones of type "note". */
  nodes: Node<CanvasNodeData>[]
  /** Centers/zooms the canvas on a note block and selects it. */
  onFocusNode: (nodeId: string) => void
  /** Creates a new note block on the canvas. */
  onAddNote: () => void
  /** Creates a new lightweight freehand drawing block on the canvas. */
  onAddDrawing: () => void
  /** Creates a new full Excalidraw drawing block on the canvas (lazy-loaded). */
  onAddExcalidrawDrawing: () => void
  /** Creates a new diagram block (architecture drawn from text) on the canvas. */
  onAddDiagram: () => void
  onClose: () => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
}

const SAVE_DEBOUNCE_MS = 500

/**
 * Canvas-side notes manager. The top section lists the note BLOCKS living on
 * the canvas (click to focus one); the bottom section manages the saved notes
 * shared with the chat, persisted through IPC. Edits to saved notes update
 * local state immediately and persist with a debounce, so typing never waits
 * on an IPC round-trip nor loses focus to a list reload.
 */
export function NotesPanel({
  nodes,
  onFocusNode,
  onAddNote,
  onAddDrawing,
  onAddExcalidrawDrawing,
  onAddDiagram,
  onClose,
  toolsMenuOpen,
}: NotesPanelProps) {
  const { t } = useI18n()
  const [notes, setNotes] = useState<CanvasNote[]>([])
  // Falha de gravar/apagar (ou de listar) aparece no painel: antes a nota parecia salva e voltava diferente ao reabrir.
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveQueue] = useState(() =>
    createDebouncedSaveQueue<CanvasNote>(
      (_id, note) =>
        void resultadoDeIpc(
          () => window.felixo?.notes?.save({ ...note, updatedAt: new Date().toISOString() }),
          translate('notas.falhaSalvar'),
        ).then((result) => setError(result.ok ? null : result.message)),
      SAVE_DEBOUNCE_MS,
    ),
  )

  const canvasNotes = nodes.filter((node) => node.type === 'note')
  const canvasDrawings = nodes.filter((node) => node.type === 'drawing')
  const canvasExcalidrawDrawings = nodes.filter((node) => node.type === 'excalidrawDrawing')
  const canvasDiagrams = nodes.filter((node) => node.type === 'diagram')

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => window.felixo?.notes?.list(), translate('notas.falhaCarregar')).then((outcome) => {
      if (cancelled) return
      if (outcome.ok && Array.isArray(outcome.value.notes)) {
        setNotes(outcome.value.notes as CanvasNote[])
        setLoadError(null)
      } else {
        // Lista que falhou NÃO é lista vazia: o painel diz que não carregou.
        setLoadError(outcome.ok ? translate('notas.falhaCarregar') : outcome.message)
      }
    })
    // Fechar o app não desmonta o painel: sem isto, a edição ainda no debounce se perdia.
    const flush = () => saveQueue.flush()
    window.addEventListener('pagehide', flush)
    return () => {
      cancelled = true
      window.removeEventListener('pagehide', flush)
      // Fechar o painel não pode levar a última edição junto.
      saveQueue.flush()
    }
  }, [saveQueue])

  /** Updates the note in local state and schedules a debounced save. */
  const editNote = useCallback(
    (noteId: string, patch: Partial<CanvasNote>) => {
      setNotes((current) => {
        const next = current.map((note) =>
          note.id === noteId ? { ...note, ...patch } : note,
        )
        const edited = next.find((note) => note.id === noteId)
        if (edited) saveQueue.schedule(noteId, edited)
        return next
      })
    },
    [saveQueue],
  )

  const addSavedNote = useCallback(async () => {
    const now = new Date().toISOString()
    const note: CanvasNote = {
      id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
      title: translate('notas.novaNota'),
      content: '',
      projectIds: [],
      createdAt: now,
      updatedAt: now,
    }
    const saved = await resultadoDeIpc(() => window.felixo?.notes?.save(note), translate('notas.falhaCriar'))
    if (!saved.ok) {
      setError(saved.message)
      return
    }
    setError(null)
    setNotes((current) => [...current, note])
  }, [])

  const removeSavedNote = useCallback(async (noteId: string) => {
    saveQueue.cancel(noteId)
    const removed = await resultadoDeIpc(() => window.felixo?.notes?.delete(noteId), translate('notas.falhaApagar'))
    if (!removed.ok) {
      // A nota continua na lista: ela não foi apagada.
      setError(removed.message)
      return
    }
    setError(null)
    setNotes((current) => current.filter((note) => note.id !== noteId))
  }, [saveQueue])

  return (
    <CanvasPanel
      title={t('notas.titulo')}
      panelId="notes"
      icon={<Notebook size={15} />}
      onClose={onClose}
      toolsMenuOpen={toolsMenuOpen}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 classico:gap-x-0">
        <span className="felixo-painel-titulo text-xs font-medium uppercase tracking-wide text-zinc-500">
          {t('notas.noCanvas')}
        </span>
        <button
          type="button"
          onClick={onAddNote}
          className="felixo-btn felixo-primary-action flex items-center gap-1.5 px-3 py-1.5 text-[13px] whitespace-nowrap classico:gap-1 classico:rounded-sm classico:px-2 classico:py-1 classico:text-xs"
        >
          <Plus size={13} />
          {t('notas.novaNota')}
        </button>
      </div>

      {canvasNotes.length === 0 ? (
        <p className="mb-3 text-sm text-zinc-500">{t('notas.semBlocoNota')}</p>
      ) : (
        <ul className="mb-3 flex flex-col gap-1">
          {canvasNotes.map((node) => {
            const data = node.data ?? {}
            const title = data.label || data.text?.slice(0, 40) || t('notas.semTitulo')
            return (
              <li key={node.id}>
                <button
                  type="button"
                  onClick={() => onFocusNode(node.id)}
                  className="felixo-btn felixo-canvas-panel-item flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/5 classico:items-start classico:gap-2 classico:rounded-sm classico:py-1.5"
                  title={t('notas.centralizarNota')}
                >
                  <span className="felixo-selo" data-tipo="note"><StickyNote size={16} /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] text-zinc-100 classico:text-sm">{title}</span>
                    {data.text && (
                      <span className="block truncate text-xs text-zinc-500">
                        {data.text}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <div className="h-4 classico:my-3 classico:h-0 classico:border-t classico:border-white/10" />

      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 classico:gap-x-0">
        <span className="felixo-painel-titulo text-xs font-medium uppercase tracking-wide text-zinc-500">
          {t('notas.desenhos')}
        </span>
        <button
          type="button"
          onClick={onAddDrawing}
          className="felixo-btn felixo-primary-action felixo-framed flex items-center gap-1.5 px-3 py-1.5 text-[13px] whitespace-nowrap classico:gap-1 classico:rounded-sm classico:px-2 classico:py-1 classico:text-xs classico:whitespace-normal"
        >
          <Plus size={13} />
          {t('notas.novoDesenho')}
        </button>
      </div>

      {canvasDrawings.length === 0 ? (
        <p className="mb-3 text-sm text-zinc-500">{t('notas.semBlocoDesenho')}</p>
      ) : (
        <ul className="mb-3 flex flex-col gap-1">
          {canvasDrawings.map((node) => {
            const data = node.data ?? {}
            const title = data.label || t('notas.desenhoSemTitulo')
            return (
              <li key={node.id}>
                <button
                  type="button"
                  onClick={() => onFocusNode(node.id)}
                  className="felixo-btn felixo-canvas-panel-item flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/5 classico:items-start classico:gap-2 classico:rounded-sm classico:py-1.5"
                  title={t('notas.centralizarDesenho')}
                >
                  <span className="felixo-selo" data-tipo="drawing"><Pencil size={16} /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] text-zinc-100 classico:text-sm">{title}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <div className="h-4 classico:my-3 classico:h-0 classico:border-t classico:border-white/10" />

      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 classico:gap-x-0">
        <span className="felixo-painel-titulo text-xs font-medium uppercase tracking-wide text-zinc-500">
          {t('notas.excalidraw')}
        </span>
        <button
          type="button"
          onClick={onAddExcalidrawDrawing}
          className="felixo-btn felixo-primary-action felixo-framed flex items-center gap-1.5 px-3 py-1.5 text-[13px] whitespace-nowrap classico:gap-1 classico:rounded-sm classico:px-2 classico:py-1 classico:text-xs classico:whitespace-normal"
          title={t('notas.excalidrawDica')}
        >
          <Plus size={13} />
          {t('notas.novoExcalidraw')}
        </button>
      </div>

      {canvasExcalidrawDrawings.length === 0 ? (
        <p className="mb-3 text-sm text-zinc-500">{t('notas.semBlocoExcalidraw')}</p>
      ) : (
        <ul className="mb-3 flex flex-col gap-1">
          {canvasExcalidrawDrawings.map((node) => {
            const data = node.data ?? {}
            const title = data.label || t('notas.excalidrawSemTitulo')
            return (
              <li key={node.id}>
                <button
                  type="button"
                  onClick={() => onFocusNode(node.id)}
                  className="felixo-btn felixo-canvas-panel-item flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/5 classico:items-start classico:gap-2 classico:rounded-sm classico:py-1.5"
                  title={t('notas.centralizarDesenho')}
                >
                  <span className="felixo-selo" data-tipo="drawing"><PenTool size={16} /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] text-zinc-100 classico:text-sm">{title}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <div className="h-4 classico:my-3 classico:h-0 classico:border-t classico:border-white/10" />

      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 classico:gap-x-0">
        <span className="felixo-painel-titulo text-xs font-medium uppercase tracking-wide text-zinc-500">
          {t('notas.diagramas')}
        </span>
        <button
          type="button"
          onClick={onAddDiagram}
          className="felixo-btn felixo-primary-action felixo-framed flex items-center gap-1.5 px-3 py-1.5 text-[13px] whitespace-nowrap classico:gap-1 classico:rounded-sm classico:px-2 classico:py-1 classico:text-xs classico:whitespace-normal"
          title={t('notas.diagramaDica')}
        >
          <Plus size={13} />
          {t('notas.novoDiagrama')}
        </button>
      </div>

      {canvasDiagrams.length === 0 ? (
        <p className="mb-3 text-sm text-zinc-500">{t('notas.semBlocoDiagrama')}</p>
      ) : (
        <ul className="mb-3 flex flex-col gap-1">
          {canvasDiagrams.map((node) => (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => onFocusNode(node.id)}
                className="felixo-btn felixo-canvas-panel-item flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/5 classico:items-start classico:gap-2 classico:rounded-sm classico:py-1.5"
                title={t('notas.centralizarDiagrama')}
              >
                <span className="felixo-selo" data-tipo="diagram"><Network size={16} /></span>
                <span className="min-w-0 truncate text-[15px] text-zinc-100 classico:text-sm">{node.data?.label || t('notas.diagramaSemTitulo')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="h-4 classico:my-3 classico:h-0 classico:border-t classico:border-white/10" />

      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 classico:gap-x-0">
        <span className="felixo-painel-titulo text-xs font-medium uppercase tracking-wide text-zinc-500">
          {t('notas.salvas')}
        </span>
        <button
          type="button"
          onClick={() => void addSavedNote()}
          className="felixo-btn felixo-framed flex items-center gap-1.5 px-3 py-1.5 text-[13px] whitespace-nowrap classico:gap-1 classico:rounded-sm classico:px-2 classico:py-1 classico:text-xs classico:whitespace-normal classico:bg-zinc-700 classico:text-zinc-100 classico:hover:bg-zinc-600"
        >
          <Plus size={13} />
          {t('notas.nova')}
        </button>
      </div>

      {error && (
        <p role="alert" className="mb-2 text-xs text-theme-error">
          {error}
        </p>
      )}

      {loadError ? (
        <p role="alert" className="text-sm text-theme-error">
          {loadError}
        </p>
      ) : notes.length === 0 ? (
        <p className="text-sm text-zinc-500">{t('notas.nenhumaSalva')}</p>
      ) : (
        <ul className="felixo-anim-stagger-list flex flex-col gap-2">
          {notes.map((note) => (
            <li key={note.id} className="rounded-sm bg-zinc-800/60 p-2">
              <div className="mb-1 flex items-center gap-2">
                <input
                  value={note.title}
                  onChange={(event) => editNote(note.id, { title: event.target.value })}
                  className="min-w-0 flex-1 bg-transparent text-sm font-medium text-zinc-100 outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => void removeSavedNote(note.id)}
                  className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-theme-error"
                  aria-label={t('notas.remover')}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <textarea
                value={note.content}
                onChange={(event) => editNote(note.id, { content: event.target.value })}
                placeholder={t('notas.conteudo')}
                rows={2}
                className="w-full resize-y rounded-sm bg-zinc-900/60 p-2 text-xs text-zinc-300 outline-hidden placeholder:text-zinc-600"
              />
            </li>
          ))}
        </ul>
      )}
    </CanvasPanel>
  )
}
