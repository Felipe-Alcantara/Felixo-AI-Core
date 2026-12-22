import { useId, useLayoutEffect, useRef, useState } from 'react'

type Props = {
  onCancel: () => void
  onConfirm: (deleteTerminalHistory: boolean) => void
}

/**
 * Confirmação do "Limpar". É um `<dialog>` modal: o navegador prende o foco,
 * deixa o resto inerte e devolve o foco ao botão quando o diálogo fecha.
 */
export function ClearCanvasDialog({ onCancel, onConfirm }: Props) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [deleteHistory, setDeleteHistory] = useState(false)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    cancelRef.current?.focus()
    return () => dialog?.close()
  }, [])

  return (
    // `nokey`: Delete/Backspace no diálogo não apagam o bloco selecionado atrás.
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-texto`}
      data-felixo-clear-canvas
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      className="nokey felixo-anim-sequential-panel m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto felixo-flyout rounded-lg bg-zinc-800 p-5 classico:p-4 text-zinc-100 shadow-2xl ring-1 ring-white/10 backdrop:bg-black/60"
    >
      <h2 id={`${id}-titulo`} className="mb-2 text-sm font-semibold">
        Limpar todo o canvas?
      </h2>
      <p id={`${id}-texto`} className="mb-3 text-xs leading-relaxed text-zinc-300">
        Todos os blocos, conexões e arquivos .md do canvas serão excluídos permanentemente.
      </p>
      <label className="flex items-start gap-2 text-xs leading-relaxed">
        <input
          type="checkbox"
          checked={deleteHistory}
          onChange={(event) => setDeleteHistory(event.target.checked)}
          aria-describedby={`${id}-historico`}
          className="mt-0.5"
        />
        Apagar também o histórico salvo dos terminais
      </label>
      <p id={`${id}-historico`} className="mb-4 ml-5 mt-1 text-[11px] leading-relaxed text-zinc-400">
        Inclui o de blocos já removidos, sem como recuperar. As conversas que as CLIs guardam por conta própria
        continuam no computador.
      </p>
      <div className="flex justify-end gap-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          className="felixo-btn rounded-sm px-3 py-1.5 text-sm text-zinc-300 hover:bg-white/5"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => onConfirm(deleteHistory)}
          className="felixo-btn rounded-sm border border-theme-error px-3 py-1.5 text-sm text-theme-error hover:bg-white/5"
        >
          Limpar canvas
        </button>
      </div>
    </dialog>
  )
}
