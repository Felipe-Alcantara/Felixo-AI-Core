import { GithubSessionsSection } from '../../canvas/components/tools/GithubSessionsSection'
import { TopicSection } from './comum'

/** Tópico GitHub: as contas conectadas, a conta padrão dos agentes novos e a identidade dos commits. */
export function GitHub() {
  return (
    <TopicSection id="github">
      <GithubSessionsSection />
      {/* O login usa `gh auth login --insecure-storage` (electron/services/github-login.cjs): a tela diz isso. */}
      <p className="mt-2 text-xs leading-relaxed text-zinc-500">
        O login fica numa pasta de cada conta, dentro dos dados do Felixo neste computador, sem criptografia.
      </p>
    </TopicSection>
  )
}
