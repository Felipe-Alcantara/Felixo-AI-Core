/**
 * @module cli-auto-install
 * Deixa as CLIs oficiais prontas sozinho, logo depois que o app abre.
 *
 * O app orquestra CLIs de IA, mas quem chega pelo instalador de release
 * costuma não usar terminal — e sem `claude`, `codex` ou `gemini` instalados
 * o app abre sem nada para orquestrar. Aqui a instalação acontece em segundo
 * plano, na pasta gerenciada do app (ver `managed-cli-paths`), com o Node e o
 * npm que o app carrega consigo (ver `node-runtime`).
 *
 * Uma CLI instalada fora do app é preservada. A cópia gerenciada pelo app é
 * comparada ao `latest` e entra na fila quando ficou antiga. A decisão de o
 * que instalar vive em `cli-auto-install-plan`; aqui ficam o efeito colateral
 * (processo, disco, IPC) e o status para a interface.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { ipcMain } = require('electron')
const { appText } = require('../core/app-locale.cjs')
const { trackInstall } = require('../core/active-installs.cjs')
const { detectCli } = require('../core/cli-detector.cjs')
const { listOfficialAiClis } = require('../core/official-cli-catalog.cjs')
const { getManagedCliLayout, getNpmRegistryCacheDir } = require('../core/managed-cli-paths.cjs')
const { isTransientNetworkFailure, withNetworkRetry } = require('../core/install-retry.cjs')
const platform = require('../core/platform/index.cjs')
const { getManagedCliManifestEntry } = require('../core/managed-cli-manifest.cjs')
const { getNodeExecutable, resolveNpmCliPath } = require('../core/node-runtime.cjs')
const { createCliEnv, describeCliPath } = require('./cli-process-manager.cjs')
const { ensureManagedCliRuntime } = require('./managed-cli-runtime.cjs')
const { ensureManagedCodexNativeShim } = require('./managed-codex-native-shim.cjs')
const {
  installManagedPackage,
  resolveLatestManagedPackage,
} = require('./managed-cli-installer.cjs')
const { pruneNpmCacheIfOverBudget } = require('./managed-cli-cache-maintenance.cjs')
const {
  getManagedCliPackageManifestPath,
  getManagedCliPackageVersion,
  verifyManagedCliInstallation,
} = require('./managed-cli-health.cjs')
const {
  allDetected,
  compareCliVersions,
  getAutoInstallableClis,
  isAutoInstallEnabled,
  externalStateKey,
  planAutoInstall,
  planExternalUpdates,
  planSystemUpdates,
  summarizeAutoInstall,
  systemStateKey,
} = require('./cli-auto-install-plan.cjs')
const { updateKeepingPrevious } = require('./cli-update-guard.cjs')
const { discoverExternalInstalls, updateExternalInstall } = require('./external-cli-update.cjs')
const {
  installSystemNpmPackage,
  readSystemNpmInstall,
  resolveSystemNpmGlobalRoot,
} = require('./system-cli-update.cjs')
const { logQaEvent } = require('./qa-logger.cjs')
const {
  diagnoseClis,
  formatDiagnosisForSupport,
  minimizeEffectivePath,
  redactDiagnosticText,
} = require('./cli-diagnostics.cjs')

const STATE_FILE_NAME = 'cli-auto-install.json'
const STARTUP_DELAY_MS = 4000
/** Intervalo da nova tentativa quando o npm encontrou algum arquivo da CLI travado. */
const DEFERRED_RETRY_MINUTES = 5
/** Instalação que a falta de rede impediu: a repetição de minutos depois espera o registry. */
const AWAITING_NETWORK = {
  message: 'Sem rede; o app tenta de novo quando a conexão voltar.',
  awaitsNetwork: true,
  code: 'cli.semRede',
}
/**
 * Quantas dessas repetições esperam o fabricante publicar o binário desta plataforma:
 * uma hora com o app aberto. Sem teto, uma plataforma abandonada consultaria para sempre;
 * passado ele, a próxima abertura do app volta a verificar.
 */
const PUBLISHING_CHECKS = 12
/**
 * Saída do npm quando um arquivo da CLI ficou travado. Uma CLI aberta não causa
 * isso: o npm renomeia a pasta antiga e instala a nova com o executável antigo
 * ainda rodando (medido no Windows em 14/10/2026). Fica como rede de segurança.
 */
const BUSY_OUTPUT = /\b(?:EBUSY|EPERM)\b/

/**
 * @param {() => import('electron').BrowserWindow | null} getMainWindow
 * @param {object} options
 * @param {ReturnType<typeof import('../core/app-paths.cjs').getAppPaths>} options.appPaths
 * @param {string} options.appVersion
 * @param {Function} [options.installPackage] - Injetável nos testes.
 * @param {Function} [options.detect] - Injetável nos testes.
 * @param {Function} [options.resolveLatestPackage] - Injetável nos testes.
 * @param {Function} [options.verifyInstallation] - Injetável nos testes.
 * @param {string} [options.platformName]
 * @param {string} [options.arch]
 * @param {typeof fs} [options.fileSystem]
 * @param {(env: Record<string, string>) => Array<{ position: number, origin: string, path: string }>} [options.describePath]
 *   O PATH efetivo das CLIs (`describeCliPath`); injetável nos testes.
 * @param {string} [options.userName] - Conta atual, que some do texto de suporte.
 * @param {Parameters<typeof withNetworkRetry>[1]} [options.networkRetry]
 *   Quantidade e espera das novas tentativas por falha de rede; injetável nos testes.
 * @param {(callback: () => void, delayMs: number) => unknown} [options.setTimeoutFn]
 * @param {(timer: unknown) => void} [options.clearTimeoutFn]
 * @returns {{ getStatus: () => object, run: (reason?: string) => Promise<object>, stop: () => void }}
 */
function registerCliAutoInstallHandlers(getMainWindow, options) {
  const {
    appPaths,
    appVersion,
    installPackage = installManagedPackage,
    detect = detectCli,
    resolveLatestPackage = resolveLatestManagedPackage,
    verifyInstallation = verifyManagedCliInstallation,
    platformName = process.platform,
    arch = process.arch,
    fileSystem = fs,
    describePath = describeCliPath,
    userName = readUserName(),
    networkRetry = {},
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    systemCli = {
      resolveGlobalRoot: resolveSystemNpmGlobalRoot,
      readInstall: readSystemNpmInstall,
      install: installSystemNpmPackage,
    },
    // Instalador nativo do Claude, Homebrew, pnpm e Volta; injetável nos testes.
    externalCli = { discover: discoverExternalInstalls, update: updateExternalInstall },
  } = options

  const layout = getManagedCliLayout({ userData: appPaths.userData })
  const cacheDir = getNpmRegistryCacheDir(appPaths.userData)
  const stateFilePath = path.join(appPaths.config, STATE_FILE_NAME)
  // Ao lado da cópia do app, no mesmo disco: a guarda usa links físicos.
  const backupRoot = `${layout.root}-anterior`
  const enabled = isAutoInstallEnabled()

  let status = createStatus({
    state: enabled ? 'idle' : 'disabled',
    message: enabled
      ? 'Verificando as CLIs de IA.'
      : 'A instalação automática das CLIs foi desativada neste ambiente.',
  })
  let running = null
  let startupTimer = null
  let retryTimer = null
  // CLIs que a rede derrubou nesta sessão; o valor diz se o registry respondia na hora.
  const networkFailures = new Map()
  let publishingChecks = 0

  /**
   * Em máquina sem Node o `codex.cmd` do npm cai no Electron-como-Node, que não
   * entrega console ao Codex ("stdin is not a terminal"). O atalho nativo tira
   * o Node do caminho (ver `managed-codex-native-shim`). Nunca derruba quem
   * chama: é ajuste de lançamento, não o objetivo da instalação.
   */
  function reconcileCodexNativeLaunch(origin) {
    try {
      const effectivePath = describePath(process.env)
        .map((entry) => entry.path)
        .join(';')
      const result = ensureManagedCodexNativeShim({
        layout,
        effectivePath,
        platformName,
        arch,
        fileSystem,
      })

      if (['created', 'updated', 'removed'].includes(result.action)) {
        logQaEvent({
          level: 'info',
          scope: 'cli:auto-install',
          message: `Atalho nativo do Codex: ${result.action} (${result.reason}).`,
          details: { origin },
        })
      }
    } catch (error) {
      logQaEvent({
        level: 'warn',
        scope: 'cli:auto-install',
        message: 'Falha ao ajustar o atalho nativo do Codex.',
        details: { origin, error: getErrorMessage(error, 'erro desconhecido') },
      })
    }
  }

  // Antes de qualquer terminal nascer: um bloco Codex restaurado na abertura
  // lança em segundos, bem antes da rodada de instalação (STARTUP_DELAY_MS).
  reconcileCodexNativeLaunch('registro')
  // Os atalhos `node` e `npm` guardam o caminho do app: se ele mudou de pasta, o terminal restaurado já precisa do novo.
  try {
    if (fileSystem.existsSync(layout.runtimeBin)) prepareRuntime()
  } catch (error) {
    logQaEvent({
      level: 'warn',
      scope: 'cli:auto-install',
      message: 'Falha ao atualizar os atalhos node e npm na abertura.',
      details: { error: getErrorMessage(error, 'erro desconhecido') },
    })
  }

  function prepareRuntime() {
    ensureManagedCliRuntime({
      layout,
      nodeExecutable: getNodeExecutable(),
      npmCliPath: resolveNpmCliPath(),
      platformName,
      fileSystem,
    })
  }

  /**
   * A cópia do app: `incomplete` = o pacote está instalado (o npm gravou a
   * versão) mas falta o executável inteiro, como sobra de uma instalação
   * interrompida. Sem pacote nenhum não é "incompleta": é "não instalada".
   */
  function inspectManaged(cli) {
    const complete = hasManagedInstallation(layout, cli, { verifyInstallation, platformName, arch, fileSystem })
    const installed = getManagedCliPackageVersion({ providerId: cli.id, layout, fileSystem }) !== null
    return { complete, incomplete: installed && !complete }
  }

  function inspectManagedById(providerId) {
    const cli = getAutoInstallableClis(listOfficialAiClis()).find((item) => item.id === providerId)
    return cli ? inspectManaged(cli) : { complete: true, incomplete: false }
  }

  function setStatus(next) {
    // Os pedaços são da frase: frase nova sem eles não herda os anteriores.
    if (next.message !== undefined) delete status.messageParts
    status = { ...status, updatedAt: new Date().toISOString(), ...next }
    sendStatus(getMainWindow, status)
    return status
  }

  /**
   * Instala o que faltar.
   *
   * `reason` separa a rodada automática da nova tentativa pedida pela pessoa:
   * só a segunda ignora o registro de falhas desta versão. Chamadas
   * concorrentes compartilham a mesma execução — duas instalações do mesmo
   * pacote no mesmo prefixo se atropelariam.
   */
  function run(reason = 'startup') {
    if (running) {
      return running
    }

    running = trackInstall('auto-install', (signal) => installMissingClis(reason, signal))
      .catch((error) =>
        setStatus({
          state: 'error',
          message: getErrorMessage(
            error,
            'Falha na instalação automática das CLIs.',
          ),
        }),
      )
      .finally(() => {
        running = null
      })

    return running
  }

  /** `signal` abortado = o app está fechando: nada novo começa e nada vira falha da versão. */
  async function installMissingClis(reason, signal) {
    const npmCliPath = resolveNpmCliPath()

    if (!npmCliPath) {
      return setStatus({
        state: 'error',
        messageParts: [{ code: 'cli.semInstalador', text: 'O instalador de CLIs não veio junto com esta versão do app. Instale as CLIs pelo gerenciador de modelos.' }],
        message:
          'O instalador de CLIs não veio junto com esta versão do app. Instale as CLIs pelo gerenciador de modelos.',
        clis: [],
      })
    }

    const previous = status
    setStatus({ state: 'checking', message: 'Verificando as CLIs de IA.', clis: [] })

    const catalog = getAutoInstallableClis(listOfficialAiClis())
    const detections = await detectWithSecondChance(catalog, detect)
    if (signal.aborted) return status
    prepareRuntime()

    const latestPackages = await resolveLatestPackages({
      catalog,
      resolveLatestPackage,
      npmCliPath,
      nodeExecutable: getNodeExecutable(),
      layout,
      platformName,
      arch,
      signal,
    })
    if (signal.aborted) return status
    const publishingVersions = latestPackages.map((item) => item.publishingVersion ?? null)
    const managedVersions = catalog.map((cli) =>
      getManagedCliPackageVersion({
        providerId: cli.id,
        layout,
        fileSystem,
      }),
    )
    // Sem registry, o alvo é o do manifesto do release. Se a cópia do app é mais nova
    // que ele, o alvo vira a própria versão instalada (só repara, nunca rebaixa), sem o
    // hash do manifesto, que é de outra versão.
    const appTargets = latestPackages.map((item) => {
      const installed = managedVersions[catalog.findIndex((cli) => cli.id === item.id)]
      return item.source === 'manifest-fallback' && compareCliVersions(installed, item.version) > 0
        ? { ...item, version: installed, integrity: undefined }
        : item
    })
    const { pending, progress } = planAutoInstall({
      catalog,
      detections,
      managedPresent: catalog.map((cli) => inspectManaged(cli).complete),
      managedIncomplete: catalog.map((cli) => inspectManaged(cli).incomplete),
      managedVersions,
      latestVersions: catalog.map(
        (cli) => appTargets.find((item) => item.id === cli.id)?.version ?? null,
      ),
      publishingVersions,
      previousState: readState(stateFilePath),
      appVersion,
      reason,
    })

    const attempts = readState(stateFilePath)
    // O que mudou de versão nesta rodada, para o aviso discreto da interface.
    const updates = []

    // A repetição de minutos depois só volta a rodar o npm por falha de rede quando o
    // registry, que não respondia, volta. Sem isso seriam downloads a cada 5 min sem fim.
    const waiting = pending.filter((cli) => {
      if (reason !== 'retry' || !networkFailures.has(cli.id)) return false
      const source = appTargets.find((item) => item.id === cli.id)?.source
      return networkFailures.get(cli.id) || source !== 'registry'
    })
    for (const cli of waiting) {
      // A cópia que abre segue valendo; só quem ficou sem a CLI aparece como falha.
      updateCliProgress(
        progress,
        cli.id,
        inspectManaged(cli).complete
          ? { state: 'skipped' }
          : {
              state: 'failed',
              ...(networkFailures.get(cli.id) ? { message: attempts[cli.id]?.message ?? '', ...codeOf(attempts[cli.id]) } : AWAITING_NETWORK),
            },
      )
    }
    const queue = pending.filter((cli) => !waiting.includes(cli))

    for (const [index, cli] of queue.entries()) {
      if (signal.aborted) break
      updateCliProgress(progress, cli.id, { state: 'installing' })
      setStatus({
        state: 'installing',
        message: `Instalando ${cli.name} (${index + 1} de ${queue.length}).`,
        clis: progress,
      })

      // O alvo vem do latest resolvido no registry. Se a consulta falhar, ele
      // vem do manifesto de fallback e ainda passa pela conferência de hash
      // (menos no reparo da versão instalada, ver `appTargets`).
      const latestPackage = appTargets.find((item) => item.id === cli.id)
      const npmPackage = latestPackage?.version
        ? `${latestPackage.npmPackage}@${latestPackage.version}`
        : latestPackage?.npmPackage ?? cli.install.npmPackage
      const previousVersion = managedVersions[catalog.indexOf(cli)] ?? null
      const update = () =>
        installAndVerifyManagedCli({
          cli,
          installPackage,
          verifyInstallation,
          platformName,
          arch,
          fileSystem,
          retry: {
            ...networkRetry,
            // A espera entre as tentativas é minutos de "Instalando" parado; o
            // status diz que a rede é o motivo, e o log guarda o rastro.
            onRetry: ({ retry, retries, delayMs }) => {
              logQaEvent({
                level: 'warn',
                scope: 'cli:auto-install',
                message: `Falha de rede ao instalar ${cli.name}; nova tentativa em ${Math.round(delayMs / 1000)} s (${retry} de ${retries}).`,
                details: { id: cli.id, reason },
              })
              setStatus({
                state: 'installing',
                message: `Sem resposta da rede ao instalar ${cli.name}; tentando de novo (${retry} de ${retries}).`,
                clis: progress,
              })
            },
          },
          installOptions: {
            expectedIntegrity: latestPackage?.integrity,
            npmPackage,
            npmCliPath,
            nodeExecutable: getNodeExecutable(),
            layout,
            cacheDir,
            signal,
            // Alvo que acabou de vir do registry: a lista de versões do cache pode
            // ser de antes da publicação dele (ETARGET). O do manifesto só existe
            // quando o registry não respondeu, e aí o cache é o que vale.
            preferOnline: latestPackage?.source === 'registry',
          },
        })
      const result = await updateKeepingPrevious({
        canOpen: () =>
          inspectManaged(cli).complete &&
          getManagedCliPackageVersion({ providerId: cli.id, layout, fileSystem }) !== null,
        packageDir: path.dirname(getManagedCliPackageManifestPath(cli.id, layout) ?? ''),
        binDir: layout.packagesBin,
        command: cli.command,
        backupRoot,
        update,
      })
      // Sem registrar: a próxima abertura instala de novo.
      if (signal.aborted && !result.ok) break
      networkFailures.delete(cli.id)

      // O que sai daqui vai para a interface, para o arquivo de estado e para
      // o log de QA — os três podem ser copiados para suporte. A saída do npm
      // pode ecoar URL de registry com credencial ou um `_authToken`, e o
      // caminho traz o nome de usuário; por isso a redação acontece antes de
      // qualquer persistência, não depois.
      const redactOptions = { homeDir: os.homedir() }
      const safeMessage = redactDiagnosticText(
        result.restored
          ? describeRestored(cli.name, previousVersion, latestPackage?.version)
          : result.message,
        redactOptions,
      )

      // O código vai junto da frase, na tela e no estado em disco, para a tela traduzir; a saída do npm não tem um.
      const coded = result.restored
        ? { code: 'cli.restaurada', params: { name: cli.name, from: previousVersion, to: latestPackage?.version } }
        : redactCode(result, redactOptions)

      // Um agente abriu a CLI entre a lista de processos e a instalação: é
      // passageiro, não uma falha desta versão; a nova tentativa resolve.
      if (!result.ok && BUSY_OUTPUT.test(String(result.output ?? ''))) {
        updateCliProgress(progress, cli.id, {
          state: 'deferred',
          message: `Atualização adiada: o npm encontrou arquivos da ${cli.name} travados.`,
        })
        continue
      }

      const networkFailure = !result.ok && isTransientNetworkFailure(result)
      const registryAnswered = latestPackage?.source === 'registry'
      if (networkFailure) networkFailures.set(cli.id, registryAnswered)
      updateCliProgress(progress, cli.id, {
        state: result.ok ? 'installed' : 'failed',
        message: safeMessage,
        ...coded,
        ...(result.restored ? { restored: true } : {}),
        ...(networkFailure && !registryAnswered && !inspectManaged(cli).complete ? AWAITING_NETWORK : {}),
      })
      attempts[cli.id] = {
        version: appVersion,
        ...(latestPackage?.version ? { targetVersion: latestPackage.version } : {}),
        ok: result.ok,
        message: safeMessage,
        ...coded,
        ...(networkFailure ? { network: true } : {}),
        at: new Date().toISOString(),
      }
      // Reparo na mesma versão não é novidade para o aviso de atualização.
      if (result.ok && latestPackage?.version && latestPackage.version !== previousVersion) {
        updates.push({
          id: cli.id,
          name: cli.name,
          scope: 'app',
          from: previousVersion,
          to: latestPackage.version,
        })
      }

      logQaEvent({
        level: result.ok ? 'info' : 'warn',
        scope: 'cli:auto-install',
        message: safeMessage,
        details: { id: cli.id, reason, output: redactDiagnosticText(describeOutput(result), redactOptions) },
      })
    }

    // Instalação limpa: o `codex.exe` só passou a existir agora.
    if (pending.length > 0) {
      reconcileCodexNativeLaunch('instalacao')
    }

    const systemResults = [
      ...(await updateSystemInstalls({ catalog, latestPackages, publishingVersions, attempts, reason, signal })),
      ...(await updateExternalInstalls({ catalog, latestPackages, publishingVersions, attempts, reason, signal })),
    ]
    for (const item of systemResults) {
      if (item.action === 'updated') {
        updates.push({
          id: item.id,
          name: item.name,
          scope: 'sistema',
          from: item.from,
          to: item.to,
          ...(item.origin ? { origin: item.origin } : {}),
          ...(item.note ? { note: appText(item.note, item.noteEn ?? item.note) } : {}),
        })
      }
    }
    // Quem desligou a atualização do Claude e o que o app deixou de fazer por isso.
    const lockedNotices = systemResults.filter((item) => item.locked).map((item) => item.message)

    writeState(stateFilePath, attempts)
    // Interrompida: sem limpeza, nova tentativa nem resumo.
    if (signal.aborted) return status

    // Expurgo oportunista: só depois de instalar algo de verdade, nunca a
    // cada checagem sem trabalho (a maioria das inicializações não instala
    // nada). Falha de limpeza nunca derruba o resultado da instalação — é
    // manutenção, não o objetivo desta rodada.
    if (pending.length > 0) {
      try {
        const cleanup = await pruneNpmCacheIfOverBudget({
          cacheDir,
          npmCliPath,
          nodeExecutable: getNodeExecutable(),
          env: createCliEnv(),
          signal,
        })
        if (cleanup.failed) {
          logQaEvent({
            level: 'warn',
            scope: 'cli:auto-install',
            message: redactDiagnosticText(cleanup.message, { homeDir: os.homedir() }),
          })
        }
      } catch (error) {
        logQaEvent({
          level: 'warn',
          scope: 'cli:auto-install',
          message: 'Falha ao verificar o orçamento do cache offline.',
          details: { error: getErrorMessage(error, 'erro desconhecido') },
        })
      }
    }

    const deferred = [
      ...progress.filter((item) => item.state === 'deferred').map((item) => item.name),
      ...systemResults
        .filter((item) => item.action === 'deferred')
        .map((item) => `${item.name} (sistema)`),
    ]
    const registryUnavailable = latestPackages.some((item) => item.source === 'manifest-fallback')
    scheduleDeferredRetry({ deferred, registryUnavailable, publishing: publishingVersions.some(Boolean) })

    const summary =
      queue.length === 0 && !progress.some((item) => item.state === 'failed')
        ? {
            state: 'idle',
            ...(allDetected(detections)
              ? { code: 'cli.todasProntas', message: 'Todas as CLIs de IA estão prontas.' }
              : { code: 'cli.faltam', message: 'Faltam CLIs de IA, e a instalação automática já tentou nesta versão.' }),
          }
        : summarizeAutoInstall(progress)

    const outcome = {
      ...summary,
      ...(summary.state === 'idle' && updates.length > 0 ? { state: 'done' } : {}),
      ...joinParts([
        ...(summary.messageParts ?? [{ code: summary.code, text: summary.message }]),
        deferred.length > 0 && {
          code: 'cli.travados',
          params: { lista: deferred.join(', '), minutos: DEFERRED_RETRY_MINUTES },
          text: `Arquivos travados: ${deferred.join(', ')}; nova tentativa em ${DEFERRED_RETRY_MINUTES} min.`,
        },
        registryUnavailable && {
          code: 'cli.registry',
          params: { minutos: DEFERRED_RETRY_MINUTES },
          text: `Registry indisponível; nova verificação em ${DEFERRED_RETRY_MINUTES} min.`,
        },
        ...lockedNotices.map((text) => ({ text })),
      ]),
      clis: progress,
      updates,
      systemUpdates: systemResults,
    }
    // Repetição que termina no mesmo erro mantém a data: o aviso fechado não volta a cada 5 min.
    const sameError =
      reason === 'retry' &&
      outcome.state === 'error' &&
      previous.state === 'error' &&
      previous.message === outcome.message
    return setStatus(sameError ? { ...outcome, updatedAt: previous.updatedAt } : outcome)
  }

  /**
   * Leva a instalação da CLI no npm global do sistema para o mesmo alvo da cópia
   * do app ou repara o shim da versão já instalada quando o registry está fora.
   * A decisão fica em `planSystemUpdates` e o que pode dar errado vira resultado,
   * nunca exceção.
   */
  async function updateSystemInstalls({ catalog, latestPackages, publishingVersions, attempts, reason, signal }) {
    if (signal.aborted) return []
    let globalRoot = null
    try {
      globalRoot = await systemCli.resolveGlobalRoot({ managedRoot: layout.root, platformName, fileSystem })
    } catch {
      globalRoot = null
    }
    if (!globalRoot) return []

    const readInstall = (cli) => {
      const entry = getManagedCliManifestEntry(cli.id)
      return entry
        ? systemCli.readInstall({
            globalRoot,
            npmPackage: entry.npmPackage,
            command: cli.command,
            aliases: cli.windowsAliases,
            platformName,
            fileSystem,
          })
        : null
    }
    const installs = catalog.map(readInstall)
    const plan = planSystemUpdates({
      catalog,
      systemInstalls: installs,
      targetVersions: catalog.map((cli) => {
        const latestPackage = latestPackages.find((item) => item.id === cli.id)
        return latestPackage?.source === 'registry' ? latestPackage.version : null
      }),
      publishingVersions,
      previousState: attempts,
      appVersion,
      reason,
    })

    const results = []
    for (const item of plan) {
      if (signal.aborted) break
      const base = { id: item.cli.id, name: item.cli.name, from: item.from, to: item.to }
      if (item.action !== 'update') {
        results.push({ ...base, action: item.action, message: item.message ?? '' })
        continue
      }

      const entry = getManagedCliManifestEntry(item.cli.id)
      const install = installs[catalog.indexOf(item.cli)]
      let result
      try {
        result = await updateKeepingPrevious({
          canOpen: () => {
            const current = readInstall(item.cli)
            return Boolean(current?.version && current.executablePath && current.executableReady)
          },
          packageDir: install.packageDir,
          binDir: path.dirname(install.executablePath ?? ''),
          command: item.cli.command,
          backupRoot,
          update: () =>
            withNetworkRetry(
              () =>
                systemCli.install({
                  npmPackage: `${entry.npmPackage}@${item.to}`,
                  cwd: os.homedir(),
                  platformName,
                  signal,
                }),
              { ...networkRetry, signal },
            ),
        })
      } catch (error) {
        result = { ok: false, busy: false, message: getErrorMessage(error, 'Falha ao chamar o npm do sistema.'), output: '' }
      }
      if (signal.aborted && !result.ok) break
      if (!result.ok && result.busy) {
        results.push({ ...base, action: 'deferred', message: 'O npm encontrou arquivos travados.' })
        continue
      }

      // Sucesso é a versão nova no disco, não só o código de saída do npm.
      const after = readInstall(item.cli)
      const executableReady = after?.executableReady !== false
      const ok = result.ok && after?.version === item.to && executableReady
      const redactOptions = { homeDir: os.homedir() }
      const message = redactDiagnosticText(
        ok
          ? item.repair
            ? `${item.cli.name} do sistema reparada na versão ${item.to}.`
            : `${item.cli.name} do sistema atualizada de ${item.from ?? 'versão desconhecida'} para ${item.to}.`
          : result.ok
            ? after?.executableReady === false
              ? `O npm terminou, mas o executável da ${item.cli.name} do sistema não foi materializado.`
              : `O npm terminou, mas a ${item.cli.name} do sistema continua em ${after?.version ?? 'versão desconhecida'}.`
            : result.restored
              ? describeRestored(`${item.cli.name} do sistema`, item.from, item.to)
              : result.message,
        redactOptions,
      )
      attempts[systemStateKey(item.cli.id)] = {
        version: appVersion,
        targetVersion: item.to,
        ok,
        message,
        at: new Date().toISOString(),
      }
      logQaEvent({
        level: ok ? 'info' : 'warn',
        scope: 'cli:auto-install',
        message,
        details: {
          id: item.cli.id,
          scope: 'sistema',
          reason,
          output: redactDiagnosticText(describeOutput(result), redactOptions),
        },
      })
      results.push({ ...base, action: ok ? 'updated' : 'failed', message })
    }
    return results
  }

  /**
   * Leva as CLIs instaladas fora do npm (instalador nativo do Claude, Homebrew,
   * pnpm, Volta) para o alvo. A decisão fica em `planExternalUpdates`; quem
   * desligou a atualização do Claude é respeitado e o aviso vai para a pessoa.
   * O que pode dar errado vira resultado, nunca exceção.
   */
  async function updateExternalInstalls({ catalog, latestPackages, publishingVersions, attempts, reason, signal }) {
    if (signal.aborted) return []
    // Aberto pelo Finder ou pelo Dock, o PATH do app não tem o Homebrew nem ~/.local/bin. As pastas
    // da detecção entram depois das da pessoa, para não mudar qual comando vale.
    const pathKey = platform.getPathEnvKey(process.env)
    const env = { ...process.env, [pathKey]: [process.env[pathKey], createCliEnv()[pathKey]].filter(Boolean).join(path.delimiter) }
    const externalInstalls = []
    for (const cli of catalog) {
      try {
        externalInstalls.push(await externalCli.discover({ cli, env, platformName, fileSystem }))
      } catch {
        externalInstalls.push([])
      }
    }
    const plan = planExternalUpdates({
      catalog,
      externalInstalls,
      targetVersions: catalog.map((cli) => {
        const latestPackage = latestPackages.find((item) => item.id === cli.id)
        return latestPackage?.source === 'registry' ? latestPackage.version : null
      }),
      publishingVersions,
      previousState: attempts,
      appVersion,
      reason,
    })

    const redactOptions = { homeDir: os.homedir() }
    const results = []
    for (const item of plan) {
      if (signal.aborted) break
      const { cli, install } = item
      const base = { id: cli.id, name: cli.name, from: item.from, to: item.to, origin: install.label }
      if (item.action === 'skipped' && item.locked) {
        const message = appText(
          `A atualização do ${cli.name} (${install.label}) está desligada na configuração do Claude (${item.message}); o app não mexeu.`,
          `Updating ${cli.name} (${install.label}) is turned off in the Claude configuration (${item.message}); the app did not touch it.`,
        )
        results.push({ ...base, action: 'skipped', locked: true, message })
        continue
      }
      if (item.action !== 'update') {
        results.push({ ...base, action: item.action, message: item.message ?? '' })
        continue
      }

      const entry = getManagedCliManifestEntry(cli.id)
      let result
      try {
        result = await withNetworkRetry(
          () =>
            externalCli.update({
              install,
              env,
              npmPackage: entry.npmPackage,
              to: item.to,
              from: item.from,
              platformName,
              signal,
            }),
          { ...networkRetry, signal },
        )
      } catch (error) {
        result = { ok: false, busy: false, message: getErrorMessage(error, 'Falha ao chamar o gerenciador.'), output: '', version: null }
      }
      if (signal.aborted && !result.ok) break
      if (!result.ok && result.busy) {
        results.push({ ...base, action: 'deferred', message: `O ${install.label} encontrou arquivos travados.` })
        continue
      }

      const note = result.ok ? result.note : undefined
      const noteEn = result.ok ? result.noteEn : undefined
      const message = redactDiagnosticText(
        result.ok
          ? `${cli.name} (${install.label}) atualizada de ${item.from} para ${result.version}${note ? `; ${note}` : ''}.`
          : result.message,
        redactOptions,
      )
      attempts[externalStateKey(cli.id, install.origin)] = {
        version: appVersion,
        targetVersion: item.to,
        ok: result.ok,
        message,
        at: new Date().toISOString(),
      }
      logQaEvent({
        level: result.ok ? 'info' : 'warn',
        scope: 'cli:auto-install',
        message,
        details: {
          id: cli.id,
          scope: 'sistema',
          origin: install.origin,
          reason,
          output: redactDiagnosticText(result.output, redactOptions),
        },
      })
      results.push({
        ...base,
        to: result.ok ? result.version : item.to,
        action: result.ok ? 'updated' : 'failed',
        message,
        ...(note ? { note, noteEn } : {}),
      })
    }
    return results
  }

  function scheduleDeferredRetry({ deferred = [], registryUnavailable = false, publishing = false } = {}) {
    clearTimeoutFn(retryTimer)
    retryTimer = null
    publishingChecks = publishing ? publishingChecks + 1 : 0
    const awaitsPublishing = publishing && publishingChecks <= PUBLISHING_CHECKS
    if (deferred.length === 0 && !registryUnavailable && !awaitsPublishing) return
    retryTimer = setTimeoutFn(() => run('retry'), DEFERRED_RETRY_MINUTES * 60 * 1000)
    // A nova tentativa nunca segura o processo aberto sozinha.
    retryTimer.unref?.()
  }

  ipcMain.handle('clis:get-setup-status', () => ({ ok: true, status }))
  // Verificação read-only: detecta e explica, sem instalar nem tocar em PATH ou
  // configuração. Existe para a interface separar "não instalada" de
  // "instalada mas invisível" antes de sugerir reinstalar.
  ipcMain.handle('clis:diagnose', async () => {
    const homeDir = os.homedir()
    // A lista crua só serve para localizar a pasta de cada CLI aqui dentro;
    // para a tela e o suporte vai a minimizada.
    const effectivePath = describePath(process.env)
    const diagnoses = await diagnoseClis({
      catalog: getAutoInstallableClis(listOfficialAiClis()),
      detect,
      env: createCliEnv(),
      layout,
      verifyInstallation,
      attempts: readState(stateFilePath),
      fileSystem,
      context: { platformName, arch, appVersion, homeDir, userName, effectivePath },
    })
    const visiblePath = minimizeEffectivePath(effectivePath, { homeDir, userName })

    return {
      ok: true,
      diagnoses,
      effectivePath: visiblePath,
      supportText: formatDiagnosisForSupport(diagnoses, { effectivePath: visiblePath }),
    }
  })
  ipcMain.handle('clis:retry-setup', async () => {
    if (!enabled) {
      return { ok: false, message: status.message, status }
    }

    return { ok: true, status: await run('manual') }
  })

  if (enabled) {
    // O atraso deixa a janela desenhar antes: a instalação é longa e não pode
    // disputar com a abertura do app o mesmo instante de CPU.
    startupTimer = setTimeoutFn(() => run('startup'), STARTUP_DELAY_MS)
  }

  return {
    getStatus: () => status,
    run,
    inspectManaged: inspectManagedById,
    layout,
    stop: () => {
      clearTimeoutFn(startupTimer)
      clearTimeoutFn(retryTimer)
    },
  }
}

function updateCliProgress(progress, id, patch) {
  const item = progress.find((candidate) => candidate.id === id)
  if (item) Object.assign(item, patch)
}

/** Junta as frases mantendo os pedaços com código. */
function joinParts(candidates) {
  const messageParts = candidates.filter((part) => part && part.text)
  return { message: messageParts.map((part) => part.text).join(' '), messageParts }
}

function createStatus({ state, message }) {
  return { state, message, clis: [], updatedAt: new Date().toISOString() }
}

async function resolveLatestPackages({
  catalog,
  resolveLatestPackage,
  npmCliPath,
  nodeExecutable,
  layout,
  platformName,
  arch,
  signal,
}) {
  return Promise.all(
    catalog.map(async (cli) => {
      const fallback = getManagedCliManifestEntry(cli.id)

      if (!fallback) {
        return {
          id: cli.id,
          npmPackage: cli.install.npmPackage,
          version: null,
          integrity: null,
          source: 'catalog',
        }
      }

      // A duração vai para o log: é o que falta para saber por que a consulta
      // da abertura às vezes não responde na primeira janela.
      const startedAt = Date.now()
      try {
        const latest = await resolveLatestPackage({
          npmPackage: fallback.npmPackage,
          npmCliPath,
          nodeExecutable,
          layout,
          platformName,
          arch,
          signal,
        })

        if (latest?.ok && latest.version && latest.integrity) {
          if (latest.retried) {
            logQaEvent({
              level: 'warn',
              scope: 'cli:auto-install',
              message: 'Registry respondeu so na segunda consulta.',
              details: { id: cli.id, durationMs: Date.now() - startedAt, npm: npmLogTail(latest.stalledLog) },
            })
          }
          // O fabricante ainda está publicando: é esperado e passa sozinho, então fica só no log.
          if (latest.publishingVersion) {
            logQaEvent({
              level: 'info',
              scope: 'cli:auto-install',
              message: latest.message,
              details: { id: cli.id, publishingVersion: latest.publishingVersion, version: latest.version },
            })
          }
          return {
            id: cli.id,
            npmPackage: latest.npmPackage ?? fallback.npmPackage,
            version: latest.version,
            integrity: latest.integrity,
            source: 'registry',
            ...(latest.publishingVersion ? { publishingVersion: latest.publishingVersion } : {}),
          }
        }

        logLatestFallback(cli.id, latest?.message, Date.now() - startedAt, latest?.stderr)
      } catch (error) {
        logLatestFallback(cli.id, getErrorMessage(error, 'erro desconhecido'), Date.now() - startedAt)
      }

      return {
        id: cli.id,
        npmPackage: fallback.npmPackage,
        version: fallback.version,
        integrity: fallback.integrity,
        source: 'manifest-fallback',
      }
    }),
  )
}

/** Últimas linhas do npm, redigidas uma a uma para nenhum caminho sair cortado. */
function npmLogTail(log) {
  return String(log ?? '')
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-12)
    .map((line) => redactDiagnosticText(line, { homeDir: os.homedir() }))
}

function logLatestFallback(id, reason, durationMs, npmLog) {
  logQaEvent({
    level: 'warn',
    scope: 'cli:auto-install',
    message: 'Registry indisponível; usando o manifesto de fallback da CLI.',
    details: {
      id,
      durationMs,
      reason: redactDiagnosticText(reason ?? 'motivo desconhecido', { homeDir: os.homedir() }),
      npm: npmLogTail(npmLog),
    },
  })
}

/**
 * Detecta, e tenta de novo só o que pareceu faltar.
 *
 * A detecção roda logo depois da abertura, quando a máquina está mais
 * ocupada, e uma CLI lenta pode estourar o tempo limite e passar por
 * ausente — o que faz o app reinstalar algo que já estava lá. A segunda
 * chamada acontece com o app já assentado e custa nada quando tudo foi
 * detectado de primeira.
 */
async function detectWithSecondChance(catalog, detect) {
  const env = createCliEnv()
  const first = await Promise.all(catalog.map((cli) => detect(cli, env)))

  if (first.every((detection) => detection.detected)) {
    return first
  }

  return Promise.all(
    first.map((detection, index) =>
      detection.detected ? detection : detect(catalog[index], env),
    ),
  )
}

/**
 * O executável que instalamos continua no disco?
 *
 * No Windows o nome no disco não é o `command` puro: o catálogo declara em
 * `windowsAliases` as extensões que aquela CLI realmente usa (`.cmd`, `.exe`
 * e, para a Codex/openia, `.ps1`). Ignorar isso faria o app achar que o
 * binário sumiu e reinstalar uma CLI que já está lá.
 */
function hasManagedBinary(layout, cli) {
  if (!cli.command) {
    return false
  }

  const candidatos =
    cli.windowsAliases?.length > 0
      ? [cli.command, ...cli.windowsAliases]
      : [cli.command, `${cli.command}.cmd`, `${cli.command}.exe`]

  return candidatos.some((candidate) =>
    fs.existsSync(path.join(layout.packagesBin, candidate)),
  )
}

/**
 * O executável sozinho não prova que a CLI está pronta: o Codex também
 * depende de um pacote nativo opcional específico da plataforma.
 *
 * @param {import('../core/managed-cli-paths.cjs').ManagedCliLayout} layout
 * @param {{ id: string }} cli
 * @param {object} [options]
 * @returns {boolean}
 */
function hasManagedInstallation(
  layout,
  cli,
  {
    verifyInstallation = verifyManagedCliInstallation,
    platformName = process.platform,
    arch = process.arch,
    fileSystem = fs,
  } = {},
) {
  if (!hasManagedBinary(layout, cli)) {
    return false
  }

  return verifyInstallation({
    providerId: cli.id,
    layout,
    platformName,
    arch,
    fileSystem,
  }).ok
}

/**
 * O npm pode declarar sucesso e ainda deixar uma optionalDependency do Codex
 * ausente. Repetir uma vez corrige a falha transitória; se não corrigir, o
 * erro original continua na mensagem que chega à interface.
 *
 * Cada instalação, a primeira e a repetição, também repete sozinha quando a
 * falha é de rede (ver `core/install-retry`). Sem isso, uma queda de conexão na
 * abertura do app marcava a CLI como "já tentou nesta versão" e ela só voltava
 * a instalar numa atualização do app ou no "Tentar de novo" manual.
 *
 * @param {object} options
 * @param {Parameters<typeof withNetworkRetry>[1]} [options.retry]
 */
async function installAndVerifyManagedCli({
  cli,
  installPackage,
  installOptions,
  verifyInstallation = verifyManagedCliInstallation,
  platformName = process.platform,
  arch = process.arch,
  fileSystem = fs,
  retry = {},
}) {
  const install = () =>
    withNetworkRetry(() => installPackage(installOptions), {
      signal: installOptions.signal,
      ...retry,
    })
  const firstResult = await install()

  if (!firstResult.ok) {
    return firstResult
  }

  const firstVerification = verifyInstallation({
    providerId: cli.id,
    layout: installOptions.layout,
    platformName,
    arch,
    fileSystem,
  })

  if (firstVerification.ok) {
    return firstResult
  }

  const retryResult = await install()

  if (!retryResult.ok) {
    return {
      ...retryResult,
      message: `${firstVerification.message} A reinstalação automática falhou: ${retryResult.message}`,
      code: 'cli.reinstalacaoFalhou',
      params: { primeiro: firstVerification.message, segundo: retryResult.message },
      output: combineInstallOutput(
        firstResult.output,
        firstVerification.detail ?? firstVerification.message,
        retryResult.output,
      ),
    }
  }

  const secondVerification = verifyInstallation({
    providerId: cli.id,
    layout: installOptions.layout,
    platformName,
    arch,
    fileSystem,
  })

  if (secondVerification.ok) {
    return {
      ...retryResult,
      message: `${cli.name} instalada após uma reinstalação automática.`,
      output: combineInstallOutput(
        firstResult.output,
        firstVerification.message,
        retryResult.output,
      ),
    }
  }

  return {
    ...retryResult,
    ok: false,
    message: `${secondVerification.message ?? firstVerification.message} A reinstalação automática terminou, mas a instalação continua incompleta.`,
    code: 'cli.incompleta',
    params: { detalhe: secondVerification.message ?? firstVerification.message },
    output: combineInstallOutput(
      firstResult.output,
      firstVerification.detail ?? firstVerification.message,
      retryResult.output,
      secondVerification.detail ?? secondVerification.message,
    ),
  }
}

/** O código de um resultado ou de um registro do estado. Estado antigo não tem, e a tela mostra a frase gravada. */
function codeOf(entry) {
  return entry?.code ? { code: entry.code, ...(entry.params ? { params: entry.params } : {}) } : {}
}

/** Os parâmetros passam pela mesma redação da frase antes de irem ao disco. */
function redactCode(result, options) {
  const { code, params } = codeOf(result)
  if (!params) return code ? { code } : {}
  const limpos = Object.entries(params).map(([key, value]) => [key, typeof value === 'string' ? redactDiagnosticText(value, options) : value])
  return { code, params: Object.fromEntries(limpos) }
}

function describeRestored(name, from, to) {
  return `${name} não foi atualizada para a ${to}. A versão ${from} voltou e continua funcionando.`
}

/** A saída que vai para o log; com a versão anterior de volta, a causa da falha só aparece ali. */
function describeOutput(result) {
  return result.restored ? combineInstallOutput(result.message, result.output) : result.output
}

function combineInstallOutput(...parts) {
  return parts
    .filter((part) => String(part ?? '').trim())
    .join('\n')
    .slice(-12000)
}

/**
 * Nome da conta atual, lido do sistema (nunca de variável de ambiente).
 * `os.userInfo` lança quando o uid não tem entrada no passwd (container); sem
 * o nome, o diagnóstico ainda tira `/home/<usuario>` e `C:\Users\<usuario>`.
 */
function readUserName() {
  try {
    return os.userInfo().username
  } catch {
    return undefined
  }
}

function readState(stateFilePath) {
  try {
    return JSON.parse(fs.readFileSync(stateFilePath, 'utf8'))
  } catch {
    return {}
  }
}

function writeState(stateFilePath, state) {
  try {
    fs.mkdirSync(path.dirname(stateFilePath), { recursive: true })
    fs.writeFileSync(stateFilePath, JSON.stringify(state, null, 2), 'utf8')
  } catch (error) {
    logQaEvent({
      level: 'warn',
      scope: 'cli:auto-install',
      message: getErrorMessage(
        error,
        'Não foi possível registrar as tentativas de instalação.',
      ),
    })
  }
}

function sendStatus(getMainWindow, status) {
  const mainWindow =
    typeof getMainWindow === 'function' ? getMainWindow() : getMainWindow

  if (!mainWindow?.webContents || mainWindow.webContents.isDestroyed()) {
    return
  }

  mainWindow.webContents.send('clis:setup-status', status)
}

function getErrorMessage(error, fallback) {
  return error?.message ? String(error.message) : fallback
}

module.exports = {
  registerCliAutoInstallHandlers,
  hasManagedBinary,
  hasManagedInstallation,
  installAndVerifyManagedCli,
}
