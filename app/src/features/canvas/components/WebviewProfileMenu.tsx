import { useI18n } from '../../i18n/useI18n'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStoreApi } from '@xyflow/react'
import { Check, Plus, Trash2, UserRound } from 'lucide-react'
import { useWebviewProfiles } from '../hooks/useWebviewProfiles'
import { useWebviewSitePermissions } from '../hooks/useWebviewSitePermissions'
import { displayOrigin, groupSitePermissions } from '../services/webview-site-permissions'
import {
  DEFAULT_WEBVIEW_PROFILE,
  describeWebviewProfile,
  isCustomProfileId,
} from '../services/webview-profile'
import { useDismissOnOutside } from '../../shared/focus/useDismissOnOutside'
import { janelaDe } from '../../shared/janelas/multijanela'
import { useSuperficie } from '../../shared/janelas/superficie-contexto'
import { FRAME_COLOR_SWATCHES } from './frame-colors'
import { ExitPresence } from '../../shared/components/ExitPresence'

type Props = {
  profileId: string | undefined
  /** `undefined` = voltar ao Padrão. */
  onChange: (profileId: string | undefined) => void
}

/**
 * Perfil do bloco Página Web, no cabeçalho: ver qual é, trocar, criar um novo
 * e excluir. Trocar de perfil recria o webview na mesma página, com os logins
 * do outro perfil. O menu sai num portal porque o card do bloco corta o que
 * passa das bordas (overflow-hidden). A posição é calculada ao abrir: quando o
 * canvas se move (zoom, pan, enquadrar), o menu fecha.
 */
export function WebviewProfileMenu({ profileId, onChange }: Props) {
  const { t } = useI18n()
  const { profiles, ready, create, remove } = useWebviewProfiles()
  const { decisions, revoke } = useWebviewSitePermissions()
  const currentProfileId = isCustomProfileId(profileId) ? profileId : 'default'
  const sitesOfProfile = groupSitePermissions(decisions.filter((item) => item.profileId === currentProfileId))
  const current = describeWebviewProfile(profileId, profiles, ready)
  const [open, setOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const flow = useStoreApi()
  // Com o bloco em janela própria, o menu abre nela.
  const documentoDaJanela = useSuperficie()?.documento

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return
    const rect = buttonRef.current.getBoundingClientRect()
    // Mantém o menu (208px) inteiro dentro da janela.
    setPosition({ left: Math.max(8, Math.min(rect.left, janelaDe(buttonRef.current).innerWidth - 216)), top: rect.bottom + 4 })
  }, [open])

  useDismissOnOutside(open, [buttonRef, menuRef], () => setOpen(false))

  useEffect(() => {
    // Na janela própria o canvas da principal não desloca o botão.
    if (!open || documentoDaJanela) return
    const aoAbrir = flow.getState().transform
    return flow.subscribe(({ transform }) => {
      if (transform.every((valor, indice) => valor === aoAbrir[indice])) return
      // Quem digitava o nome não pode cair no body: lá o Backspace apaga o bloco selecionado.
      if (menuRef.current?.contains(document.activeElement)) buttonRef.current?.focus({ preventScroll: true })
      setOpen(false)
    })
  }, [open, documentoDaJanela, flow])

  const dot = current.color ? FRAME_COLOR_SWATCHES[current.color] : undefined

  async function handleCreate() {
    const result = await create(newName)
    if (!result.ok) return setError(result.message)
    setNewName('')
    setError(null)
    onChange(result.value.id)
    setOpen(false)
  }

  async function handleRemove(id: string, name: string) {
    if (
      !window.confirm(
        t('blocos.perfil.confirmarExcluir', { nome: name }),
      )
    ) {
      return
    }
    const result = await remove(id)
    if (!result.ok) setError(result.message)
    // O confirm nativo pode tirar o foco da janela, o que fecha o menu: reabre para mostrar o resultado.
    setOpen(true)
  }

  const items = [
    { id: undefined as string | undefined, name: DEFAULT_WEBVIEW_PROFILE.name, color: undefined },
    ...profiles.map((profile) => ({ id: profile.id as string | undefined, name: profile.name, color: profile.color })),
  ]

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('blocos.perfil.atual', { nome: current.name })}
        className="felixo-btn nodrag nokey flex max-w-28 items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] text-(--f-core-white-soft) hover:bg-white/10"
      >
        {dot ? (
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: dot }} aria-hidden />
        ) : (
          <UserRound size={11} aria-hidden />
        )}
        <span className="truncate">{current.name}</span>
      </button>

      {position &&
        createPortal(
          <ExitPresence>
            {open && (
              <div
                ref={menuRef}
                role="menu"
                aria-label={t('blocos.toolbar.perfilNavegador')}
                className="felixo-anim-menu-in felixo-flyout fixed z-70 w-52 rounded-lg border border-white/10 bg-(--f-surface-panel) p-1.5 text-xs text-(--f-core-white-soft) shadow-2xl"
                style={{ left: position.left, top: position.top }}
              >
                {items.map((item) => {
                  const active = (item.id ?? undefined) === (isCustomProfileId(profileId) ? profileId : undefined)
                  return (
                    <div key={item.id ?? 'default'} className="flex items-center gap-1">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          onChange(item.id)
                          setOpen(false)
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm px-2 py-1 text-left hover:bg-white/10"
                      >
                        {item.color ? (
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: FRAME_COLOR_SWATCHES[item.color] }} aria-hidden />
                        ) : (
                          <UserRound size={11} aria-hidden />
                        )}
                        <span className="truncate">{item.name}</span>
                        {active && <Check size={11} className="ml-auto shrink-0" aria-hidden />}
                      </button>
                      {item.id && (
                        <button
                          type="button"
                          onClick={() => void handleRemove(item.id as string, item.name)}
                          aria-label={t('blocos.perfil.excluirNome', { nome: item.name })}
                          title={t('blocos.perfil.excluirDica')}
                          className="rounded-sm p-1 text-red-300 hover:bg-red-500/10"
                        >
                          <Trash2 size={11} aria-hidden />
                        </button>
                      )}
                    </div>
                  )
                })}

                {sitesOfProfile.length > 0 && (
                  <div className="mt-1.5 border-t border-white/10 pt-1.5">
                    <p className="px-1 text-[10px] text-zinc-500">{t('blocos.perfil.permissoes')}</p>
                    <ul aria-label={t('blocos.perfil.permissoes')} className="mt-0.5 max-h-40 overflow-y-auto">
                      {sitesOfProfile.map((site) => (
                        <li key={site.origin} className="px-1 py-0.5">
                          <div className="flex items-center gap-1">
                            <span className="min-w-0 flex-1 truncate text-[11px]">{displayOrigin(site.origin)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                void revoke({ profileId: currentProfileId, origin: site.origin }).then((message) => setError(message))
                              }
                              aria-label={t('blocos.perfil.revogarDe', { site: displayOrigin(site.origin) })}
                              title={t('blocos.perfil.revogarDica')}
                              className="rounded-sm px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
                            >
                              {t('blocos.perfil.revogar')}
                            </button>
                          </div>
                          <p className="text-[10px] leading-snug text-zinc-500">
                            {site.items.map((item) => `${t(item.decision === 'granted' ? 'blocos.perfil.pode' : 'blocos.perfil.naoPode')} ${item.label}`).join('; ')}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-1.5 flex items-center gap-1 border-t border-white/10 pt-1.5">
                  <input
                    value={newName}
                    onChange={(event) => {
                      setNewName(event.target.value)
                      setError(null)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        void handleCreate()
                      }
                    }}
                    placeholder={t('blocos.perfil.novo')}
                    aria-label={t('blocos.perfil.nomeNovo')}
                    className="felixo-field min-w-0 flex-1 px-1.5 py-1 text-xs outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreate()}
                    disabled={!newName.trim()}
                    aria-label={t('blocos.perfil.criar')}
                    className="rounded-sm p-1 hover:bg-white/10 disabled:opacity-40"
                  >
                    <Plus size={12} aria-hidden />
                  </button>
                </div>
                {error && <p role="alert" className="mt-1 px-1 text-[11px] text-red-300">{error}</p>}
              </div>
            )}
          </ExitPresence>,
          (documentoDaJanela ?? document).body,
        )}
    </>
  )
}
