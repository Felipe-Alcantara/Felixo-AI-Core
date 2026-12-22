import { useId, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { SettingsSection } from '../SettingsSection'
import type { SettingsEntryId } from '../settings-registry'
import { useI18n } from '../../i18n/useI18n'

/** O cartão de um grupo de opções. O selo "quando vale" sai no `SettingsHeader` da seção. */
export function TopicSection({ id, children }: { id: SettingsEntryId; children: ReactNode }) {
  return (
    <SettingsSection id={id} card>
      {children}
    </SettingsSection>
  )
}

/**
 * t('config.avancadas.mostrar'): as entradas `avancada: true` do tópico ficam aqui dentro. O conteúdo
 * continua montado, só escondido: um texto em edição não se perde ao recolher. A busca do diálogo
 * abre este bloco sozinha quando leva a uma seção que está dentro dele (`data-settings-advanced`).
 */
export function AdvancedOptions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const { t } = useI18n()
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
        {open ? t('config.avancadas.ocultar') : t('config.avancadas.mostrar')}
      </button>
      <div id={panelId} hidden={!open} data-settings-advanced className="felixo-anim-settings-in flex flex-col gap-3">
        {children}
      </div>
    </div>
  )
}
