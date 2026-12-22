import { useState } from 'react'
import { ScrollText } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { loadClaudeTerminalScroll, saveClaudeTerminalScroll } from '../../services/terminal-scroll-preference'
import { useI18n } from '../../../i18n/useI18n'

/**
 * Modo clássico do terminal do Claude Code: histórico no terminal, sem mouse. Por padrão ele usa a
 * tela alternativa, onde a barra de rolagem é a do app (`terminal-agent-scrollbar.ts`). Ligado, o
 * Felixo abre os terminais NOVOS do Claude com `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`, que vence o
 * `tui` do settings.json dele.
 */
export function ClaudeTerminalScrollSection() {
  const { t } = useI18n()
  const [enabled, setEnabled] = useState(loadClaudeTerminalScroll)

  function change(next: boolean) {
    setEnabled(next)
    saveClaudeTerminalScroll(next)
  }

  return (
    <>
      <SettingsHeader
        icon={ScrollText}
        title={t('rolagem.titulo')}
        action={
          <FelixoToggle
            checked={enabled}
            onChange={change}
            label={t('rolagem.classico')}
          />
        }
      >
        {t('rolagem.ajuda')}
      </SettingsHeader>
      {enabled && (
        <p className="felixo-settings-notice mt-3">
          {t('rolagem.ligado')}
        </p>
      )}
    </>
  )
}
