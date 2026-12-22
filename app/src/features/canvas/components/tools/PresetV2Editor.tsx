import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import type { AutomationDefinition } from '../../../shared/types/automations'
import type { AgentPreset } from '../../services/agent-preset'
import { PRESET_INPUTS_MAX, PRESET_SUBAGENTS_MAX, type PresetInput, type PresetInputType } from '../../services/agent-preset-v2'
import { findMissingPromptIds, needsLaunchStep } from '../../services/preset-launch'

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
  { value: 'texto', label: 'Texto longo' },
  { value: 'linha', label: 'Uma linha' },
  { value: 'escolha', label: 'Escolha numa lista' },
  { value: 'bloco', label: 'Bloco do canvas' },
  { value: 'notion', label: 'Database do Notion' },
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
  const requirementLabel = (id: string) => tools.find((tool) => tool.id === id)?.name ?? (id.startsWith('mcp:') ? `MCP ${id.slice(4)}` : `${id} · desconhecida nesta versão`)
  const missingPrompts = prompts ? findMissingPromptIds(draft, prompts) : []

  return (
    <details open={startOpen} className="rounded-sm border border-white/10 p-2">
      <summary className="cursor-pointer text-xs text-zinc-300">Abertura: prompts, entradas e exigências</summary>
      <div className="mt-2 space-y-3">
        <fieldset>
          <legend className={ROTULO}>Prompts do catálogo entregues ao abrir</legend>
          <div className={LISTA}>
            {!prompts && <p className="text-[11px] text-zinc-500">Carregando o catálogo…</p>}
            {prompts?.map((prompt) => (
              <Check key={prompt.id} label={prompt.name} checked={(draft.promptIds ?? []).includes(prompt.id)} onChange={() => onChange({ ...draft, promptIds: toggle(draft.promptIds, prompt.id) })} />
            ))}
            {missingPrompts.map((id) => (
              <Check key={id} label={`${id} · falta neste computador (o agente abre sem ele)`} checked onChange={() => onChange({ ...draft, promptIds: toggle(draft.promptIds, id) })} />
            ))}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">Vale o texto do catálogo no momento em que o agente abre. O arquivo exportado leva só o identificador.</p>
        </fieldset>

        <fieldset>
          <legend className={ROTULO}>Entradas perguntadas ao abrir</legend>
          <ul className="space-y-2">
            {inputs.map((input, index) => (
              <li key={input.id} className="space-y-1.5 rounded-sm border border-white/10 p-2">
                <div className="flex items-center gap-1.5">
                  <input value={input.label} onChange={(event) => setInput(index, { label: event.target.value.slice(0, 80) })} placeholder="Nome da entrada" aria-label={`Nome da entrada ${index + 1}`} className={`${CAMPO} min-w-0 flex-1`} />
                  <button type="button" onClick={() => onChange({ ...draft, inputs: inputs.filter((_, i) => i !== index) })} className="felixo-btn-icon rounded-sm p-1 text-red-300 hover:bg-red-500/10" aria-label={`Remover entrada ${index + 1}`}>
                    <Trash2 size={13} aria-hidden />
                  </button>
                </div>
                <FelixoSelect value={input.type} onChange={(value) => setInput(index, { type: value as PresetInputType, default: undefined })} options={TIPOS} menuLabel="Tipo da entrada" aria-label={`Tipo da entrada ${index + 1}`} />
                {input.type === 'escolha' && (
                  <textarea rows={3} value={(input.options ?? []).join('\n')} onChange={(event) => setInput(index, { options: event.target.value.split('\n') })} placeholder="Uma opção por linha" aria-label={`Opções da entrada ${index + 1}`} className={`${CAMPO} resize-y`} />
                )}
                {input.type !== 'bloco' && input.type !== 'notion' && (
                  <input value={input.default ?? ''} onChange={(event) => setInput(index, { default: event.target.value })} placeholder="Valor que já vem preenchido (opcional)" aria-label={`Valor inicial da entrada ${index + 1}`} className={CAMPO} />
                )}
                <Check label="Obrigatória" checked={input.required} onChange={() => setInput(index, { required: !input.required })} />
                <Check label="É o primeiro pedido" meta="Vai enviado ao agente assim que ele abrir. Só uma entrada." checked={input.main === true} onChange={() => setInput(index, { main: !input.main })} />
              </li>
            ))}
          </ul>
          {inputs.length < PRESET_INPUTS_MAX && (
            <button
              type="button"
              onClick={() => onChange({ ...draft, inputs: [...inputs, { id: `entrada-${Date.now().toString(36)}`, label: '', type: 'texto', required: false }] })}
              className={`${BOTAO} mt-1.5`}
            >
              <Plus size={11} aria-hidden /> Adicionar entrada
            </button>
          )}
        </fieldset>

        <fieldset>
          <legend className={ROTULO}>Ferramentas exigidas</legend>
          <div className={LISTA}>
            {requirementIds.map((id) => (
              <Check key={id} label={requirementLabel(id)} checked={(draft.requirements ?? []).includes(id)} onChange={() => onChange({ ...draft, requirements: toggle(draft.requirements, id) })} />
            ))}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">Sem alguma das marcadas, o agente não abre e a tela diz o que falta.</p>
        </fieldset>

        <div>
          <label htmlFor="preset-subagentes" className={ROTULO}>Máximo de subagentes (opcional)</label>
          <input
            id="preset-subagentes"
            type="number"
            min={0}
            max={PRESET_SUBAGENTS_MAX}
            value={draft.limits?.maxSubagents ?? ''}
            onChange={(event) => onChange({ ...draft, limits: event.target.value === '' ? undefined : { maxSubagents: Math.floor(Number(event.target.value)) } })}
            placeholder="Sem limite"
            className={CAMPO}
          />
          <p className="mt-1 text-[11px] text-zinc-500">É uma instrução ao agente; o app não controla os subagentes das CLIs.</p>
        </div>

        <fieldset className="space-y-1">
          <legend className={ROTULO}>Contexto e permissões</legend>
          <Check
            label="Incluir o padrão de qualidade"
            checked={draft.contextArtifacts?.qualityStandard !== false}
            onChange={() => onChange({ ...draft, contextArtifacts: { ...draft.contextArtifacts, qualityStandard: draft.contextArtifacts?.qualityStandard === false ? undefined : false } })}
          />
          <Check
            label="Listar só as skills deste preset"
            meta="Desmarcado, o agente recebe a lista de todas as skills."
            checked={draft.contextArtifacts?.skillsManifest === 'preset'}
            onChange={() => onChange({ ...draft, contextArtifacts: { ...draft.contextArtifacts, skillsManifest: draft.contextArtifacts?.skillsManifest === 'preset' ? undefined : 'preset' } })}
          />
          <Check
            label="Permissões mínimas"
            meta="O Yolo fica desligado ao abrir, mesmo que marcado."
            checked={draft.execution?.permissions === 'minimal'}
            onChange={() => onChange({ ...draft, execution: { ...draft.execution, permissions: draft.execution?.permissions === 'minimal' ? undefined : 'minimal' } })}
          />
          {(draft.agentId === 'claude' || draft.execution?.confirmRisky) && (
            <Check
              label="Parar nas ações de risco"
              meta={
                draft.agentId === 'claude'
                  ? 'O agente espera o seu sim antes de enviar ou publicar código, mandar mensagem, apagar, gastar ou mudar DNS, mesmo com acesso total. A lista pode ser contornada: não é uma trava de segurança.'
                  : 'Só o Claude entende esta opção: com outra CLI o agente não abre.'
              }
              checked={draft.execution?.confirmRisky === true}
              onChange={() => onChange({ ...draft, execution: { ...draft.execution, confirmRisky: draft.execution?.confirmRisky ? undefined : true } })}
            />
          )}
          {draft.agentId === 'claude' && (
            <Check
              label="Usar o VS Code aberto na pasta"
              meta="O que você selecionar no VS Code vai junto com cada pedido."
              checked={draft.execution?.vsCodeBridge === true}
              onChange={() => onChange({ ...draft, execution: { ...draft.execution, vsCodeBridge: draft.execution?.vsCodeBridge ? undefined : true } })}
            />
          )}
        </fieldset>
      </div>
    </details>
  )
}
