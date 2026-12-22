import { useId, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { SettingsSection, WhenAppliesBadge } from '../SettingsSection'
import type { SettingsEntryId } from '../settings-registry'

/**
 * O cartão de um grupo de opções. O selo "quando vale" sai no `SettingsHeader` da seção; a seção que ainda
 * desenha o próprio título pede `seloNoRodape`, para o selo não abrir uma linha vazia acima dela.
 */
export function TopicSection({ id, seloNoRodape = false, children }: { id: SettingsEntryId; seloNoRodape?: boolean; children: ReactNode }) {
  return (
    <SettingsSection id={id} card>
      {children}
      {seloNoRodape && (
        <div className="mt-3 flex">
          <WhenAppliesBadge id={id} />
        </div>
      )}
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
    <div className="flex flex-col gap-3">
      <button
        type="button"
        data-settings-advanced-toggle
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="felixo-btn felixo-settings-btn felixo-settings-btn-quiet self-start"
      >
        <ChevronRight size={14} aria-hidden="true" className={`felixo-settings-chevron ${open ? 'rotate-90' : ''}`} />
        {open ? 'Ocultar opções avançadas' : 'Mostrar opções avançadas'}
      </button>
      <div id={panelId} hidden={!open} data-settings-advanced className="felixo-anim-settings-in flex flex-col gap-3">
        {children}
      </div>
    </div>
  )
}
