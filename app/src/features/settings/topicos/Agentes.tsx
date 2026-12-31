import { AgentPermissionsSection } from '../../canvas/components/tools/AgentPermissionsSection'
import { AgentsFullAccessSection } from '../../canvas/components/tools/AgentsFullAccessSection'
import {
  QuickQuestionModelFields,
  QuickQuestionSettingsSection,
} from '../../canvas/components/tools/QuickQuestionSettingsSection'
import {
  DEFAULT_FILE_BOOTSTRAP_PROMPT,
  DEFAULT_FILE_LINK_PROMPT,
} from '../../canvas/services/file-link-prompt'
import { SystemDesignSettingsSection } from '../../shared/system-design/SystemDesignSettingsSection'
import { useI18n } from '../../i18n/useI18n'
import { PromptField, QualityStandardField } from '../InstrucoesAgentes'
import { KeepAgentsAliveField } from '../KeepAgentsAliveField'
import { PhoneSessionsSection } from '../PhoneSessionsSection'
import { announceSettingsPromptSaved, useSettingsProjectDirectories } from '../settings-events'
import { AdvancedOptions, TopicSection } from './comum'

/**
 * Tópico Agentes: como os agentes nascem (acesso total), as sessões do celular, o que fazem no app sem perguntar, a pergunta rápida, o que o canvas entrega a eles
 * (padrão de qualidade com o Workflow como subopção, guias do System Design) e, nas opções avançadas, manter
 * os agentes vivos, o modelo e o esforço da pergunta rápida e as duas instruções de arquivo ligado a terminal. O Orquestrador
 * do Chat entra na Fase 3.
 */
export function Agentes() {
  const { t } = useI18n()
  const projectDirectories = useSettingsProjectDirectories()

  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="agentes-acesso-total">
        <AgentsFullAccessSection />
      </TopicSection>

      <TopicSection id="sessoes-do-celular">
        <PhoneSessionsSection />
      </TopicSection>

      <TopicSection id="agentes-sem-perguntar">
        <AgentPermissionsSection />
      </TopicSection>

      <TopicSection id="pergunta-rapida">
        <QuickQuestionSettingsSection />
      </TopicSection>

      <TopicSection id="padrao-de-qualidade">
        <QualityStandardField />
      </TopicSection>

      <TopicSection id="system-design">
        <SystemDesignSettingsSection projectDirectories={projectDirectories} />
      </TopicSection>

      <AdvancedOptions>
        <TopicSection id="agentes-sempre-vivos">
          <KeepAgentsAliveField />
        </TopicSection>

        <TopicSection id="pergunta-rapida-modelo">
          <QuickQuestionModelFields />
        </TopicSection>

        <TopicSection id="instrucao-arquivo">
          <PromptField
            label={t('config.instrucaoArquivo')}
            help={<>{t('config.instrucaoArquivo.ajuda')}</>}
            defaultValue={DEFAULT_FILE_LINK_PROMPT}
            load={() => window.felixo?.canvas?.getFileLinkPrompt()}
            persist={(value) => window.felixo?.canvas?.setFileLinkPrompt(value)}
            onSaved={(prompt) => announceSettingsPromptSaved({ kind: 'file-link', prompt })}
          />
        </TopicSection>

        <TopicSection id="instrucao-bootstrap">
          <PromptField
            label={t('config.instrucaoBootstrap')}
            help={
              <>
                {t('config.instrucaoBootstrap.ajuda')}
              </>
            }
            defaultValue={DEFAULT_FILE_BOOTSTRAP_PROMPT}
            load={() => window.felixo?.canvas?.getFileBootstrapPrompt?.()}
            persist={(value) => window.felixo?.canvas?.setFileBootstrapPrompt?.(value)}
            onSaved={(prompt) => announceSettingsPromptSaved({ kind: 'bootstrap', prompt })}
          />
        </TopicSection>
      </AdvancedOptions>
    </div>
  )
}
