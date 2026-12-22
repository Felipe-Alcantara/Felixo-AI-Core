import { useCallback, useEffect, useRef, useState } from 'react'
import { GitBranch } from 'lucide-react'
import { GitDiffView } from './tools/GitDiffView'
import { ptySessionIdForNode } from '../services/account-chain-view'
import { describeWorktreeStatus } from '../services/worktree'
import type { TerminalWorktree } from '../types'

/** De quanto em quanto tempo o estado é relido com a janela visível. */
const RELEITURA_MS = 10_000
const BOTAO =
  'felixo-btn nodrag rounded-sm bg-white/6 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-white/12 disabled:opacity-50'

type Status = { changes?: number; ahead?: number | null }
type Diff = { diff: string; truncated: boolean; untracked: string[] }

type Props = {
  nodeId: string
  worktree: TerminalWorktree
  /** Só dispara a releitura quando muda (o agente terminou de trabalhar). */
  activity: string
  hasProcess: boolean
  /** `undefined` enquanto ninguém olhou o disco: o bloco restaurado espera a resposta para subir. */
  removed: boolean | undefined
  onRemovedChange: (removed: boolean) => void
}

/** Branch, estado e fim de trabalho de um agente isolado numa worktree. */
export function TerminalWorktreeStrip({ nodeId, worktree, activity, hasProcess, removed, onRemovedChange }: Props) {
  const [status, setStatus] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)
  const [diff, setDiff] = useState<Diff | null>(null)
  // Callback e valor mudam a cada render do cartão; a releitura não deve reiniciar por isso.
  const latest = useRef({ worktree, removed, onRemovedChange })
  useEffect(() => {
    latest.current = { worktree, removed, onRemovedChange }
  })

  const refresh = useCallback(async () => {
    const result = await window.felixo?.git
      ?.worktreeStatus({ worktree: latest.current.worktree })
      .catch(() => undefined)
    // Sem resposta não se sabe: o bloco não pode ficar esperando para sempre.
    const gone = result?.ok === true && result.exists === false
    if (latest.current.removed !== gone && (result?.ok || latest.current.removed === undefined)) {
      latest.current.removed = gone
      latest.current.onRemovedChange(gone)
    }
    if (result?.ok && result.exists) setStatus({ changes: result.changes, ahead: result.ahead })
  }, [])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, RELEITURA_MS)
    return () => clearInterval(timer)
  }, [refresh, worktree.path, activity])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : 'A ação falhou.' })
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  const showDiff = () =>
    run(async () => {
      const result = await window.felixo?.git?.worktreeDiff({ worktree })
      if (!result?.ok) throw new Error(result?.message ?? 'Não foi possível ler as diferenças.')
      setDiff({ diff: result.diff ?? '', truncated: Boolean(result.truncated), untracked: result.untracked ?? [] })
    })

  const merge = () => {
    const uncommitted = status?.changes ? ` O que está sem commit (${status.changes}) não entra.` : ''
    if (!window.confirm(`Juntar ${worktree.branch} em ${worktree.baseBranch}? Só por avanço rápido.${uncommitted}`)) return
    void run(async () => {
      const result = await window.felixo?.git?.worktreeMerge({ worktree })
      if (!result?.ok) throw new Error(result?.message ?? 'Não foi possível juntar.')
      setMessage({ error: false, text: `Juntado em ${worktree.baseBranch}.` })
    })
  }

  const discard = () => {
    if (!window.confirm(`Descartar a worktree ${worktree.branch}? A pasta e a branch são apagadas.`)) return
    void run(async () => {
      const remove = async (force: boolean) => {
        const result = await window.felixo?.git?.worktreeRemove({ worktree, force })
        if (!result?.ok) throw new Error(result?.message ?? 'Não foi possível descartar.')
        return result
      }
      let force = false
      let result = await remove(force)
      if (result.reason === 'dirty') {
        if (!window.confirm(`${result.message} Descartar mesmo assim? Isso não volta.`)) return
        force = true
        result = await remove(force)
      }
      if (result.reason === 'live' && hasProcess) {
        if (!window.confirm('O terminal deste bloco está aberto. Encerrar o processo e descartar?')) return
        await window.felixo?.pty?.kill({ sessionId: ptySessionIdForNode(nodeId) })
        // O processo leva um instante para sair; o main só apaga sem terminal vivo na pasta.
        for (let tentativa = 0; result.reason === 'live' && tentativa < 20; tentativa += 1) {
          await new Promise((done) => setTimeout(done, 250))
          result = await remove(force)
        }
      }
      if (!result.removed) setMessage({ error: true, text: result.message ?? 'Nada foi apagado.' })
    })
  }

  return (
    <div
      className="nodrag flex shrink-0 flex-wrap items-center gap-1.5 px-2 pt-1 text-[10px] text-zinc-400"
      data-terminal-worktree
    >
      <GitBranch size={11} aria-hidden="true" />
      <span className="max-w-[45%] truncate" title={`${worktree.path} (criada de ${worktree.baseBranch})`}>
        {worktree.branch}
      </span>
      <span>{removed ? 'worktree removida' : status ? describeWorktreeStatus(status) : 'lendo…'}</span>
      {!removed && (
        <span className="ml-auto flex gap-1">
          <button type="button" className={BOTAO} disabled={busy} onClick={() => void showDiff()} aria-label="Ver diferenças da worktree">
            Diferenças
          </button>
          <button
            type="button"
            className={BOTAO}
            disabled={busy}
            onClick={merge}
            aria-label={`Juntar na branch de origem (${worktree.baseBranch})`}
            title={`Juntar em ${worktree.baseBranch}, só por avanço rápido`}
          >
            Juntar
          </button>
          <button type="button" className={BOTAO} disabled={busy} onClick={discard} aria-label="Descartar worktree">
            Descartar
          </button>
        </span>
      )}
      {message && (
        <span role={message.error ? 'alert' : 'status'} className={`w-full ${message.error ? 'text-theme-error' : ''}`}>
          {message.text}
        </span>
      )}
      {diff && (
        <dialog
          ref={(element) => {
            if (element && !element.open) element.showModal()
          }}
          onClose={() => setDiff(null)}
          // Delete e atalhos digitados aqui dentro não podem agir no canvas por baixo.
          onKeyDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          aria-label={`Diferenças de ${worktree.branch}`}
          className="nodrag nopan nowheel m-auto h-[80vh] w-[min(900px,92vw)] felixo-flyout rounded-lg border border-white/10 bg-(--f-core-black-surface) p-3 text-zinc-200 shadow-2xl backdrop:bg-black/60"
        >
          <div className="flex h-full flex-col gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                {worktree.branch} em relação a {worktree.baseBranch}
              </span>
              <button type="button" className={BOTAO} onClick={() => setDiff(null)}>
                Fechar
              </button>
            </div>
            {diff.untracked.length > 0 && (
              <p className="max-h-20 overflow-y-auto text-zinc-400">
                Arquivos novos, ainda sem commit: {diff.untracked.join(', ')}
              </p>
            )}
            {diff.truncated && <p className="text-(--color-warning)">Diferença grande demais: mostrando só o começo.</p>}
            <div className="flex min-h-0 flex-1 flex-col">
              <GitDiffView
                file={{ path: worktree.branch, staged: false, untracked: false }}
                side="commits e alterações"
                diff={diff.diff}
                loading={false}
                icone={null}
              />
            </div>
          </div>
        </dialog>
      )}
    </div>
  )
}
