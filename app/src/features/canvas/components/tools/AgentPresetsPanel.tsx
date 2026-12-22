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
import { translate } from '../../../i18n/i18n-store'
import { skillDisplay } from '../../services/skill-display'
import { useI18n } from '../../../i18n/useI18n'

type Props = {
  onClose: () => void
  toolsMenuOpen?: boolean
  /** Abre um agente com o preset, pelo mesmo caminho do botão t('preset.agente'). */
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
  const { t } = useI18n()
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
    if (!saved) return flash('error', translate('preset.erro.salvar'))
    setDraft(null)
    flash('ok', translate('preset.salvo', { nome: saved.name }))
  }

  async function handleExport(preset: AgentPreset) {
    try {
      const result = await window.felixo?.files?.saveTextFile({
        defaultPath: presetFileName(preset),
        content: serializePreset(preset),
        filters: [{ name: translate('preset.filtro'), extensions: ['fxpreset'] }],
      })
      if (result && !result.ok && !result.canceled) {
        flash('error', result.message ?? translate('diario.erroSalvar'))
      } else if (result?.ok) {
        const local = findLocalPrompts(preset, await reloadPrompts())
        const aviso = local.length
          ? translate('preset.promptsForaDoArquivo', { lista: local.map((prompt) => `"${prompt.name}"`).join(', ') })
          : ''
        flash('ok', `${translate('preset.exportado', { nome: preset.name })}${aviso}`)
      }
    } catch (exportError) {
      flash('error', exportError instanceof Error ? exportError.message : translate('preset.erro.exportar'))
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > IMPORT_MAX_BYTES) {
      return flash('error', translate('preset.erro.grande'))
    }
    let content: string
    try {
      content = await file.text()
    } catch {
      return flash('error', translate('preset.erro.ler'))
    }
    if (isModuleFile(content)) return reviewModule(content)
    const result = await importFromText(content)
    if (!result.ok) return flash('error', result.message)
    const aviso = result.yoloDesligado
      ? translate('preset.yoloDesligado')
      : ''
    const catalog = await reloadPrompts()
    // Sem o catálogo não dá para saber o que falta.
    const faltam = catalog.length ? findMissingPromptIds(result.preset, catalog).length : 0
    const falta = faltam
      ? translate(faltam === 1 ? 'preset.falta.um' : 'preset.falta.varios', { total: faltam })
      : '.'
    // As pastas não vêm no arquivo: abre a edição para a pessoa escolher as dela.
    const modos = receivesFolders(result.preset.agentId) ? result.pedePastas : []
    const ler = modos.filter((modo) => modo === 'leitura').length
    const acessos = [ler ? translate('preset.acesso.ler', { total: ler }) : '', modos.length - ler ? translate('preset.acesso.alterar', { total: modos.length - ler }) : ''].filter(Boolean).join(', ')
    const pastas = modos.length
      ? translate(modos.length === 1 ? 'preset.pastas.um' : 'preset.pastas.varios', { total: modos.length, acessos })
      : ''
    if (pastas) setDraft(result.preset)
    flash('ok', `${translate('preset.importado', { nome: result.preset.name })}${falta}${aviso}${pastas}`)
  }

  /** Confere o módulo contra o catálogo deste app; nada é gravado antes do "Instalar módulo". */
  async function reviewModule(content: string) {
    const result = await window.felixo?.canvas?.listAvailableSkills?.().catch(() => null)
    if (!result?.ok) return flash('error', translate('modulos.erro.catalogo'))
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
    if (!saved) return flash('error', translate('modulos.erro.instalar'))
    setReview(null)
    if (!remember({ ...module, arquivo })) {
      return flash('error', translate('modulos.erro.guardar'))
    }
    const pastas = module.presets.some((preset) => preset.pedePastas)
      ? translate('modulos.usaPasta')
      : ''
    flash('ok', `${translate('modulos.instalado', { nome: module.name, total: saved.length })}${pastas}`)
  }

  async function handleExportModule(module: InstalledModule) {
    try {
      const result = await window.felixo?.files?.saveTextFile({
        defaultPath: `${module.id}.fxmodule`,
        content: module.arquivo ?? serializeModule(module),
        filters: [{ name: translate('modulos.filtro'), extensions: ['fxmodule'] }],
      })
      if (result && !result.ok && !result.canceled) flash('error', result.message ?? translate('diario.erroSalvar'))
      else if (result?.ok) flash('ok', translate('modulos.exportado', { nome: module.name }))
    } catch (exportError) {
      flash('error', exportError instanceof Error ? exportError.message : translate('preset.erro.exportar'))
    }
  }

  function handleRemoveModule(module: AgentModule) {
    if (!window.confirm(translate('modulos.confirmarTirar', { nome: module.name }))) return
    if (!forget(module.id)) return flash('error', translate('modulos.erro.tirar'))
    flash('ok', translate('modulos.tirado', { nome: module.name }))
  }

  async function handleRemove(preset: AgentPreset) {
    if (!window.confirm(translate('preset.confirmarExcluir', { nome: preset.name }))) return
    if (await remove(preset.id)) {
      if (draft?.id === preset.id) setDraft(null)
      flash('ok', translate('preset.excluido', { nome: preset.name }))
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
      title={t('preset.titulo')}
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
            <label htmlFor="preset-name" className={ROTULO}>{t('preset.nome')}</label>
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
              <label htmlFor="preset-icon" className={ROTULO}>{t('preset.icone')}</label>
              <input
                id="preset-icon"
                value={draft.icon}
                onChange={(event) => setDraft({ ...draft, icon: event.target.value.slice(0, 4) })}
                placeholder="🧪"
                className={CAMPO}
              />
            </div>
            <div className="min-w-0 flex-1">
              <label htmlFor="preset-desc" className={ROTULO}>{t('preset.descricao')}</label>
              <input
                id="preset-desc"
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value.slice(0, 160) })}
                className={CAMPO}
              />
            </div>
          </div>

          <div>
            <span className={ROTULO}>{t('preset.cor')}</span>
            <div className="mt-1 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('preset.cor')}>
              <button
                type="button"
                role="radio"
                aria-checked={!draft.color}
                onClick={() => setDraft({ ...draft, color: undefined })}
                className={`rounded-sm border px-2 py-1 text-[11px] ${!draft.color ? 'border-white/60' : 'border-white/10'}`}
              >
                {t('preset.semCor')}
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
            <label htmlFor="preset-agent" className={ROTULO}>{t('preset.agente')}</label>
            <FelixoSelect
              id="preset-agent"
              value={draft.agentId}
              onChange={(value) => setDraft(changePresetAgent(draft, value as AgentPresetAgentId))}
              options={NATIVE_AGENTS.map((item) => ({ value: item.id, label: item.label }))}
              menuLabel={t('plugins.agentes')}
              aria-label={t('preset.agenteRotulo')}
            />
          </div>
          <div>
            <label htmlFor="preset-model" className={ROTULO}>{t('preset.modelo')}</label>
            <FelixoSelect
              id="preset-model"
              value={draft.model}
              onChange={(value) => setDraft(changePresetModel(draft, value, agent))}
              options={
                agent
                  ? [
                      ...['', ...agent.models].map((model) => modelOption(agent, model)),
                      ...(draft.model && !agent.models.includes(draft.model) ? [{ value: draft.model, label: draft.model, description: t('preset.foraDaLista') }] : []),
                    ]
                  : [{ value: '', label: t('conta.dialogo.padrao') }]
              }
              searchable
              searchPlaceholder={t('preset.buscarModelo')}
              menuLabel={t('modelos.titulo')}
              aria-label={t('preset.modeloRotulo')}
            />
          </div>
          {effortLevels && (
            <div>
              <label htmlFor="preset-effort" className={ROTULO}>{t('preset.esforco')}</label>
              <FelixoSelect
                id="preset-effort"
                value={draft.effort}
                onChange={(value) => setDraft({ ...draft, effort: value })}
                options={[{ value: '', label: t('conta.dialogo.padrao') }, ...effortLevels.map((level) => ({ value: level, label: level }))]}
                searchable
                searchPlaceholder={t('preset.buscarEsforco')}
                menuLabel={t('preset.esforcoRaciocinio')}
                aria-label={t('preset.esforcoRotulo')}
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
                <span className="felixo-checkbox-label">{t('preset.fast')}</span>
                <span className="felixo-checkbox-meta">{t('preset.fastDica')}</span>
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
              <span className="felixo-checkbox-meta">{t('preset.acessoTotal')}</span>
            </span>
          </label>

          <div>
            <label htmlFor="preset-cwd" className={ROTULO}>{t('preset.pastaPadrao')}</label>
            <input
              id="preset-cwd"
              value={draft.cwd}
              onChange={(event) => setDraft({ ...draft, cwd: event.target.value })}
              placeholder={t('preset.pastaDica')}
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
            <label htmlFor="preset-context" className={ROTULO}>{t('preset.contexto')}</label>
            <textarea
              id="preset-context"
              value={draft.contextPrompt}
              onChange={(event) => setDraft({ ...draft, contextPrompt: event.target.value.slice(0, PRESET_CONTEXT_MAX) })}
              rows={6}
              className={`${CAMPO} resize-y`}
              placeholder={t('preset.contextoDica')}
            />
          </div>

          <fieldset>
            <legend className={ROTULO}>Skills</legend>
            <div className="mt-1 max-h-44 space-y-1 overflow-auto rounded-sm border border-white/10 p-2">
              {skills.length === 0 && (
                <p className="text-[11px] text-zinc-500">{t('preset.semSkills')}</p>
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
                    {skillDisplay(skill).name}
                    {skill.description && (
                      <span className="block text-[11px] text-zinc-500">{skillDisplay(skill).description}</span>
                    )}
                  </span>
                </label>
              ))}
            </div>
            {missing.length > 0 && (
              <p className="mt-1 text-[11px] text-amber-400">
                {t('preset.skillsFaltando')} {missing.join(', ')}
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
              {t('conta.salvar')}
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="felixo-btn rounded-sm bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 ring-1 ring-white/10 hover:bg-zinc-700"
            >
              {t('conta.cancelar')}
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
              <FilePlus2 size={12} aria-hidden /> {t('preset.novo')}
            </button>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-xs"
            >
              <Upload size={12} aria-hidden /> {t('preset.importar')}
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".fxpreset,.fxmodule,application/json"
              className="hidden"
              onChange={(event) => void handleImport(event)}
              aria-label={t('preset.importarRotulo')}
            />
          </div>

          <ul className="space-y-2">
            {presets.map((preset) => (
              <li key={preset.id} className="rounded-sm border border-white/10 p-2">
                <p className="text-sm font-medium">
                  {preset.icon ? `${preset.icon} ` : ''}
                  {preset.name}
                  {preset.native && <span className="ml-2 text-[10px] font-normal text-zinc-500">{t('preset.nativo')}</span>}
                </p>
                {preset.description && <p className="text-[11px] text-zinc-500">{preset.description}</p>}
                <p className="mt-1 text-[11px] text-zinc-400">
                  {getAgent(preset.agentId)?.label ?? preset.agentId}
                  {preset.model ? ` · ${preset.model}` : ''}
                  {preset.fast ? ' · ⚡ fast' : ''}
                  {!preset.native && preset.yolo && presetAllowsYolo(preset) ? ' · Yolo' : ''}
                  {preset.skillIds.length > 0 ? ` · ${preset.skillIds.length} skill(s)` : ''}
                  {preset.mcpIds.length > 0 ? ` · ${preset.mcpIds.length} MCP(s)` : ''}
                  {preset.pastas ? t('preset.resumoPastas', { total: preset.pastas.length }) : ''}
                  {preset.promptIds ? ` · ${preset.promptIds.length} prompt(s)` : ''}
                  {preset.inputs ? t('preset.resumoEntradas', { total: preset.inputs.length }) : ''}
                </p>
                {preset.pastas && preset.yolo && presetAllowsYolo(preset) && (
                  <p className="mt-1 text-[11px] text-amber-400">{t('preset.yoloPastas')}</p>
                )}
                {prompts && findMissingPromptIds(preset, prompts).length > 0 && (
                  <p className="mt-1 text-[11px] text-amber-400">
                    {t('preset.promptFalta')} {findMissingPromptIds(preset, prompts).join(', ')}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenPreset(preset)}
                    className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                  >
                    <Play size={11} aria-hidden /> {t('preset.abrirAgente')}
                  </button>
                  {!preset.native && (
                    <button
                      type="button"
                      onClick={() => { setMessage(null); setDraft(preset) }}
                      className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                    >
                      <Pencil size={11} aria-hidden /> {t('mcp.editar')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void duplicate(preset)}
                    className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                  >
                    <Copy size={11} aria-hidden /> {t('preset.duplicar')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExport(preset)}
                    className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                  >
                    <Download size={11} aria-hidden /> {t('preset.exportar')}
                  </button>
                  {!preset.native && (
                    <button
                      type="button"
                      onClick={() => void handleRemove(preset)}
                      className="felixo-btn flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                    >
                      <Trash2 size={11} aria-hidden /> {t('preset.excluir')}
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
