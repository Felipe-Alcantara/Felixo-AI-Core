import type { CliType, OrchestratorSettings } from '../types/models'

const ACCESS = {
  total: {
    label: 'Acesso total',
    detail: 'Os agentes sem terminal agem sem pedir confirmação. Mude no seletor de acesso do Chat ou em Configurações → Orquestrador.',
  },
  project: {
    label: 'Editar no projeto',
    detail: 'Os agentes gravam na pasta de trabalho (sem projeto aberto, a sua pasta pessoal); o resto pede o seu sim ou é negado.',
  },
  read: {
    label: 'Só leitura',
    detail: 'Os agentes leem e respondem, sem gravar nada. O que a CLI pedir é negado.',
  },
  partial: {
    label: 'Confirma, menos o Claude',
    detail: 'Codex App Server e Gemini ACP pedem confirmação; o Claude segue com acesso total.',
  },
  asks: {
    label: 'Pede confirmação',
    detail: 'Ações sensíveis esperam o seu sim. O Codex de uma resposta só segue com acesso total.',
  },
}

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
  const access = accessOf(settings, cliType)
  const tone =
    access !== 'total' && access !== 'partial'
      ? 'border-white/10 text-zinc-400'
      : 'border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] text-(--color-warning)'

  return (
    <span role="status" title={ACCESS[access].detail} className={`rounded-full border px-2.5 py-1 text-[11px] ${tone}`}>
      {ACCESS[access].label}
    </span>
  )
}
