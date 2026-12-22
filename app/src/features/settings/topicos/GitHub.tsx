import { LockOpen } from 'lucide-react'
import { GithubSessionsSection } from '../../canvas/components/tools/GithubSessionsSection'
import { useI18n } from '../../i18n/useI18n'
import { TopicSection } from './comum'

/** Tópico GitHub: as contas conectadas, a conta padrão dos agentes novos e a identidade dos commits. */
export function GitHub() {
  const { t } = useI18n()
  return (
    <TopicSection id="github">
      <GithubSessionsSection />
      {/* O login usa `gh auth login --insecure-storage` (electron/services/github-login.cjs): a tela diz isso. */}
      <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-zinc-500">
        <LockOpen size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>{t('config.github.login')}</span>
      </p>
    </TopicSection>
  )
}
