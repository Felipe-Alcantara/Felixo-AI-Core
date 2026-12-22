import { useState } from 'react'
import { ShieldCheck, X } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { useWebviewProfiles } from '../../hooks/useWebviewProfiles'
import { useWebviewSitePermissions } from '../../hooks/useWebviewSitePermissions'
import { DEFAULT_WEBVIEW_PROFILE } from '../../services/webview-profile'
import { displayOrigin, groupSitePermissions } from '../../services/webview-site-permissions'
import { useI18n } from '../../../i18n/useI18n'

/**
 * Permissões que a pessoa respondeu aos sites dos blocos Página Web, de todos
 * os perfis do navegador. Revogar uma faz o site perguntar de novo da próxima
 * vez. O menu do perfil, no bloco, mostra as do perfil daquele bloco.
 */
export function WebviewSitePermissionsSection() {
  const { t } = useI18n()
  const { decisions, revoke } = useWebviewSitePermissions()
  const { profiles } = useWebviewProfiles()
  const [error, setError] = useState<string | null>(null)
  const sites = groupSitePermissions(decisions)
  const profileName = (id: string) =>
    id === 'default' ? DEFAULT_WEBVIEW_PROFILE.name : (profiles.find((profile) => profile.id === id)?.name ?? id)

  async function handleRevoke(params: { profileId: string; origin: string; permission: string }) {
    setError(await revoke(params))
  }

  return (
    <section>
      <SettingsHeader icon={ShieldCheck} title={t('permissoes.titulo')}>
        {t('permissoes.ajuda')}
      </SettingsHeader>
      {sites.length === 0 ? (
        <p className="felixo-settings-notice mt-3 text-center">{t('permissoes.nenhuma')}</p>
      ) : (
        <ul className="mt-3 space-y-2" aria-label={t('permissoes.lista')}>
          {sites.map((site) => (
            <li key={`${site.profileId} ${site.origin}`} className="felixo-settings-item">
              <p className="text-xs font-medium text-zinc-100">
                {displayOrigin(site.origin)}{' '}
                <span className="font-normal text-zinc-500">{t('permissoes.perfil')}{profileName(site.profileId)}</span>
              </p>
              <ul className="mt-2 space-y-1.5">
                {site.items.map((item) => (
                  <li key={item.permission} className="flex items-center gap-2 text-xs text-zinc-400">
                    <span data-tone={item.decision === 'granted' ? 'ok' : 'warn'} className="felixo-settings-pill">
                      {item.decision === 'granted' ? t('permissoes.permitido') : t('permissoes.negado')}
                    </span>
                    <span className="min-w-0 flex-1 break-words">{item.label}</span>
                    <button
                      type="button"
                      onClick={() => void handleRevoke({ profileId: site.profileId, origin: site.origin, permission: item.permission })}
                      aria-label={t('permissoes.revogarDe', { v1: displayOrigin(site.origin), label: item.label })}
                      title={t('permissoes.revogarDica')}
                      className="felixo-btn felixo-settings-btn"
                    >
                      <X size={12} aria-hidden="true" />
                      {t('permissoes.revogar')}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3">
          {error}
        </p>
      )}
    </section>
  )
}
