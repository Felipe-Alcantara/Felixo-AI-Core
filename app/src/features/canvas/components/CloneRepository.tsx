import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { FolderDown, FolderOpen, X } from 'lucide-react'
import { resultadoDeIpc } from '../../shared/ipc/ipc-result'
import type { GithubSession } from '../../shared/types/github-sessions'
import { useI18n } from '../../i18n/useI18n'
import { translate } from '../../i18n/i18n-store'
import { adoptClonedRepository } from '../services/repository-opening'
import { ExitPresence } from '../../shared/components/ExitPresence'

type Repository = { name: string; url: string; private?: boolean }
type Accounts = { sessions: GithubSession[]; globalId: string | null }

/** O botão e o diálogo, iguais no Source Control e em Projetos. */
export function CloneRepositoryButton({ className, labelClassName }: { className: string; labelClassName?: string }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className}
        title={t('clonar.dica')}
        aria-label={t('clonar.titulo')}
        aria-haspopup="dialog"
      >
        <FolderDown size={13} aria-hidden />
        <span className={labelClassName}>{t('clonar.titulo')}</span>
      </button>
      <ExitPresence>
        {open && <CloneRepositoryDialog onClose={() => setOpen(false)} />}
      </ExitPresence>
    </>
  )
}

const FIELD =
  'w-full rounded-sm border border-white/12 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 disabled:opacity-50'
const SECONDARY = 'felixo-btn rounded-sm px-3 py-1.5 text-sm text-zinc-300 hover:bg-white/5 disabled:opacity-50'

function CloneRepositoryDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [accounts, setAccounts] = useState<Accounts | null>(null)
  const [accountId, setAccountId] = useState<string | null>(null)
  const [remote, setRemote] = useState<{ accountId: string; repos: Repository[]; error?: string } | null>(null)
  const [known, setKnown] = useState<Repository[]>([])
  const [query, setQuery] = useState('')
  const [url, setUrl] = useState('')
  const [parentDir, setParentDir] = useState('')
  const [preview, setPreview] = useState<{ key: string; target?: string | null; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    searchRef.current?.focus()
    return () => dialog?.close()
  }, [])

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => window.felixo?.git?.cloneListKnown(), '').then((outcome) => {
      if (!cancelled && outcome.ok) setKnown(outcome.value.repositories ?? [])
    })
    // Sem contas (ou sem a resposta delas) vale o login do sistema: colar o endereço não depende de nada disto.
    void resultadoDeIpc(() => window.felixo?.githubSessions?.list(), '').then((outcome) => {
      if (cancelled) return
      const value = outcome.ok && 'sessions' in outcome.value ? outcome.value : undefined
      const globalId = value?.globalSessionId ?? null
      setAccounts({ sessions: value?.sessions ?? [], globalId })
      setAccountId(globalId ?? 'system')
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!accountId) return
    let cancelled = false
    void resultadoDeIpc(() => window.felixo?.git?.cloneListGithub({ accountId }), translate('clonar.falhaListar')).then(
      (outcome) => {
        if (cancelled) return
        setRemote(
          outcome.ok
            ? { accountId, repos: outcome.value.repositories ?? [] }
            : { accountId, repos: [], error: outcome.message },
        )
      },
    )
    return () => {
      cancelled = true
    }
  }, [accountId])

  // O processo principal valida e diz o caminho final; resposta de um campo que já mudou é ignorada pela chave.
  const address = url.trim()
  const previewKey = `${address}\n${parentDir}`
  useEffect(() => {
    if (!address) return
    let cancelled = false
    void resultadoDeIpc(
      () => window.felixo?.git?.clonePreview({ url: address, parentDir }),
      translate('clonar.falha'),
    ).then((outcome) => {
      if (cancelled) return
      setPreview(
        outcome.ok
          ? { key: previewKey, target: outcome.value.target }
          : { key: previewKey, error: outcome.message },
      )
    })
    return () => {
      cancelled = true
    }
  }, [address, parentDir, previewKey])

  const current = address && preview?.key === previewKey ? preview : null
  const ready = Boolean(current?.target) && Boolean(accountId) && !busy

  const pickFolder = async () => {
    const folder = await window.felixo?.projects?.pickFolder()
    if (folder) setParentDir(folder)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!ready || !accountId) return
    setBusy(true)
    setError('')
    const outcome = await resultadoDeIpc(
      () => window.felixo?.git?.clone({ url: address, parentDir, accountId }),
      translate('clonar.falha'),
    )
    if (outcome.ok && outcome.value.path) {
      await adoptClonedRepository(outcome.value.path, outcome.value.name ?? outcome.value.path)
      onClose()
      return
    }
    setError(outcome.ok ? translate('clonar.falha') : outcome.message)
    setBusy(false)
  }

  const matches = (repo: Repository) => `${repo.name} ${repo.url}`.toLowerCase().includes(query.trim().toLowerCase())
  const loadingRemote = !accountId || remote?.accountId !== accountId
  const sessions = accounts?.sessions ?? []
  // Sem conta global, o "Login do sistema" é o padrão e precisa continuar na lista.
  const showAccounts = sessions.length + (accounts?.globalId ? 0 : 1) > 1

  const list = (label: string, repos: Repository[]) =>
    repos.length > 0 && (
      <div role="group" aria-label={label}>
        <p className="px-1 pt-1 text-[11px] text-zinc-500">{label}</p>
        {repos.map((repo) => (
          <label
            key={repo.url}
            className="flex cursor-pointer items-center gap-2 rounded-sm px-1 py-1 text-sm text-zinc-200 hover:bg-white/10 has-checked:bg-white/10"
          >
            <input
              type="radio"
              name={`${id}-repo`}
              checked={url === repo.url}
              onChange={() => setUrl(repo.url)}
              disabled={busy}
            />
            <span className="min-w-0 flex-1 truncate" title={repo.url}>
              {repo.name}
            </span>
            {repo.private && <span className="text-[11px] text-zinc-500">{t('clonar.privado')}</span>}
          </label>
        ))}
      </div>
    )

  const remoteRepos = loadingRemote ? [] : (remote?.repos ?? []).filter(matches)
  const knownRepos = known.filter(matches)

  return (
    // `nokey`: Delete/Backspace no diálogo não apagam o bloco selecionado atrás.
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-texto`}
      data-felixo-floating-layer
      // O Esc é só deste diálogo: sem parar aqui, o painel atrás fecharia junto.
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      // O navegador fecha no segundo Esc mesmo recusando: durante o clone, reabre.
      onClose={() => {
        const dialog = dialogRef.current
        if (!dialog || dialog.open) return
        if (busy) dialog.showModal()
        else onClose()
      }}
      className="nokey felixo-anim-sequential-panel m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto felixo-flyout rounded-lg bg-zinc-800 p-5 classico:p-4 text-left whitespace-normal text-zinc-100 shadow-2xl ring-1 ring-white/10 backdrop:bg-black/60"
    >
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id={`${id}-titulo`} className="text-sm font-semibold">
              {t('clonar.titulo')}
            </h2>
            <p id={`${id}-texto`} className="mt-1 text-xs text-zinc-400">
              {t('clonar.texto')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:opacity-50"
            aria-label={t('clonar.fechar')}
          >
            <X size={15} />
          </button>
        </div>

        <fieldset className="flex flex-col gap-2 min-w-0">
          <legend className="mb-1 text-xs font-medium text-zinc-200">{t('clonar.passoRepo')}</legend>
          {showAccounts && (
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              {t('clonar.conta')}
              {/* `<select>` nativo: o menu do FelixoSelect vai para o body, atrás do modal. */}
              <select value={accountId ?? ''} onChange={(event) => setAccountId(event.target.value)} disabled={busy} className={FIELD}>
                {!accounts?.globalId && <option value="system">{t('clonar.loginSistema')}</option>}
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.login ?? session.name ?? session.id}
                  </option>
                ))}
              </select>
            </label>
          )}
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            // Enter na busca não pode disparar o clone do que já estava escolhido.
            onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
            placeholder={t('clonar.buscar')}
            aria-label={t('clonar.buscar')}
            disabled={busy}
            className={FIELD}
          />
          <div className="max-h-44 overflow-y-auto rounded-sm border border-white/10 p-1">
            {list(t('clonar.daConta'), remoteRepos)}
            {list(t('clonar.conhecidos'), knownRepos)}
            {loadingRemote && (
              <p role="status" className="px-1 py-1 text-xs text-zinc-400">
                {t('clonar.carregando')}
              </p>
            )}
            {!loadingRemote && !remote?.error && remoteRepos.length + knownRepos.length === 0 && (
              <p className="px-1 py-1 text-xs text-zinc-500">{t('clonar.nenhum')}</p>
            )}
          </div>
          {!loadingRemote && remote?.error && <p className="text-xs text-(--color-warning)">{remote.error}</p>}
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            {t('clonar.endereco')}
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://github.com/owner/repo.git"
              spellCheck={false}
              disabled={busy}
              aria-invalid={Boolean(current?.error)}
              className={FIELD}
            />
          </label>
        </fieldset>

        <fieldset className="flex flex-col gap-1 min-w-0">
          <legend className="mb-1 text-xs font-medium text-zinc-200">{t('clonar.passoPasta')}</legend>
          <button
            type="button"
            onClick={() => void pickFolder()}
            disabled={busy}
            className="felixo-btn flex items-center gap-2 self-start rounded-sm border border-white/12 px-3 py-1.5 text-sm text-zinc-200 hover:bg-white/10 disabled:opacity-50"
          >
            <FolderOpen size={14} aria-hidden />
            {t('clonar.escolherPasta')}
          </button>
          <p role="status" className="break-all text-xs text-zinc-400">
            {current?.target ? t('clonar.seraCriado', { path: current.target }) : parentDir}
          </p>
        </fieldset>

        {(error || current?.error) && (
          <p role="alert" className="whitespace-pre-wrap break-words text-xs text-theme-error">
            {error || current?.error}
          </p>
        )}
        {busy && (
          <p role="status" aria-busy="true" className="text-xs text-zinc-300">
            {t('clonar.andamento')}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={SECONDARY}>
            {t('clonar.cancelar')}
          </button>
          <button
            type="submit"
            disabled={!ready}
            className="felixo-btn rounded-sm felixo-primary-action px-3 py-1.5 text-sm disabled:opacity-50"
          >
            {busy ? t('clonar.clonando') : t('clonar.clonar')}
          </button>
        </div>
      </form>
    </dialog>
  )
}
