import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Users } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import type { CliAccount } from '../../../shared/types/cli-accounts'
import { getSharedAccountChainStore } from '../../services/account-chain-client'
import { removeAccountWithConfirmation } from '../../services/account-removal'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'

/** As sessões do GitHub têm o tópico delas. */
const PROVIDER_LABELS: Record<string, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', openia: 'Openia' }

const BOTAO = 'felixo-btn felixo-settings-btn'

/**
 * Contas das CLIs cadastradas no app: renomear, trocar a chave e remover. Criar continua no menu
 * "Agente", que já abre o terminal de login da conta nova.
 */
export function CliAccountsSection() {
  const { t } = useI18n()
  const [accounts, setAccounts] = useState<CliAccount[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    // A cadeia, logo abaixo, só recebe aviso do que muda nela: conta criada ou removida e saldo medido depois não chegavam lá.
    void getSharedAccountChainStore().refresh()
    const outcome = await resultadoDeIpc(() => window.felixo?.cliAccounts?.list(), translate('conta.contas.erroListar'))
    if (!outcome.ok) {
      setError(outcome.message)
      return
    }
    setError(null)
    setAccounts((outcome.value.accounts ?? []).filter((account) => PROVIDER_LABELS[account.providerId]))
  }, [])

  useEffect(() => {
    // O timeout tira o setState do corpo do efeito (regra do lint contra renderização em cascata).
    const timer = window.setTimeout(() => void load())
    return () => window.clearTimeout(timer)
  }, [load])

  return (
    <section aria-label={t('conta.contas.titulo')}>
      <SettingsHeader icon={Users} title={t('conta.contas.titulo')}>
        {t('conta.contas.ajuda')}
      </SettingsHeader>
      {error && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3">
          {error}
        </p>
      )}
      {!accounts && !error && (
        <p role="status" className="mt-2 text-xs text-zinc-500">
          {t('conta.contas.carregando')}
        </p>
      )}
      {accounts?.length === 0 && <p className="felixo-settings-notice mt-3 text-center">{t('conta.contas.nenhuma')}</p>}
      {accounts && accounts.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {accounts.map((account) => (
            <AccountItem key={account.id} account={account} onChanged={load} />
          ))}
        </ul>
      )}
    </section>
  )
}

function AccountItem({ account, onChanged }: { account: CliAccount; onChanged: () => Promise<void> }) {
  const { t } = useI18n()
  const [editing, setEditing] = useState<'name' | 'key' | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const guardaChave = account.providerId === 'openia' || Boolean(account.authKind)

  const edit = (mode: 'name' | 'key') => {
    setError(null)
    setDraft(mode === 'name' ? account.label : '')
    setEditing(mode)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const outcome = await resultadoDeIpc(
      () =>
        editing === 'name'
          ? window.felixo?.cliAccounts?.rename({ accountId: account.id, label: draft })
          : window.felixo?.cliAccounts?.setSecret({ accountId: account.id, secret: draft }),
      editing === 'name' ? translate('conta.contas.erroRenomear') : translate('conta.contas.erroChave'),
    )
    setBusy(false)
    if (!outcome.ok) {
      setError(outcome.message)
      return
    }
    setError(null)
    setEditing(null)
    setDraft('')
    await onChanged()
  }

  async function remove() {
    const bridge = window.felixo?.cliAccounts
    if (!bridge) return
    setBusy(true)
    setError(null)
    try {
      const result = await removeAccountWithConfirmation({
        accountLabel: account.label,
        remove: (options) => bridge.remove(account.id, options),
        confirm: (message) => window.confirm(message),
      })
      if (result.status === 'failed') setError(result.message)
      if (result.status === 'removed') await onChanged()
    } catch {
      setError(translate('conta.remover.falha'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="felixo-settings-item py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-xs text-zinc-100">
          <span className="font-medium break-all">{account.label}</span>
          <span className="ml-2 text-xs text-zinc-500">
            {PROVIDER_LABELS[account.providerId]}
            {guardaChave && (account.secretConfigured ? t('conta.contas.chaveGuardada') : t('conta.contas.semChave'))}
          </span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={BOTAO} disabled={busy} onClick={() => edit('name')}>
            {t('conta.contas.renomear')}
          </button>
          {guardaChave && (
            <button type="button" className={BOTAO} disabled={busy} onClick={() => edit('key')}>
              {t('conta.contas.trocarChave')}
            </button>
          )}
          <button type="button" className={`${BOTAO} felixo-settings-btn-danger`} disabled={busy} onClick={() => void remove()}>
            {t('conta.contas.remover')}
          </button>
        </div>
      </div>

      {editing && (
        <form onSubmit={(event) => void save(event)} className="mt-2 flex flex-wrap items-center gap-1.5">
          <input
            // O campo nasce de um clique da própria pessoa: o foco vai para ele.
            autoFocus
            type={editing === 'key' ? 'password' : 'text'}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={editing === 'key' ? 4096 : 60}
            autoComplete="off"
            spellCheck={false}
            aria-label={editing === 'key' ? t('conta.contas.novaChave', { conta: account.label }) : t('conta.contas.novoNome', { conta: account.label })}
            className="felixo-control min-w-0 flex-1 text-xs"
          />
          <button type="submit" className={`${BOTAO} felixo-settings-btn-primary`} disabled={busy || !draft.trim()}>
            {t('conta.salvar')}
          </button>
          <button type="button" className={BOTAO} disabled={busy} onClick={() => setEditing(null)}>
            {t('conta.cancelar')}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-theme-error">
          {error}
        </p>
      )}
    </li>
  )
}
