import type { ReactNode } from 'react'
import { SETTINGS_REGISTRY, SETTINGS_WHEN_LABELS, type SettingsEntryId } from './settings-registry'

/**
 * Âncora de uma seção: a busca e o `openSettings(_, configuracao)` levam até ela pelo `data-settings-id`.
 * Com `card`, a seção é também o cartão do grupo (borda, cantos e estados em `.felixo-settings-card`).
 */
export function SettingsSection({ id, children, card = false }: { id: SettingsEntryId; children: ReactNode; card?: boolean }) {
  return (
    <div
      data-settings-id={id}
      tabIndex={-1}
      className={`scroll-mt-3 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400 ${card ? 'felixo-settings-card' : 'rounded-sm'}`}
    >
      {children}
    </div>
  )
}

/** Selo "Vale agora / em terminais novos / ao reabrir o app" de uma entrada do registro, sempre com o mesmo texto. */
export function WhenAppliesBadge({ id }: { id: SettingsEntryId }) {
  const entry = SETTINGS_REGISTRY.find((item) => item.id === id)
  if (!entry) return null
  return (
    <span
      data-settings-when={entry.quandoVale}
      className="inline-flex shrink-0 items-center rounded-full border border-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-400"
    >
      {SETTINGS_WHEN_LABELS[entry.quandoVale]}
    </span>
  )
}
