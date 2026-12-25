import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Gauge, Settings2 } from 'lucide-react'
import { useI18n } from '../../../i18n/useI18n'
import { openSettings } from '../../../settings/settings-events'
import { UsageLimits } from '../../../shared/agent-usage/UsageLimits'
import type { NewTerminalOptions } from '../../services/new-terminal-options'
import { rovingIndex } from '../../services/keyboard-focus'
import { AccountSwitchHistory } from './AccountSwitchHistory'
import { AgentDailySummary } from './AgentDailySummary'
import { AiPricingTab } from './AiPricingTab'
import { CanvasPanel } from './CanvasPanel'
import { ClaudeCostTab } from './ClaudeCostTab'
import { UsageStatsTab } from './UsageStatsTab'
import { translate } from '../../../i18n/i18n-store'

type AgentUsagePanelProps = {
  onClose: () => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
  /** "Ir para o bloco" da aba Trocas; só foca, não abre nada. */
  onFocusNode?: (nodeId: string) => void
  /** Blocos que ainda existem, para não oferecer ir a um bloco já fechado. */
  existingNodeIds?: ReadonlySet<string>
  /** Nome de cada bloco, para a lista de quem está gastando cada conta. */
  nodeLabels?: ReadonlyMap<string, string | undefined>
  /** Abre um terminal no canvas: o "Entrar" da conta sem login. */
  onAddTerminal: (options: NewTerminalOptions) => void
}

type UsageTab = 'uso' | 'trocas' | 'custo' | 'precos' | 'resumo' | 'estatisticas'

const USAGE_TABS: ReadonlyArray<{ id: UsageTab; label: string }> = [
  { id: 'uso', get label() { return translate('painelUso.agora') } },
  { id: 'trocas', get label() { return translate('uso.trocas') } },
  { id: 'custo', get label() { return translate('uso.custo') } },
  { id: 'precos', get label() { return translate('uso.precos') } },
  { id: 'resumo', get label() { return translate('uso.resumo') } },
  { id: 'estatisticas', get label() { return translate('uso.estatisticas') } },
]

/**
 * Limites e uso no canvas: a tela comum (`UsageLimits`) mais as abas que só existem aqui. O que se
 * configura (nomes, chaves, remoção e a cadeia de troca) fica em Configurações > Contas e limites.
 */
export function AgentUsagePanel({
  onClose,
  toolsMenuOpen,
  onFocusNode,
  existingNodeIds,
  nodeLabels,
  onAddTerminal,
}: AgentUsagePanelProps) {
  const { t } = useI18n()
  const [tab, setTab] = useState<UsageTab>('uso')
  const tabsId = useId()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const manageAccounts = () => openSettings('contas-e-limites')

  return (
    <CanvasPanel
      title={t('uso.titulo')}
      icon={<Gauge size={15} />}
      onClose={onClose}
      panelId="agent-usage"
      size="lg"
      toolsMenuOpen={toolsMenuOpen}
    >
      <div className="mb-3 flex items-start gap-2">
        <div
          role="tablist"
          aria-label={t('uso.secoes')}
          className="felixo-usage-tabs min-w-0 flex-1"
          onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
            const current = USAGE_TABS.findIndex((item) => item.id === tab)
            const next = rovingIndex(current, event.key, USAGE_TABS.length)
            if (next === null) return
            event.preventDefault()
            setTab(USAGE_TABS[next].id)
            tabRefs.current[next]?.focus()
          }}
        >
          {USAGE_TABS.map((item, index) => (
            <button
              key={item.id}
              ref={(element) => {
                tabRefs.current[index] = element
              }}
              type="button"
              role="tab"
              id={`${tabsId}-tab-${item.id}`}
              aria-selected={tab === item.id}
              aria-controls={`${tabsId}-panel`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
              className="felixo-btn"
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          title={t('limites.gerenciarAjuda')}
          aria-label={t('limites.gerenciar')}
          onClick={manageAccounts}
          className="felixo-btn felixo-settings-btn px-2"
        >
          <Settings2 size={14} aria-hidden="true" />
        </button>
      </div>

      <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-tab-${tab}`}>
        {tab === 'uso' && (
          <UsageLimits
            consumerId="canvas-panel"
            nodeLabels={nodeLabels}
            onFocusNode={onFocusNode}
            onOpenLogin={onAddTerminal}
            onManageAccounts={manageAccounts}
          />
        )}
        {tab === 'trocas' && <AccountSwitchHistory onFocusNode={onFocusNode} existingNodeIds={existingNodeIds} />}
        {tab === 'custo' && <ClaudeCostTab />}
        {tab === 'precos' && <AiPricingTab />}
        {tab === 'resumo' && <AgentDailySummary />}
        {tab === 'estatisticas' && <UsageStatsTab />}
      </div>
    </CanvasPanel>
  )
}
