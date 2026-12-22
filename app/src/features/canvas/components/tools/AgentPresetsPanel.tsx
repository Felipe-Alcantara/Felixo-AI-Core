import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Copy, Download, FilePlus2, Pencil, Play, Trash2, Upload, UserCog } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import { useAgentPresets } from '../../hooks/useAgentPresets'
import { useAgentModelCatalog } from '../../hooks/useAgentModelCatalog'
import { modelOption } from '../../services/agent-model-overlay'
import {
  AGENTS,
  getAgent,
  getEffortLevels,
  supportsFastMode,
  fastModeUnavailableNote,
} from '../../services/agent-launch-options'
import {
  PRESET_CONTEXT_MAX,
  PRESET_NAME_MAX,
  serializePreset,
  type AgentPreset,
  type AgentPresetAgentId,
  receivesMcp,
} from '../../services/agent-preset'
import {
  blankPreset,
  changePresetAgent,
  changePresetModel,
  checkPresetDraft,
  findMissingSkillIds,
  presetFileName,
  togglePresetMcp,
  togglePresetSkill,
} from '../../services/agent-preset-editor'
import {
  FRAME_COLORS,
  FRAME_COLOR_LABELS,
  FRAME_COLOR_SWATCHES,
} from '../frame-colors'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { McpPicker } from '../McpPicker'
import { AgentFoldersField } from '../AgentFoldersField'
import { receivesFolders } from '../../services/agent-folders'
import type { CanvasSkill } from '../../types'
import type { AutomationDefinition } from '../../../shared/types/automations'
import { loadCatalogPrompts } from '../../hooks/usePresetLaunch'
import { findLocalPrompts, findMissingPromptIds, isQuickQuestionPreset, presetAllowsYolo } from '../../services/preset-launch'
import { PresetV2Editor } from './PresetV2Editor'
import { InstalledModules, ModuleInstallReview } from './AgentModules'
import { useInstalledModules, type InstalledModule } from '../../hooks/useInstalledModules'
import { checkModuleSignature } from '../../services/agent-module-signature'
import { isModuleFile, parseModuleFile, serializeModule, type AgentModule } from '../../services/agent-module'
import { useAppVersion } from '../../../updates/useAppVersion'
import { defaultAutomations } from '../../../shared/data/automations'

type Props = {
  onClose: () => void
  toolsMenuOpen?: boolean
  /** Abre um agente com o preset, pelo mesmo caminho do botão "Agente". */
  onOpenPreset: (preset: AgentPreset) => void
  /** Abre o time de um módulo instalado; devolve o motivo quando não dá. */
  onOpenTeam: (module: AgentModule) => string | null
}

const ROTULO = 'felixo-field-label'
const CAMPO = 'felixo-control w-full text-sm'
const IMPORT_MAX_BYTES = 256 * 1024
const NATIVE_AGENTS = AGENTS.filter((agent) => !agent.isLauncher)

/**
 * Gerenciar presets de agente: editar todos os campos, escolher as skills no
 * catálogo, duplicar, excluir e trocar arquivos entre máquinas (exportar e
 * importar `.fxpreset`). Preset nativo não se edita — duplica-se. O mesmo Importar recebe um módulo
 * `.fxmodule`, que só é instalado depois da confirmação.
 */
export function AgentPresetsPanel({ onClose, toolsMenuOpen, onOpenPreset, onOpenTeam }: Props) {
  const { presets, save, duplicate, remove, importFromText, installModule, error, clearError } = useAgentPresets()
  const { modules, remember, forget } = useInstalledModules()
  const appVersion = useAppVersion()
  const [review, setReview] = useState<{ module: AgentModule; skills: CanvasSkill[]; arquivo?: string } | null>(null)
  const [installing, setInstalling] = useState(false)
  const { agents: catalogAgents } = useAgentModelCatalog()
  const [draft, setDraft] = useState<AgentPreset | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [skills, setSkills] = useState<CanvasSkill[]>([])
  const importRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void window.felixo?.canvas?.listAvailableSkills?.().then((result) => {
      if (result?.ok) setSkills(result.skills ?? [])
    })
  }, [])

  const [prompts, setPrompts] = useState<AutomationDefinition[] | null>(null)
  useEffect(() => {
    // Sem o catálogo a tela continua; só não aponta prompt que sumiu.
    void loadCatalogPrompts().then(setPrompts, () => setPrompts(null))
  }, [])

  /** Exportar e importar releem: a pessoa pode ter mexido nos prompts com o painel aberto. */
  async function reloadPrompts() {
    const fresh = await loadCatalogPrompts().catch(() => null)
    if (fresh) setPrompts(fresh)
    return fresh ?? []
  }

  const catalogIds = useMemo(() => new Set(skills.map((skill) => skill.id)), [skills])

  const flash = useCallback(
    (tone: 'ok' | 'error', text: string) => {
      // Uma exportação certa depois de uma falha não pode continuar mostrando a falha antiga.
      clearError()
      setMessage({ tone, text })
    },
    [clearError],
  )

  const startNew = () => {
    setMessage(null)
    setDraft(blankPreset(`preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`))
  }

  async function handleSave() {
    if (!draft) return
    const check = checkPresetDraft(draft)
    if (!check.ok) return flash('error', check.message)
    const saved = await save(check.preset)
    if (!saved) return flash('error', 'Não foi possível salvar o preset.')
    setDraft(null)
    flash('ok', `Preset "${saved.name}" salvo.`)
  }

  async function handleExport(preset: AgentPreset) {
    try {
      const result = await window.felixo?.files?.saveTextFile({
        defaultPath: presetFileName(preset),
        content: serializePreset(preset),
        filters: [{ name: 'Preset de agente do Felixo', extensions: ['fxpreset'] }],
      })
      if (result && !result.ok && !result.canceled) {
        flash('error', result.message ?? 'Não foi possível salvar o arquivo.')
      } else if (result?.ok) {
        const local = findLocalPrompts(preset, await reloadPrompts())
        const aviso = local.length
          ? ` Estes prompts não vão no arquivo: ${local.map((prompt) => `"${prompt.name}"`).join(', ')}. Exporte-os em Prompts e mande junto.`
          : ''
        flash('ok', `Preset "${preset.name}" exportado.${aviso}`)
      }
    } catch (exportError) {
      flash('error', exportError instanceof Error ? exportError.message : 'Não foi possível exportar.')
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > IMPORT_MAX_BYTES) {
      return flash('error', 'O arquivo é grande demais para ser um preset ou módulo.')
    }
    let content: string
    try {
      content = await file.text()
    } catch {
      return flash('error', 'Não foi possível ler o arquivo selecionado.')
    }
    if (isModuleFile(content)) return reviewModule(content)
    const result = await importFromText(content)
    if (!result.ok) return flash('error', result.message)
    const aviso = result.yoloDesligado
      ? ' O arquivo pedia Yolo (acesso total); ele veio desligado. Para ligar, use Editar.'
      : ''
    const catalog = await reloadPrompts()
    // Sem o catálogo não dá para saber o que falta.
    const faltam = catalog.length ? findMissingPromptIds(result.preset, catalog).length : 0
    const falta = faltam
      ? `, mas ${faltam === 1 ? 'falta 1 prompt. Peça o arquivo' : `faltam ${faltam} prompts. Peça os arquivos`} .md a quem mandou e use "Importar .md" em Prompts.`
      : '.'
    // As pastas não vêm no arquivo: abre a edição para a pessoa escolher as dela.
    const modos = receivesFolders(result.preset.agentId) ? result.pedePastas : []
    const ler = modos.filter((modo) => modo === 'leitura').length
    const acessos = [ler ? `${ler} só para ler` : '', modos.length - ler ? `${modos.length - ler} para ler e alterar` : ''].filter(Boolean).join(', ')
    const pastas = modos.length
      ? ` Ele usa ${modos.length === 1 ? '1 pasta' : `${modos.length} pastas`} (${acessos}): escolha em "Pastas que este agente pode usar" e salve.`
      : ''
    if (pastas) setDraft(result.preset)
    flash('ok', `Preset "${result.preset.name}" importado${falta}${aviso}${pastas}`)
  }

  /** Confere o módulo contra o catálogo deste app; nada é gravado antes do "Instalar módulo". */
  async function reviewModule(content: string) {
    const result = await window.felixo?.canvas?.listAvailableSkills?.().catch(() => null)
    if (!result?.ok) return flash('error', 'Não foi possível ler o catálogo de skills, então o módulo não foi conferido.')
    // Skill oculta continua no catálogo; a da pessoa não vale, a não ser que só edite uma do app.
    const listed: CanvasSkill[] = result.skills ?? []
    const catalog = [
      ...listed.filter((skill) => skill.source !== 'user' || /^(?:builtin|community)-/.test(skill.id)),
      ...(result.hiddenSkills ?? []),
    ]
    const parsed = parseModuleFile(
      content,
      { skillIds: new Set(catalog.map((skill) => skill.id)), promptIds: new Set(defaultAutomations.map((prompt) => prompt.id)) },
      appVersion,
    )
    if (!parsed.ok) return flash('error', parsed.message)
    const signed = Boolean(parsed.module.signature)
    if (signed) {
      const check = await checkModuleSignature(content)
      if (!check.ok) return flash('error', check.message)
    }
    clearError()
    setMessage(null)
    setReview({ module: parsed.module, skills: catalog, arquivo: signed ? content : undefined })
  }

  async function handleInstallModule() {
    if (!review || installing) return
    const { module, arquivo } = review
    setInstalling(true)
    const saved = await installModule(module.presets)
    setInstalling(false)
    if (!saved) return flash('error', 'Não foi possível instalar o módulo; nenhum preset dele ficou.')
    setReview(null)
    if (!remember({ ...module, arquivo })) {
      return flash('error', 'Os presets foram criados, mas não deu para guardar o módulo para exportar depois.')
    }
    const pastas = module.presets.some((preset) => preset.pedePastas)
      ? ' Há preset que usa pasta: escolha em Editar.'
      : ''
    flash('ok', `Módulo "${module.name}" instalado: ${saved.length} preset(s).${pastas}`)
  }

  async function handleExportModule(module: InstalledModule) {
    try {
      const result = await window.felixo?.files?.saveTextFile({
        defaultPath: `${module.id}.fxmodule`,
        content: module.arquivo ?? serializeModule(module),
        filters: [{ name: 'Módulo de agente do Felixo', extensions: ['fxmodule'] }],
      })
      if (result && !result.ok && !result.canceled) flash('error', result.message ?? 'Não foi possível salvar o arquivo.')
      else if (result?.ok) flash('ok', `Módulo "${module.name}" exportado.`)
    } catch (exportError) {
      flash('error', exportError instanceof Error ? exportError.message : 'Não foi possível exportar.')
    }
  }

  function handleRemoveModule(module: AgentModule) {
    if (!window.confirm(`Tirar o módulo "${module.name}" da lista? Os presets dele ficam.`)) return
    if (!forget(module.id)) return flash('error', 'Não foi possível tirar o módulo da lista.')
    flash('ok', `Módulo "${module.name}" tirado da lista.`)
  }

  async function handleRemove(preset: AgentPreset) {
    if (!window.confirm(`Excluir o preset "${preset.name}"?`)) return
    if (await remove(preset.id)) {
      if (draft?.id === preset.id) setDraft(null)
      flash('ok', `Preset "${preset.name}" excluído.`)
    }
  }

  // A mesma lista (e os rótulos com a versão real) do menu de criar agente, do login do sistema:
  // o preset abre em qualquer conta, e a conferência antes de abrir é por conta.
  const agent = draft ? (catalogAgents.find((item) => item.id === draft.agentId) ?? getAgent(draft.agentId)) : undefined
  const fastNote = fastModeUnavailableNote(agent)
  const effortLevels = draft && agent ? getEffortLevels(agent, draft.model) : null
  const missing = draft ? findMissingSkillIds(draft, catalogIds) : []

  return (
    <CanvasPanel
      title="Presets de agente"
      icon={<UserCog size={15} />}
      onClose={onClose}
      panelId="agent-presets"
      size="md"
      toolsMenuOpen={toolsMenuOpen}
    >
      {(message || error) && (
        <p
          role="status"
          className={`mb-3 rounded-sm p-2 text-xs ${
            message?.tone === 'ok' && !error
              ? 'bg-emerald-500/10 text-emerald-400'
              : 'bg-red-500/10 text-red-400'
          }`}
        >
          {error ?? message?.text}
        </p>
      )}

      {review ? (
        <ModuleInstallReview
          module={review.module}
          skills={review.skills}
          installedVersion={modules.find((item) => item.id === review.module.id)?.moduleVersion}
          busy={installing}
          onConfirm={() => void handleInstallModule()}
          onCancel={() => setReview(null)}
        />
      ) : draft ? (
        <div className="space-y-3">
          <div>
            <label htmlFor="preset-name" className={ROTULO}>Nome</label>
            <input
              id="preset-name"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value.slice(0, PRESET_NAME_MAX) })}
              className={CAMPO}
              autoFocus
            />
          </div>
          <div className="flex gap-2">
            <div className="w-20">
              <label htmlFor="preset-icon" className={ROTULO}>Ícone</label>
              <input
                id="preset-icon"
                value={draft.icon}
                onChange={(event) => setDraft({ ...draft, icon: event.target.value.slice(0, 4) })}
                placeholder="🧪"
                className={CAMPO}
              />
            </div>
            <div className="min-w-0 flex-1">
              <label htmlFor="preset-desc" className={ROTULO}>Descrição</label>
              <input
                id="preset-desc"
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value.slice(0, 160) })}
                className={CAMPO}
              />
            </div>
          </div>

          <div>
            <span className={ROTULO}>Cor da moldura</span>
            <div className="mt-1 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Cor da moldura">
              <button
                type="button"
                role="radio"
                aria-checked={!draft.color}
                onClick={() => setDraft({ ...draft, color: undefined })}
                className={`rounded-sm border px-2 py-1 text-[11px] ${!draft.color ? 'border-white/60' : 'border-white/10'}`}
              >
                Sem cor
              </button>
              {FRAME_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={draft.color === color}
                  aria-label={FRAME_COLOR_LABELS[color]}
                  title={FRAME_COLOR_LABELS[color]}
                  onClick={() => setDraft({ ...draft, color })}
                  className={`h-6 w-6 rounded-sm border ${draft.color === color ? 'border-white' : 'border-white/10'}`}
                  style={{ backgroundColor: FRAME_COLOR_SWATCHES[color] }}
                />
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="preset-agent" className={ROTULO}>Agente</label>
            <FelixoSelect
              id="preset-agent"
              value={draft.agentId}
              onChange={(value) => setDraft(changePresetAgent(draft, value as AgentPresetAgentId))}
              options={NATIVE_AGENTS.map((item) => ({ value: item.id, label: item.label }))}
              menuLabel="Agentes"
              aria-label="Agente do preset"
            />
          </div>
          <div>
            <label htmlFor="preset-model" className={ROTULO}>Modelo</label>
            <FelixoSelect
              id="preset-model"
              value={draft.model}
              onChange={(value) => setDraft(changePresetModel(draft, value, agent))}
              options={
                agent
                  ? [
                      ...['', ...agent.models].map((model) => modelOption(agent, model)),
                      ...(draft.model && !agent.models.includes(draft.model) ? [{ value: draft.model, label: draft.model, description: 'Fora da lista atual' }] : []),
                    ]
                  : [{ value: '', label: 'Padrão' }]
              }
              searchable
              searchPlaceholder="Buscar modelo…"
              menuLabel="Modelos"
              aria-label="Modelo do preset"
            />
          </div>
          {effortLevels && (
            <div>
              <label htmlFor="preset-effort" className={ROTULO}>Esforço</label>
              <FelixoSelect
                id="preset-effort"
                value={draft.effort}
                onChange={(value) => setDraft({ ...draft, effort: value })}
                options={[{ value: '', label: 'Padrão' }, ...effortLevels.map((level) => ({ value: level, label: level }))]}
                searchable
                searchPlaceholder="Buscar esforço…"
                menuLabel="Esforço de raciocínio"
                aria-label="Esforço do preset"
              />
            </div>
          )}

          {supportsFastMode(agent, draft.model) && (
            <label className="felixo-checkbox-field">
              <input
                type="checkbox"
                checked={draft.fast}
                onChange={(event) => setDraft({ ...draft, fast: event.target.checked })}
                className="felixo-checkbox"
              />
              <span className="felixo-checkbox-copy">
                <span className="felixo-checkbox-label">Modo fast</span>
                <span className="felixo-checkbox-meta">Mais rápido, gasta mais do limite</span>
              </span>
            </label>
          )}
          {fastNote && <p className="text-[11px] leading-relaxed text-zinc-500">{fastNote}</p>}
          <label className="felixo-checkbox-field">
            <input
              type="checkbox"
              checked={draft.yolo}
              onChange={(event) => setDraft({ ...draft, yolo: event.target.checked })}
              className="felixo-checkbox"
            />
            <span className="felixo-checkbox-copy">
              <span className="felixo-checkbox-label">Yolo</span>
              <span className="felixo-checkbox-meta">Acesso total, sem confirmações</span>
            </span>
          </label>

          <div>
            <label htmlFor="preset-cwd" className={ROTULO}>Pasta padrão (opcional)</label>
            <input
              id="preset-cwd"
              value={draft.cwd}
              onChange={(event) => setDraft({ ...draft, cwd: event.target.value })}
              placeholder="Caminho da pasta; fica de fora da exportação"
              className={CAMPO}
            />
          </div>

          {receivesFolders(draft.agentId) && !isQuickQuestionPreset(draft) && (
            <AgentFoldersField
              agentId={draft.agentId}
              folders={draft.pastas ?? []}
              onChange={(pastas) => setDraft((atual) => atual && { ...atual, pastas })}
              yolo={draft.yolo && presetAllowsYolo(draft)}
            />
          )}

          <div>
            <label htmlFor="preset-context" className={ROTULO}>Contexto inicial</label>
            <textarea
              id="preset-context"
              value={draft.contextPrompt}
              onChange={(event) => setDraft({ ...draft, contextPrompt: event.target.value.slice(0, PRESET_CONTEXT_MAX) })}
              rows={6}
              className={`${CAMPO} resize-y`}
              placeholder="Instruções que o agente recebe ao nascer (entregues por arquivo)."
            />
          </div>

          <fieldset>
            <legend className={ROTULO}>Skills</legend>
            <div className="mt-1 max-h-44 space-y-1 overflow-auto rounded-sm border border-white/10 p-2">
              {skills.length === 0 && (
                <p className="text-[11px] text-zinc-500">Nenhuma skill disponível no catálogo.</p>
              )}
              {skills.map((skill) => (
                <label key={skill.id} className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={draft.skillIds.includes(skill.id)}
                    onChange={() => setDraft(togglePresetSkill(draft, skill.id))}
                    className="mt-0.5"
                  />
                  <span>
                    {skill.name}
                    {skill.description && (
                      <span className="block text-[11px] text-zinc-500">{skill.description}</span>
                    )}
                  </span>
                </label>
              ))}
            </div>
            {missing.length > 0 && (
              <p className="mt-1 text-[11px] text-amber-400">
                Não encontrada no catálogo (será ignorada ao abrir o agente): {missing.join(', ')}
              </p>
            )}
          </fieldset>

          {receivesMcp(draft.agentId) && (
            <McpPicker selected={draft.mcpIds} onToggle={(id) => setDraft(togglePresetMcp(draft, id))} />
          )}

          <PresetV2Editor draft={draft} onChange={setDraft} prompts={prompts} />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSave()}
              className="felixo-btn flex-1 rounded-sm bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-950 hover:bg-white"
            >
              Salvar
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="felixo-btn rounded-sm bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 ring-1 ring-white/10 hover:bg-zinc-700"
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-3 flex items-center gap-2">
            <button
              type="button"
              onClick={startNew}
              className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-xs"
            >
              <FilePlus2 size={12} aria-hidden /> Novo preset
            </button>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-xs"
            >
              <Upload size={12} aria-hidden /> Importar
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".fxpreset,.fxmodule,application/json"
              className="hidden"
              onChange={(event) => void handleImport(event)}
              aria-label="Importar preset ou módulo"
            />
          </div>

          <ul className="space-y-2">
            {presets.map((preset) => (
              <li key={preset.id} className="rounded-sm border border-white/10 p-2">
                <p className="text-sm font-medium">
                  {preset.icon ? `${preset.icon} ` : ''}
                  {preset.name}
                  {preset.native && <span className="ml-2 text-[10px] font-normal text-zinc-500">nativo</span>}
                </p>
                {preset.description && <p className="text-[11px] text-zinc-500">{preset.description}</p>}
                <p className="mt-1 text-[11px] text-zinc-400">
                  {getAgent(preset.agentId)?.label ?? preset.agentId}
                  {preset.model ? ` · ${preset.model}` : ''}
                  {preset.fast ? ' · ⚡ fast' : ''}
                  {!preset.native && preset.yolo && presetAllowsYolo(preset) ? ' · Yolo' : ''}
                  {preset.skillIds.length > 0 ? ` · ${preset.skillIds.length} skill(s)` : ''}
                  {preset.mcpIds.length > 0 ? ` · ${preset.mcpIds.length} MCP(s)` : ''}
                  {preset.pastas ? ` · ${preset.pastas.length} pasta(s)` : ''}
                  {preset.promptIds ? ` · ${preset.promptIds.length} prompt(s)` : ''}
                  {preset.inputs ? ` · ${preset.inputs.length} entrada(s)` : ''}
                </p>
                {preset.pastas && preset.yolo && presetAllowsYolo(preset) && (
                  <p className="mt-1 text-[11px] text-amber-400">Com Yolo, a lista de pastas não protege nada.</p>
                )}
                {prompts && findMissingPromptIds(preset, prompts).length > 0 && (
                  <p className="mt-1 text-[11px] text-amber-400">
                    Prompt que falta neste computador (o agente abre sem ele): {findMissingPromptIds(preset, prompts).join(', ')}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenPreset(preset)}
                    className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                  >
                    <Play size={11} aria-hidden /> Abrir agente
                  </button>
                  {!preset.native && (
                    <button
                      type="button"
                      onClick={() => { setMessage(null); setDraft(preset) }}
                      className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                    >
                      <Pencil size={11} aria-hidden /> Editar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void duplicate(preset)}
                    className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                  >
                    <Copy size={11} aria-hidden /> Duplicar
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExport(preset)}
                    className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                  >
                    <Download size={11} aria-hidden /> Exportar
                  </button>
                  {!preset.native && (
                    <button
                      type="button"
                      onClick={() => void handleRemove(preset)}
                      className="felixo-btn flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                    >
                      <Trash2 size={11} aria-hidden /> Excluir
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <InstalledModules
            modules={modules}
            onOpenTeam={(module) => {
              const refusal = onOpenTeam(module)
              if (refusal) flash('error', refusal)
            }}
            onExport={(module) => void handleExportModule(module)}
            onRemove={handleRemoveModule}
          />
        </>
      )}
    </CanvasPanel>
  )
}
