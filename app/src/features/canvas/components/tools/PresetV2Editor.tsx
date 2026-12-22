import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import type { AutomationDefinition } from '../../../shared/types/automations'
import type { AgentPreset } from '../../services/agent-preset'
import { PRESET_INPUTS_MAX, PRESET_SUBAGENTS_MAX, type PresetInput, type PresetInputType } from '../../services/agent-preset-v2'
import { findMissingPromptIds, needsLaunchStep } from '../../services/preset-launch'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'

type Props = {
  draft: AgentPreset
  onChange: (draft: AgentPreset) => void
  /** `null` enquanto o catálogo não chegou. */
  prompts: AutomationDefinition[] | null
}

const ROTULO = 'felixo-field-label'
const CAMPO = 'felixo-control w-full text-sm'
const LISTA = 'mt-1 max-h-40 space-y-1 overflow-auto rounded-sm border border-white/10 p-2'
const BOTAO = 'felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]'
const TIPOS: { value: PresetInputType; label: string }[] = [
  { value: 'texto', get label() { return translate('preset.tipo.texto') } },
  { value: 'linha', get label() { return translate('preset.tipo.linha') } },
  { value: 'escolha', get label() { return translate('preset.tipo.escolha') } },
  { value: 'bloco', get label() { return translate('preset.tipo.bloco') } },
  { value: 'notion', get label() { return translate('preset.tipo.notion') } },
]

const toggle = (list: string[] | undefined, id: string) => ((list ?? []).includes(id) ? (list ?? []).filter((item) => item !== id) : [...(list ?? []), id])

function Check({ label, meta, checked, onChange }: { label: string; meta?: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex items-start gap-2 text-xs">
      <input type="checkbox" checked={checked} onChange={onChange} className="mt-0.5" />
      <span>
        {label}
        {meta && <span className="block text-[11px] text-zinc-500">{meta}</span>}
      </span>
    </label>
  )
}

/**
 * Os campos v2 do preset: o que o agente lê, o que pergunta ao abrir, o que a
 * máquina precisa ter e quanto pode gastar.
 */
export function PresetV2Editor({ draft, onChange, prompts }: Props) {
  const { t } = useI18n()
  const [tools, setTools] = useState<{ id: string; name: string }[]>([])
  const [startOpen] = useState(() => needsLaunchStep(draft))

  useEffect(() => {
    void window.felixo?.agentTools?.list().then((result) => {
      if (result?.ok) setTools(result.tools ?? [])
    })
  }, [])

  const inputs = draft.inputs ?? []
  const setInput = (index: number, patch: Partial<PresetInput>) =>
    onChange({
      ...draft,
      inputs: inputs.map((input, i) => (i === index ? { ...input, ...patch } : patch.main ? { ...input, main: false } : input)),
    })
  const requirementIds = [...new Set([...tools.map((tool) => tool.id), ...draft.mcpIds.map((id) => `mcp:${id}`), ...(draft.requirements ?? [])])]
  const requirementLabel = (id: string) => tools.find((tool) => tool.id === id)?.name ?? (id.startsWith('mcp:') ? `MCP ${id.slice(4)}` : t('preset.editor.desconhecida', { id }))
  const missingPrompts = prompts ? findMissingPromptIds(draft, prompts) : []

  return (
    <details open={startOpen} className="rounded-sm border border-white/10 p-2">
      <summary className="cursor-pointer text-xs text-zinc-300">{t('preset.editor.abertura')}</summary>
      <div className="mt-2 space-y-3">
        <fieldset>
          <legend className={ROTULO}>{t('preset.editor.prompts')}</legend>
          <div className={LISTA}>
            {!prompts && <p className="text-[11px] text-zinc-500">{t('preset.editor.carregando')}</p>}
            {prompts?.map((prompt) => (
              <Check key={prompt.id} label={prompt.name} checked={(draft.promptIds ?? []).includes(prompt.id)} onChange={() => onChange({ ...draft, promptIds: toggle(draft.promptIds, prompt.id) })} />
            ))}
            {missingPrompts.map((id) => (
              <Check key={id} label={t('preset.editor.promptFalta', { id })} checked onChange={() => onChange({ ...draft, promptIds: toggle(draft.promptIds, id) })} />
            ))}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">{t('preset.editor.promptsAjuda')}</p>
        </fieldset>

        <fieldset>
          <legend className={ROTULO}>{t('preset.editor.entradas')}</legend>
          <ul className="space-y-2">
            {inputs.map((input, index) => (
              <li key={input.id} className="space-y-1.5 rounded-sm border border-white/10 p-2">
                <div className="flex items-center gap-1.5">
                  <input value={input.label} onChange={(event) => setInput(index, { label: event.target.value.slice(0, 80) })} placeholder={t('preset.editor.nomeEntrada')} aria-label={t('preset.editor.nomeEntradaN', { n: index + 1 })} className={`${CAMPO} min-w-0 flex-1`} />
                  <button type="button" onClick={() => onChange({ ...draft, inputs: inputs.filter((_, i) => i !== index) })} className="felixo-btn-icon rounded-sm p-1 text-red-300 hover:bg-red-500/10" aria-label={t('preset.editor.removerN', { n: index + 1 })}>
                    <Trash2 size={13} aria-hidden />
                  </button>
                </div>
                <FelixoSelect value={input.type} onChange={(value) => setInput(index, { type: value as PresetInputType, default: undefined })} options={TIPOS} menuLabel={t('preset.editor.tipoEntrada')} aria-label={t('preset.editor.tipoN', { n: index + 1 })} />
                {input.type === 'escolha' && (
                  <textarea rows={3} value={(input.options ?? []).join('\n')} onChange={(event) => setInput(index, { options: event.target.value.split('\n') })} placeholder={t('preset.editor.opcoes')} aria-label={t('preset.editor.opcoesN', { n: index + 1 })} className={`${CAMPO} resize-y`} />
                )}
                {input.type !== 'bloco' && input.type !== 'notion' && (
                  <input value={input.default ?? ''} onChange={(event) => setInput(index, { default: event.target.value })} placeholder={t('preset.editor.valorPreenchido')} aria-label={t('preset.editor.valorInicialN', { n: index + 1 })} className={CAMPO} />
                )}
                <Check label={t('preset.editor.obrigatoria')} checked={input.required} onChange={() => setInput(index, { required: !input.required })} />
                <Check label={t('preset.editor.primeiroPedido')} meta={t('preset.editor.primeiroPedidoAjuda')} checked={input.main === true} onChange={() => setInput(index, { main: !input.main })} />
              </li>
            ))}
          </ul>
          {inputs.length < PRESET_INPUTS_MAX && (
            <button
              type="button"
              onClick={() => onChange({ ...draft, inputs: [...inputs, { id: `entrada-${Date.now().toString(36)}`, label: '', type: 'texto', required: false }] })}
              className={`${BOTAO} mt-1.5`}
            >
              <Plus size={11} aria-hidden /> {t('preset.editor.adicionar')}
            </button>
          )}
        </fieldset>

        <fieldset>
          <legend className={ROTULO}>{t('preset.editor.ferramentas')}</legend>
          <div className={LISTA}>
            {requirementIds.map((id) => (
              <Check key={id} label={requirementLabel(id)} checked={(draft.requirements ?? []).includes(id)} onChange={() => onChange({ ...draft, requirements: toggle(draft.requirements, id) })} />
            ))}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">{t('preset.editor.ferramentasAjuda')}</p>
        </fieldset>

        <div>
          <label htmlFor="preset-subagentes" className={ROTULO}>{t('preset.editor.maxSubagentes')}</label>
          <input
            id="preset-subagentes"
            type="number"
            min={0}
            max={PRESET_SUBAGENTS_MAX}
            value={draft.limits?.maxSubagents ?? ''}
            onChange={(event) => onChange({ ...draft, limits: event.target.value === '' ? undefined : { maxSubagents: Math.floor(Number(event.target.value)) } })}
            placeholder={t('preset.editor.semLimite')}
            className={CAMPO}
          />
          <p className="mt-1 text-[11px] text-zinc-500">{t('preset.editor.subagentesAjuda')}</p>
        </div>

        <fieldset className="space-y-1">
          <legend className={ROTULO}>{t('preset.editor.contextoPermissoes')}</legend>
          <Check
            label={t('preset.editor.padraoQualidade')}
            checked={draft.contextArtifacts?.qualityStandard !== false}
            onChange={() => onChange({ ...draft, contextArtifacts: { ...draft.contextArtifacts, qualityStandard: draft.contextArtifacts?.qualityStandard === false ? undefined : false } })}
          />
          <Check
            label={t('preset.editor.soSkills')}
            meta={t('preset.editor.soSkillsAjuda')}
            checked={draft.contextArtifacts?.skillsManifest === 'preset'}
            onChange={() => onChange({ ...draft, contextArtifacts: { ...draft.contextArtifacts, skillsManifest: draft.contextArtifacts?.skillsManifest === 'preset' ? undefined : 'preset' } })}
          />
          <Check
            label={t('preset.editor.minimas')}
            meta={t('preset.editor.minimasAjuda')}
            checked={draft.execution?.permissions === 'minimal'}
            onChange={() => onChange({ ...draft, execution: { ...draft.execution, permissions: draft.execution?.permissions === 'minimal' ? undefined : 'minimal' } })}
          />
          {(draft.agentId === 'claude' || draft.execution?.confirmRisky) && (
            <Check
              label={t('preset.editor.pararRisco')}
              meta={
                draft.agentId === 'claude'
                  ? t('preset.editor.riscoAjuda')
                  : t('preset.editor.riscoOutraCli')
              }
              checked={draft.execution?.confirmRisky === true}
              onChange={() => onChange({ ...draft, execution: { ...draft.execution, confirmRisky: draft.execution?.confirmRisky ? undefined : true } })}
            />
          )}
          {draft.execution?.systemRecipesOnly && (
            // Só aparece em cópia do preset que já nasce com a trava, para a pessoa poder tirá-la.
            <Check
              label="Mexer no computador só pelo app"
              meta={
                draft.agentId === 'claude'
                  ? 'Mudanças só por "felixo sistema"; outros comandos e edições são negados. Ler arquivos segue liberado.'
                  : 'Só o Claude tem essa trava: com outra CLI vale apenas a instrução do preset.'
              }
              checked
              onChange={() => onChange({ ...draft, execution: { ...draft.execution, systemRecipesOnly: undefined } })}
            />
          )}
          {draft.agentId === 'claude' && (
            <Check
              label={t('preset.editor.vscode')}
              meta={t('preset.editor.vscodeAjuda')}
              checked={draft.execution?.vsCodeBridge === true}
              onChange={() => onChange({ ...draft, execution: { ...draft.execution, vsCodeBridge: draft.execution?.vsCodeBridge ? undefined : true } })}
            />
          )}
        </fieldset>
      </div>
    </details>
  )
}
