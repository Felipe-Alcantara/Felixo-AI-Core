import { useCallback, useEffect, useRef, useState } from 'react'
import { GitBranch } from 'lucide-react'
import { GitDiffView } from './tools/GitDiffView'
import { ptySessionIdForNode } from '../services/account-chain-view'
import { describeWorktreeStatus } from '../services/worktree'
import type { TerminalWorktree } from '../types'
import { useI18n } from '../../i18n/useI18n'
import { ExitPresence } from '../../shared/components/ExitPresence'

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
  const { t } = useI18n()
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
      setMessage({ error: true, text: error instanceof Error ? error.message : t('agentes.worktree.falhaAcao') })
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  const showDiff = () =>
    run(async () => {
      const result = await window.felixo?.git?.worktreeDiff({ worktree })
      if (!result?.ok) throw new Error(result?.message ?? t('agentes.worktree.falhaDiff'))
      setDiff({ diff: result.diff ?? '', truncated: Boolean(result.truncated), untracked: result.untracked ?? [] })
    })

  const merge = () => {
    const uncommitted = status?.changes ? ` ${t('agentes.worktree.semCommit', { total: status.changes })}` : ''
    if (!window.confirm(`${t('agentes.worktree.confirmaJuntar', { branch: worktree.branch, base: worktree.baseBranch })}${uncommitted}`)) return
    void run(async () => {
      const result = await window.felixo?.git?.worktreeMerge({ worktree })
      if (!result?.ok) throw new Error(result?.message ?? t('agentes.worktree.falhaJuntar'))
      setMessage({ error: false, text: t('agentes.worktree.juntado', { base: worktree.baseBranch }) })
    })
  }

  const discard = () => {
    if (!window.confirm(t('agentes.worktree.confirmaDescartar', { branch: worktree.branch }))) return
    void run(async () => {
      const remove = async (force: boolean) => {
        const result = await window.felixo?.git?.worktreeRemove({ worktree, force })
        if (!result?.ok) throw new Error(result?.message ?? t('agentes.worktree.falhaDescartar'))
        return result
      }
      let force = false
      let result = await remove(force)
      if (result.reason === 'dirty') {
        if (!window.confirm(`${result.message} ${t('agentes.worktree.mesmoAssim')}`)) return
        force = true
        result = await remove(force)
      }
      if (result.reason === 'live' && hasProcess) {
        if (!window.confirm(t('agentes.worktree.encerrarDescartar'))) return
        await window.felixo?.pty?.kill({ sessionId: ptySessionIdForNode(nodeId) })
        // O processo leva um instante para sair; o main só apaga sem terminal vivo na pasta.
        for (let tentativa = 0; result.reason === 'live' && tentativa < 20; tentativa += 1) {
          await new Promise((done) => setTimeout(done, 250))
          result = await remove(force)
        }
      }
      if (!result.removed) setMessage({ error: true, text: result.message ?? t('agentes.worktree.nadaApagado') })
    })
  }

  return (
    <div
      className="nodrag flex shrink-0 flex-wrap items-center gap-1.5 px-2 pt-1 text-[10px] text-zinc-400"
      data-terminal-worktree
    >
      <GitBranch size={11} aria-hidden="true" />
      <span className="max-w-[45%] truncate" title={t('agentes.worktree.criadaDe', { caminho: worktree.path, base: worktree.baseBranch })}>
        {worktree.branch}
      </span>
      <span>{removed ? t('agentes.worktree.removida') : status ? describeWorktreeStatus(status) : t('agentes.worktree.lendo')}</span>
      {!removed && (
        <span className="ml-auto flex gap-1">
          <button type="button" className={BOTAO} disabled={busy} onClick={() => void showDiff()} aria-label={t('agentes.worktree.verDiferencas')}>
            {t('agentes.worktree.diferencas')}
          </button>
          <button
            type="button"
            className={BOTAO}
            disabled={busy}
            onClick={merge}
            aria-label={t('agentes.worktree.juntarOrigem', { base: worktree.baseBranch })}
            title={t('agentes.worktree.juntarDica', { base: worktree.baseBranch })}
          >
            {t('agentes.worktree.juntar')}
          </button>
          <button type="button" className={BOTAO} disabled={busy} onClick={discard} aria-label={t('agentes.worktree.descartarRotulo')}>
            {t('agentes.worktree.descartar')}
          </button>
        </span>
      )}
      {message && (
        <span role={message.error ? 'alert' : 'status'} className={`w-full ${message.error ? 'text-theme-error' : ''}`}>
          {message.text}
        </span>
      )}
      <ExitPresence>
        {diff && (
          <dialog
            ref={(element) => {
              if (element && !element.open) element.showModal()
            }}
            onClose={() => setDiff(null)}
            // O Esc fecharia o <dialog> na hora, sem a animação de saída.
            onCancel={(event) => {
              event.preventDefault()
              setDiff(null)
            }}
            // Delete e atalhos digitados aqui dentro não podem agir no canvas por baixo.
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            aria-label={t('agentes.worktree.diferencasDe', { branch: worktree.branch })}
            className="felixo-anim-dialog-in nodrag nopan nowheel m-auto h-[80vh] w-[min(900px,92vw)] felixo-flyout rounded-lg border border-white/10 bg-(--f-core-black-surface) p-3 text-zinc-200 shadow-2xl backdrop:bg-black/60"
          >
            <div className="flex h-full flex-col gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {t('agentes.worktree.emRelacao', { branch: worktree.branch, base: worktree.baseBranch })}
                </span>
                <button type="button" className={BOTAO} onClick={() => setDiff(null)}>
                  {t('agentes.troca.fechar')}
                </button>
              </div>
              {diff.untracked.length > 0 && (
                <p className="max-h-20 overflow-y-auto text-zinc-400">
                  {t('agentes.worktree.novos', { arquivos: diff.untracked.join(', ') })}
                </p>
              )}
              {diff.truncated && <p className="text-(--color-warning)">{t('agentes.worktree.grande')}</p>}
              <div className="flex min-h-0 flex-1 flex-col">
                <GitDiffView
                  file={{ path: worktree.branch, untracked: false }}
                  side={t('agentes.worktree.lado')}
                  diff={diff.diff}
                  loading={false}
                  icone={null}
                />
              </div>
            </div>
          </dialog>
        )}
      </ExitPresence>
    </div>
  )
}
