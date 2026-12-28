import { useEffect, useRef } from 'react'
import { attachTerminalFitLifecycle } from '../canvas/components/terminal-fit-lifecycle'
import { useSessionMetadata, useTerminalSessions } from '../canvas/terminal/terminal-session-context'

type Props = {
  id: string
  cabecalho: string
  aoComecar: (id: string, startedAt: number) => void
  /** Ao entrar e ao sair: o que a pessoa viu aqui deixa de ser novidade. */
  aoVer: (id: string) => void
}

/** O terminal vivo do agente, na janela inteira. O xterm é o do mesmo store do canvas. */
export function TerminalTexto({ id, cabecalho, aoComecar, aoVer }: Props) {
  const store = useTerminalSessions()
  const caixa = useRef<HTMLDivElement>(null)
  const startedAt = useSessionMetadata(id)?.startedAt

  useEffect(() => {
    if (!caixa.current) return undefined
    const soltar = attachTerminalFitLifecycle(caixa.current, store, id)
    store.focus(id)
    return soltar
  }, [id, store])

  useEffect(() => {
    aoVer(id)
    return () => aoVer(id)
  }, [aoVer, id])

  useEffect(() => {
    if (startedAt !== undefined) aoComecar(id, startedAt)
  }, [aoComecar, id, startedAt])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="shrink-0 truncate px-3 py-1 text-zinc-400">{cabecalho}</p>
      <div ref={caixa} className="felixo-paleta-escura min-h-0 flex-1 overflow-hidden bg-(--f-core-black-surface) px-2" data-modo-texto-terminal={id} />
    </div>
  )
}
