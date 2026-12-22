import { useCallback, useEffect, useState } from 'react'
import { Check, Network, Save } from 'lucide-react'
import type { Node } from '@xyflow/react'
import { useOrchestrationDashboard } from '../../../shared/orchestrator/useOrchestrationDashboard'
import { CanvasPanel } from './CanvasPanel'
import { OrchestrationBatchSection, type OrchestrationBatchSectionProps } from './OrchestrationBatchSection'
import { OrchestratorSettingsFields } from './OrchestratorSettingsFields'
import { useOrchestratorModels } from '../../hooks/useOrchestratorModels'
import {
  defaultOrchestratorSettings,
  loadOrchestratorSettings,
  onOrchestratorSettingsPublished,
  publishOrchestratorSettings,
} from '../../../shared/orchestrator/orchestrator-settings-storage'
import { AgentAccessBadge } from '../../../shared/orchestrator/AgentAccessBadge'
import type { OrchestratorSettings } from '../../../shared/types/models'
import type { MessageKey } from '../../../i18n/messages.pt-BR'
import { useI18n } from '../../../i18n/useI18n'

type OrchestratorPanelProps = {
  onClose: () => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
  /** Os blocos do canvas: os grupos com lote mostram o progresso de cada task. */
  nodes: readonly Node[]
  onFocusNode: OrchestrationBatchSectionProps['onFocusNode']
  onStartBatch: OrchestrationBatchSectionProps['onStartBatch']
  onPatchTask: OrchestrationBatchSectionProps['onPatchTask']
  onSetAutoOpen: OrchestrationBatchSectionProps['onSetAutoOpen']
}

/**
 * Limites e política do orquestrador, no canvas.
 *
 * São os tetos que o processo principal aplica de verdade em cada execução
 * (`cli-request-policy`/`orchestration-store`), e até agora só tinham controle
 * dentro da tela de chat — configuração viva sem lugar para mexer nela.
 *
 * A execução ao vivo fica no mesmo painel, e não numa ferramenta separada:
 * limite configurado e limite batido são a mesma pergunta, feita antes e
 * durante a execução.
 */
export function OrchestratorPanel({
  onClose,
  toolsMenuOpen,
  nodes,
  onFocusNode,
  onStartBatch,
  onPatchTask,
  onSetAutoOpen,
}: OrchestratorPanelProps) {
  const { t } = useI18n()
  const [draft, setDraft] = useState<OrchestratorSettings>(defaultOrchestratorSettings)
  const spawnableModels = useOrchestratorModels()
  const [saved, setSaved] = useState(false)
  const [loading, setLoading] = useState(true)
  // O que vale agora (gravado), e não o rascunho do formulário.
  const [active, setActive] = useState<OrchestratorSettings | null>(null)

  useEffect(() => {
    let cancelled = false

    void loadOrchestratorSettings().then((settings) => {
      if (!cancelled) {
        setDraft(settings)
        setActive(settings)
        setLoading(false)
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(
    () =>
      onOrchestratorSettingsPublished((settings) => {
        setDraft(settings)
        setActive(settings)
      }),
    [],
  )

  const save = useCallback(async () => {
    // A tela passa a mostrar o que foi gravado: 0 ou decimal em um limite vira
    // o padrão ao salvar, e o campo não pode continuar dizendo o contrário.
    setDraft(await publishOrchestratorSettings(draft))
    setSaved(true)
    window.setTimeout(() => setSaved(false), 2000)
  }, [draft])

  return (
    <CanvasPanel
      title={t('orquestrador.titulo')}
      icon={<Network size={15} />}
      onClose={onClose}
      panelId="orchestrator"
      size="md"
      toolsMenuOpen={toolsMenuOpen}
    >
      {active && (
        <div className="mb-2">
          <AgentAccessBadge settings={active} />
        </div>
      )}

      <LiveRuns />

      <OrchestrationBatchSection
        nodes={nodes}
        onFocusNode={onFocusNode}
        onStartBatch={onStartBatch}
        onPatchTask={onPatchTask}
        onSetAutoOpen={onSetAutoOpen}
      />

      {loading ? (
        <p className="text-xs text-zinc-500">{t('orquestrador.carregando')}</p>
      ) : (
        <div className="space-y-3">
          <OrchestratorSettingsFields value={draft} models={spawnableModels} onChange={setDraft} />

          <button
            type="button"
            onClick={() => void save()}
            className="felixo-btn flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-800 px-2 py-1.5 text-xs text-zinc-100 ring-1 ring-white/10 hover:bg-zinc-700"
          >
            {saved ? <Check size={13} /> : <Save size={13} />}
            {saved ? t('orquestrador.salvo') : t('orquestrador.salvar')}
          </button>
        </div>
      )}
    </CanvasPanel>
  )
}

const AGENT_STATUS_LABEL: Record<string, MessageKey> = {
  running: 'orquestrador.emExecucao',
  completed: 'orquestrador.concluido',
  error: 'orquestrador.erro',
  fallback: 'orquestrador.migrando',
}

const AGENT_STATUS_CLASS: Record<string, string> = {
  running: 'border-white/10 bg-(--f-core-white)/15 text-(--f-core-white-soft)',
  completed: 'border-white/10 bg-(--f-core-white)/15 text-(--f-core-white-soft)',
  error: 'border-[color-mix(in_srgb,var(--color-error)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-error)_18%,transparent)] text-theme-error',
  fallback: 'border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] text-(--color-warning)',
}

/**
 * O que está rodando agora e quais modelos bateram limite. Vem do mesmo fluxo
 * de eventos do processo principal que alimentava o dock da tela de chat.
 */
function LiveRuns() {
  const { t } = useI18n()
  const { runs, limitedModels } = useOrchestrationDashboard()

  const agentsByRun = runs.map((run) => ({
    runId: run.runId,
    agents: Array.from(run.agents.values()).sort(
      (left, right) => right.lastUpdatedAt - left.lastUpdatedAt,
    ),
  }))
  const runningAgents = agentsByRun.reduce(
    (total, run) =>
      total + run.agents.filter((agent) => agent.status === 'running').length,
    0,
  )
  const totalAgents = agentsByRun.reduce((total, run) => total + run.agents.length, 0)

  if (runs.length === 0 && limitedModels.length === 0) {
    return (
      <p className="mb-3 rounded-md border border-white/10 bg-white/2 px-2 py-1.5 text-[11px] text-zinc-500">
        {t('orquestrador.semAtiva')}
      </p>
    )
  }

  return (
    <div className="mb-3 space-y-2">
      <p className="text-[11px] text-zinc-400">
        {runs.length} run{runs.length === 1 ? '' : 's'} · {runningAgents}/{totalAgents}{' '}
        {t('orquestrador.ativos')}
      </p>

      {limitedModels.length > 0 && (
        <ul className="space-y-1">
          {limitedModels.map((entry) => (
            <li
              key={`${entry.cliType}:${entry.modelId ?? 'cli-wide'}`}
              className="rounded-md border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2 py-1.5 text-[11px] text-(--color-warning)"
            >
              <span className="font-medium">
                {entry.modelName ?? entry.modelId ?? entry.cliType}
              </span>
              <span className="ml-1 text-(--color-warning)">({entry.cliType})</span>
              {entry.resetLabel && (
                <span className="block text-(--color-warning)">
                  {t('orquestrador.reset')}{entry.resetLabel}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {agentsByRun.map((run) => (
        <div key={run.runId} className="rounded-md border border-white/6 p-1.5">
          <div className="mb-1 flex items-center justify-between text-[10px] text-zinc-500">
            <span className="truncate font-mono">{run.runId}</span>
            <span className="shrink-0">{run.agents.length}{t('orquestrador.agentes')}</span>
          </div>
          <ul className="space-y-1">
            {run.agents.map((agent) => (
              <li key={agent.agentId} className="rounded-sm bg-white/5 px-1.5 py-1 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-zinc-100">{agent.agentId}</span>
                  <span
                    className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] ${
                      AGENT_STATUS_CLASS[agent.status] ?? AGENT_STATUS_CLASS.running
                    }`}
                  >
                    {AGENT_STATUS_LABEL[agent.status] ? t(AGENT_STATUS_LABEL[agent.status]) : agent.status}
                  </span>
                </div>
                <div className="text-[10px] text-zinc-500">
                  {agent.cliType}
                  {agent.modelName ? ` · ${agent.modelName}` : ''}
                </div>
                {agent.fallbackHistory.map((entry, index) => (
                  <div key={index} className="text-[10px] text-(--color-warning)">
                    ↻ {entry.fromCliType} → {entry.toCliType}
                    {entry.spreadFromCliType
                      ? t('orquestrador.espalhado', { spreadFromCliType: entry.spreadFromCliType })
                      : ''}
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
