import { ExternalLink } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import { formatAgentUsageDate, getAgentUsageLoginTerminal, getAgentUsageStatusDetails, type AgentUsageLoginTerminal } from './agent-usage'
import { agentUsageLiveStore as store } from './agent-usage-live-store'
import { AgentUsageResetCreditsView } from './AgentUsageResetCredits'
import { AgentUsageStatusDetailsView } from './AgentUsageStatusDetails'
import { UsageMeters } from './UsageMeters'
import { OLD_AFTER_MS, type UsageAccountView } from './usage-view'

const BUTTON = 'felixo-btn felixo-settings-btn'

/** O que só interessa a quem abriu os detalhes: logins, limites por modelo, resets, fonte e o /status. */
export function UsageAccountDetails({
  view,
  now,
  onOpenLogin,
  onManageAccounts,
}: {
  view: UsageAccountView
  now: number
  onOpenLogin: (terminal: AgentUsageLoginTerminal) => void
  onManageAccounts: () => void
}) {
  const { t } = useI18n()
  const { account } = view
  const { latestSample } = account
  const sample = getAgentUsageStatusDetails(latestSample) ? latestSample : (account.lastKnownSample ?? latestSample)
  const profileLogins = account.logins.filter((login) => login.ownLogin)
  const isOrphan = account.logins.length === 0

  return (
    <div className="mt-2 flex flex-col gap-3 border-t border-white/8 pt-3 text-xs">
      {isOrphan && (
        <div>
          <p className="leading-relaxed text-zinc-400">{t('limites.semLoginAquiAjuda')}</p>
          <button
            type="button"
            className={`${BUTTON} mt-2`}
            onClick={() => {
              if (window.confirm(t('limites.tirarConfirma', { conta: view.name }))) void store.removeAccount(account.id)
            }}
          >
            {t('limites.tirar')}
          </button>
        </div>
      )}

      {(account.logins.length > 1 || account.logins.some((login) => login.loggedOut)) && (
        <section>
          <h4 className="font-medium text-zinc-200">{t('limites.loginsDaConta')}</h4>
          <ul className="mt-1.5 space-y-1">
            {account.logins.map((login) => {
              const terminal = login.loggedOut ? getAgentUsageLoginTerminal(account, login) : null
              return (
                <li key={login.id} className="flex flex-wrap items-center gap-2 text-zinc-400">
                  <span className="break-words">{login.ownLogin ? login.label : t('limites.loginSistema')}</span>
                  {login.loggedOut && <span className="text-(--color-warning)">{t('limites.loginSaiu')}</span>}
                  {terminal && (
                    <button type="button" title={t('limites.entrarAjuda')} onClick={() => onOpenLogin(terminal)} className={BUTTON}>
                      {t('limites.entrarDeNovo')}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          {profileLogins.length > 1 && (
            <p className="mt-1.5 leading-relaxed text-zinc-500">
              {t('limites.repetida', { n: profileLogins.length })}{' '}
              <button type="button" onClick={onManageAccounts} className="felixo-btn underline hover:text-zinc-100">
                {t('limites.gerenciar')}
              </button>
            </p>
          )}
        </section>
      )}

      {view.otherMeters.length > 0 && (
        <section>
          <h4 className="font-medium text-zinc-200">{t('limites.outrosLimites')}</h4>
          <UsageMeters meters={view.otherMeters} />
        </section>
      )}

      <AgentUsageResetCreditsView
        sample={sample}
        // Só com a leitura desta conta feita há pouco: usar um reset não tem volta.
        canUse={account.providerId === 'codex' && sample !== null && sample.id === latestSample?.id && sample.status === 'current' && view.measuredAt !== null && now - view.measuredAt < OLD_AFTER_MS}
        onUse={(creditId) => store.useResetCredit(account.id, creditId)}
      />

      <AgentUsageStatusDetailsView sample={sample} excludeKeys={['usageCredits']} footnote={account.providerId === 'codex' ? t('limites.contexto') : undefined} />

      {sample && (
        <p className="leading-relaxed text-zinc-500">
          {t('limites.fonte', { fonte: sample.sourceLabel })}
          {view.measuredAt !== null && ` · ${t('limites.medidoEm', { data: formatAgentUsageDate(new Date(view.measuredAt).toISOString()) })}`}
          {sample.sourceUrl && (
            <>
              {' · '}
              <a href={sample.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline hover:text-zinc-100">
                {t('limites.documentacao')}
                <ExternalLink size={11} aria-hidden="true" />
              </a>
            </>
          )}
        </p>
      )}
    </div>
  )
}
