// Caminho de volta para o .md de um bloco removido: remover o bloco mantém o
// arquivo na pasta do app, e sem esta lista não há como chegar a ele de novo.
import { useI18n } from '../../i18n/useI18n'
import { useState } from 'react'
import { resultadoDeIpc } from '../../shared/ipc/ipc-result'

/** Bloco criado no app grava `<nome>-<Date.now()>.md` (addFileNode). */
const CREATED_NAME = /^(.+)-(\d{13})\.md$/i

function describeFile(fileName: string) {
  const [, prefix, stamp] = CREATED_NAME.exec(fileName) ?? []
  return {
    fileName,
    name: prefix ?? fileName,
    // "nota" é o nome de quem não deu nome: o bloco dele tinha o arquivo como rótulo.
    blockLabel: !prefix || prefix === 'nota' ? fileName : prefix,
    createdAt: Number(stamp ?? 0),
  }
}

type Listed = { files: ReturnType<typeof describeFile>[] } | { message: string }

export function ReopenCanvasFiles({
  namesInUse,
  onReopen,
}: {
  /** `data.fileName` dos blocos que estão no canvas agora. */
  namesInUse: () => readonly unknown[]
  onReopen: (fileName: string, label: string) => void
}) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const [listed, setListed] = useState<Listed | null>(null)

  const toggle = async () => {
    setOpen(!open)
    if (open) return
    setListed(null)
    const result = await resultadoDeIpc(
      () => window.felixo?.canvasFiles?.list(),
      t('blocos.reabrir.falha'),
    )
    if (!result.ok) {
      setListed({ message: result.message })
      return
    }
    const inUse = new Set(namesInUse())
    setListed({
      files: (result.value.files ?? [])
        .filter((fileName) => !inUse.has(fileName))
        .map(describeFile)
        .sort((a, b) => b.createdAt - a.createdAt || a.fileName.localeCompare(b.fileName)),
    })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-expanded={open}
        title={t('blocos.reabrir.dica')}
        className="felixo-btn mt-2 w-full rounded-sm px-3 py-1.5 text-sm text-(--f-core-secondary) hover:bg-white/6 hover:text-(--f-core-white)"
      >
        {t('blocos.reabrir.botao')}
      </button>
      {open && !listed && (
        <p role="status" className="px-1 pt-1 text-xs text-zinc-400">{t('blocos.reabrir.procurando')}</p>
      )}
      {open && listed && 'message' in listed && (
        <p role="alert" className="px-1 pt-1 text-xs text-red-300">{listed.message}</p>
      )}
      {open && listed && 'files' in listed && listed.files.length === 0 && (
        <p role="status" className="px-1 pt-1 text-xs text-zinc-400">{t('blocos.reabrir.vazio')}</p>
      )}
      {open && listed && 'files' in listed && listed.files.length > 0 && (
        <ul aria-label={t('blocos.reabrir.lista')} className="mt-1 max-h-48 overflow-y-auto">
          {listed.files.map((file) => (
            <li key={file.fileName}>
              <button
                type="button"
                onClick={() => onReopen(file.fileName, file.blockLabel)}
                title={file.fileName}
                className="felixo-btn flex w-full items-baseline justify-between gap-2 rounded-sm px-2 py-1 text-left text-sm hover:bg-white/6"
              >
                <span className="min-w-0 truncate">{file.name}</span>
                {file.createdAt > 0 && (
                  <span className="shrink-0 text-xs text-zinc-400">
                    {new Date(file.createdAt).toLocaleString(locale, {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
