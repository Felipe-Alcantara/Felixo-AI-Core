import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { BookOpen, Download, Ellipsis, GitBranch, LoaderCircle, Plug, Plus, RefreshCw, SquareTerminal, type LucideIcon } from 'lucide-react'
import { openSettings } from '../../../settings/settings-events'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { useI18n } from '../../../i18n/useI18n'
import type { GithubSession } from '../../../shared/types/github-sessions'

const CAMPO = 'felixo-control w-full text-xs'
const BOTAO = 'felixo-btn felixo-settings-btn'
const PRIMARIO = `${BOTAO} felixo-settings-btn-primary`
const ITEM_MENU = 'rounded-md px-2.5 py-1.5 text-left hover:bg-white/10 focus-visible:bg-white/10'

type Vivos = { sessionId: string; cwd: string | null }[]
const api = () => window.felixo?.githubSessions
type GithubSessionsApi = NonNullable<ReturnType<typeof api>>
// Papel de menu fora do JSX literal: o inventário do canvas conta cada botão uma vez.
const ITEM_DE_MENU = { role: 'menuitem' } as const
const SELETOR_ITEM = '[role=menuitem]'

/** Contas do GitHub logadas ao mesmo tempo; cada agente nasce numa delas (ou na padrão). Nunca mostra token. */
export function GithubSessionsSection() {
  const { t } = useI18n()
  const [sessions, setSessions] = useState<GithubSession[]>([])
  const [loaded, setLoaded] = useState(false)
  const [listFailed, setListFailed] = useState(false)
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
    setListFailed(!result?.ok)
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
  const padrao = sessions.find((session) => session.isGlobal)
  const algumaConectada = sessions.some((session) => session.loggedIn)
  // Só a leitura da lista: um login que falhou não quer dizer que não se sabe quais contas existem.
  const falhou = listFailed && !tem
  const estado = falhou
    ? { titulo: t('github.estado.falha'), ajuda: null, tom: 'warn' }
    : padrao && !padrao.loggedIn
      ? { titulo: t('github.estado.desconectado'), ajuda: t('github.estado.desconectadoAjuda'), tom: 'warn' }
      : padrao
        ? { titulo: t('github.estado.conectado', { conta: padrao.login ?? 'Conta sem nome' }), ajuda: t('github.estado.conectadoAjuda'), tom: 'ok' }
        : algumaConectada
          ? { titulo: t('github.estado.semPadrao'), ajuda: t('github.estado.semPadraoAjuda'), tom: 'ok' }
          : { titulo: t('github.estado.semConta'), ajuda: t('github.estado.semContaAjuda'), tom: undefined }
  const botaoEntrar = !installed ? (
    <button type="button" disabled={busy || installing} onClick={() => void instalar()} className={PRIMARIO}>
      {installing ? <LoaderCircle size={13} aria-hidden="true" className="animate-spin" /> : <Download size={13} aria-hidden="true" />}
      {installing ? 'Instalando…' : 'Instalar GitHub CLI'}
    </button>
  ) : (
    <button
      ref={enterRef}
      type="button"
      disabled={busy || login !== null}
      onClick={() => void entrar()}
      className={tem ? BOTAO : PRIMARIO}
    >
      {tem && <Plus size={13} aria-hidden="true" />}
      {tem ? 'Adicionar outra conta' : 'Entrar no GitHub.com'}
    </button>
  )

  return (
    <section aria-label="GitHub">
      <SettingsHeader icon={GitBranch} title="GitHub.com">
        {tem
          ? 'Todas as contas ficam conectadas ao mesmo tempo. Cada agente usa a conta escolhida ao abrir, ou a conta padrão.'
          : 'Entre com sua conta do GitHub. Você pode entrar com várias e escolher qual cada agente usa.'}
      </SettingsHeader>

      {!loaded ? (
        <div className="felixo-settings-item mt-3 flex items-center gap-3">
          <span className="size-10 shrink-0 animate-pulse rounded-full bg-white/10" aria-hidden="true" />
          <p role="status" className="text-xs text-zinc-400">Carregando contas…</p>
        </div>
      ) : (
        <div className="felixo-settings-item felixo-anim-settings-in mt-3 flex flex-wrap items-center gap-3 p-4" data-github-estado={estado.tom ?? 'vazio'}>
          <span className="relative shrink-0">
            <Avatar session={padrao} grande />
            {estado.tom && (
              <span
                className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-(--color-panel)"
                style={{ background: estado.tom === 'ok' ? '#22cc3f' : 'var(--color-warning)' }}
                aria-hidden="true"
              />
            )}
          </span>
          <div className="min-w-40 flex-1">
            <p className="text-sm font-semibold break-words text-zinc-50">{estado.titulo}</p>
            {estado.ajuda && <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">{estado.ajuda}</p>}
          </div>
          {falhou && (
            <button
              type="button"
              onClick={() => {
                setProblem(null)
                void refresh()
              }}
              className={BOTAO}
            >
              <RefreshCw size={13} aria-hidden="true" /> {t('github.tentarDeNovo')}
            </button>
          )}
          {!tem && !login && botaoEntrar}
        </div>
      )}
      {!installed && (
        <p data-tone="warn" className="felixo-settings-notice mt-2">
          Falta instalar o GitHub CLI (o programa que faz o login). Se a instalação falhar, rode{' '}
          <code className="select-all">winget install GitHub.cli</code>.
        </p>
      )}

      {login && <LoginDialog login={login} onCancel={cancelar} />}

      {problem && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-2">
          {problem}
        </p>
      )}

      {tem && <h4 className="mt-4 text-xs font-semibold text-zinc-200">{t('github.contas')}</h4>}
      {tem && (
        <ul className="mt-2 space-y-1.5" aria-label="Contas do GitHub">
          {sessions.map((session) => {
            const nome = session.login ?? 'Conta sem nome'
            return (
              <li key={session.id} className="felixo-settings-item relative flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <Avatar session={session} />
                <span className="min-w-32 flex-1 text-xs text-zinc-100">
                  <span className="block font-medium break-words">{nome}</span>
                  <span className={`block break-words ${session.loggedIn ? 'text-zinc-500' : 'text-(--color-warning)'}`}>
                    {session.loggedIn ? session.name : 'Desconectada'}
                  </span>
                </span>
                {!session.loggedIn ? (
                  <button type="button" disabled={busy || login !== null} onClick={() => void entrar()} className={BOTAO}>
                    Entrar de novo
                  </button>
                ) : session.isGlobal ? (
                  <span data-tone="ok" className="felixo-settings-pill">Conta padrão</span>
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
                  className="felixo-btn-icon rounded-lg p-2 text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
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
                    className="felixo-anim-menu-in absolute right-2 top-full z-10 mt-1 flex flex-col rounded-xl border border-white/15 bg-(--color-panel) p-1 text-xs text-zinc-200 shadow-lg"
                  >
                    <button type="button" {...ITEM_DE_MENU} className={ITEM_MENU} onClick={() => { setEditing(session); setMenuId(null) }}>
                      Nome e e-mail dos commits
                    </button>
                    {session.isGlobal && (
                      <button type="button" {...ITEM_DE_MENU} className={ITEM_MENU} onClick={() => { setMenuId(null); void run(() => api()!.setGlobal(null), 'Não foi possível trocar a conta padrão.') }}>
                        Não usar nenhuma conta por padrão
                      </button>
                    )}
                    <button type="button" {...ITEM_DE_MENU} className={`${ITEM_MENU} text-(--color-error) hover:bg-red-500/10`} onClick={() => void sair(session)}>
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

      {tem && !login && <div className="mt-2 flex">{botaoEntrar}</div>}

      {loaded && !falhou && <OQueOsAgentesPodem conectado={algumaConectada} />}
    </section>
  )
}

/** Foto da conta; sem foto, a inicial. O tamanho grande é o do estado, no alto da tela. */
function Avatar({ session, grande = false }: { session: GithubSession | undefined; grande?: boolean }) {
  const tamanho = grande ? 'size-10 text-sm' : 'size-7 text-xs'
  if (session?.avatarUrl) return <img src={session.avatarUrl} alt="" className={`${tamanho} shrink-0 rounded-full`} />
  return (
    <span
      className={`${tamanho} flex shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/8 font-semibold text-zinc-300 uppercase`}
      aria-hidden="true"
    >
      {session?.login ? session.login[0] : <GitBranch size={grande ? 18 : 13} />}
    </span>
  )
}

/**
 * O acesso dos agentes de relance. Ler e escrever pelo terminal vêm com a conta (o login do app pede os escopos
 * padrão do `gh`); o que o GitHub MCP deixa fazer vem do estado dele. Só mostra: quem muda é o catálogo.
 */
function OQueOsAgentesPodem({ conectado }: { conectado: boolean }) {
  const { t } = useI18n()
  const [mcp, setMcp] = useState<'ausente' | 'leitura' | 'escrita' | null>(null)
  useEffect(() => {
    let vivo = true
    const ler = () =>
      void window.felixo?.githubMcp?.status().then(
        (estado) => {
          if (vivo && estado?.ok) setMcp(!estado.conectado ? 'ausente' : estado.escrita ? 'escrita' : 'leitura')
        },
        () => {},
      )
    ler()
    // O tópico fica montado enquanto a pessoa instala ou libera a escrita no catálogo.
    window.addEventListener('felixo:mcp-servers-changed', ler)
    return () => {
      vivo = false
      window.removeEventListener('felixo:mcp-servers-changed', ler)
    }
  }, [])
  const liberado = conectado && <span data-tone="ok" className="felixo-settings-pill">{t('github.podem.liberado')}</span>

  return (
    <>
      <h4 className="mt-4 text-xs font-semibold text-zinc-200">
        {t(conectado ? 'github.podem.titulo' : 'github.podem.tituloSemConta')}
      </h4>
      <ul className="mt-2 grid gap-2 md:grid-cols-2">
        <Permissao icon={BookOpen} titulo={t('github.podem.ler')} ajuda={t('github.podem.lerAjuda')} selo={liberado} />
        <Permissao icon={SquareTerminal} titulo={t('github.podem.escrever')} ajuda={t('github.podem.escreverAjuda')} selo={liberado} />
        {mcp && (
          <Permissao
            icon={Plug}
            titulo={t('github.podem.mcp')}
            ajuda={t(mcp === 'escrita' ? 'github.podem.mcpEscritaAjuda' : mcp === 'leitura' ? 'github.podem.mcpSoLeituraAjuda' : 'github.podem.mcpAusenteAjuda')}
            selo={
              <span data-tone={mcp === 'ausente' ? undefined : 'ok'} className="felixo-settings-pill">
                {t(mcp === 'escrita' ? 'github.podem.mcpEscrita' : mcp === 'leitura' ? 'github.podem.mcpSoLeitura' : 'github.podem.mcpAusente')}
              </span>
            }
            className="md:col-span-2"
          >
            <button type="button" onClick={() => openSettings('integracoes', 'mcp-catalogo')} className={BOTAO}>
              {t('github.podem.verCatalogo')}
            </button>
          </Permissao>
        )}
      </ul>
    </>
  )
}

function Permissao({ icon: Icon, titulo, ajuda, selo, className = '', children }: { icon: LucideIcon; titulo: string; ajuda: string; selo: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <li className={`felixo-settings-item flex flex-wrap items-center gap-3 ${className}`}>
      <Icon size={15} aria-hidden="true" className="mt-0.5 shrink-0 self-start text-zinc-400" />
      <div className="min-w-40 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-100">
          {titulo}
          {selo}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">{ajuda}</p>
      </div>
      {children}
    </li>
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
      className="felixo-settings-notice felixo-anim-settings-in mt-2"
    >
      <p>
        Sair de {session.login ?? 'esta conta'}? {vivos.length === 1 ? '1 terminal aberto nela perde' : `${vivos.length} terminais abertos nela perdem`} o acesso:{' '}
        {vivos.map((s) => s.cwd ?? s.sessionId).join(', ')}.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={onConfirm} className={`${BOTAO} felixo-settings-btn-danger`}>Sair da conta</button>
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
      className="felixo-settings-item felixo-anim-settings-in mt-2 space-y-3"
      aria-label={`Nome e e-mail dos commits de ${session.login ?? 'conta'}`}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
      onSubmit={(event) => {
        event.preventDefault()
        onSave({ commitName: commitName.trim(), commitEmail: commitEmail.trim() })
      }}
    >
      <p id={`${id}-ajuda`} className="text-xs text-zinc-400">Aparece como autor nos commits dos agentes que usam esta conta.</p>
      <div>
        <label htmlFor={`${id}-nome`} className="felixo-field-label">Nome nos commits</label>
        <input ref={first} id={`${id}-nome`} aria-describedby={`${id}-ajuda`} value={commitName} onChange={(e) => setName(e.target.value)} className={CAMPO} />
      </div>
      <div>
        <label htmlFor={`${id}-email`} className="felixo-field-label">E-mail nos commits</label>
        <input id={`${id}-email`} type="email" value={commitEmail} onChange={(e) => setEmail(e.target.value)} className={CAMPO} />
      </div>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy} className={PRIMARIO}>{busy ? 'Salvando…' : 'Salvar'}</button>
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
      className="felixo-settings-item felixo-anim-settings-in mt-2 p-5 text-center"
    >
      <p id={titleId} className="text-sm font-semibold text-zinc-50">Entrar no GitHub</p>
      <div aria-live="polite">
        {login.code ? (
          <>
            <ol className="mt-1.5 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-zinc-400">
              <li>1. Copie o código abaixo.</li>
              <li>2. Abra o GitHub e cole o código.</li>
              <li>3. Volte aqui: a conta aparece sozinha.</li>
            </ol>
            <p aria-label={`Código de acesso: ${login.code.split('').join(' ')}`} className="mx-auto my-4 w-fit select-all rounded-xl border border-white/15 bg-white/6 px-6 py-3 font-mono text-2xl font-semibold tracking-widest text-zinc-50">
              {login.code}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                ref={copyRef}
                type="button"
                className={copied ? BOTAO : PRIMARIO}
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
            <p role="status" className="mt-4 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <LoaderCircle size={13} aria-hidden="true" className="animate-spin" />
              <span>Aguardando autorização no navegador…</span>
            </p>
          </>
        ) : (
          <p role="status" className="mt-3 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <LoaderCircle size={13} aria-hidden="true" className="animate-spin" />
            <span>Preparando o login…</span>
          </p>
        )}
      </div>
      <button ref={cancelRef} type="button" onClick={onCancel} className={`${BOTAO} felixo-settings-btn-quiet mt-3`}>
        Cancelar
      </button>
    </div>
  )
}
