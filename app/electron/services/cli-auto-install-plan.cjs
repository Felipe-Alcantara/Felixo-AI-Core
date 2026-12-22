/**
 * @module cli-auto-install-plan
 * Decide o que a instalação automática vai instalar.
 *
 * Separado de `cli-auto-install` de propósito: a decisão ("o que falta, o que
 * já tentamos, o que a pessoa pediu de novo") é a parte que precisa ser
 * verificável em teste, e ela não deveria depender de processo, disco ou IPC
 * para ser exercitada.
 */

/**
 * A instalação automática roda quando o aplicativo abre e pode repetir a
 * consulta quando o registry ou um arquivo travado impedir a rodada.
 *
 * A variável de ambiente permite desativá-la em automações que precisam
 * manter o ambiente isolado.
 *
 * @param {Record<string, string>} [env]
 * @returns {boolean}
 */
function isAutoInstallEnabled(env = process.env) {
  if (env.FELIXO_AUTO_INSTALL_CLIS === '0') return false
  return true
}

/**
 * O catálogo também contém launchers instalados por outro ecossistema (por
 * exemplo, Python). Eles continuam visíveis no gerenciador oficial, mas não
 * podem entrar na rotina silenciosa que usa o npm gerenciado pelo app.
 *
 * @param {Array<{ autoInstall?: boolean }>} catalog
 * @returns {Array<object>}
 */
function getAutoInstallableClis(catalog) {
  return catalog.filter((cli) => cli.autoInstall !== false)
}

/**
 * Monta a fila de instalação e o estado inicial de cada CLI.
 *
 * Uma CLI detectada fora do app não entra na fila. A cópia gerenciada entra
 * quando não existe, está incompleta ou tem versão anterior ao `latest` que o
 * registry acabou de devolver. Falhas continuam limitadas ao mesmo alvo e à
 * mesma versão do app para não repetir uma instalação quebrada a cada abertura;
 * um novo `latest` libera uma nova tentativa. Falha de rede não entra nesse limite.
 * A cópia incompleta é exceção: ela não abre, então toda abertura do app tenta
 * consertá-la, com falha registrada ou não.
 *
 * @param {object} options
 * @param {Array<{ id: string, name: string }>} options.catalog
 * @param {Array<{ detected: boolean }>} options.detections - Na ordem do catálogo.
 * @param {Array<boolean>} [options.managedPresent] - Na ordem do catálogo.
 * @param {Array<boolean>} [options.managedIncomplete] - Pacote do app instalado, mas sem o executável inteiro.
 * @param {Array<string | null>} [options.managedVersions] - Versões dos pacotes gerenciados.
 * @param {Array<string | null>} [options.latestVersions] - Versões latest resolvidas no registry.
 * @param {Array<string | null>} [options.publishingVersions] - Versão ainda sem o binário desta plataforma no registry.
 * @param {Record<string, { version?: string, ok?: boolean }>} [options.previousState]
 * @param {string} options.appVersion
 * @param {'startup' | 'manual' | 'repair' | 'retry'} [options.reason]
 * @returns {{ pending: Array<object>, progress: Array<{ id: string, name: string, state: string, message: string }> }}
 */
function planAutoInstall({
  catalog,
  detections,
  managedPresent = [],
  managedIncomplete = [],
  managedVersions = [],
  latestVersions = [],
  publishingVersions = [],
  previousState = {},
  appVersion,
  reason = 'startup',
}) {
  // 'repair' é a abertura de um agente cuja cópia do app está incompleta: a pessoa espera.
  const forced = reason === 'manual' || reason === 'repair'
  const pending = []
  const progress = catalog.map((cli, index) => {
    const latestVersion = latestVersions[index]
    const managedVersion = managedVersions[index]

    // Pacote do app instalado mas sem o executável inteiro: a CLI do sistema
    // (detectada abaixo) não o conserta, então ele entra na fila mesmo assim. Só a
    // repetição de minutos depois respeita a falha, para não baixar tudo em laço.
    if (
      managedIncomplete[index] === true &&
      (reason !== 'retry' || !hasFailedForVersion(previousState, cli.id, appVersion, latestVersion))
    ) {
      pending.push(cli)
      return createCliProgress(cli, 'pending', 'A copia da CLI no app ficou incompleta; reinstalando.')
    }

    if (
      isManagedCliOutdated({
        managedPresent: managedPresent[index],
        managedVersion,
        latestVersion,
      }) &&
      // Já tem a que o registry ainda lista sem binário (resposta atrasada): não rebaixa.
      managedVersion !== (publishingVersions[index] ?? null) &&
      (forced || !hasFailedForVersion(previousState, cli.id, appVersion, latestVersion))
    ) {
      pending.push(cli)
      return createCliProgress(
        cli,
        'pending',
        latestVersion
          ? `Atualização disponível (${managedVersion ?? 'versão desconhecida'} -> ${latestVersion}).`
          : 'A versão gerenciada da CLI não pode ser confirmada.',
      )
    }

    if (detections[index]?.detected) {
      return createCliProgress(cli, 'present')
    }

    if (!forced && managedPresent[index] === true && hasInstalled(previousState, cli.id)) {
      return createCliProgress(
        cli,
        'skipped',
        previousState[cli.id]?.message ?? 'Instalação concluída; aguardando detecção da CLI.',
      )
    }

    if (!forced && hasFailedForVersion(previousState, cli.id, appVersion, latestVersion)) {
      return createCliProgress(
        cli,
        'skipped',
        previousState[cli.id]?.message ?? '',
      )
    }

    pending.push(cli)
    return createCliProgress(cli, 'pending')
  })

  return { pending, progress }
}

/**
 * @param {Array<{ detected: boolean }>} detections
 * @returns {boolean}
 */
function allDetected(detections) {
  return detections.every((detection) => detection.detected)
}

function hasFailedForVersion(state, id, appVersion, latestVersion) {
  const attempt = state?.[id]
  // Falha de rede (`network`) não é "já tentei": a CLI volta à fila.
  if (!attempt || attempt.version !== appVersion || attempt.ok !== false || attempt.network) {
    return false
  }

  // Um novo latest publicado merece uma nova tentativa mesmo dentro da mesma
  // versao do app. Estados antigos, sem targetVersion, continuam bloqueando a
  // repeticao como antes.
  return !attempt.targetVersion || !latestVersion || attempt.targetVersion === latestVersion
}

/**
 * @param {object} options
 * @param {boolean} [options.managedPresent]
 * @param {string | null} [options.managedVersion]
 * @param {string | null} [options.latestVersion]
 * @returns {boolean}
 */
function isManagedCliOutdated({ managedPresent, managedVersion, latestVersion }) {
  if (!managedPresent) {
    return false
  }

  return isTargetNewer(managedVersion, latestVersion)
}

/**
 * Vale trocar a versão instalada pelo alvo?
 *
 * O alvo já é a versão mais nova publicada: a maior versão principal entre os
 * canais e, dentro dela, a publicada por último. Por isso a troca acontece sempre
 * que a instalada é outra, menos quando a versão principal dela é maior que a do
 * alvo, o que seria rebaixar. Dentro da mesma versão principal vale a ordem de
 * publicação, não a do semver: a nightly de hoje vem depois da preview de ontem,
 * embora "preview" ordene acima de "nightly".
 *
 * @param {string | null | undefined} installedVersion
 * @param {string | null | undefined} targetVersion
 * @returns {boolean}
 */
function isTargetNewer(installedVersion, targetVersion) {
  if (!targetVersion) return false
  if (!installedVersion) return true
  if (installedVersion === targetVersion) return false
  const core = compareCliVersions(coreVersion(installedVersion), coreVersion(targetVersion))
  return core === null || core <= 0
}

/** `0.65.0-nightly.20261014` -> `0.65.0`. */
function coreVersion(version) {
  return String(version).replace(/[-+].*$/, '')
}

/**
 * Compara versoes sem depender de outra arvore npm no app empacotado.
 * Retorna null quando algum valor nao e semver basico.
 *
 * @param {string | null | undefined} left
 * @param {string | null | undefined} right
 * @returns {-1 | 0 | 1 | null}
 */
function compareCliVersions(left, right) {
  const leftParts = parseCliVersion(left)
  const rightParts = parseCliVersion(right)
  if (!leftParts || !rightParts) {
    return null
  }

  for (const key of ['major', 'minor', 'patch']) {
    if (leftParts[key] !== rightParts[key]) {
      return leftParts[key] < rightParts[key] ? -1 : 1
    }
  }

  if (!leftParts.prerelease && !rightParts.prerelease) return 0
  if (!leftParts.prerelease) return 1
  if (!rightParts.prerelease) return -1

  const size = Math.max(leftParts.prerelease.length, rightParts.prerelease.length)
  for (let index = 0; index < size; index += 1) {
    const leftIdentifier = leftParts.prerelease[index]
    const rightIdentifier = rightParts.prerelease[index]
    if (leftIdentifier === undefined) return -1
    if (rightIdentifier === undefined) return 1
    if (leftIdentifier === rightIdentifier) continue

    const leftNumber = /^\d+$/.test(leftIdentifier) ? Number(leftIdentifier) : null
    const rightNumber = /^\d+$/.test(rightIdentifier) ? Number(rightIdentifier) : null
    if (leftNumber !== null && rightNumber !== null) {
      return leftNumber < rightNumber ? -1 : 1
    }
    if (leftNumber !== null) return -1
    if (rightNumber !== null) return 1
    return leftIdentifier < rightIdentifier ? -1 : 1
  }

  return 0
}

function parseCliVersion(value) {
  if (typeof value !== 'string') return null
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value)
  if (!match) return null

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4]?.split('.') ?? null,
  }
}

function hasInstalled(state, id) {
  return state?.[id]?.ok === true
}

function createCliProgress(cli, state, message = '') {
  return { id: cli.id, name: cli.name, state, message }
}

/**
 * Mensagem final da rodada, a partir do progresso de cada CLI. Na falha ela diz o
 * que aconteceu e o que fazer; `restored` é a atualização que falhou com a versão
 * anterior de volta, em que a pessoa não precisa fazer nada.
 *
 * @param {Array<{ name: string, state: string, message?: string, restored?: boolean }>} progress
 * @returns {{ state: 'done' | 'error' | 'idle', message: string }}
 */
function summarizeAutoInstall(progress) {
  const failed = progress.filter((item) => item.state === 'failed')
  const installed = progress.filter((item) => item.state === 'installed')

  if (failed.length > 0) {
    const missing = failed.filter((item) => !item.restored)
    const names = missing.map((item) => item.name).join(', ')
    // Sem rede várias CLIs dizem a mesma frase; uma vez basta.
    const reasons = new Map(failed.map((item) => [item.message, item]))

    return summary('error', [
      missing.length > 0 && { code: 'cli.naoInstalou', params: { nomes: names }, text: `Não foi possível instalar: ${names}.` },
      ...[...reasons].map(([text, item]) => ({ ...(item.code ? { code: item.code, ...(item.params ? { params: item.params } : {}) } : {}), text })),
      missing.length === 0
        ? { code: 'cli.nadaAFazer', text: 'Você não precisa fazer nada: o app tenta de novo quando sair outra versão.' }
        : !missing.every((item) => item.awaitsNetwork) &&
          { code: 'cli.confiraInternet', text: 'Confira a internet e clique em "Tentar de novo".' },
    ])
  }

  if (installed.length === 0) {
    return summary('idle', [{ code: 'cli.todasProntas', text: 'Todas as CLIs de IA estão prontas.' }])
  }

  return summary('done', [
    installed.length === 1
      ? { code: 'cli.instalada', params: { name: installed[0].name }, text: `${installed[0].name} foi instalada e já está disponível.` }
      : { code: 'cli.instaladas', params: { total: installed.length }, text: `${installed.length} CLIs de IA foram instaladas e já estão disponíveis.` },
  ])
}

/** A frase pronta em português e os pedaços com código, para a tela traduzir. */
function summary(state, candidates) {
  const messageParts = candidates.filter((part) => part && part.text)
  return { state, message: messageParts.map((part) => part.text).join(' '), messageParts }
}

/**
 * Decide o que fazer com cada CLI que também está instalada pelo npm global do
 * sistema, fora do app. Por decisão da pessoa, essa instalação acompanha a
 * mesma versão-alvo da cópia do app.
 *
 * Só entra quem tem alvo confirmado no registry: o manifesto de fallback pode
 * ser mais velho que o que a pessoa instalou, e atualizar o sistema com ele
 * seria rebaixar. Uma instalação mais nova que o alvo também fica como está.
 *
 * @param {object} options
 * @param {Array<{ id: string, name: string }>} options.catalog
 * @param {Array<{ version: string | null, executableReady?: boolean } | null>} options.systemInstalls - Na ordem do catálogo; `null` quando não há instalação pelo npm global.
 * @param {Array<string | null>} options.targetVersions - Alvo confirmado no registry, na ordem do catálogo.
 * @param {Array<string | null>} [options.publishingVersions] - Versão ainda sem o binário desta plataforma no registry.
 * @param {Record<string, object>} [options.previousState]
 * @param {string} options.appVersion
 * @param {'startup' | 'manual' | 'retry'} [options.reason]
 * @returns {Array<{ cli: object, action: 'update' | 'current' | 'skipped', from: string | null, to: string, repair?: boolean, message?: string }>}
 */
function planSystemUpdates({
  catalog,
  systemInstalls,
  targetVersions,
  publishingVersions = [],
  previousState = {},
  appVersion,
  reason = 'startup',
}) {
  const plan = []
  catalog.forEach((cli, index) => {
    const install = systemInstalls[index]
    const to = targetVersions[index]
    if (!install) return

    const from = install.version ?? null
    const executableNeedsRepair = install.executableReady === false
    // A versão que ainda está sem o binário no registry: quebrada, só a troca pelo alvo
    // conserta (reinstalar a mesma daria no mesmo); inteira, fica como está.
    const versionNeedsUpdate =
      from !== null && from === publishingVersions[index]
        ? executableNeedsRepair
        : isTargetNewer(from, to)
    // Se o pacote ja e mais novo que o alvo, reparar o shim deve reinstalar a
    // propria versao instalada, nunca rebaixar para o alvo antigo.
    const repairTarget = versionNeedsUpdate ? to : from
    const effectiveTarget = executableNeedsRepair ? repairTarget : to
    if (!effectiveTarget) return

    if (!executableNeedsRepair && !versionNeedsUpdate) {
      plan.push({ cli, action: 'current', from, to })
      return
    }

    const stateKey = systemStateKey(cli.id)
    if (
      !executableNeedsRepair &&
      reason !== 'manual' &&
      hasFailedForVersion(previousState, stateKey, appVersion, effectiveTarget)
    ) {
      plan.push({
        cli,
        action: 'skipped',
        from,
        to: effectiveTarget,
        message: previousState[stateKey]?.message ?? '',
      })
      return
    }

    // Uma CLI aberta não é motivo para esperar: o npm troca o pacote com o
    // executável antigo rodando (ver `system-cli-update`).
    plan.push({
      cli,
      action: 'update',
      from,
      to: effectiveTarget,
      ...(executableNeedsRepair ? { repair: true } : {}),
    })
  })
  return plan
}

/**
 * Decide o que fazer com cada CLI instalada fora do npm (instalador nativo,
 * Homebrew, pnpm, Volta). Mesma regra do npm do sistema, mais duas: quem travou
 * a atualização é respeitado (`locked`) e a versão instalada precisa ser lida
 * (sem versão, nada a comparar). Nunca rebaixa.
 *
 * @param {object} options
 * @param {Array<{ id: string, name: string }>} options.catalog
 * @param {Array<Array<{ origin: string, version: string | null, locked?: string }>>} options.externalInstalls - Na ordem do catálogo.
 * @param {Array<string | null>} options.targetVersions - Alvo confirmado no registry, na ordem do catálogo.
 * @param {Array<string | null>} [options.publishingVersions] - Versão ainda sem o binário desta plataforma no registry.
 * @param {Record<string, object>} [options.previousState]
 * @param {string} options.appVersion
 * @param {'startup' | 'manual' | 'retry'} [options.reason]
 * @returns {Array<{ cli: object, install: object, action: 'update' | 'current' | 'skipped', from: string | null, to: string, locked?: boolean, message?: string }>}
 */
function planExternalUpdates({
  catalog,
  externalInstalls,
  targetVersions,
  publishingVersions = [],
  previousState = {},
  appVersion,
  reason = 'startup',
}) {
  const plan = []
  catalog.forEach((cli, index) => {
    const to = targetVersions[index]
    if (!to) return
    for (const install of externalInstalls[index] ?? []) {
      const from = install.version ?? null
      if (!from) continue
      if (from === publishingVersions[index] || !isTargetNewer(from, to)) {
        plan.push({ cli, install, action: 'current', from, to })
        continue
      }
      if (install.locked) {
        plan.push({ cli, install, action: 'skipped', locked: true, from, to, message: install.locked })
        continue
      }
      const stateKey = externalStateKey(cli.id, install.origin)
      if (reason !== 'manual' && hasFailedForVersion(previousState, stateKey, appVersion, to)) {
        plan.push({ cli, install, action: 'skipped', from, to, message: previousState[stateKey]?.message ?? '' })
        continue
      }
      plan.push({ cli, install, action: 'update', from, to })
    }
  })
  return plan
}

/** Chave do registro de tentativas de uma instalação fora do npm. */
function externalStateKey(id, origin) {
  return `externo:${origin}:${id}`
}

/** Chave do registro de tentativas da instalação do sistema, separada da cópia do app. */
function systemStateKey(id) {
  return `sistema:${id}`
}

module.exports = {
  allDetected,
  compareCliVersions,
  createCliProgress,
  getAutoInstallableClis,
  isAutoInstallEnabled,
  isManagedCliOutdated,
  isTargetNewer,
  coreVersion,
  planAutoInstall,
  planExternalUpdates,
  planSystemUpdates,
  externalStateKey,
  systemStateKey,
  summarizeAutoInstall,
}
