import { AccountChainSection } from '../../canvas/components/tools/AccountChainSection'
import { ClaudeUsageCollectionSection } from '../../canvas/components/tools/ClaudeUsageCollectionSection'
import { CliAccountsSection } from '../../canvas/components/tools/CliAccountsSection'
import { useI18n } from '../../i18n/useI18n'
import { AdvancedOptions, TopicSection } from './comum'

/**
 * Tópico Contas e limites: o que se configura sobre as contas das CLIs. Os números de uso, as trocas
 * feitas e o custo continuam no painel Limites e uso do canvas.
 */
export function ContasELimites() {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="contas-das-clis">
        <CliAccountsSection />
      </TopicSection>

      <TopicSection id="cadeia-de-contas">
        <AccountChainSection />
      </TopicSection>

      <p className="text-xs text-zinc-500">{t('config.contas.numeros')}</p>

      <AdvancedOptions>
        <TopicSection id="coleta-de-limites">
          <ClaudeUsageCollectionSection />
        </TopicSection>
      </AdvancedOptions>
    </div>
  )
}
