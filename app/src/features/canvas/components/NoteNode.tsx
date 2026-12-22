import { useI18n } from '../../i18n/useI18n'
import { memo, useEffect, useRef, useState } from 'react'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import {
  Handle,
  Position,
  NodeResizer,
  useReactFlow,
  type NodeProps,
} from '@xyflow/react'
import { Eye, Pencil, StickyNote } from 'lucide-react'
import { BlocoDestacavel } from './BlocoDestacavel'
import { NodeHeader } from './NodeHeader'
import { NOTE_COLORS, resolveNoteTheme } from './note-colors'
import { DeferredMarkdownContent } from '../../shared/components/DeferredMarkdownContent'
import type { NoteColor, NoteNodeData } from '../types'

/**
 * Data carried by a note node. `onDataChange` is injected by CanvasView so
 * edits (text, color) flow back into canvas state and storage.
 */
type NoteNodeDataWithHandler = NoteNodeData & {
  onDataChange?: (nodeId: string, patch: Partial<NoteNodeData>) => void
}

/**
 * A markdown sticky note for the canvas — the "miro" side of the dashboard.
 * Write markdown (checklists `- [ ]`, headings `#`, etc.) in edit mode and
 * flip to preview to render it. Color is pickable from the header; dragging is
 * via the header, the body stays editable.
 */
function NoteNodeComponent({ id, data, selected }: NodeProps) {
  const { t } = useI18n()
  const nodeData = (data ?? {}) as NoteNodeDataWithHandler
  const [text, setText] = useState(nodeData.text ?? '')
  const [preview, setPreview] = useState(false)
  const theme = resolveNoteTheme(nodeData.color)
  const { deleteElements } = useReactFlow()

  // `nodeData.text` também muda por fora da digitação local — um agente pode
  // escrever na nota via `felixo canvas escrever`, aprovado por clique humano
  // (ver `canvas-write-agent-requests.ts`). Sem resincronizar aqui, a tela
  // continuava mostrando o texto antigo depois da aprovação, e a próxima
  // tecla digitada apagava a escrita já aceita. `lastSyncedTextRef` guarda o
  // último valor que este componente mesmo produziu, para distinguir "o
  // texto mudou por fora" de "acabei de ecoar minha própria digitação" —
  // sem isso, o round-trip assíncrono via IPC faria o cursor pular a cada tecla.
  const lastSyncedTextRef = useRef(nodeData.text ?? '')
  useEffect(() => {
    const incoming = nodeData.text ?? ''
    if (incoming === lastSyncedTextRef.current) return
    lastSyncedTextRef.current = incoming
    setText(incoming)
  }, [nodeData.text])

  return (
    <div
      className={`felixo-canvas-card felixo-canvas-card-note flex h-full w-full flex-col overflow-hidden rounded-lg border shadow-xl ${theme.container}`}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={NODE_MIN_SIZE.note.width}
        minHeight={NODE_MIN_SIZE.note.height}
      />
      <Handle type="target" position={Position.Left} />
      <BlocoDestacavel id={id} titulo={nodeData.label || t('blocos.nota.nota')} classeNaJanela={theme.container}>
      <NodeHeader
        icon={<StickyNote size={15} aria-hidden />}
        editableValue={nodeData.label ?? ''}
        placeholder={t('blocos.nota.nota')}
        onTitleChange={(label) => nodeData.onDataChange?.(id, { label })}
        className={theme.header}
        onRemove={() => void deleteElements({ nodes: [{ id }] })}
      >
        <div className="nodrag flex items-center gap-1">
          {NOTE_COLORS.map((color) => (
            <ColorSwatch
              key={color}
              color={color}
              active={(nodeData.color ?? 'amber') === color}
              onSelect={() => nodeData.onDataChange?.(id, { color })}
            />
          ))}
          <button
            type="button"
            onClick={() => setPreview((current) => !current)}
            className="felixo-btn-icon ml-1 rounded-sm p-0.5 opacity-70 hover:bg-black/20 hover:opacity-100"
            aria-label={t(preview ? 'blocos.nota.editarNota' : 'blocos.nota.verNota')}
            title={t(preview ? 'blocos.arquivo.editar' : 'blocos.nota.visualizar')}
          >
            {preview ? <Pencil size={13} /> : <Eye size={13} />}
          </button>
        </div>
      </NodeHeader>

      {preview ? (
        <div className="nodrag nowheel nopan min-h-0 flex-1 overflow-auto p-2">
          <div className="markdown-content rounded-sm bg-zinc-900/90 p-3 text-sm text-zinc-100">
            {text.trim() ? (
              <DeferredMarkdownContent content={text} />
            ) : (
              <span className="text-zinc-500">{t('blocos.nota.vazia')}</span>
            )}
          </div>
        </div>
      ) : (
        <textarea
          value={text}
          onChange={(event) => {
            const next = event.target.value
            lastSyncedTextRef.current = next
            setText(next)
            nodeData.onDataChange?.(id, { text: next })
          }}
          aria-label={t('blocos.nota.conteudo')}
          placeholder={t('blocos.nota.exemplo')}
          className={`nodrag nowheel nopan min-h-0 w-full flex-1 resize-none bg-transparent p-3 font-mono text-sm outline-hidden ${theme.text}`}
        />
      )}
      </BlocoDestacavel>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

function ColorSwatch({
  color,
  active,
  onSelect,
}: {
  color: NoteColor
  active: boolean
  onSelect: () => void
}) {
  const { t } = useI18n()
  const theme = resolveNoteTheme(color)

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={t('blocos.desenho.cor', { cor: color })}
      aria-pressed={active}
      className={`felixo-note-swatch felixo-btn-icon h-3.5 w-3.5 rounded-full ring-1 ring-black/20 ${theme.swatch} ${
        active ? 'ring-2 ring-black/60' : ''
      }`}
    />
  )
}

export const NoteNode = memo(NoteNodeComponent)
