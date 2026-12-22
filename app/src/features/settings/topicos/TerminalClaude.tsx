import { ClaudeConfigDefaultsSection } from '../../canvas/components/tools/ClaudeConfigDefaultsSection'
import { ClaudeTerminalScrollSection } from '../../canvas/components/tools/ClaudeTerminalScrollSection'
import { TopicSection } from './comum'

/**
 * Tópico Terminal do Claude: o modo clássico (rolagem e histórico) e os padrões da aba Config do Claude Code
 * com que os terminais novos do app nascem, agrupados e com busca. Vale só para terminais abertos depois.
 */
export function TerminalClaude() {
  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="rolagem-do-claude" seloNoRodape>
        <ClaudeTerminalScrollSection />
      </TopicSection>

      <TopicSection id="padroes-do-claude">
        <ClaudeConfigDefaultsSection />
      </TopicSection>
    </div>
  )
}
