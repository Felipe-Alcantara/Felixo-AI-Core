import { useCallback, useEffect, useId, useState } from 'react'
import { FolderOpen, Plus, RefreshCw, Smartphone, TerminalSquare, X } from 'lucide-react'
import { loadAgentsFullAccess } from '../canvas/services/agents-full-access-preference'
import { requestTerminalOnCanvas } from '../canvas/services/pending-terminal'
import { useI18n } from '../i18n/useI18n'
import { FelixoToggle } from '../shared/components/FelixoToggle'
import { resultadoDeIpc } from '../shared/ipc/ipc-result'
import type { CliAccount } from '../shared/types/cli-accounts'
import type { PhoneFolder, PhoneSessionsChange, PhoneSessionsPatch, PhoneSessionsStatus } from '../shared/types/phone-sessions'
import { closeSettings } from './settings-events'
import { SettingsHeader } from './SettingsSection'

const BUTTON = 'felixo-btn felixo-settings-btn'
const ROW = 'flex flex-wrap items-center gap-2 rounded-sm border border-(--color-border) px-3 py-2 text-xs'

/**
 * Sessões do celular (`electron/services/phone-sessions/`): a chave, a conta e as pastas em que o **+** do app
 * do Claude pode começar conversa. O processo principal confere tudo e pergunta antes de encerrar conversa aberta.
 */
export function PhoneSessionsSection() {
  const { t } = useI18n()
  const accountFieldId = useId()
  const [status, setStatus] = useState<PhoneSessionsStatus | null>(null)
  const [accounts, setAccounts] = useState<CliAccount[]>([])
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.phoneSessions

  const read = useCallback(
    () =>
      resultadoDeIpc(() => bridge?.status(), t('config.celular.erroLer')).then((result) => {
        if (result.ok && result.value.ok) setStatus(result.value)
        else setFailure(result.ok ? t('config.celular.erroLer') : result.message)
      }),
    [bridge, t],
  )

  useEffect(() => {
    void read()
    return bridge?.onChanged(() => void read())
  }, [bridge, read])

  useEffect(() => {
    void window.felixo?.cliAccounts
      ?.list('claude')
      .then((result) => result?.ok && setAccounts((result.accounts ?? []).filter((account) => account.authKind !== 'api-key')))
      .catch(() => {
        // Sem a lista, só o Login do sistema fica disponível.
      })
  }, [])

  async function run(action: () => Promise<PhoneSessionsChange> | undefined) {
    setFailure('')
    setBusy(true)
    const result = await resultadoDeIpc(action, t('config.celular.erroMudar'))
    if (!result.ok) setFailure(result.message)
    await read()
    setBusy(false)
  }
  const configure = (patch: PhoneSessionsPatch) => void run(() => bridge?.configure(patch))

  function answerInTerminal(folder: PhoneFolder) {
    requestTerminalOnCanvas({
      command: 'claude',
      args: folder.terminalArgs,
      cwd: folder.path,
      accountId: status?.accountId ?? undefined,
      providerId: 'claude',
      label: t('config.reg.sessoes-do-celular.rotulo'),
      // Sem o contexto que os agentes recebem ao abrir: ele cairia digitado dentro da pergunta.
      launchMode: 'launcher',
    })
    closeSettings()
  }

  const title = t('config.reg.sessoes-do-celular.rotulo')
  const projects = (total: number) => (total === 1 ? t('config.celular.projetos.um') : t('config.celular.projetos.varios', { total }))

  return (
    <section>
      <SettingsHeader
        icon={Smartphone}
        title={title}
        action={
          <FelixoToggle
            checked={status?.enabled === true}
            disabled={!status || busy}
            label={title}
            onChange={(enabled) => configure(enabled ? { enabled, fullAccess: loadAgentsFullAccess() } : { enabled })}
          />
        }
      >
        {t('config.celular.ajuda')}
      </SettingsHeader>

      {failure && (
        <p role="alert" data-tone="warn" className="felixo-settings-notice mt-3">
          {failure}
        </p>
      )}

      {status?.enabled && (
        <div className="mt-3 flex flex-col gap-3">
          {!status.versionOk && (
            <p role="alert" data-tone="warn" className="felixo-settings-notice">
              {status.version
                ? t('config.celular.versaoAntiga', { minima: status.minimumVersion, instalada: status.version })
                : t('config.celular.semClaude', { minima: status.minimumVersion })}
            </p>
          )}

          <div>
            <label htmlFor={accountFieldId} className="felixo-field-label">
              {t('config.celular.conta')}
            </label>
            <select
              id={accountFieldId}
              value={status.accountId ?? ''}
              disabled={busy}
              onChange={(event) => configure({ accountId: event.target.value || null })}
              className="felixo-control w-full text-xs"
            >
              <option value="">{t('agentes.conta.loginSistema')}</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-zinc-400">{t('config.celular.contaAjuda')}</p>
          </div>

          <div>
            <h4 className="felixo-field-label">{t('config.celular.pastas')}</h4>
            <p className="text-xs text-zinc-400">{t('config.celular.pastasAjuda')}</p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {status.folders.map((folder) => (
                <li key={folder.path} className={ROW}>
                  <FolderDetails folder={folder} projects={projects(folder.projects)} versionOk={status.versionOk} />
                  {folder.terminalArgs && (
                    <button type="button" className={BUTTON} onClick={() => answerInTerminal(folder)}>
                      <TerminalSquare size={13} aria-hidden="true" /> {t('config.celular.responder')}
                    </button>
                  )}
                  {(folder.state === 'blocked' || folder.state === 'retrying') && (
                    <button type="button" className={BUTTON} onClick={() => void bridge?.retry(folder.path)}>
                      <RefreshCw size={13} aria-hidden="true" /> {t('config.celular.tentar')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="felixo-btn-icon"
                    disabled={busy}
                    aria-label={t('config.celular.remover', { pasta: folder.path })}
                    onClick={() => configure({ removeFolder: folder.path })}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
              {status.suggestions.map((folder) => (
                <li key={folder.path} className={`${ROW} border-dashed`}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={folder.path}>{folder.path}</span>
                    <span className="text-zinc-400">{projects(folder.projects)}</span>
                  </span>
                  <button
                    type="button"
                    className={BUTTON}
                    disabled={busy}
                    aria-label={t('config.celular.adicionar', { pasta: folder.path })}
                    onClick={() => configure({ addFolder: folder.path })}
                  >
                    <Plus size={13} aria-hidden="true" /> {t('config.celular.adicionarCurto')}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className={`${BUTTON} mt-2`} disabled={busy} onClick={() => void run(() => bridge?.pickFolder())}>
              <FolderOpen size={13} aria-hidden="true" /> {t('config.celular.escolher')}
            </button>
          </div>

          <p data-tone={status.fullAccess ? 'warn' : undefined} className="felixo-settings-notice">
            {status.fullAccess ? t('config.celular.comAcessoTotal') : t('config.celular.semAcessoTotal')}
          </p>
          <p className="text-xs text-zinc-400">{t('config.celular.bateria')}</p>
        </div>
      )}
    </section>
  )
}

function FolderDetails({ folder, projects, versionOk }: { folder: PhoneFolder; projects: string; versionOk: boolean }) {
  const { t } = useI18n()
  const problem =
    folder.reason === 'trust' || folder.reason === 'consent' || folder.reason === 'login' || folder.reason === 'settings'
      ? t(`config.celular.motivo.${folder.reason}`)
      : folder.message
  const facts = [
    projects,
    ...(versionOk ? [t(`config.celular.estado.${folder.state}`)] : []),
    ...(folder.memoryMb ? [t('config.celular.memoria', { mb: folder.memoryMb })] : []),
    ...(folder.open ? [folder.open === 1 ? t('config.celular.abertas.um') : t('config.celular.abertas.varios', { total: folder.open })] : []),
  ]
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate" title={folder.path}>{folder.path}</span>
      <span className="text-zinc-400">{facts.join(' · ')}</span>
      {folder.accessPending && <span className="block text-zinc-400">{t('config.celular.acessoDepois')}</span>}
      {(folder.state === 'blocked' || folder.state === 'retrying') && problem && (
        <span role="alert" className="block text-(--color-warning)">{problem}</span>
      )}
    </span>
  )
}
