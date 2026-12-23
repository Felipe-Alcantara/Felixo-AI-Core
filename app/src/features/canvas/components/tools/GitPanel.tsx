import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mensagemDeFalha, resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { Check, FileDiff, GitBranch, GitCommit as GitCommitIcon } from 'lucide-react'
import type { GitCommit, GitProjectSummary, GitRepoFile } from '../../../chat/types'
import { CanvasPanel } from './CanvasPanel'
import { GitChangesList, type SelectedFile } from './GitChangesList'
import { GitCommitView } from './GitCommitView'
import { GitDiffView } from './GitDiffView'
import { GitExplorer } from './GitExplorer'
import { GitHistory } from './GitHistory'
import { GitRepoBar, type GitSync } from './GitRepoBar'
import { isConflict, parseStatusEntries, type GitStatusEntry } from './git-status'
import { ancestorPaths, buildRepoTree, dirsWithChanges } from './repo-tree'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

type CanvasProject = { id: string; name: string; path: string }

type GitPanelProps = {
  onClose: () => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
}

type ActionResult = { ok?: boolean; message?: string; output?: string } | undefined

/** O último repositório aberto e as pastas abertas pelo seletor, para o painel voltar de onde parou. */
const REPOS_KEY = 'felixo:git:repos'

function readRememberedRepos(): { last: string; opened: string[] } {
  try {
    const stored = JSON.parse(window.localStorage.getItem(REPOS_KEY) ?? '') as { last?: unknown; opened?: unknown }
    return {
      last: typeof stored.last === 'string' ? stored.last : '',
      opened: Array.isArray(stored.opened) ? stored.opened.filter((item) => typeof item === 'string') : [],
    }
  } catch {
    return { last: '', opened: [] }
  }
}

function rememberRepo(path: string) {
  const opened = [path, ...readRememberedRepos().opened.filter((item) => item !== path)].slice(0, 8)
  try {
    window.localStorage.setItem(REPOS_KEY, JSON.stringify({ last: path, opened }))
  } catch {
    // Armazenamento cheio ou bloqueado: o painel só não lembra da próxima vez.
  }
}

/** O mesmo lugar escrito com barra normal ou invertida (o Windows aceita as duas). */
function samePath(left: string, right: string) {
  const normalize = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '')
  return normalize(left) === normalize(right)
}

/**
 * Source Control do canvas, no desenho do GitHub Desktop.
 *
 * No alto, o repositório, a branch e o que falta trocar com o remoto. À
 * esquerda, duas abas: "Alterações" (os arquivos com a caixa que diz o que entra
 * no commit, o título, a descrição e o botão) e "Histórico" (os commits). À
 * direita, o diff do que estiver escolhido. O explorador do repositório é uma
 * coluna opcional, fechada de início.
 *
 * Do remoto, só as formas seguras — `fetch`, `pull --ff-only`, `push` sem force —
 * porque tudo que reescreve histórico ou abre conflito é trabalho para o
 * terminal, com a pessoa olhando.
 */
export function GitPanel({ onClose, toolsMenuOpen }: GitPanelProps) {
  const { t } = useI18n()
  const [projects, setProjects] = useState<CanvasProject[]>([])
  const [remembered, setRemembered] = useState<string[]>(() => readRememberedRepos().opened)
  const [repoPath, setRepoPath] = useState('')
  /** Pasta escolhida que ainda não é repositório: o painel oferece o `git init`. */
  const [noGitPath, setNoGitPath] = useState('')
  const [summary, setSummary] = useState<GitProjectSummary | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Saída de fetch/pull/push/commit/troca de branch — informação, não erro. */
  const [notice, setNotice] = useState<string | null>(null)

  const [selected, setSelected] = useState<SelectedFile | null>(null)
  const [diff, setDiff] = useState<{ diff: string; tooLarge?: boolean } | null>(null)
  const [fileContent, setFileContent] = useState<GitRepoFile | null>(null)
  const [readerLoading, setReaderLoading] = useState(false)

  const [files, setFiles] = useState<string[]>([])
  const [treeTotal, setTreeTotal] = useState(0)
  const [treeTruncated, setTreeTruncated] = useState(false)
  const [treeLoading, setTreeLoading] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [changedOnly, setChangedOnly] = useState(false)
  const [explorerOpen, setExplorerOpen] = useState(false)

  const [branches, setBranches] = useState<string[]>([])
  const [commits, setCommits] = useState<GitCommit[]>([])
  const [commitHash, setCommitHash] = useState<string | null>(null)
  const [historyReadAt, setHistoryReadAt] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  /** A coluna da esquerda mostra o que está por vir (alterações) ou o que já foi (histórico). */
  const [view, setView] = useState<'changes' | 'history'>('changes')

  /** O repositório na tela agora: resposta atrasada de outro é descartada. */
  const repoRef = useRef('')
  const readerSeq = useRef(0)
  const openSeq = useRef(0)
  const refreshSeq = useRef(0)
  const shownFile = useRef('')

  const refresh = useCallback(async (path: string) => {
    const seq = ++refreshSeq.current
    const outcome = await resultadoDeIpc(() => window.felixo?.git?.getSummary({ projectPath: path }), translate('git.falhaConsultar'))
    // Só a releitura mais nova vale: uma iniciada antes de um descarte não pode repor o arquivo na tela.
    if (repoRef.current !== path || seq !== refreshSeq.current) return null
    const next = outcome.ok ? outcome.value.summary : undefined
    setSummary(next ?? null)
    if (!next) setError(outcome.ok ? translate('git.falhaConsultar') : outcome.message)
    return next ?? null
  }, [])

  const loadTree = useCallback(async (path: string) => {
    setTreeLoading(true)
    try {
      const outcome = await resultadoDeIpc(() => window.felixo?.git?.listFiles({ projectPath: path }), translate('git.falhaArquivos'))
      if (repoRef.current !== path) return [] as string[]
      // Falha de listar NÃO é "nenhum arquivo corresponde ao filtro": o painel diz que não leu o repositório.
      if (!outcome.ok) setError(outcome.message)
      const tree = outcome.ok ? outcome.value.tree : undefined
      const next = tree?.files ?? []
      setFiles(next)
      setTreeTotal(tree?.total ?? next.length)
      setTreeTruncated(Boolean(tree?.truncated))
      return next
    } finally {
      setTreeLoading(false)
    }
  }, [])

  const loadBranches = useCallback(async (path: string) => {
    const outcome = await resultadoDeIpc(() => window.felixo?.git?.listBranches({ projectPath: path }), translate('git.falhaBranches'))
    if (repoRef.current !== path) return
    if (!outcome.ok) setError(outcome.message)
    setBranches(outcome.ok ? (outcome.value.branches ?? []) : [])
  }, [])

  const loadLog = useCallback(async (path: string) => {
    setHistoryLoading(true)
    try {
      const outcome = await resultadoDeIpc(() => window.felixo?.git?.getLog({ projectPath: path }), translate('git.falhaHistorico'))
      if (repoRef.current !== path) return
      // O histórico que falhou NÃO é "Nenhum commit ainda": o erro aparece no painel.
      if (!outcome.ok) setError(outcome.message)
      setCommits(outcome.ok ? (outcome.value.commits ?? []) : [])
      setHistoryReadAt(Date.now())
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  /**
   * Alimenta o leitor: diff para quem tem alteração, conteúdo para quem não.
   * Um arquivo limpo não tem diff a pedir — mandar o git comparar o arquivo
   * com ele mesmo devolveria vazio, que a tela leria como "binário".
   */
  const loadReader = useCallback(async (file: SelectedFile | null, path: string) => {
    const seq = ++readerSeq.current
    // Reler o arquivo que já está aberto não pisca "Lendo…": o diff antigo fica até o novo chegar.
    const key = file ? `${path}:${file.path}:${Boolean(file.clean)}` : ''
    const reread = shownFile.current === key
    shownFile.current = key
    setSelected(file)
    if (!file) {
      setDiff(null)
      setFileContent(null)
      setReaderLoading(false)
      return
    }
    if (!reread) setReaderLoading(true)
    const fallback = translate(file.clean ? 'diff.falhaLer' : 'diff.falhaDiff')
    const outcome = file.clean
      ? await resultadoDeIpc(() => window.felixo?.git?.readFile({ projectPath: path, filePath: file.path }), fallback)
      : await resultadoDeIpc(
          () =>
            window.felixo?.git?.getFileDiff({
              projectPath: path,
              filePath: file.path,
              originalPath: file.originalPath ?? undefined,
              untracked: file.untracked,
            }),
          fallback,
        )
    if (seq !== readerSeq.current) return
    if (!outcome.ok) setError(outcome.message)
    const value = outcome.ok ? outcome.value : undefined
    setFileContent(value && 'file' in value ? (value.file ?? null) : null)
    setDiff(value && 'diff' in value ? (value.diff ?? null) : null)
    setReaderLoading(false)
  }, [])

  const entries = useMemo(() => parseStatusEntries(summary?.statusLines ?? []), [summary])
  const tree = useMemo(() => buildRepoTree(files, entries), [entries, files])

  const openEntry = useCallback(
    (entry: GitStatusEntry, path: string) => {
      void loadReader({ path: entry.path, untracked: entry.untracked, originalPath: entry.originalPath }, path)
    },
    [loadReader],
  )

  /** Troca o repositório da tela; `''` esvazia o painel. */
  const selectRepo = useCallback(
    async (path: string) => {
      repoRef.current = path
      setRepoPath(path)
      setNoGitPath('')
      setSummary(null)
      setError(null)
      setNotice(null)
      setQuery('')
      setExcluded(new Set())
      setCommitHash(null)
      setCommits([])
      setBranches([])
      setFiles([])
      void loadReader(null, path)
      if (!path) return
      rememberRepo(path)
      setRemembered(readRememberedRepos().opened)
      try {
        const [next, repoFiles] = await Promise.all([refresh(path), loadTree(path), loadBranches(path), loadLog(path)])
        if (repoRef.current !== path) return
        const changes = parseStatusEntries(next?.statusLines ?? [])
        // O repositório abre já aberto onde há mudança: fechado na raiz, uma
        // árvore grande esconde exatamente o que trouxe a pessoa até aqui.
        setExpanded(new Set(dirsWithChanges(buildRepoTree(repoFiles, changes))))
        // Como no GitHub Desktop, o primeiro arquivo alterado já vem aberto.
        if (changes[0]) openEntry(changes[0], path)
      } catch (error) {
        setError(mensagemDeFalha(error, translate('git.falhaAbrir')))
      }
    },
    [loadBranches, loadLog, loadReader, loadTree, openEntry, refresh],
  )

  /** Abre uma pasta qualquer: o repositório que a contém, ou a oferta de criar um. */
  const openFolder = useCallback(
    async (folder: string) => {
      const seq = ++openSeq.current
      const outcome = await resultadoDeIpc(() => window.felixo?.git?.resolveFolder({ folderPath: folder }), translate('git.falhaAbrir'))
      if (seq !== openSeq.current) return
      const root = outcome.ok ? outcome.value.root : undefined
      if (!root) {
        await selectRepo('')
        if (outcome.ok) setNoGitPath(folder)
        else setError(outcome.message)
        return
      }
      const inside = !samePath(root, folder)
      await selectRepo(inside ? root : folder)
      if (inside && seq === openSeq.current) setNotice(translate('git.raizAcima', { path: root }))
    },
    [selectRepo],
  )

  useEffect(() => {
    let cancelled = false
    void window.felixo?.projects?.list().then((result) => {
      if (!cancelled && result?.ok && Array.isArray(result.projects)) {
        setProjects(result.projects as CanvasProject[])
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Volta de onde parou (uma vez: `openFolder` não muda). No `then` para não mexer no estado dentro do efeito.
  useEffect(() => {
    void Promise.resolve(readRememberedRepos().last).then((last) => (last ? openFolder(last) : undefined))
  }, [openFolder])

  const pickFolder = useCallback(async () => {
    const folder = await window.felixo?.projects?.pickFolder()
    if (folder) await openFolder(folder)
  }, [openFolder])

  const initRepo = useCallback(async () => {
    const folder = noGitPath
    if (!folder || !window.confirm(translate('git.confirmarInit', { path: folder }))) return
    setBusy(true)
    const outcome = await resultadoDeIpc(() => window.felixo?.git?.init({ projectPath: folder }), translate('git.falhaInit'))
    setBusy(false)
    if (outcome.ok) await selectRepo(folder)
    else setError(outcome.message)
  }, [noGitPath, selectRepo])

  /** Relê o que a tela mostra, incluindo o arquivo aberto (ou o primeiro, se o aberto deixou de ter alteração). */
  const reload = useCallback(
    async (path: string, options: { reloadTree?: boolean; reloadLog?: boolean }) => {
      const tasks: Promise<unknown>[] = []
      if (options.reloadTree) tasks.push(loadTree(path))
      if (options.reloadLog) tasks.push(loadLog(path), loadBranches(path))
      const [next] = await Promise.all([refresh(path), ...tasks])
      if (!next || repoRef.current !== path) return
      const changes = parseStatusEntries(next.statusLines)
      const current = selected && !selected.clean ? changes.find((entry) => entry.path === selected.path) : undefined
      if (selected?.clean) await loadReader(selected, path)
      else if (current ?? changes[0]) openEntry((current ?? changes[0]) as GitStatusEntry, path)
      else await loadReader(null, path)
    },
    [loadBranches, loadLog, loadReader, loadTree, openEntry, refresh, selected],
  )

  /**
   * Envolve uma ação de git: trava a interface e relê a tela. Relê também quando
   * o git recusa — a recusa costuma ser porque a tela estava atrasada. Devolve
   * se a ação deu certo.
   */
  const runAction = useCallback(
    async (
      action: () => Promise<ActionResult> | undefined,
      fallback: string,
      options: { reloadTree?: boolean; reloadLog?: boolean } = {},
    ): Promise<boolean> => {
      if (!repoPath) return false
      setBusy(true)
      setNotice(null)
      setError(null)
      try {
        const outcome = await resultadoDeIpc(action, fallback)
        if (!outcome.ok) setError(outcome.message)
        else if (outcome.value?.output) setNotice(outcome.value.output)
        await reload(repoPath, options)
        return outcome.ok
      } catch (error) {
        // Sem isto a rejeição de uma releitura escapava sem mensagem e a ação parecia não ter acontecido.
        setError(mensagemDeFalha(error, fallback))
        return false
      } finally {
        setBusy(false)
      }
    },
    [reload, repoPath],
  )

  const refreshAll = useCallback(() => {
    if (!repoPath) return
    setError(null)
    void reload(repoPath, { reloadTree: true, reloadLog: true })
  }, [reload, repoPath])

  // Quem volta do editor para o app vê o estado de agora, sem apertar "Atualizar".
  useEffect(() => {
    if (!repoPath || busy) return undefined
    const onFocus = () => void reload(repoPath, { reloadTree: true, reloadLog: true })
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [busy, reload, repoPath])

  /** Abre um arquivo pela árvore: o diff de quem tem alteração, o conteúdo de quem não. */
  const openPath = useCallback(
    (path: string) => {
      setView('changes')
      const entry = entries.find((item) => item.path === path)
      if (entry) openEntry(entry, repoPath)
      else void loadReader({ path, untracked: false, clean: true }, repoPath)
    },
    [entries, loadReader, openEntry, repoPath],
  )

  const openFromList = useCallback(
    (entry: GitStatusEntry) => {
      const ancestors = ancestorPaths(entry.path)
      if (ancestors.length > 0) setExpanded((current) => new Set([...current, ...ancestors]))
      openEntry(entry, repoPath)
    },
    [openEntry, repoPath],
  )

  const toggleDir = useCallback((path: string) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (!next.delete(path)) next.add(path)
      return next
    })
  }, [])

  const toggleFile = useCallback((path: string) => {
    setExcluded((current) => {
      const next = new Set(current)
      if (!next.delete(path)) next.add(path)
      return next
    })
  }, [])

  const merging = summary?.merging ?? false
  const hasConflict = entries.some(isConflict)
  const marked = entries.filter((entry) => !isConflict(entry) && (merging || !excluded.has(entry.path)))
  const blocked = hasConflict
    ? t('git.conflitos')
    : marked.length === 0
      ? t('git.nadaMarcado')
      : !title.trim()
        ? t('git.faltaTitulo')
        : ''
  const commitLabel = summary?.branch ? t('git.commitEm', { branch: summary.branch }) : t('git.commitSemBranch')

  const commit = useCallback(async () => {
    const committed = await runAction(
      () =>
        window.felixo?.git?.commit({
          projectPath: repoPath,
          message: title.trim(),
          description,
          files: marked.map((entry) => entry.path),
        }),
      translate('git.falhaCommit'),
      // Um commit muda o que existe no repositório, não só o que está sujo:
      // arquivo novo deixa de ser novo e arquivo apagado some da árvore.
      { reloadTree: true, reloadLog: true },
    )
    // Commit que falhou mantém o texto digitado: só o erro aparece.
    if (committed) {
      setTitle('')
      setDescription('')
    }
  }, [description, marked, repoPath, runAction, title])

  const discard = useCallback(
    (entry: GitStatusEntry) => {
      const question = translate(entry.untracked ? 'git.apagarNovo' : 'git.descartar', { path: entry.path })
      if (!window.confirm(question)) return
      void runAction(
        () =>
          window.felixo?.git?.discardFile({
            projectPath: repoPath,
            filePath: entry.path,
            originalPath: entry.originalPath ?? undefined,
            untracked: entry.untracked,
          }),
        translate('git.falhaDescartar'),
        { reloadTree: true },
      )
    },
    [repoPath, runAction],
  )

  const switchBranch = useCallback(
    (branch: string) => {
      if (!branch || branch === summary?.branch) return
      setCommitHash(null)
      void runAction(
        () => window.felixo?.git?.switchBranch({ projectPath: repoPath, branch }),
        translate('git.falhaTrocarBranch'),
        { reloadTree: true, reloadLog: true },
      )
    },
    [repoPath, runAction, summary],
  )

  const createBranch = useCallback(
    (branch: string) =>
      runAction(
        () => window.felixo?.git?.createBranch({ projectPath: repoPath, branch }),
        translate('git.falhaCriarBranch'),
        { reloadLog: true },
      ),
    [repoPath, runAction],
  )

  const sync = useCallback(
    (kind: GitSync) => {
      const failures = { fetch: 'git.falhaBuscar', pull: 'git.falhaPull', push: 'git.falhaPush' } as const
      void runAction(
        () => window.felixo?.git?.[kind]({ projectPath: repoPath }),
        translate(failures[kind]),
        { reloadTree: kind === 'pull', reloadLog: true },
      )
    },
    [repoPath, runAction],
  )

  /** Projetos cadastrados e, depois deles, as pastas abertas pelo seletor. */
  const repoOptions = useMemo(() => {
    const options = projects.map((project) => ({ value: project.path, label: project.name }))
    for (const path of [repoPath, noGitPath, ...remembered]) {
      if (!path || options.some((option) => samePath(option.value, path))) continue
      options.push({ value: path, label: path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || path })
    }
    return options
  }, [noGitPath, projects, remembered, repoPath])

  // O seletor casa o valor por igualdade: a mesma pasta escrita com a outra barra precisa virar o valor da opção.
  const shownPath = repoOptions.find((option) => samePath(option.value, repoPath || noGitPath))?.value ?? ''
  const ahead = summary?.ahead ?? 0
  const shownCommit = commits.find((item) => item.hash === commitHash) ?? commits[0] ?? null

  return (
    <CanvasPanel
      title="Source Control"
      panelId="git"
      variant="workspace"
      icon={<GitBranch size={15} />}
      onClose={onClose}
      toolsMenuOpen={toolsMenuOpen}
    >
      <div className="felixo-scm">
        <GitRepoBar
          repos={repoOptions}
          repoPath={shownPath}
          summary={summary}
          branches={branches}
          busy={busy}
          explorerOpen={explorerOpen}
          onSelectRepo={(path) => void openFolder(path)}
          onOpenFolder={() => void pickFolder()}
          onSwitchBranch={switchBranch}
          onCreateBranch={createBranch}
          onSync={sync}
          onRefresh={refreshAll}
          onToggleExplorer={() => setExplorerOpen((current) => !current)}
        />

        {!repoPath && !noGitPath && !error && <p className="felixo-scm-empty">{t('git.boasVindas')}</p>}

        {noGitPath && (
          <div className="felixo-scm-no-git">
            <p>{t('git.semGit', { path: noGitPath })}</p>
            <button type="button" onClick={() => void initRepo()} disabled={busy} className="felixo-btn felixo-scm-commit">
              {t('git.criarRepo')}
            </button>
          </div>
        )}

        {error && <p className="felixo-scm-error" role="alert">{error}</p>}
        {!error && notice && <p className="felixo-scm-notice">{notice}</p>}

        {summary && (
          <div className={`felixo-scm-body ${explorerOpen ? 'has-explorer' : ''} ${view === 'history' ? 'is-history' : ''}`}>
            {explorerOpen && (
              <GitExplorer
                root={tree}
                expanded={expanded}
                selectedPath={selected?.path ?? null}
                query={query}
                changedOnly={changedOnly}
                loading={treeLoading}
                truncated={treeTruncated}
                total={treeTotal}
                onQueryChange={setQuery}
                onChangedOnlyChange={setChangedOnly}
                onToggleDir={toggleDir}
                onOpenFile={openPath}
              />
            )}

            <div className="felixo-scm-side">
              <div className="felixo-scm-tabs" role="tablist" aria-label={t('git.colunaMeio')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'changes'}
                  onClick={() => setView('changes')}
                  className={`felixo-btn felixo-scm-tab ${view === 'changes' ? 'is-active' : ''}`}
                >
                  {t('git.alteracoes')}
                  {entries.length > 0 && <span className="felixo-scm-count">{entries.length}</span>}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'history'}
                  onClick={() => setView('history')}
                  className={`felixo-btn felixo-scm-tab ${view === 'history' ? 'is-active' : ''}`}
                >
                  {t('git.historico')}
                  {ahead > 0 && (
                    <span className="felixo-scm-count is-warning" title={t('git.naoEnviados', { ahead })}>
                      {ahead}
                    </span>
                  )}
                </button>
              </div>

              <div className="felixo-scm-side-scroll">
                {view === 'history' ? (
                  <GitHistory
                    commits={commits}
                    loading={historyLoading}
                    ahead={ahead}
                    now={historyReadAt}
                    selectedHash={shownCommit?.hash ?? null}
                    onSelect={(item) => setCommitHash(item.hash)}
                  />
                ) : entries.length > 0 ? (
                  <GitChangesList
                    entries={entries}
                    excluded={excluded}
                    selectedPath={selected && !selected.clean ? selected.path : null}
                    disabled={busy}
                    locked={merging}
                    onToggle={toggleFile}
                    onToggleAll={() => setExcluded(new Set(marked.length === entries.length ? entries.map((entry) => entry.path) : []))}
                    onOpen={openFromList}
                    onDiscard={discard}
                  />
                ) : (
                  <p className="felixo-scm-clean">
                    <Check size={13} aria-hidden />
                    {t('git.semPendencias')}
                  </p>
                )}
              </div>

              {view === 'changes' && (
                <form
                  className="felixo-scm-commit-box"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (!busy && !blocked) void commit()
                  }}
                >
                  {(hasConflict || merging) && (
                    <p className="felixo-scm-warning">{t(hasConflict ? 'git.conflitos' : 'git.merge')}</p>
                  )}
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder={t('git.tituloDica')}
                    maxLength={200}
                    className="felixo-scm-message"
                    aria-label={t('git.titulo')}
                  />
                  <textarea
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder={t('git.descricaoDica')}
                    maxLength={10000}
                    rows={3}
                    className="felixo-scm-message"
                    aria-label={t('git.descricao')}
                  />
                  <button type="submit" disabled={busy || Boolean(blocked)} className="felixo-btn felixo-scm-commit" title={blocked || commitLabel}>
                    <GitCommitIcon size={14} aria-hidden />
                    <span>{commitLabel}</span>
                  </button>
                </form>
              )}
            </div>

            {view === 'history' ? (
              shownCommit ? (
                <GitCommitView key={shownCommit.hash} projectPath={repoPath} commit={shownCommit} />
              ) : (
                <div className="felixo-scm-diff is-empty">
                  <FileDiff size={22} aria-hidden />
                  <p>{t('historico.nenhum')}</p>
                </div>
              )
            ) : (
              <GitDiffView
                file={selected}
                diff={diff?.diff ?? null}
                tooLarge={diff?.tooLarge}
                content={fileContent}
                loading={readerLoading}
                icone={<FileDiff size={22} aria-hidden />}
              />
            )}
          </div>
        )}
      </div>
    </CanvasPanel>
  )
}
