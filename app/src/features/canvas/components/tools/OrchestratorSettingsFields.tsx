import { useEffect, useState } from 'react'
import { Network } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { useOrchestratorModels } from '../../hooks/useOrchestratorModels'
import {
  ACCESS_LEVEL_OPTIONS,
  loadOrchestratorSettings,
  publishOrchestratorSettings,
} from '../../../shared/orchestrator/orchestrator-settings-storage'
import type { AgentAccessLevel, Model, OrchestratorMode, OrchestratorSettings } from '../../../shared/types/models'
import type { MessageKey } from '../../../i18n/messages.pt-BR'
import { useI18n } from '../../../i18n/useI18n'

const MODE_OPTIONS: Array<{ value: OrchestratorMode; label: MessageKey }> = [
  { value: 'manual', label: 'orquestrador.modoManual' },
  { value: 'semi_auto', label: 'orquestrador.modoSemi' },
  { value: 'automatic', label: 'orquestrador.modoAuto' },
  { value: 'read_only', label: 'orquestrador.modoLeitura' },
  { value: 'experimental', label: 'orquestrador.modoExperimental' },
]

const LIMIT_FIELDS: Array<{
  key: keyof Pick<
    OrchestratorSettings,
    | 'maxAgentsPerTurn'
    | 'maxTurns'
    | 'maxTotalAgents'
    | 'maxRuntimeMinutes'
    | 'maxCostEstimate'
  >
  label: MessageKey
  help: MessageKey
}> = [
  { key: 'maxAgentsPerTurn', label: 'orquestrador.porRodada', help: 'orquestrador.porRodadaDica' },
  { key: 'maxTurns', label: 'orquestrador.rodadas', help: 'orquestrador.rodadasDica' },
  { key: 'maxTotalAgents', label: 'orquestrador.total', help: 'orquestrador.totalDica' },
  {
    key: 'maxRuntimeMinutes',
    label: 'orquestrador.minutos',
    help: 'orquestrador.minutosDica',
  },
  {
    key: 'maxCostEstimate',
    label: 'orquestrador.tetoCusto',
    help: 'orquestrador.tetoCustoDica',
  },
]

/**
 * Os campos do orquestrador. Quem usa decide quando gravar: o painel do canvas tem "Salvar"; o tópico
 * das Configurações grava a cada mudança.
 */
export function OrchestratorSettingsFields({
  value: draft,
  models: spawnableModels,
  onChange,
}: {
  value: OrchestratorSettings
  models: Model[]
  onChange: (next: OrchestratorSettings) => void
}) {
  const { t } = useI18n()
  function updateNumber(key: (typeof LIMIT_FIELDS)[number]['key'], raw: string) {
    const value = Number(raw)
    if (Number.isFinite(value) && value >= 0) onChange({ ...draft, [key]: value })
  }

  function toggleModel(modelId: string, list: 'preferredModelIds' | 'blockedModelIds') {
    const other = list === 'preferredModelIds' ? 'blockedModelIds' : 'preferredModelIds'
    const nextList = draft[list].includes(modelId)
      ? draft[list].filter((id) => id !== modelId)
      : [...draft[list], modelId]
    onChange({
      ...draft,
      [list]: nextList,
      // Preferido e bloqueado se excluem: marcar um desmarca o outro em vez
      // de deixar o modelo nos dois estados ao mesmo tempo.
      [other]: nextList.includes(modelId) ? draft[other].filter((id) => id !== modelId) : draft[other],
    })
  }

  return (
    <>
          <div className="block text-xs text-zinc-400">
            <span className="mb-1 block text-zinc-300">{t('orquestrador.modo')}</span>
            <FelixoSelect
              value={draft.mode}
              options={MODE_OPTIONS.map((option) => ({ ...option, label: t(option.label) }))}
              onChange={(value) =>
                onChange({ ...draft, mode: value as OrchestratorMode })
              }
              aria-label={t('orquestrador.modoDe')}
            />
          </div>

          <label className="block text-xs text-zinc-400">
            <span className="mb-1 block text-zinc-300">{t('orquestrador.workflow')}</span>
            <input
              value={draft.defaultWorkflow}
              onChange={(event) => onChange({ ...draft, defaultWorkflow: event.target.value })}
              className="felixo-control w-full text-xs"
            />
          </label>

          <fieldset>
            <legend className="mb-1.5 text-xs text-zinc-300">{t('orquestrador.limites')}</legend>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              {LIMIT_FIELDS.map((field) => (
                <label key={field.key} className="block text-xs text-zinc-500">
                  <span className="block text-zinc-400">{t(field.label)}</span>
                  <input
                    type="number"
                    min={0}
                    value={draft[field.key]}
                    onChange={(event) => updateNumber(field.key, event.target.value)}
                    className="mt-1 felixo-control w-full text-xs"
                  />
                  <span className="mt-0.5 block text-[11px] text-zinc-500">
                    {t(field.help)}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="block text-xs text-zinc-400">
            <span className="mb-1 block text-zinc-300">{t('orquestrador.acesso')}</span>
            <FelixoSelect
              value={draft.accessLevel}
              options={ACCESS_LEVEL_OPTIONS}
              onChange={(value) => onChange({ ...draft, accessLevel: value as AgentAccessLevel })}
              aria-label={t('orquestrador.acesso')}
            />
            <span className="mt-1 block text-[11px] text-zinc-500">
              {t('orquestrador.acessoAjuda')}
            </span>
          </div>

          <label className="felixo-settings-item flex items-start gap-2 text-xs text-zinc-200">
            <input
              type="checkbox"
              checked={draft.requireConfirmationForSensitiveActions}
              onChange={(event) =>
                onChange({ ...draft, requireConfirmationForSensitiveActions: event.target.checked })
              }
              className="mt-0.5 h-3.5 w-3.5"
            />
            <span>
              {t('orquestrador.confirmarSensiveis')}
              <span className="block text-[11px] text-zinc-500">
                {t('orquestrador.confirmarAjuda')}
              </span>
              {!draft.requireConfirmationForSensitiveActions && draft.accessLevel === 'total' && (
                <span role="status" className="mt-1 block text-[11px] font-medium text-amber-400">
                  {t('orquestrador.acessoTotal')}
                </span>
              )}
            </span>
          </label>

          {draft.requireConfirmationForSensitiveActions && (
            <label className="felixo-settings-item ml-5 flex items-start gap-2 text-xs text-zinc-200">
              <input
                type="checkbox"
                checked={draft.requireConfirmationForClaude}
                onChange={(event) => onChange({ ...draft, requireConfirmationForClaude: event.target.checked })}
                className="mt-0.5 h-3.5 w-3.5"
              />
              <span>
                {t('orquestrador.confirmarClaude')}
                <span className="block text-[11px] text-zinc-500">
                  {t('orquestrador.confirmarClaudeAjuda')}
                </span>
              </span>
            </label>
          )}

          <div className="border-t border-white/10 pt-2">
            <span className="mb-1.5 block text-xs text-zinc-300">{t('orquestrador.modelos')}</span>
            {spawnableModels.length === 0 ? (
              <p className="text-xs text-zinc-500">
                {t('orquestrador.semModelos')}
              </p>
            ) : (
              <div className="space-y-1.5">
                {spawnableModels.map((model) => (
                  <div
                    key={model.id}
                    className="felixo-settings-item py-2"
                  >
                    <div className="truncate text-xs text-zinc-200">{model.name}</div>
                    <div className="truncate font-mono text-[11px] text-zinc-500">
                      {model.cliType}
                      {model.providerModel ? ` · ${model.providerModel}` : ''}
                    </div>
                    <div className="mt-1 flex gap-3 text-[11px] text-zinc-400">
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={draft.preferredModelIds.includes(model.id)}
                          onChange={() => toggleModel(model.id, 'preferredModelIds')}
                          className="h-3 w-3"
                        />
                        {t('orquestrador.preferido')}
                      </label>
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={draft.blockedModelIds.includes(model.id)}
                          onChange={() => toggleModel(model.id, 'blockedModelIds')}
                          className="h-3 w-3"
                          style={{ accentColor: 'var(--color-error)' }}
                        />
                        {t('orquestrador.bloqueado')}
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="block text-xs text-zinc-400">
            <span className="mb-1 block text-zinc-300">{t('orquestrador.contextoFixo')}</span>
            <textarea
              rows={3}
              value={draft.customContext}
              onChange={(event) =>
                onChange({ ...draft, customContext: event.target.value })
              }
              placeholder={t('orquestrador.instrucoes')}
              className="felixo-control w-full resize-y text-xs"
              style={{ padding: '8px 10px' }}
            />
          </label>

          <label className="block text-xs text-zinc-400">
            <span className="mb-1 block text-zinc-300">{t('orquestrador.memorias')}</span>
            <textarea
              rows={3}
              value={draft.globalMemories}
              onChange={(event) =>
                onChange({ ...draft, globalMemories: event.target.value })
              }
              placeholder={t('orquestrador.memoriasAjuda')}
              className="felixo-control w-full resize-y text-xs"
              style={{ padding: '8px 10px' }}
            />
          </label>
    </>
  )
}

/** O orquestrador no diálogo de Configurações: grava ao mudar. */
export function OrchestratorSettingsSection() {
  const { t } = useI18n()
  const [draft, setDraft] = useState<OrchestratorSettings | null>(null)
  const models = useOrchestratorModels()

  useEffect(() => {
    let cancelled = false
    void loadOrchestratorSettings().then((settings) => {
      if (!cancelled) setDraft(settings)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const header = (
    <SettingsHeader icon={Network} title={t('orquestrador.titulo')}>
      {t('orquestrador.quemDelega')}
    </SettingsHeader>
  )

  if (!draft) {
    return (
      <>
        {header}
        <p role="status" className="mt-3 text-xs text-zinc-500">
          {t('orquestrador.carregando')}
        </p>
      </>
    )
  }

  return (
    <section aria-label={t('orquestrador.titulo')} className="space-y-4">
      {header}
      <OrchestratorSettingsFields
        value={draft}
        models={models}
        onChange={(next) => {
          setDraft(next)
          // O gravado não volta para o campo: um número pela metade não é reescrito enquanto se digita.
          void publishOrchestratorSettings(next)
        }}
      />
    </section>
  )
}
