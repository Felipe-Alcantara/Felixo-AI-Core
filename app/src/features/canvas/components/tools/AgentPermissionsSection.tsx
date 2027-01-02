import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'

import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { useI18n } from '../../../i18n/useI18n'
import { agentActionLabel, agentKindName, setAgentPermission } from '../../services/agent-permissions'
import type { AgentKind, AgentPermissions } from '../../types'

/**
 * O que cada tipo de agente pode fazer dentro do app sem perguntar: ver, liberar, "liberar tudo" e
 * voltar atrás. Quem guarda e confere é o processo principal (`agent-permissions.cjs`).
 */
export function AgentPermissionsSection() {
  const { t } = useI18n()
  const [permissions, setPermissions] = useState<AgentPermissions | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    void resultadoDeIpc(() => window.felixo?.agentPermissions?.list(), t('semPerguntar.falhaLer')).then((result) => {
      if (!mounted) return
      if (result.ok) setPermissions(result.value.permissoes ?? null)
      else setError(result.message)
    })
    // Também muda por fora daqui, no "Sempre permitir" de um cartão.
    const unsubscribe = window.felixo?.agentPermissions?.onChanged(setPermissions)
    return () => {
      mounted = false
      unsubscribe?.()
    }
  }, [t])

  async function change(agente: AgentKind, acoes: string[], liberar: boolean) {
    const result = await setAgentPermission(agente, acoes, liberar)
    setError(result.ok ? null : result.message)
    if (result.ok && result.value.permissoes) setPermissions(result.value.permissoes)
  }

  const granted = permissions?.agentes.filter(({ liberadas }) => liberadas.length > 0) ?? []

  return (
    <section>
      <SettingsHeader
        icon={ShieldCheck}
        title={t('semPerguntar.titulo')}
        action={
          granted.length > 0 && (
            <button
              type="button"
              onClick={() => void Promise.all(granted.map(({ agente, liberadas }) => change(agente, liberadas, false)))}
              className="felixo-btn rounded-sm border border-white/10 px-2.5 py-1.5 text-xs"
            >
              {t('semPerguntar.voltarTudo')}
            </button>
          )
        }
      >
        {t('semPerguntar.ajuda')}
      </SettingsHeader>

      {error && (
        <p role="alert" className="mt-2 text-xs text-red-400">
          {error}
        </p>
      )}
      {permissions?.aguardando && (
        <p role="status" className="mt-2 text-xs text-(--color-warning)">{t('semPerguntar.aguardando')}</p>
      )}
      {permissions && !permissions.persistente && (
        <p className="mt-2 text-xs text-(--color-warning)">{t('semPerguntar.soAgora')}</p>
      )}

      {permissions?.agentes.map(({ agente, liberadas, antes }) => {
        const nome = agentKindName(agente)
        const tudo = permissions.acoes.every((acao) => liberadas.includes(acao))
        // As contas do GitHub liberadas uma a uma pelo cartão entram depois das ações fixas.
        const acoes = [...permissions.acoes, ...liberadas.filter((acao) => !permissions.acoes.includes(acao))]
        return (
          <details key={agente} data-agent-permissions={agente} className="mt-2 rounded-md border border-white/8 px-3 py-2 text-xs">
            <summary className="cursor-pointer">
              <span className="font-medium">{nome}</span>
              <span className="ml-2 opacity-70">
                {tudo
                  ? t('semPerguntar.estado.tudo')
                  : liberadas.length > 0
                    ? t('semPerguntar.estado.parte', { total: liberadas.length })
                    : t('semPerguntar.estado.pergunta')}
              </span>
            </summary>
            <div className="mt-2 flex items-center justify-between gap-3 border-b border-white/8 pb-2 font-medium">
              <span>{t('semPerguntar.liberarTudo')}</span>
              <FelixoToggle
                checked={tudo}
                // Desligar devolve o que a pessoa tinha escolhido antes de liberar tudo.
                onChange={(liberar) => void change(agente, liberar ? permissions.acoes : liberadas.filter((acao) => !antes.includes(acao)), liberar)}
                label={t('semPerguntar.liberarTudoDe', { agente: nome })}
              />
            </div>
            {acoes.map((acao) => (
              <div key={acao} className="mt-2 flex items-center justify-between gap-3">
                <span>{agentActionLabel(acao)}</span>
                <FelixoToggle
                  checked={liberadas.includes(acao)}
                  onChange={(liberar) => void change(agente, [acao], liberar)}
                  label={`${nome}: ${agentActionLabel(acao)}`}
                />
              </div>
            ))}
          </details>
        )
      })}

      <p className="mt-2 text-xs opacity-70">{t('semPerguntar.sempreConfirma')}</p>
    </section>
  )
}
