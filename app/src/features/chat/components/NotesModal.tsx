import { useI18n } from '../../i18n/useI18n'
import { useEffect, useMemo, useState } from 'react'
import { useClosing } from '../../shared/components/closing-context'
import { FilePlus, Save, Search, StickyNote, Trash2, X } from 'lucide-react'
import type { ProjectNote } from '../types'
import { createEmptyNote } from '../services/note-storage'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'
import { ExitPresence } from '../../shared/components/ExitPresence'

type NotesModalProps = {
  isOpen: boolean
  notes: ProjectNote[]
  hasMessages: boolean
  onClose: () => void
  onSaveNote: (note: ProjectNote) => void
  onDeleteNote: (noteId: string) => void
  onUseAsContext: (note: ProjectNote) => void
  onCreateFromChat: () => void
}

export function NotesModal({
  isOpen,
  notes,
  hasMessages,
  onClose,
  onSaveNote,
  onDeleteNote,
  onUseAsContext,
  onCreateFromChat,
}: NotesModalProps) {
  const { t } = useI18n()
  const closing = useClosing()
  const dialog = useResizableDialog('notes')
  const [query, setQuery] = useState('')
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null)
  const filteredNotes = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()

    return [...notes]
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
      .filter((note) => {
        if (!normalizedQuery) {
          return true
        }

        return `${note.title}\n${note.content}`
          .toLowerCase()
          .includes(normalizedQuery)
      })
  }, [notes, query])
  const selectedNote = selectedNoteId
    ? notes.find((note) => note.id === selectedNoteId) ?? null
    : filteredNotes[0] ?? null

  useEffect(() => {
    if (!isOpen || closing) return
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [closing, isOpen, onClose])

  if (!isOpen) {
    return <ExitPresence>{null}</ExitPresence>
  }

  function selectNote(note: ProjectNote) {
    setSelectedNoteId(note.id)
  }

  function createNote() {
    const note = createEmptyNote()
    onSaveNote(note)
    selectNote(note)
  }

  function saveSelectedNote() {
    if (!selectedNote) {
      return
    }

    onSaveNote({
      ...selectedNote,
      title: selectedNote.title.trim() || t('chat.nota.semTitulo'),
      updatedAt: new Date().toISOString(),
    })
  }

  function deleteSelectedNote() {
    if (!selectedNote) {
      return
    }

    if (!window.confirm(t('chat.nota.excluir', { titulo: selectedNote.title }))) {
      return
    }

    onDeleteNote(selectedNote.id)
    setSelectedNoteId(null)
  }

  return (
    <ExitPresence>
      <div
        className="felixo-anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-xs"
        onClick={onClose}
      >
        <section
          {...dialog.frameProps}
          className="felixo-anim-dialog-in @container relative flex h-[82vh] w-full max-w-[900px] flex-col rounded-3xl border border-white/10 bg-(--color-panel) shadow-shell"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="flex items-center justify-between border-b border-white/8 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">{t('chat.notas')}</h2>
              <p className="mt-1 text-xs text-zinc-500">
                {t('chat.notas.ajuda')}
              </p>
            </div>

            <button
              type="button"
              title={t('comum.fechar')}
              onClick={onClose}
              className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
            >
              <X size={16} aria-hidden="true" />
              <span className="sr-only">{t('comum.fechar')}</span>
            </button>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-[280px_minmax(0,1fr)] @max-3xl:flex @max-3xl:flex-col @max-3xl:overflow-y-auto">
            <aside className="flex min-h-0 flex-col border-r border-white/8 p-3 @max-3xl:shrink-0 @max-3xl:border-r-0 @max-3xl:border-b">
              <div className="mb-3 flex gap-2">
                <button
                  type="button"
                  onClick={createNote}
                  className="felixo-btn flex h-9 flex-1 items-center justify-center gap-2 rounded-2xl border border-white/8 text-xs text-zinc-200 hover:bg-white/8"
                >
                  <FilePlus size={14} aria-hidden="true" />
                  {t('chat.nota.nova')}
                </button>
                <button
                  type="button"
                  onClick={onCreateFromChat}
                  disabled={!hasMessages}
                  className="felixo-btn flex h-9 flex-1 items-center justify-center gap-2 rounded-2xl border border-white/8 text-xs text-zinc-200 hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-600 disabled:hover:bg-transparent"
                >
                  <StickyNote size={14} aria-hidden="true" />
                  Chat
                </button>
              </div>

              <label className="relative mb-3 block">
                <Search
                  size={14}
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600"
                />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('chat.buscar')}
                  className="h-9 w-full rounded-2xl border border-white/8 bg-black/15 pl-9 pr-3 text-xs text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                />
              </label>

              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto @max-3xl:max-h-32">
                {filteredNotes.length === 0 ? (
                  <p className="px-2 py-5 text-center text-xs text-zinc-500">
                    {t('chat.nota.nenhuma')}
                  </p>
                ) : (
                  filteredNotes.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => selectNote(note)}
                      className={[
                        'felixo-btn w-full rounded-2xl px-3 py-2 text-left text-xs',
                        selectedNoteId === note.id
                          ? 'bg-(--f-core-active)/10 text-(--f-core-white)'
                          : 'text-zinc-400 hover:bg-white/6 hover:text-zinc-200',
                      ].join(' ')}
                    >
                      <span className="block truncate font-medium">{note.title}</span>
                      <span className="mt-1 block truncate text-[11px] text-zinc-600">
                        {note.content || t('chat.nota.semConteudo')}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </aside>

            <main className="flex min-h-0 flex-col p-4 @max-3xl:shrink-0">
              {selectedNote ? (
                <>
                  <input
                    value={selectedNote.title}
                    onChange={(event) =>
                      onSaveNote({
                        ...selectedNote,
                        title: event.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="mb-3 h-10 w-full rounded-2xl border border-white/8 bg-(--f-chat-field) px-3 text-sm font-medium text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                  />
                  <textarea
                    value={selectedNote.content}
                    onChange={(event) =>
                      onSaveNote({
                        ...selectedNote,
                        content: event.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="min-h-0 flex-1 resize-none @max-3xl:min-h-32 rounded-2xl border border-white/8 bg-(--f-chat-field) px-3 py-3 font-mono text-[13px] leading-relaxed text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                  />
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onUseAsContext(selectedNote)}
                      className="felixo-btn h-9 rounded-2xl border border-white/8 px-3 text-xs text-zinc-200 hover:bg-white/8"
                    >
                      {t('chat.nota.usar')}
                    </button>
                    <button
                      type="button"
                      onClick={deleteSelectedNote}
                      className="felixo-btn flex h-9 items-center gap-2 rounded-2xl border border-theme-error/20 px-3 text-xs text-theme-error hover:bg-theme-error/10"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {t('chat.excluir')}
                    </button>
                    <button
                      type="button"
                      onClick={saveSelectedNote}
                      className="felixo-btn flex h-9 items-center gap-2 rounded-2xl bg-zinc-100 px-3 text-xs font-medium text-zinc-950 hover:bg-white"
                    >
                      <Save size={14} aria-hidden="true" />
                      {t('config.salvar')}
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex min-h-0 flex-1 items-center justify-center">
                  <button
                    type="button"
                    onClick={createNote}
                    className="felixo-btn flex h-10 items-center justify-center gap-2 rounded-2xl border border-white/8 px-4 text-sm text-zinc-200 hover:bg-white/8"
                  >
                    <FilePlus size={16} aria-hidden="true" />
                    {t('chat.nota.criar')}
                  </button>
                </div>
              )}
            </main>
          </div>
          <DialogResizeHandles dialog={dialog} />
        </section>
      </div>
    </ExitPresence>
  )
}
