import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import { SettingsHeader, ShortcutKeys } from '../../../settings/SettingsSection'
import { useAgentShortcuts } from '../../hooks/useAgentShortcuts'
import { useDictationShortcut } from '../../hooks/useDictationShortcut'
import { useQuickQuestionSettings } from '../../hooks/useQuickQuestionSettings'
import { useSidebarShortcuts } from '../../hooks/useSidebarShortcuts'
import { DEFAULT_DICTATION_SHORTCUT, formatShortcut, shortcutFromEvent } from '../../services/dictation'
import { DEFAULT_QUICK_QUESTION_SHORTCUT } from '../../services/quick-question'
import {
  CANVAS_SHORTCUTS,
  DEFAULT_AGENT_SHORTCUTS,
  agentShortcutKeys,
  focusCombos,
  formatShortcutKeys,
  jumpCombos,
  physicalShortcutFromEvent,
  shortcutLabel,
  type AgentShortcutId,
} from '../../services/canvas-shortcuts'
import {
  SIDEBAR_SHORTCUT_ACTIONS,
  shortcutConflicts,
  type SidebarShortcutAction,
} from '../../services/sidebar-shortcuts'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

const CAPTURE = 'felixo-btn felixo-settings-btn min-w-36'
const SIDE = 'felixo-btn felixo-settings-btn felixo-settings-btn-quiet'

type Row = {
  id: string
  label: string
  value: string | null
  /** Só as ações do canvas podem ficar sem atalho. */
  sidebar: SidebarShortcutAction | null
  fallback: string | null
  set: (shortcut: string | null) => void
}

/**
 * Todos os atalhos que a pessoa escolhe, num lugar só, cada um conferido contra o sistema, os fixos do
 * app e os outros daqui. Usado pelo tópico Atalhos das Configurações e pelo painel Atalhos do canvas.
 */
export function ShortcutsEditor() {
  const { t } = useI18n()
  const platform = window.felixo?.platform ?? 'linux'
  const { shortcuts, setShortcut } = useSidebarShortcuts()
  const { shortcuts: agentShortcuts, setShortcut: setAgentShortcut } = useAgentShortcuts()
  const { shortcut: dictation, setShortcut: setDictation } = useDictationShortcut()
  const { settings: quickQuestion, update: updateQuickQuestion } = useQuickQuestionSettings()
  const [capturing, setCapturing] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const rows: Row[] = [
    ...SIDEBAR_SHORTCUT_ACTIONS.map(({ id, label }) => ({
      id,
      label,
      value: shortcuts[id] ?? null,
      sidebar: id,
      fallback: null,
      set: (next: string | null) => setShortcut(id, next),
    })),
    ...CANVAS_SHORTCUTS.filter((entry) => entry.id in DEFAULT_AGENT_SHORTCUTS).map((entry) => {
      const id = entry.id as AgentShortcutId
      return {
        id,
        label: entry.name ?? entry.description,
        value: agentShortcuts[id],
        sidebar: null,
        fallback: DEFAULT_AGENT_SHORTCUTS[id],
        // "Abrir o agente #N" guarda a tecla do #1 e "Foco entre painéis" a da seta esquerda, quaisquer que sejam o número e a seta.
        set: (next: string | null) =>
          setAgentShortcut(
            id,
            next && (id === 'jump' ? next.replace(/.$/, '1') : id === 'drawer-focus' ? next.replace(/Arrow\w+$/, 'ArrowLeft') : next),
          ),
      }
    }),
    {
      id: 'dictation',
      label: translate('atalhos.ditado'),
      value: dictation,
      sidebar: null,
      fallback: DEFAULT_DICTATION_SHORTCUT,
      set: (next) => setDictation(next ?? DEFAULT_DICTATION_SHORTCUT),
    },
    {
      id: 'quick-question',
      label: translate('atalhos.perguntar'),
      value: quickQuestion.shortcut,
      sidebar: null,
      fallback: DEFAULT_QUICK_QUESTION_SHORTCUT,
      set: (next) => updateQuickQuestion({ shortcut: next ?? DEFAULT_QUICK_QUESTION_SHORTCUT }),
    },
  ]
  const capturingRow = rows.find((row) => row.id === capturing)
  const capture = capturingRow?.set

  useEffect(() => {
    if (!capture) return undefined
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') return setCapturing(null)
      // Os de agente leem a tecla física, como quem os escuta.
      const read = capturing! in DEFAULT_AGENT_SHORTCUTS ? physicalShortcutFromEvent : shortcutFromEvent
      const next = read(event, platform)
      if (!next) return setMessage(translate('atalhos.useModificador'))
      if (capturing === 'jump' && !/\+[1-9]$/.test(next)) {
        return setMessage(translate('atalhos.useNumero'))
      }
      if (capturing === 'drawer-focus' && !/\+Arrow(Left|Right|Up|Down)$/.test(next)) {
        return setMessage(translate('atalhos.useSeta'))
      }
      capture(next)
      setCapturing(null)
      setMessage(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [capture, capturing, platform])

  const combosOf = (row: Row) =>
    !row.value ? [] : row.id === 'jump' ? jumpCombos(row.value) : row.id === 'drawer-focus' ? focusCombos(row.value) : [row.value]
  const conflictsOf = (row: Row) => {
    // Os que não são ações do canvas entram como atalhos do app.
    const extraApp = Object.fromEntries(
      rows.filter((other) => !other.sidebar && other.id !== row.id).flatMap((other) => combosOf(other).map((combo) => [combo, other.label])),
    )
    const found = combosOf(row).flatMap((combo) => shortcutConflicts(combo, platform, { action: row.sidebar, shortcuts, extraApp }))
    // As nove teclas do #N repetiriam o mesmo aviso.
    return [...new Map(found.map((conflict) => [conflict.message, conflict])).values()]
  }

  return (
    <div className="flex flex-col gap-2" data-shortcuts-panel>
      <p className="text-xs leading-relaxed text-zinc-400">
        {t('atalhos.ajuda')}
      </p>
      {rows.map((row) => (
        <div key={row.id} className="felixo-settings-item flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
          <p className="min-w-0 flex-1 text-xs text-zinc-200">{row.label}</p>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setCapturing((value) => (value === row.id ? null : row.id))}
              // A captura escuta a janela inteira: sem soltar no blur, ela engolia as teclas de quem recebeu o foco.
              onBlur={() => setCapturing((value) => (value === row.id ? null : value))}
              className={CAPTURE}
              aria-pressed={capturing === row.id}
              data-capturing-shortcut={capturing === row.id || undefined}
              aria-label={t('atalhos.atalhoDe', { label: row.label })}
            >
              {capturing === row.id
                ? t('atalhos.pressione')
                : row.value
                  ? <ShortcutKeys
                      shortcut={row.id in DEFAULT_AGENT_SHORTCUTS
                        ? formatShortcutKeys(agentShortcutKeys(row.id as AgentShortcutId, agentShortcuts), platform)
                        : formatShortcut(row.value, platform)}
                    />
                  : t('atalhos.definir')}
            </button>
            {row.sidebar && row.value && (
              <button type="button" onClick={() => row.set(null)} className={SIDE} aria-label={t('atalhos.removerDe', { label: row.label })}>
                {t('atalhos.remover')}
              </button>
            )}
            {row.fallback && row.value !== row.fallback && (
              <button type="button" onClick={() => row.set(null)} className={SIDE} aria-label={t('atalhos.restaurarDe', { label: row.label })}>
                {t('atalhos.restaurar')}
              </button>
            )}
          </div>
          {conflictsOf(row).map((conflict) => (
            <p key={conflict.message} role="status" className="basis-full text-xs leading-snug text-(--color-warning)">
              {conflict.kind === 'sistema' ? t('atalhos.conflitoSistema') : t('atalhos.conflitoApp')}
              {conflict.message}
            </p>
          ))}
        </div>
      ))}
      {message && (
        <p role="alert" data-tone="error" className="felixo-settings-notice">
          {message}
        </p>
      )}
    </div>
  )
}

/** Os atalhos do próprio app, que não mudam. */
export function FixedShortcutsList() {
  const { t } = useI18n()
  const platform = window.felixo?.platform ?? 'linux'
  return (
    <section aria-label={t('atalhos.fixos')}>
      <SettingsHeader icon={Lock} title={t('atalhos.fixos')}>
        {t('atalhos.fixosAjuda')}
      </SettingsHeader>
      <dl className="mt-3 grid gap-1.5 text-xs md:grid-cols-2">
        {CANVAS_SHORTCUTS.filter((entry) => !(entry.id in DEFAULT_AGENT_SHORTCUTS)).map((entry) => (
          <div key={entry.id} className="felixo-settings-item flex flex-row-reverse items-center justify-between gap-3 py-2">
            <dt className="flex shrink-0 flex-col items-end gap-1">
              {shortcutLabel(entry, platform).split(' / ').map((keys) => (
                <ShortcutKeys key={keys} shortcut={keys} />
              ))}
            </dt>
            <dd className="min-w-0 text-zinc-200">{entry.name ?? entry.description}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
