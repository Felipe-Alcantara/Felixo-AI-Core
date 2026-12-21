import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Download, Ellipsis, GitBranch, Plus } from 'lucide-react'
import type { GithubSession } from '../../../shared/types/github-sessions'

const CAMPO = 'felixo-control w-full text-xs'
const BOTAO = 'felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-xs'
const ITEM_MENU = 'rounded-sm px-2 py-1 text-left hover:bg-white/10 focus-visible:bg-white/10'

type Vivos = { sessionId: string; cwd: string | null }[]
const api = () => window.felixo?.githubSessions
type GithubSessionsApi = NonNullable<ReturnType<typeof api>>
// Papel de menu fora do JSX literal: o inventário do canvas conta cada botão uma vez.
const ITEM_DE_MENU = { role: 'menuitem' } as const
const SELETOR_ITEM = '[role=menuitem]'

/** Contas do GitHub logadas ao mesmo tempo; cada agente nasce numa delas (ou na padrão). Nunca mostra token. */
export function GithubSessionsSection() {
  const [sessions, setSessions] = useState<GithubSession[]>([])
  const [loaded, setLoaded] = useState(false)
  const [installed, setInstalled] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [login, setLogin] = useState<{ code: string | null; url: string | null } | null>(null)
  const [editing, setEditing] = useState<GithubSession | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [leaving, setLeaving] = useState<{ session: GithubSession; vivos: Vivos } | null>(null)
  const loginRun = useRef(0)
  const enterRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement | null>(null)

  const applyList = useCallback((result: Awaited<ReturnType<GithubSessionsApi['list']>> | undefined) => {
    setLoaded(true)
    if (!result?.ok) {
      setProblem(result && !result.ok ? result.message : 'Não foi possível carregar as contas do GitHub.')
      return
    }
    setSessions(result.sessions)
    setInstalled(result.gh.installed !== false)
  }, [])

  const refresh = useCallback(
    () => (api()?.list() ?? Promise.resolve(undefined)).catch(() => undefined).then(applyList),
    [applyList],
  )

  useEffect(() => {
    // Estado só dentro do `.then`, como as seções vizinhas: nada de setState síncrono no efeito.
    void (api()?.list() ?? Promise.resolve(undefined)).catch(() => undefined).then(applyList)
    return api()?.onLoginCode((p) => setLogin({ code: p.code, url: p.url }))
  }, [applyList])

  // Menu: foco no primeiro item ao abrir; clique fora fecha.
  useEffect(() => {
    if (!menuId) return
    menuRef.current?.querySelector<HTMLElement>(SELETOR_ITEM)?.focus()
    const fora = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node) && !menuButtonRef.current?.contains(event.target as Node)) setMenuId(null)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [menuId])

  function fecharMenu() {
    setMenuId(null)
    menuButtonRef.current?.focus()
  }

  function teclasDoMenu(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      fecharMenu()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const itens = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(SELETOR_ITEM) ?? [])
    const atual = itens.indexOf(document.activeElement as HTMLElement)
    const passo = event.key === 'ArrowDown' ? 1 : -1
    itens[(atual + passo + itens.length) % itens.length]?.focus()
  }

  async function run<T extends { ok: boolean; message?: string }>(action: () => Promise<T | undefined>, fallback: string) {
    setBusy(true)
    setProblem(null)
    try {
      const result = await action()
      if (!result || !result.ok) setProblem(result?.message ?? fallback)
      await refresh()
      return result
    } catch {
      setProblem(fallback)
    } finally {
      setBusy(false)
    }
  }

  async function entrar() {
    const run_ = ++loginRun.current
    setProblem(null)
    setLogin({ code: null, url: null })
    const result = await api()?.login().catch(() => undefined)
    if (run_ !== loginRun.current) return
    setLogin(null)
    if (result && !result.ok && !result.cancelled) setProblem(result.message || 'Não foi possível entrar no GitHub. Tente de novo.')
    await refresh()
    enterRef.current?.focus()
  }

  function cancelar() {
    loginRun.current++
    setLogin(null)
    void api()?.cancelLogin()
    enterRef.current?.focus()
  }

  async function sair(session: GithubSession) {
    setMenuId(null)
    const result = await run(() => api()!.logout(session.id, {}), 'Não foi possível sair desta conta.')
    if (result?.requiresConfirmation) setLeaving({ session, vivos: result.sessions ?? [] })
  }

  async function confirmarSaida() {
    if (!leaving) return
    const { session, vivos } = leaving
    setLeaving(null)
    await run(() => api()!.logout(session.id, { confirmed: true, acknowledgedSessionIds: vivos.map((s) => s.sessionId) }), 'Não foi possível sair desta conta.')
  }

  async function instalar() {
    setInstalling(true)
    await run(() => api()!.installGh(), 'Não foi possível instalar o GitHub CLI.')
    setInstalling(false)
  }

  const tem = sessions.length > 0
  const botaoEntrar = !installed ? (
    <button type="button" disabled={busy || installing} onClick={() => void instalar()} className={`${BOTAO} mt-2`}>
      <Download size={12} aria-hidden="true" /> {installing ? 'Instalando…' : 'Instalar GitHub CLI'}
    </button>
  ) : (
    <button
      ref={enterRef}
      type="button"
      disabled={busy || login !== null}
      onClick={() => void entrar()}
      className={`${BOTAO} mt-2 ${tem ? '' : 'px-3 py-1.5'}`}
    >
      {tem && <Plus size={12} aria-hidden="true" />}
      {tem ? 'Adicionar outra conta' : 'Entrar no GitHub.com'}
    </button>
  )

  return (
    <section className="rounded-2xl border border-white/8 bg-black/10 p-3" aria-label="GitHub">
      <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
        <GitBranch size={14} aria-hidden="true" />
        GitHub.com
      </div>
      <p className="mt-2 text-xs leading-relaxed text-zinc-500">
        {tem
          ? 'Todas as contas ficam conectadas ao mesmo tempo. Cada agente usa a conta escolhida ao abrir, ou a conta padrão.'
          : 'Entre com sua conta do GitHub. Você pode entrar com várias e escolher qual cada agente usa.'}
      </p>
      {!installed && (
        <p className="mt-1 text-xs text-amber-300/90">
          Falta instalar o GitHub CLI (o programa que faz o login). Se a instalação falhar, rode{' '}
          <code className="select-all">winget install GitHub.cli</code>.
        </p>
      )}
      {!loaded && <p role="status" className="mt-2 text-xs text-zinc-500">Carregando contas…</p>}

      {tem && (
        <ul className="mt-2 space-y-1" aria-label="Contas do GitHub">
          {sessions.map((session) => {
            const nome = session.login ?? 'Conta sem nome'
            return (
              <li key={session.id} className="relative flex items-center gap-2 rounded-lg border border-white/8 px-2 py-1.5">
                {session.avatarUrl ? (
                  <img src={session.avatarUrl} alt="" className="size-6 shrink-0 rounded-full" />
                ) : (
                  <span className="size-6 shrink-0 rounded-full bg-white/10" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1 text-xs text-zinc-300">
                  <span className="block break-words">{nome}</span>
                  <span className={`block break-words ${session.loggedIn ? 'text-zinc-500' : 'text-amber-300/90'}`}>
                    {session.loggedIn ? session.name : 'Desconectada'}
                  </span>
                </span>
                {!session.loggedIn ? (
                  <button type="button" disabled={busy || login !== null} onClick={() => void entrar()} className={BOTAO}>
                    Entrar de novo
                  </button>
                ) : session.isGlobal ? (
                  <span className="rounded-sm bg-white/10 px-1.5 py-0.5 text-[11px] text-zinc-200">Conta padrão</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Usar ${nome} como padrão`}
                    onClick={() => void run(() => api()!.setGlobal(session.id), `Não foi possível usar ${nome} como padrão.`)}
                    className={BOTAO}
                  >
                    Usar como padrão
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Mais ações de ${nome}`}
                  aria-haspopup="menu"
                  aria-expanded={menuId === session.id}
                  aria-controls={menuId === session.id ? `${session.id}-menu` : undefined}
                  onClick={(event) => {
                    menuButtonRef.current = event.currentTarget
                    setMenuId(menuId === session.id ? null : session.id)
                  }}
                  className="rounded-sm p-2 text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
                >
                  <Ellipsis size={14} aria-hidden="true" />
                </button>
                {menuId === session.id && (
                  <div
                    ref={menuRef}
                    id={`${session.id}-menu`}
                    role="menu"
                    aria-label={`Ações de ${nome}`}
                    onKeyDown={teclasDoMenu}
                    className="absolute right-2 top-full z-10 mt-1 flex flex-col rounded-lg border border-white/10 bg-zinc-900 p-1 text-xs text-zinc-200 shadow-lg"
                  >
                    <button type="button" {...ITEM_DE_MENU} className={ITEM_MENU} onClick={() => { setEditing(session); setMenuId(null) }}>
                      Nome e e-mail dos commits
                    </button>
                    {session.isGlobal && (
                      <button type="button" {...ITEM_DE_MENU} className={ITEM_MENU} onClick={() => { setMenuId(null); void run(() => api()!.setGlobal(null), 'Não foi possível trocar a conta padrão.') }}>
                        Não usar nenhuma conta por padrão
                      </button>
                    )}
                    <button type="button" {...ITEM_DE_MENU} className={`${ITEM_MENU} text-red-300 hover:bg-red-500/10`} onClick={() => void sair(session)}>
                      Sair desta conta
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {leaving && <ConfirmarSaida leaving={leaving} onConfirm={() => void confirmarSaida()} onCancel={() => setLeaving(null)} />}

      {editing && (
        <CommitIdentityForm
          key={editing.id}
          session={editing}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={async (value) => {
            const result = await run(() => api()!.updateCommitIdentity(editing.id, value), 'Não foi possível salvar.')
            if (result?.ok) setEditing(null)
          }}
        />
      )}

      {login ? <LoginDialog login={login} onCancel={cancelar} /> : loaded && botaoEntrar}

      {problem && (
        <p role="alert" className="mt-2 text-xs text-theme-error">
          {problem}
        </p>
      )}
    </section>
  )
}

function ConfirmarSaida({ leaving, onConfirm, onCancel }: { leaving: { session: GithubSession; vivos: Vivos }; onConfirm: () => void; onCancel: () => void }) {
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => keep.current?.focus(), [])
  const { session, vivos } = leaving
  return (
    <div
      role="alertdialog"
      aria-label={`Sair de ${session.login ?? 'esta conta'}`}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
      className="mt-2 rounded-lg border border-red-400/30 p-2 text-xs text-zinc-300"
    >
      <p>
        Sair de {session.login ?? 'esta conta'}? {vivos.length === 1 ? '1 terminal aberto nela perde' : `${vivos.length} terminais abertos nela perdem`} o acesso:{' '}
        {vivos.map((s) => s.cwd ?? s.sessionId).join(', ')}.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={onConfirm} className={`${BOTAO} text-red-300`}>Sair da conta</button>
        <button ref={keep} type="button" onClick={onCancel} className={BOTAO}>Manter</button>
      </div>
    </div>
  )
}

function CommitIdentityForm({ session, busy, onSave, onCancel }: { session: GithubSession; busy: boolean; onSave: (v: { commitName: string; commitEmail: string }) => void; onCancel: () => void }) {
  const id = useId()
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [])
  const [commitName, setName] = useState(session.commitName ?? '')
  const [commitEmail, setEmail] = useState(session.commitEmail ?? '')
  return (
    <form
      className="mt-2 space-y-2 rounded-lg border border-white/10 p-2"
      aria-label={`Nome e e-mail dos commits de ${session.login ?? 'conta'}`}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
      onSubmit={(event) => {
        event.preventDefault()
        onSave({ commitName: commitName.trim(), commitEmail: commitEmail.trim() })
      }}
    >
      <p id={`${id}-ajuda`} className="text-[11px] text-zinc-500">Aparece como autor nos commits dos agentes que usam esta conta.</p>
      <div>
        <label htmlFor={`${id}-nome`} className="felixo-field-label">Nome nos commits</label>
        <input ref={first} id={`${id}-nome`} aria-describedby={`${id}-ajuda`} value={commitName} onChange={(e) => setName(e.target.value)} className={CAMPO} />
      </div>
      <div>
        <label htmlFor={`${id}-email`} className="felixo-field-label">E-mail nos commits</label>
        <input id={`${id}-email`} type="email" value={commitEmail} onChange={(e) => setEmail(e.target.value)} className={CAMPO} />
      </div>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy} className={BOTAO}>{busy ? 'Salvando…' : 'Salvar'}</button>
        <button type="button" onClick={onCancel} className={BOTAO}>Cancelar</button>
      </div>
    </form>
  )
}

function LoginDialog({ login, onCancel }: { login: { code: string | null; url: string | null }; onCancel: () => void }) {
  const titleId = useId()
  const [copied, setCopied] = useState(false)
  const copyRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Sem código ainda, o foco fica em Cancelar; quando o código chega, vai para Copiar.
    ;(login.code ? copyRef : cancelRef).current?.focus()
  }, [login.code])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
      className="mt-2 rounded-lg border border-white/10 p-3 text-center"
    >
      <p id={titleId} className="text-xs font-medium text-zinc-200">Entrar no GitHub</p>
      <div aria-live="polite">
        {login.code ? (
          <>
            <ol className="mt-1 space-y-0.5 text-xs text-zinc-400">
              <li>1. Copie o código abaixo.</li>
              <li>2. Abra o GitHub e cole o código.</li>
              <li>3. Volte aqui: a conta aparece sozinha.</li>
            </ol>
            <p aria-label={`Código de acesso: ${login.code.split('').join(' ')}`} className="my-2 select-all font-mono text-2xl tracking-widest text-zinc-100">
              {login.code}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                ref={copyRef}
                type="button"
                className={BOTAO}
                onClick={() => {
                  void navigator.clipboard?.writeText(login.code!).then(() => setCopied(true))
                }}
              >
                {copied ? 'Código copiado' : 'Copiar código'}
              </button>
              {login.url && (
                // window.open passa pela política de URLs externas do processo principal.
                <button type="button" className={BOTAO} onClick={() => window.open(login.url!, '_blank')}>
                  Abrir o GitHub
                </button>
              )}
            </div>
            <p role="status" className="mt-2 text-xs text-zinc-500">Aguardando autorização no navegador…</p>
          </>
        ) : (
          <p role="status" className="mt-1 text-xs text-zinc-400">Preparando o login…</p>
        )}
      </div>
      <button ref={cancelRef} type="button" onClick={onCancel} className={`${BOTAO} mx-auto mt-2`}>
        Cancelar
      </button>
    </div>
  )
}
