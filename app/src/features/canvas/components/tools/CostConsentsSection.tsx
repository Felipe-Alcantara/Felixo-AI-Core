import { useEffect, useState } from 'react'
import { BadgeDollarSign } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { costConsent } from '../../services/usage-cost-consent'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

/** A chave é `recurso:destino` (usage-cost-consent.ts); aqui vira uma frase. */
function describeConsent(key: string, accountNames: ReadonlyMap<string, string>): string {
  const separator = key.indexOf(':')
  const target = key.slice(separator + 1)
  switch (key.slice(0, separator)) {
    case 'imagem':
      return translate('custos.imagem', { target })
    case 'ditado': {
      const [url, model] = target.split(' ')
      return translate('custos.ditado', { model, url })
    }
    case 'claude-api':
      return translate('custos.api', { v1: accountNames.get(target) ?? translate('custos.contaRemovida') })
    default:
      return key
  }
}

/** O que a pessoa mandou "não perguntar de novo" antes de gastar, com o desfazer de cada um. */
export function CostConsentsSection() {
  const { t } = useI18n()
  const [keys, setKeys] = useState(() => costConsent.list())
  const [accountNames, setAccountNames] = useState<ReadonlyMap<string, string>>(new Map())

  useEffect(() => {
    let cancelled = false
    // Sem a lista de contas o texto só perde o nome: o desfazer continua funcionando.
    window.felixo?.cliAccounts
      ?.list('claude')
      .then((result) => {
        if (!cancelled) setAccountNames(new Map((result.accounts ?? []).map((account) => [account.id, account.label])))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <section aria-label={t('custos.desligados')}>
      <SettingsHeader icon={BadgeDollarSign} title={t('custos.desligados')}>
        {keys.length === 0
          ? t('custos.nenhum')
          : t('custos.semPerguntar')}
      </SettingsHeader>
      {keys.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {keys.map((key) => (
            <li key={key} className="felixo-settings-item flex items-center justify-between gap-3">
              <span className="min-w-0 text-xs break-all text-zinc-200">{describeConsent(key, accountNames)}</span>
              <button
                type="button"
                onClick={() => {
                  costConsent.forget(key)
                  setKeys(costConsent.list())
                }}
                className="felixo-btn felixo-settings-btn"
              >
                {t('custos.voltar')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
