import { useState } from 'react'
import { ScrollText } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { loadClaudeTerminalScroll, saveClaudeTerminalScroll } from '../../services/terminal-scroll-preference'

/**
 * Modo clássico do terminal do Claude Code: histórico no terminal, sem mouse. Por padrão ele usa a
 * tela alternativa, onde a barra de rolagem é a do app (`terminal-agent-scrollbar.ts`). Ligado, o
 * Felixo abre os terminais NOVOS do Claude com `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`, que vence o
 * `tui` do settings.json dele.
 */
export function ClaudeTerminalScrollSection() {
  const [enabled, setEnabled] = useState(loadClaudeTerminalScroll)

  function change(next: boolean) {
    setEnabled(next)
    saveClaudeTerminalScroll(next)
  }

  return (
    <>
      <SettingsHeader
        icon={ScrollText}
        title="Modo clássico do Claude"
        action={
          <FelixoToggle
            checked={enabled}
            onChange={change}
            label="Modo clássico (barra de rolagem e histórico, sem mouse na interface do Claude)"
          />
        }
      >
        A barra de rolagem já aparece sozinha no terminal do Claude e do Codex; não precisa ligar nada. Ligue só se quiser a
        conversa inteira do Claude no histórico do terminal, com o ponto exato na barra. Em troca, o Claude deixa de responder ao
        clique. Os terminais já abertos não mudam.
      </SettingsHeader>
      {enabled && (
        <p className="felixo-settings-notice mt-3">
          Ligado: vale para os próximos terminais do Claude Code, onde o mouse não age dentro da interface.
        </p>
      )}
    </>
  )
}
