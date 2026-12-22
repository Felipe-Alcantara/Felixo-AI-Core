import { useI18n } from '../../i18n/useI18n'
import type { CliType, OrchestratorSettings } from '../types/models'

const ACCESS = {
  total: { label: 'acesso.total', detail: 'acesso.totalDetalhe' },
  project: { label: 'acesso.projeto', detail: 'acesso.projetoDetalhe' },
  read: { label: 'acesso.leitura', detail: 'acesso.leituraDetalhe' },
  partial: { label: 'acesso.parcial', detail: 'acesso.parcialDetalhe' },
  asks: { label: 'acesso.pede', detail: 'acesso.pedeDetalhe' },
} as const

/** Espelha `confirmsSensitiveActions` do processo principal. Sem `cliType`, resume todos os agentes. */
function accessOf(settings: OrchestratorSettings, cliType?: CliType): keyof typeof ACCESS {
  if (settings.accessLevel !== 'total') return settings.accessLevel
  if (!settings.requireConfirmationForSensitiveActions) return 'total'
  const claude = settings.requireConfirmationForClaude
  if (!cliType) return claude ? 'asks' : 'partial'
  if (cliType === 'claude') return claude ? 'asks' : 'total'
  return cliType === 'codex-app-server' || cliType === 'gemini-acp' ? 'asks' : 'total'
}

/** Selo do modo de permissão ativo, nos cabeçalhos do Chat e do Orquestrador. */
export function AgentAccessBadge({ settings, cliType }: { settings: OrchestratorSettings; cliType?: CliType }) {
  const { t } = useI18n()
  const access = accessOf(settings, cliType)
  const tone =
    access !== 'total' && access !== 'partial'
      ? 'border-white/10 text-zinc-400'
      : 'border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] text-(--color-warning)'

  return (
    <span role="status" title={t(ACCESS[access].detail)} className={`rounded-full border px-2.5 py-1 text-[11px] ${tone}`}>
      {t(ACCESS[access].label)}
    </span>
  )
}
