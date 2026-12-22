import { useState } from 'react'
import { ScrollText } from 'lucide-react'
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
    <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
            <ScrollText size={14} aria-hidden="true" />
            Modo clássico (barra de rolagem e histórico, sem mouse na interface do Claude)
          </div>
          <p className="mt-2 text-xs leading-relaxed text-zinc-500">
            Não precisa ligar para ter barra de rolagem: ela já aparece no terminal do Claude e do
            Codex. Arraste para rolar a conversa; nas pontas, ela vai ao começo e ao fim. A barra
            mostra se você está no começo, no meio ou no fim, porque o agente não informa o ponto
            exato. Ligue só se quiser a conversa do Claude no histórico do terminal: a barra passa a
            mostrar o ponto exato e a Leitura alcança o começo, mas o Claude deixa de responder ao
            clique. Vale para terminais novos do Claude; os já abertos não mudam.
          </p>
        </div>
        <FelixoToggle checked={enabled} onChange={change} label="Modo clássico (barra de rolagem e histórico, sem mouse na interface do Claude)" />
      </div>
      {enabled && (
        <p className="mt-2 text-[11px] leading-relaxed text-emerald-300/80">
          Ativado — vale para os próximos terminais do Claude Code, onde o mouse não age dentro da interface.
        </p>
      )}
    </section>
  )
}
