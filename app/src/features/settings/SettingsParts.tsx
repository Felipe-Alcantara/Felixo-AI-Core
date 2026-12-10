import type { ReactNode } from 'react'
import { SettingsSection, WhenAppliesBadge } from './SettingsSection'
import type { SettingsEntryId } from './settings-registry'

/** Uma configuração do tópico: âncora da busca (`SettingsSection`) com o selo "quando vale" ao lado do controle. */
export function SettingRow({ id, children }: { id: SettingsEntryId; children: ReactNode }) {
  return (
    <SettingsSection id={id}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">{children}</div>
        <WhenAppliesBadge id={id} />
      </div>
    </SettingsSection>
  )
}

/**
 * "Mostrar opções avançadas" de um tópico. É um `<details>`: o teclado e o leitor de tela já
 * o entendem, e o diálogo o abre sozinho quando a busca leva a uma seção que está dentro dele.
 */
export function AdvancedOptions({ children }: { children: ReactNode }) {
  return (
    <details className="mt-4 rounded-sm border border-white/8 bg-black/10">
      <summary className="cursor-pointer select-none rounded-sm px-3 py-2 text-xs font-medium text-zinc-300 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400">
        Mostrar opções avançadas
      </summary>
      <div className="flex flex-col gap-3 px-3 pb-3">{children}</div>
    </details>
  )
}
