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
import { PromptField, QualityStandardField } from '../InstrucoesAgentes'
import { KeepAgentsAliveField } from '../KeepAgentsAliveField'
import { announceSettingsPromptSaved, useSettingsProjectDirectories } from '../settings-events'
import { AdvancedOptions, TopicSection } from './comum'

/**
 * Tópico Agentes: como os agentes nascem (acesso total), a pergunta rápida, o que o canvas entrega a eles
 * (padrão de qualidade com o Workflow como subopção, guias do System Design) e, nas opções avançadas, manter
 * os agentes vivos, o modelo e o esforço da pergunta rápida e as duas instruções de arquivo ligado a terminal. O Orquestrador
 * do Chat entra na Fase 3.
 */
export function Agentes() {
  const projectDirectories = useSettingsProjectDirectories()

  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="agentes-acesso-total">
        <AgentsFullAccessSection />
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
            label="Instrução ao ligar arquivo a um terminal"
            help={<>Enviada ao conectar um bloco de arquivo (com conteúdo) a um terminal.</>}
            defaultValue={DEFAULT_FILE_LINK_PROMPT}
            load={() => window.felixo?.canvas?.getFileLinkPrompt()}
            persist={(value) => window.felixo?.canvas?.setFileLinkPrompt(value)}
            onSaved={(prompt) => announceSettingsPromptSaved({ kind: 'file-link', prompt })}
          />
        </TopicSection>

        <TopicSection id="instrucao-bootstrap">
          <PromptField
            label="Instrução de bootstrap (repo + arquivo vazio)"
            help={
              <>
                Exceção: quando o terminal está em um projeto e o .md está vazio, o agente analisa o repositório e
                escreve um diagnóstico (problemas, incompleto, auxiliares, melhorias) no scratchpad.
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
