import { createContext, useContext, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { SETTINGS_REGISTRY, SETTINGS_WHEN_LABELS, type SettingsEntryId } from './settings-registry'
import { useI18n } from '../i18n/useI18n'

/** Entrada do cartão em volta: é dela o selo "quando vale" que o `SettingsHeader` mostra. */
const CardEntryContext = createContext<SettingsEntryId | null>(null)

/**
 * Âncora de uma seção: a busca e o `openSettings(_, configuracao)` levam até ela pelo `data-settings-id`.
 * Com `card`, a seção é também o cartão do grupo (borda, cantos e estados em `.felixo-settings-card`).
 */
export function SettingsSection({ id, children, card = false }: { id: SettingsEntryId; children: ReactNode; card?: boolean }) {
  return (
    <CardEntryContext.Provider value={card ? id : null}>
      <div
        data-settings-id={id}
        tabIndex={-1}
        className={`scroll-mt-3 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400 ${card ? 'felixo-settings-card' : 'rounded-sm'}`}
      >
        {children}
      </div>
    </CardEntryContext.Provider>
  )
}

/**
 * Cabeçalho único dos cartões: ícone, título com o selo "quando vale" do cartão, uma explicação curta e, à
 * direita, o controle que liga a seção. Fora de um cartão das Configurações, o selo não aparece.
 */
export function SettingsHeader({
  icon: Icon,
  title,
  tag,
  action,
  children,
}: {
  icon: LucideIcon
  title: ReactNode
  tag?: ReactNode
  action?: ReactNode
  children?: ReactNode
}) {
  const id = useContext(CardEntryContext)
  return (
    <div className="flex items-start gap-3" data-settings-header>
      <span className="felixo-settings-icon" aria-hidden="true">
        <Icon size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-[13px] font-semibold text-zinc-100">{title}</h3>
          {tag && <span className="felixo-settings-pill">{tag}</span>}
          {id && <WhenAppliesBadge id={id} />}
        </div>
        {children && <div className="mt-0.5 text-xs leading-relaxed text-zinc-400">{children}</div>}
      </div>
      {action && <div className="flex min-h-8 shrink-0 items-center">{action}</div>}
    </div>
  )
}

/** Selo "Vale agora / em terminais novos / ao reabrir o app" de uma entrada do registro, sempre com o mesmo texto. */
export function WhenAppliesBadge({ id }: { id: SettingsEntryId }) {
  useI18n() // o texto vem do registro, no idioma ligado
  const entry = SETTINGS_REGISTRY.find((item) => item.id === id)
  if (!entry) return null
  return (
    <span data-settings-when={entry.quandoVale} className="felixo-settings-pill">
      {SETTINGS_WHEN_LABELS[entry.quandoVale]}
    </span>
  )
}

/** Um atalho já formatado ("Ctrl+Shift+M") desenhado tecla por tecla; o texto lido continua o mesmo. */
export function ShortcutKeys({ shortcut }: { shortcut: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-[11px] text-zinc-500">
      {shortcut.split(/\+(?=.)/).map((key, index) => (
        <span key={index} className="inline-flex items-center gap-1">
          {index > 0 && '+'}
          <kbd className="felixo-settings-key">{key}</kbd>
        </span>
      ))}
    </span>
  )
}
