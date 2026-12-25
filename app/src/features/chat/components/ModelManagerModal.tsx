import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import {
  CheckCircle2,
  Download,
  FilePlus,
  FolderOpen,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Stethoscope,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import type { Model, ModelFileSelection } from '../types'
import {
  areModelsEquivalent,
  createModelId,
  detectModelCliType,
  preferModelForDedupe,
} from '../services/model-storage'
import {
  describeSwitchImpact,
  formatAccountIdentity,
  formatSessionLabel,
  type OfficialCliAccountSession,
  type OfficialCliAccountStatus,
} from '../services/official-cli-account'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'
import { indexCliDiagnoses, shouldOfferCliInstall } from '../../setup/cli-diagnosis'
import {
  CliDiagnosisFooter,
  CliDiagnosisLine,
  CliDiagnosisList,
} from '../../setup/CliDiagnosisView'
import { useCliDiagnosis } from '../../setup/useCliDiagnosis'
import { OpeniaOutdatedNotice } from '../../setup/OpeniaOutdatedNotice'
import { ExitPresence } from '../../shared/components/ExitPresence'

type ModelManagerModalProps = {
  isOpen: boolean
  models: Model[]
  onClose: () => void
  onAddModel: (model: Model) => void
  onClearModels: () => void
  onRemoveModel: (model: Model) => void
}

type OfficialCliCatalogItem = {
  id: string
  name: string
  provider: string
  command: string
  detected: boolean
  version?: string | null
  minimumVersion?: string | null
  outdated?: boolean
  path?: string | null
  error?: string | null
  installCommand: string
  loginCommand: string
  statusCommand?: string
  switchAccountCommand?: string
  supportsAccountSwitch?: boolean
  isLauncher?: boolean
  sourceOfTruth?: string
  modelSelection?: string
  installRequiresConfirmation?: boolean
  installUrl: string
  authUrl: string
  models: Model[]
}

/**
 * Troca de conta pendente de confirmação.
 *
 * A operação só existe depois que o usuário viu o que ela afeta: qual conta
 * está autenticada agora e quais terminais do canvas rodam esta CLI. Enquanto
 * este objeto existe, nenhum logout foi executado.
 */
type PendingAccountSwitch = {
  cli: OfficialCliCatalogItem
  status: OfficialCliAccountStatus
  sessions: OfficialCliAccountSession[]
}

export function ModelManagerModal({
  isOpen,
  models,
  onClose,
  onAddModel,
  onClearModels,
  onRemoveModel,
}: ModelManagerModalProps) {
  useI18n() // os textos vêm de translate(); isto redesenha ao trocar o idioma
  const dialog = useResizableDialog('model-manager')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const commandInputRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [formName, setFormName] = useState('')
  const [formSource, setFormSource] = useState('')
  const [formCommand, setFormCommand] = useState('')
  const [officialClis, setOfficialClis] = useState<OfficialCliCatalogItem[]>([])
  const [isLoadingOfficialClis, setIsLoadingOfficialClis] = useState(false)
  const [busyOfficialCliId, setBusyOfficialCliId] = useState<string | null>(null)
  const [installingCliId, setInstallingCliId] = useState<string | null>(null)
  const [accountStatuses, setAccountStatuses] = useState<
    Record<string, OfficialCliAccountStatus>
  >({})
  const [pendingSwitch, setPendingSwitch] =
    useState<PendingAccountSwitch | null>(null)
  const cliDiagnosis = useCliDiagnosis()
  const { reset: resetCliDiagnosis } = cliDiagnosis

  /**
   * Fecha a tela descartando a confirmação pendente e o diagnóstico.
   *
   * Uma confirmação de logout não sobrevive ao fechamento: reabrir o
   * gerenciador não deve ressuscitar um "confirmar" que a pessoa deixou para
   * trás. O diagnóstico é uma fotografia do momento em que foi pedido e, pelo
   * mesmo motivo, não volta com a tela.
   */
  const closeManager = useCallback(() => {
    setPendingSwitch(null)
    resetCliDiagnosis()
    onClose()
  }, [onClose, resetCliDiagnosis])

  const loadOfficialCatalog = useCallback(async () => {
    if (!window.felixo?.cli?.listOfficial) {
      setOfficialClis([])
      return
    }

    setIsLoadingOfficialClis(true)

    try {
      const result = await window.felixo.cli.listOfficial()

      if (!result.ok) {
        setStatus(result.message ?? translate('cli.falhaDetectar'))
        return
      }

      setOfficialClis(Array.isArray(result.clis) ? result.clis : [])
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : translate('cli.falhaDetectar'),
      )
    } finally {
      setIsLoadingOfficialClis(false)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) {
      return
    }

    const timer = window.setTimeout(() => {
      void loadOfficialCatalog()
    }, 0)

    return () => window.clearTimeout(timer)
  }, [isOpen, loadOfficialCatalog])

  useEffect(() => {
    if (!isOpen) return
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') closeManager()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [isOpen, closeManager])

  if (!isOpen) {
    return <ExitPresence>{null}</ExitPresence>
  }

  const cliDiagnosesById = indexCliDiagnoses(cliDiagnosis.state.report)

  /**
   * Refaz a detecção e, se o diagnóstico estiver na tela, ele também: um
   * diagnóstico de antes da instalação ao lado da detecção de depois diria
   * duas coisas diferentes sobre a mesma CLI.
   */
  async function refreshOfficialDetection() {
    if (cliDiagnosis.active) {
      cliDiagnosis.run()
    }

    await loadOfficialCatalog()
  }

  async function installOfficialCli(cli: OfficialCliCatalogItem) {
    if (!cli.isLauncher && getMissingOfficialModels(cli.models, models).length === 0) {
      setStatus(translate('cli.jaImportadaNome', { nome: cli.name }))
      return
    }

    if (!window.felixo?.cli?.installOfficial) {
      setStatus(translate('cli.soDesktop'))
      return
    }

    const confirmed = cli.installRequiresConfirmation
      ? window.confirm(
          translate('cli.confirmarInstalacao', { nome: cli.name, url: String(cli.installUrl) }),
        )
      : true

    if (!confirmed) {
      setStatus(translate('cli.instalacaoCancelada', { nome: cli.name }))
      return
    }

    setBusyOfficialCliId(cli.id)
    setInstallingCliId(cli.id)
    setStatus(translate('cli.instalando', { nome: cli.name }))

    try {
      const result = await window.felixo.cli.installOfficial({
        id: cli.id,
        confirmed,
      })

      if (!result.ok) {
        setStatus(result.message ?? translate('cli.falhaInstalar', { nome: cli.name }))
        return
      }

      if (result.cli && !result.cli.detected) {
        setStatus(
          translate('cli.semPath', { nome: cli.name }),
        )
        await refreshOfficialDetection()
        return
      }

      // Python deste sistema bloqueia pip fora de venv (PEP 668); a instalação
      // repetiu sozinha com --break-system-packages — vale dizer isso em vez
      // de esconder que precisou de uma segunda tentativa.
      const notaPep668 = result.retriedWithBreakSystemPackages
        ? translate('cli.notaPython')
        : ''
      // A conexão caiu no meio e o instalador repetiu sozinho até funcionar.
      const notaRede = result.networkRetries
        ? translate('cli.notaRede')
        : ''
      const notas = `${notaPep668}${notaRede}`

      if (cli.isLauncher) {
        setStatus(
          translate('cli.instaladoLauncher', { nome: cli.name, notas }),
        )
      } else {
        importOfficialModels(result.models ?? cli.models)
        setStatus(translate('cli.instaladoImportado', { nome: cli.name, notas }))
      }
      await refreshOfficialDetection()
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : translate('cli.falhaInstalar', { nome: cli.name }),
      )
    } finally {
      setBusyOfficialCliId(null)
      setInstallingCliId(null)
    }
  }

  /** Só pede o cancelamento; o resultado da própria instalação diz como terminou. */
  async function cancelOfficialCliInstall(cli: OfficialCliCatalogItem) {
    setStatus(translate('cli.cancelando', { nome: cli.name }))
    await window.felixo?.cli?.cancelInstallOfficial?.({ id: cli.id })
  }

  async function openOfficialLogin(cli: OfficialCliCatalogItem) {
    if (!window.felixo?.cli?.openOfficialLogin) {
      setStatus(translate('cli.abraTerminal', { comando: String(cli.loginCommand) }))
      return
    }

    setBusyOfficialCliId(cli.id)

    try {
      const result = await window.felixo.cli.openOfficialLogin({ id: cli.id })

      if (!result.ok) {
        setStatus(
          result.manualCommand
            ? translate('cli.comandoManual', { mensagem: String(result.message), comando: result.manualCommand })
            : result.message ?? translate('cli.falhaLogin', { nome: cli.name }),
        )
        return
      }

      setStatus(result.message ?? translate('cli.loginAberto', { nome: cli.name }))
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : translate('cli.falhaLogin', { nome: cli.name }),
      )
    } finally {
      setBusyOfficialCliId(null)
    }
  }

  async function checkOfficialAccountStatus(cli: OfficialCliCatalogItem) {
    const status = await readOfficialAccountStatus(cli)

    if (status) {
      setStatus(formatAccountIdentity(cli.name, status))
    }
  }

  /**
   * Lê o estado de conta e guarda para exibição, sem decidir nada por conta
   * própria. Devolve `null` quando a consulta falhou — quem chamou já viu a
   * mensagem de erro e não deve seguir tratando isso como "desconectado".
   */
  async function readOfficialAccountStatus(
    cli: OfficialCliCatalogItem,
  ): Promise<OfficialCliAccountStatus | null> {
    if (!window.felixo?.cli?.getOfficialAccountStatus) {
      setStatus(
        translate('cli.rodeStatus', { comando: cli.statusCommand ?? `${cli.command} login status` }),
      )
      return null
    }

    setBusyOfficialCliId(cli.id)

    try {
      const result = await window.felixo.cli.getOfficialAccountStatus({
        id: cli.id,
      })

      if (!result.ok) {
        setStatus(result.message ?? translate('cli.falhaConta', { nome: cli.name }))
        return null
      }

      setAccountStatuses((current) => ({ ...current, [cli.id]: result }))
      return result
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : translate('cli.falhaConta', { nome: cli.name }),
      )
      return null
    } finally {
      setBusyOfficialCliId(null)
    }
  }

  /**
   * Primeiro passo da troca: reunir o que a decisão exige e mostrar.
   *
   * Nada é desconectado aqui. O logout só acontece em
   * `confirmOfficialAccountSwitch`, depois que a pessoa viu a conta atual e os
   * terminais que rodam esta CLI.
   */
  async function requestOfficialAccountSwitch(cli: OfficialCliCatalogItem) {
    if (!window.felixo?.cli?.switchOfficialAccount) {
      setStatus(
        translate('cli.rodeTroca', { sair: cli.switchAccountCommand ?? `${cli.command} logout`, entrar: String(cli.loginCommand) }),
      )
      return
    }

    setBusyOfficialCliId(cli.id)

    try {
      const sessionsResult =
        await window.felixo.cli.getOfficialAccountSessions?.({ id: cli.id })

      setPendingSwitch({
        cli,
        status: accountStatuses[cli.id] ?? {},
        sessions: sessionsResult?.sessions ?? [],
      })
      setStatus(null)
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : translate('cli.falhaPrepararTroca', { nome: cli.name }),
      )
    } finally {
      setBusyOfficialCliId(null)
    }

    // O estado da conta é lido depois do painel aparecer: a confirmação não
    // depende dele, e uma CLI lenta para responder não deve atrasar a tela.
    const status = await readOfficialAccountStatus(cli)

    if (status) {
      setPendingSwitch((current) =>
        current?.cli.id === cli.id ? { ...current, status } : current,
      )
    }
  }

  async function confirmOfficialAccountSwitch(pending: PendingAccountSwitch) {
    const { cli } = pending

    if (!window.felixo?.cli?.switchOfficialAccount) {
      return
    }

    setBusyOfficialCliId(cli.id)
    setStatus(translate('cli.desconectando', { nome: cli.name }))

    try {
      const result = await window.felixo.cli.switchOfficialAccount({
        id: cli.id,
        confirmed: true,
      })

      if (!result.ok) {
        setStatus(
          result.manualCommand
            ? translate('cli.comandoManual', { mensagem: String(result.message), comando: result.manualCommand })
            : result.message ?? translate('cli.falhaTrocar', { nome: cli.name }),
        )
        return
      }

      setPendingSwitch(null)
      setAccountStatuses((current) => {
        const remaining = { ...current }
        delete remaining[cli.id]
        return remaining
      })
      setStatus(buildSwitchDoneMessage(pending, result.message))
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : translate('cli.falhaTrocar', { nome: cli.name }),
      )
    } finally {
      setBusyOfficialCliId(null)
    }
  }

  function importOfficialModels(officialModels: Model[]) {
    const missingModels = getMissingOfficialModels(officialModels, models)

    for (const model of missingModels) {
      onAddModel(model)
    }

    if (missingModels.length === 0) {
      setStatus(translate('cli.jaImportadas'))
      return
    }

    setStatus(
      missingModels.length === 1
        ? translate('cli.modeloImportado', { nome: missingModels[0].name })
        : translate('cli.modelosImportados', { total: missingModels.length }),
    )
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) {
      return
    }

    const selection = await createSelectionFromBrowserFile(file)
    setFormCommand(selection.command)
    if (!formName.trim()) setFormName(selection.name)
    if (!formSource.trim()) setFormSource(selection.source)
    setStatus(
      translate('cli.scriptSelecionado'),
    )
  }

  function removeModel(model: Model) {
    onRemoveModel(model)
    setStatus(translate('cli.modeloExcluido', { nome: model.name }))
  }

  function clearModels() {
    onClearModels()
    setStatus(translate('cli.todosExcluidos'))
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const command = formCommand.trim()
    const source = formSource.trim()
    const rawName = formName.trim()
    const name = rawName || inferModelName('', getFileNameFromCommand(command))

    if (!command) {
      setStatus(translate('cli.informeComando'))
      commandInputRef.current?.focus()
      return
    }

    const nextModel = {
      id: createModelId(name),
      name,
      source: source || translate('cli.instaladaNoSistema'),
      command,
      cliType: detectModelCliType({
        command,
        name,
        source: source || translate('cli.instaladaNoSistema'),
      }),
    }
    const existingModel = models.find((model) =>
      areModelsEquivalent(model, nextModel),
    )

    if (
      existingModel &&
      preferModelForDedupe(existingModel, nextModel) === existingModel
    ) {
      setStatus(translate('cli.modeloJaImportado', { nome: existingModel.name }))
      return
    }

    onAddModel(nextModel)

    setFormName('')
    setFormSource('')
    setFormCommand('')
    setStatus(null)
  }

  return (
    <ExitPresence>
      <div
        className="felixo-anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-xs"
        onClick={closeManager}
      >
        <section
          {...dialog.frameProps}
          className="felixo-anim-dialog-in relative flex max-h-[85vh] w-full max-w-[480px] flex-col rounded-3xl border border-white/10 bg-(--color-panel) shadow-shell"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="flex items-center justify-between border-b border-white/8 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                {translate('cli.gerenciar')}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                {translate('cli.ajuda')}
              </p>
            </div>

            <button
              type="button"
              title={translate('comum.fechar')}
              onClick={closeManager}
              className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
            >
              <X size={16} aria-hidden="true" />
              <span className="sr-only">{translate('comum.fechar')}</span>
            </button>
          </header>

          <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <div className="mb-2 flex items-center justify-between gap-3 text-xs font-medium text-zinc-300">
                <span className="flex items-center gap-2">
                  <FilePlus size={14} aria-hidden="true" />
                  {translate('cli.importados')}
                </span>
                {models.length > 0 && (
                  <button
                    type="button"
                    onClick={clearModels}
                    className="felixo-btn rounded-full border border-theme-error/20 px-3 py-1 text-[11px] text-theme-error hover:bg-theme-error/10"
                  >
                    {translate('cli.limparTodos')}
                  </button>
                )}
              </div>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-2xl border border-white/8 bg-black/15 p-2">
                {models.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-zinc-500">
                    {translate('cli.nenhumModelo')}
                  </p>
                ) : (
                  models.map((model) => (
                    <div
                      key={model.id}
                      className="flex items-center gap-3 rounded-xl px-3 py-2 text-xs text-zinc-300"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium text-zinc-100">
                            {model.name}
                          </span>
                          <span className="shrink-0 rounded-full border border-white/8 px-2 py-0.5 font-mono text-[10px] text-zinc-500">
                            {model.cliType}
                          </span>
                        </div>
                        <code className="mt-1 block truncate font-mono text-[11px] text-zinc-500">
                          {model.command}
                        </code>
                      </div>
                      <button
                        type="button"
                        title={translate('chat.remover')}
                        onClick={() => removeModel(model)}
                        className="felixo-btn-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-theme-error/10 hover:text-theme-error"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-3 text-xs font-medium text-zinc-300">
                <span className="flex items-center gap-2">
                  <Terminal size={14} aria-hidden="true" />
                  {translate('cli.oficiais')}
                </span>
                <div className="flex items-center gap-1">
                  {cliDiagnosis.available && (
                    <button
                      type="button"
                      title={translate('cli.diagnosticarAjuda')}
                      onClick={cliDiagnosis.run}
                      disabled={cliDiagnosis.state.running}
                      className="felixo-btn-icon flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/8 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {cliDiagnosis.state.running ? (
                        <Loader2 size={14} aria-hidden="true" className="animate-spin" />
                      ) : (
                        <Stethoscope size={14} aria-hidden="true" />
                      )}
                      <span className="sr-only">{translate('cli.diagnosticar')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    title={translate('cli.atualizarDeteccao')}
                    onClick={() => void refreshOfficialDetection()}
                    disabled={isLoadingOfficialClis}
                    className="felixo-btn-icon flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/8 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw
                      size={14}
                      aria-hidden="true"
                      className={isLoadingOfficialClis ? 'animate-spin' : ''}
                    />
                    <span className="sr-only">{translate('cli.atualizarDeteccao')}</span>
                  </button>
                </div>
              </div>

              {pendingSwitch && (
                <div className="mb-2 space-y-2 rounded-2xl border border-theme-error/30 bg-theme-error/6 p-3 text-[11px] text-zinc-300">
                  <p className="text-xs font-medium text-zinc-100">
                    {translate('cli.trocarContaDe')} {pendingSwitch.cli.name}?
                  </p>

                  <p>
                    {formatAccountIdentity(
                      pendingSwitch.cli.name,
                      pendingSwitch.status,
                    )}
                  </p>

                  {describeSwitchImpact(
                    pendingSwitch.cli.name,
                    pendingSwitch.sessions,
                  ).map((line) => (
                    <p key={line}>{line}</p>
                  ))}

                  {pendingSwitch.sessions.length > 0 && (
                    <ul className="space-y-1 rounded-xl border border-white/8 bg-black/20 p-2 font-mono text-[10px] text-zinc-400">
                      {pendingSwitch.sessions.map((session) => (
                        <li key={session.sessionId} className="truncate">
                          {formatSessionLabel(session)}
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPendingSwitch(null)}
                      disabled={busyOfficialCliId !== null}
                      className="felixo-btn-icon h-8 rounded-lg px-3 text-xs text-zinc-300 hover:bg-white/8 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {translate('config.cancelar')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void confirmOfficialAccountSwitch(pendingSwitch)
                      }
                      disabled={busyOfficialCliId !== null}
                      className="felixo-btn-icon h-8 rounded-lg border border-theme-error/40 px-3 text-xs text-theme-error hover:bg-theme-error/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {translate('cli.desconectarAbrir')}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2 rounded-2xl border border-white/8 bg-black/10 p-2">
                {officialClis.length === 0 ? (
                  // Sem a lista de CLIs (a detecção falhou) o diagnóstico não
                  // tem cartão onde entrar, mas continua sendo a explicação.
                  cliDiagnosis.state.report ? (
                    <CliDiagnosisList diagnoses={cliDiagnosis.state.report.diagnoses} />
                  ) : (
                    <p className="px-2 py-4 text-center text-xs text-zinc-500">
                      {translate('cli.nenhumaDetectada')}
                    </p>
                  )
                ) : (
                  officialClis.map((cli) => {
                    const missingModels = getMissingOfficialModels(cli.models, models)
                    const isImported = !cli.isLauncher && missingModels.length === 0
                    const isAnyOfficialCliBusy = busyOfficialCliId !== null
                    const diagnosis = cliDiagnosesById[cli.id]
                    const offerInstall = shouldOfferCliInstall({
                      detected: cli.detected,
                      diagnosis,
                    })

                    return (
                      <div
                        key={cli.id}
                        className="rounded-xl border border-white/6 bg-white/3 p-3"
                      >
                        <div className="flex items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate text-xs font-medium text-zinc-100">
                                {cli.name}
                              </span>
                              {cli.detected && (
                                <CheckCircle2
                                  size={14}
                                  aria-hidden="true"
                                  className="shrink-0 text-theme-success"
                                />
                              )}
                            </div>
                            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                              <code className="font-mono">{cli.command}</code>
                              {cli.version && <span>v{cli.version}</span>}
                              <span>{cli.provider}</span>
                            </div>
                            {cli.isLauncher && (
                              <p className="mt-1 text-[11px] text-zinc-400">
                                {translate('cli.launcher')}
                              </p>
                            )}
                            {cli.id === 'openia' && cli.outdated && (
                              <OpeniaOutdatedNotice
                                outdated
                                minimumVersion={cli.minimumVersion}
                                onUpdated={() => void refreshOfficialDetection()}
                              />
                            )}
                            {accountStatuses[cli.id] && (
                              <p className="mt-1 text-[11px] text-zinc-400">
                                {formatAccountIdentity(
                                  cli.name,
                                  accountStatuses[cli.id],
                                )}
                              </p>
                            )}
                            {diagnosis && <CliDiagnosisLine diagnosis={diagnosis} />}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {installingCliId === cli.id ? (
                              <button
                                type="button"
                                title={translate('cli.cancelarInstalacao', { nome: cli.name })}
                                aria-label={translate('cli.cancelarInstalacao', { nome: cli.name })}
                                onClick={() => void cancelOfficialCliInstall(cli)}
                                className="felixo-btn-icon h-8 rounded-lg px-3 text-xs text-zinc-300 hover:bg-white/8 hover:text-zinc-100"
                              >
                                {translate('config.cancelar')}
                              </button>
                            ) : cli.detected && cli.isLauncher ? (
                              <button
                                type="button"
                                title={translate('cli.menuOpenia')}
                                onClick={() => void openOfficialLogin(cli)}
                                disabled={isAnyOfficialCliBusy}
                                className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/8 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Terminal size={14} aria-hidden="true" />
                                <span className="sr-only">{translate('cli.menuOpenia')}</span>
                              </button>
                            ) : cli.detected ? (
                              <button
                                type="button"
                                title={
                                  isImported
                                    ? translate('cli.jaImportada')
                                    : translate('cli.importarOficial')
                                }
                                onClick={() => importOfficialModels(cli.models)}
                                disabled={isImported || isAnyOfficialCliBusy}
                                className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/8 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Plus size={14} aria-hidden="true" />
                                <span className="sr-only">
                                  {isImported
                                    ? translate('cli.jaImportada')
                                    : translate('cli.importarOficial')}
                                </span>
                              </button>
                            ) : offerInstall ? (
                              <button
                                type="button"
                                title={
                                  isImported
                                    ? translate('cli.jaImportada')
                                    : translate('cli.instalarNome', { nome: cli.name })
                                }
                                onClick={() => void installOfficialCli(cli)}
                                disabled={isImported || isAnyOfficialCliBusy}
                                className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/8 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Download size={14} aria-hidden="true" />
                                <span className="sr-only">
                                  {translate('cli.instalar')} {cli.name}
                                </span>
                              </button>
                            ) : null}

                            {!cli.isLauncher && <button
                              type="button"
                              title={`Login ${cli.name}`}
                              onClick={() => void openOfficialLogin(cli)}
                              disabled={!cli.detected || isAnyOfficialCliBusy}
                              className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/8 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <LogIn size={14} aria-hidden="true" />
                              <span className="sr-only">Login {cli.name}</span>
                            </button>}

                            {cli.supportsAccountSwitch && (
                              <>
                                <button
                                  type="button"
                                  title={translate('cli.statusContaDe', { nome: cli.name })}
                                  onClick={() =>
                                    void checkOfficialAccountStatus(cli)
                                  }
                                  disabled={!cli.detected || isAnyOfficialCliBusy}
                                  className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/8 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <KeyRound size={14} aria-hidden="true" />
                                  <span className="sr-only">
                                    {translate('cli.statusConta')} {cli.name}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  title={translate('cli.trocarContaNome', { nome: cli.name })}
                                  onClick={() =>
                                    void requestOfficialAccountSwitch(cli)
                                  }
                                  disabled={!cli.detected || isAnyOfficialCliBusy}
                                  className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-theme-error/10 hover:text-theme-error disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <LogOut size={14} aria-hidden="true" />
                                  <span className="sr-only">
                                    {translate('cli.trocarConta')} {cli.name}
                                  </span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              {cliDiagnosis.active && (
                <div className="mt-2 space-y-2">
                  <CliDiagnosisFooter state={cliDiagnosis.state} />
                </div>
              )}
            </div>

            <form className="space-y-3 rounded-2xl border border-white/8 bg-black/10 p-3" onSubmit={handleSubmit}>
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                <Plus size={14} aria-hidden="true" />
                {translate('cli.adicionar')}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleFileChange}
              />

              <label className="block text-xs text-zinc-400">
                {translate('cli.comando')}
                <div className="mt-1 flex gap-2">
                  <input
                    ref={commandInputRef}
                    placeholder={translate('cli.comandoExemplo')}
                    value={formCommand}
                    onChange={(event) => setFormCommand(event.target.value)}
                    className="h-10 min-w-0 flex-1 rounded-2xl border border-white/8 bg-(--color-input) px-3 font-mono text-xs text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                  />
                  <button
                    type="button"
                    title={translate('cli.escolherScript')}
                    onClick={() => fileInputRef.current?.click()}
                    className="felixo-btn-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/8 text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
                  >
                    <FolderOpen size={16} aria-hidden="true" />
                    <span className="sr-only">{translate('cli.escolherScript')}</span>
                  </button>
                </div>
              </label>

              <label className="block text-xs text-zinc-400">
                {translate('chat.nome')}
                <input
                  placeholder="Codex CLI"
                  value={formName}
                  onChange={(event) => setFormName(event.target.value)}
                  className="mt-1 h-10 w-full rounded-2xl border border-white/8 bg-(--color-input) px-3 text-sm text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                />
              </label>

              <label className="block text-xs text-zinc-400">
                {translate('cli.origem')}
                <input
                  placeholder={translate('cli.instaladaNoSistema')}
                  value={formSource}
                  onChange={(event) => setFormSource(event.target.value)}
                  className="mt-1 h-10 w-full rounded-2xl border border-white/8 bg-(--color-input) px-3 text-sm text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                />
              </label>

              <button
                type="submit"
                className="felixo-btn flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-100 text-sm font-medium text-zinc-950 hover:bg-white focus:outline-hidden! focus:ring-2 focus:ring-zinc-100 focus:ring-offset-2 focus:ring-offset-(--color-panel)"
              >
                <Plus size={16} aria-hidden="true" />
                {translate('cli.adicionar')}
              </button>

              {status && (
                <p className="rounded-2xl border border-white/8 bg-white/4 px-3 py-2 text-xs text-zinc-400">
                  {status}
                </p>
              )}
            </form>
          </div>
          <DialogResizeHandles dialog={dialog} />
        </section>
      </div>
    </ExitPresence>
  )
}

/**
 * Mensagem final da troca: o que já mudou e o que ainda depende da pessoa.
 *
 * Os terminais afetados são nomeados de novo aqui porque, terminado o fluxo, o
 * painel de confirmação sai da tela e essa é a única lista que sobra.
 */
function buildSwitchDoneMessage(
  pending: PendingAccountSwitch,
  message?: string,
): string {
  const base =
    message ??
    translate('cli.contaDesconectada', { nome: pending.cli.name })

  if (pending.sessions.length === 0) {
    return base
  }

  const labels = pending.sessions.map(formatSessionLabel).join(', ')

  return translate('cli.reinicie', { base, terminais: labels })
}

async function createSelectionFromBrowserFile(
  file: File,
): Promise<ModelFileSelection> {
  const content = await file.text().catch(() => '')
  const filePath = window.felixo?.getFilePath?.(file) ?? ''
  const name = inferModelName(content, file.name)
  const command = createCommandPath(file.name, filePath)

  return {
    name,
    command,
    source: translate('cli.scriptLocal'),
    cliType: detectModelCliType({
      command,
      name,
      source: translate('cli.scriptLocal'),
    }),
  }
}

function createCommandPath(fileName: string, filePath: string) {
  if (!filePath) {
    return `./ai-clis/${fileName}`
  }

  const normalizedPath = filePath.replaceAll('\\', '/')
  const aiClisSegment = '/ai-clis/'
  const aiClisIndex = normalizedPath.lastIndexOf(aiClisSegment)

  if (aiClisIndex >= 0) {
    return `./ai-clis/${normalizedPath.slice(
      aiClisIndex + aiClisSegment.length,
    )}`
  }

  return filePath
}

function inferModelName(content: string, fileName: string) {
  const commentName = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith('# ') || line.startsWith('#\t'))

  if (commentName) {
    return commentName.replace(/^#\s*/, '').trim()
  }

  return fileName
    .replace(/\.[^.]+$/, '')
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(' ')
}

function getFileNameFromCommand(command: string) {
  if (!command) {
    return ''
  }

  return command.replaceAll('\\', '/').split('/').filter(Boolean).at(-1) ?? ''
}

function getMissingOfficialModels(
  officialModels: Model[],
  importedModels: Model[],
) {
  return officialModels.filter(
    (model) => {
      const existingModel = importedModels.find((candidate) =>
        areModelsEquivalent(candidate, model),
      )

      return (
        !existingModel ||
        preferModelForDedupe(existingModel, model) !== existingModel
      )
    },
  )
}
