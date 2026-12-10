import { useState } from 'react'
import { ScrollText } from 'lucide-react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { loadClaudeTerminalScroll, saveClaudeTerminalScroll } from '../../services/terminal-scroll-preference'

/**
 * Modo clássico do terminal do Claude Code: barra de rolagem e histórico. Por padrão ele usa a tela
 * alternativa do terminal, que não tem histórico para rolar. Ligado, o Felixo
 * abre os terminais NOVOS do Claude com `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`.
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
            Por padrão o Claude Code usa a tela cheia dele: as opções da interface respondem a
            clique, a roda do mouse rola a conversa e o próprio Claude a mantém no fim sozinho. Como
            ele não entrega histórico ao terminal, o app põe um trilho de rolagem ao lado (sobe e
            desce meia página, vai ao fim e acende quando a conversa está rolada para cima); o trilho
            não mostra a posição, e a Leitura só alcança a tela atual. Ligado, os terminais novos do
            Claude abrem no modo clássico, com a barra de rolagem de sempre e o histórico, e aí a
            interface dele deixa de responder ao mouse. Terminais já abertos não mudam.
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
