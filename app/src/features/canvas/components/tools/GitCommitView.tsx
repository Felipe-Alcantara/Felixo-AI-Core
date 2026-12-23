import { useEffect, useState } from 'react'
import { FileDiff } from 'lucide-react'
import type { GitCommit, GitCommitFile, GitFileDiff } from '../../../chat/types'
import { mensagemDeFalha, resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { GitDiffView } from './GitDiffView'
import { badgeForCode } from './git-status'
import { useI18n } from '../../../i18n/useI18n'
import { getLocale, translate } from '../../../i18n/i18n-store'

/**
 * O commit escolhido no Histórico: título, descrição, os arquivos dele e o diff
 * do arquivo aberto. Quem monta dá `key={commit.hash}`, então trocar de commit
 * começa do zero, sem resposta atrasada de um commit pintando o outro.
 */
export function GitCommitView({ projectPath, commit }: { projectPath: string; commit: GitCommit }) {
  const { t } = useI18n()
  const [files, setFiles] = useState<GitCommitFile[] | null>(null)
  const [opened, setOpened] = useState<GitCommitFile | null>(null)
  /** Guarda de qual arquivo é o diff: enquanto não bate com o aberto, o leitor está lendo. */
  const [read, setRead] = useState<{ path: string; diff: GitFileDiff | null } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => window.felixo?.git?.getCommit({ projectPath, hash: commit.hash }), translate('git.falhaLerCommit')).then(
      (outcome) => {
        if (cancelled) return
        if (!outcome.ok) {
          setError(outcome.message)
          setFiles([])
          return
        }
        const next = outcome.value.files ?? []
        setFiles(next)
        setOpened(next[0] ?? null)
      },
    )
    return () => {
      cancelled = true
    }
  }, [commit.hash, projectPath])

  useEffect(() => {
    if (!opened) return
    let cancelled = false
    void window.felixo?.git
      ?.getCommitDiff({
        projectPath,
        hash: commit.hash,
        filePath: opened.path,
        originalPath: opened.originalPath ?? undefined,
      })
      .then((result) => {
        if (cancelled) return
        setRead({ path: opened.path, diff: result.ok ? (result.diff ?? null) : null })
        if (!result.ok) setError(result.message ?? null)
      })
      .catch((failure) => {
        if (cancelled) return
        setRead({ path: opened.path, diff: null })
        setError(mensagemDeFalha(failure, translate('git.falhaLerCommit')))
      })
    return () => {
      cancelled = true
    }
  }, [commit.hash, opened, projectPath])

  const current = read && read.path === opened?.path ? read : null

  return (
    <div className="felixo-scm-commit-view">
      <header className="felixo-scm-commit-head">
        <h3>{commit.subject}</h3>
        {commit.body && <pre>{commit.body}</pre>}
        <p>
          <span>{commit.author}</span>
          <code>{commit.shortHash}</code>
          <span>{new Date(commit.date).toLocaleString(getLocale(), { dateStyle: 'short', timeStyle: 'short' })}</span>
          {files && <span>{t('git.arquivosDoCommit', { total: files.length })}</span>}
        </p>
      </header>

      {error && <p className="felixo-scm-error">{error}</p>}

      <div className="felixo-scm-commit-body">
        <ul className="felixo-scm-commit-files">
          {!files && <li className="felixo-scm-note">{t('git.lendoCommit')}</li>}
          {files?.map((file) => {
            const badge = badgeForCode(file.status)
            return (
              <li key={file.path}>
                <button
                  type="button"
                  onClick={() => setOpened(file)}
                  className={`felixo-scm-row felixo-scm-commit-file ${opened?.path === file.path ? 'is-active' : ''}`}
                  title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
                >
                  <span className="felixo-scm-commit-file-path">{file.path}</span>
                  <span className={`felixo-scm-badge is-${badge.tone}`} title={badge.label}>
                    {badge.letter}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <GitDiffView
          file={opened ? { path: opened.path, untracked: false } : null}
          side={commit.shortHash}
          diff={current?.diff?.diff ?? null}
          tooLarge={current?.diff?.tooLarge}
          loading={Boolean(opened) && !current}
          icone={<FileDiff size={22} aria-hidden />}
        />
      </div>
    </div>
  )
}
