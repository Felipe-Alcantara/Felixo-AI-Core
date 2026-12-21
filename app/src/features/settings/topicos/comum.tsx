import { useId, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { SettingsSection, WhenAppliesBadge } from '../SettingsSection'
import type { SettingsEntryId } from '../settings-registry'

/** Âncora da busca (`SettingsSection`) com o selo "quando vale" da entrada logo acima da seção. */
export function TopicSection({ id, children }: { id: SettingsEntryId; children: ReactNode }) {
  return (
    <SettingsSection id={id} card>
      <div className="mb-2 flex justify-end">
        <WhenAppliesBadge id={id} />
      </div>
      {children}
    </SettingsSection>
  )
}

/** Uma configuração do tópico: âncora da busca com o selo "quando vale" ao lado do controle (em vez de acima, como no `TopicSection`). */
export function SettingRow({ id, children }: { id: SettingsEntryId; children: ReactNode }) {
  return (
    <SettingsSection id={id} card>
      <div className="flex items-start justify-between gap-3">
        <div className="felixo-settings-card-body min-w-0 flex-1">{children}</div>
        <WhenAppliesBadge id={id} />
      </div>
    </SettingsSection>
  )
}

/**
 * "Mostrar opções avançadas": as entradas `avancada: true` do tópico ficam aqui dentro. O conteúdo
 * continua montado, só escondido: um texto em edição não se perde ao recolher. A busca do diálogo
 * abre este bloco sozinha quando leva a uma seção que está dentro dele (`data-settings-advanced`).
 */
export function AdvancedOptions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  return (
    <div className="mt-2 flex flex-col gap-3">
      <button
        type="button"
        data-settings-advanced-toggle
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="felixo-btn flex items-center gap-1.5 self-start rounded-sm px-1 py-1 text-xs text-zinc-400 hover:text-zinc-100"
      >
        <ChevronRight size={13} aria-hidden="true" className={open ? 'rotate-90' : undefined} />
        {open ? 'Ocultar opções avançadas' : 'Mostrar opções avançadas'}
      </button>
      <div id={panelId} hidden={!open} data-settings-advanced className="flex flex-col gap-3">
        {children}
      </div>
    </div>
  )
}
