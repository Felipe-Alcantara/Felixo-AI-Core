'use strict'

const { appText } = require('../core/app-locale.cjs')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const {
  buildProfileEnv,
  getMirrorEntries,
  getIsolation,
  getProfileDir,
  isClaudeApiKeyAccount,
  isGeminiKeyAccount,
  supportsProfiles,
} = require('./cli-account-profiles.cjs')
const { writeFileAtomically } = require('../core/atomic-write.cjs')
const { cifraDisponivel, createEncryptedFile } = require('../core/encrypted-file.cjs')

/**
 * As contas que a pessoa cadastrou, e a pasta de login de cada uma.
 *
 * O registro guarda só o que é inerte — id, provider, nome dado pela pessoa e
 * data. O login em si nunca passa por aqui: quem escreve na pasta do perfil é
 * a própria CLI, no fluxo de login dela, dentro do terminal.
 *
 * A exceção é o Openia, que não tem pasta de login e sim uma chave de API. Ela
 * é guardada cifrada pelo `safeStorage` do Electron e — decisão explícita —
 * é o único segredo que este app armazena. Se o sistema não oferecer
 * criptografia real, a gravação é recusada em vez de salvar em texto.
 *
 * O registro é gravado por arquivo temporário + rename: um app fechado no meio
 * da escrita nunca deixa JSON pela metade. E ausente não é o mesmo que
 * ilegível: sem o arquivo a lista é vazia, mas um arquivo que não dá para ler
 * vira erro tipado (`CLI_ACCOUNTS_STORE_UNREADABLE`). Tratar os dois como
 * "nenhuma conta" fazia a próxima criação sobrescrever o registro inteiro e a
 * interface cair no login do sistema sem avisar.
 *
 * Remover conta é sempre confirmado, e a trava mora aqui (no molde de
 * `switchOfficialCliAccount`): o primeiro pedido só devolve os terminais vivos
 * na conta para a confirmação nomeá-los, e a remoção exige `confirmed === true`
 * cobrindo todos eles. O app não encerra esses terminais (decisão 6: processo
 * vivo nunca troca de conta), mas a pasta de login some debaixo deles.
 */

const STORE_FILE = 'cli-accounts.json'
const SECRETS_FILE = 'cli-account-secrets.bin'
const STORE_UNREADABLE_CODE = 'CLI_ACCOUNTS_STORE_UNREADABLE'
const SECRETS_UNREADABLE_CODE = 'CLI_ACCOUNT_SECRETS_UNREADABLE'
const DUPLICATE_ACCOUNT_CODE = 'CLI_ACCOUNT_DUPLICATE'
const DUPLICATE_PROFILE_BACKUP_DIRNAME = 'cli-account-duplicates'
// Campos inertes que `update` aceita nas sessões do GitHub; o token nunca é um deles.
const GITHUB_UPDATABLE_FIELDS = Object.freeze([
  'label',
  'githubLogin',
  'githubId',
  'githubName',
  'avatarUrl',
  'commitName',
  'commitEmail',
])

function createDuplicateAccountError(label) {
  const error = new Error(appText(`Já existe uma conta com o nome "${label}" para este agente.`, `There is already an account named "${label}" for this agent.`))
  error.code = DUPLICATE_ACCOUNT_CODE
  return error
}

function normalizeAccountLabel(label) {
  return label.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
}

function isNonEmptyText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function normalizeAliasMap(value) {
  const aliases = Object.create(null)

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return aliases
  }

  for (const [alias, target] of Object.entries(value)) {
    if (isNonEmptyText(alias) && isNonEmptyText(target) && alias !== target) {
      aliases[alias] = target
    }
  }

  return aliases
}

function resolveAccountIdAlias(accountId, aliases) {
  if (!isNonEmptyText(accountId)) {
    return accountId
  }

  let resolved = accountId
  const visited = new Set()

  while (isNonEmptyText(aliases?.[resolved]) && !visited.has(resolved)) {
    visited.add(resolved)
    resolved = aliases[resolved]
  }

  return resolved
}

function canonicalizeAliases(value, accountIds) {
  const storedAliases = normalizeAliasMap(value)
  const aliases = Object.create(null)

  for (const alias of Object.keys(storedAliases)) {
    const target = resolveAccountIdAlias(alias, storedAliases)
    if (accountIds.has(target) && !accountIds.has(alias) && alias !== target) {
      aliases[alias] = target
    }
  }

  return aliases
}

function aliasMapsEqual(left, right) {
  const leftKeys = Object.keys(left ?? {}).sort()
  const rightKeys = Object.keys(right ?? {}).sort()

  if (leftKeys.length !== rightKeys.length) {
    return false
  }

  return leftKeys.every((key) => left[key] === right[key])
}

function createStoreUnreadableError() {
  const error = new Error(
    appText(`O registro de contas (${STORE_FILE}) está ilegível. Nada foi alterado para não apagar as contas cadastradas; restaure ou corrija o arquivo e tente de novo.`, `The account registry (${STORE_FILE}) cannot be read. Nothing was changed, to avoid erasing the registered accounts; restore or fix the file and try again.`),
  )
  error.code = STORE_UNREADABLE_CODE
  return error
}

function createSecretsUnreadableError() {
  const error = new Error(
    appText(`O arquivo de chaves das contas (${SECRETS_FILE}) está ilegível — por exemplo, depois de trocar o chaveiro do sistema. Nada foi gravado para não apagar as chaves das outras contas; restaure o arquivo ou o chaveiro e tente de novo.`, `The account keys file (${SECRETS_FILE}) cannot be read — for example, after changing the system keyring. Nothing was written, to avoid erasing other accounts' keys; restore the file or the keyring and try again.`),
  )
  error.code = SECRETS_UNREADABLE_CODE
  return error
}

/**
 * Terminal vivo que usa a conta, na forma que a confirmação mostra: nada de
 * ambiente, argumento ou caminho de perfil, só o que identifica o bloco.
 *
 * @returns {{ sessionId: string, cwd: string, startedAt: number | null }}
 */
function toAffectedSession(session) {
  return {
    sessionId: String(session.sessionId),
    cwd: typeof session.cwd === 'string' ? session.cwd : '',
    startedAt: Number.isFinite(session.startedAt) ? session.startedAt : null,
  }
}

/**
 * @param {object} options
 * @param {() => Array<{ sessionId: string, accountId?: string | null, cwd?: string, startedAt?: number }>} [options.listLiveSessions]
 *   Terminais vivos, lidos na hora de cada remoção (o gerenciador de PTY nasce
 *   depois da loja). Se a leitura falhar, a remoção falha junto: sem saber
 *   quem está na conta, não há o que confirmar.
 * @param {(accountId: string) => unknown} [options.forgetChainAccount]
 *   Tira a conta removida da cadeia (membro, espera e checagem de login). O
 *   registro de trocas fica, com o rótulo guardado.
 * @param {(input: { canonicalId: string, duplicateIds: string[], providerId: string }) => unknown} [options.mergeAccountReferences]
 *   Reaponta referências persistidas de contas deduplicadas.
 */
function createCliAccountStore({
  userData,
  homeDir = os.homedir(),
  fileSystem = fs,
  safeStorage = null,
  listLiveSessions = () => [],
  forgetChainAccount = null,
  mergeAccountReferences = null,
  mirror = null,
  platformName = process.platform,
} = {}) {
  if (!userData) {
    throw new Error('createCliAccountStore requer userData.')
  }

  const storePath = path.join(userData, 'config', STORE_FILE)
  const secretsPath = path.join(userData, 'config', SECRETS_FILE)
  const cofre = createEncryptedFile({ safeStorage, fileSystem, filePath: secretsPath })
  let accountAliases = Object.create(null)

  /**
   * Lê o registro. Arquivo ausente é a lista vazia de quem nunca criou conta;
   * qualquer outra falha (JSON quebrado, formato inesperado, sem permissão)
   * lança `CLI_ACCOUNTS_STORE_UNREADABLE`, para ninguém gravar por cima.
   */
  function readStoreDocument() {
    let raw
    try {
      raw = fileSystem.readFileSync(storePath, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return { accounts: [], accountAliases: Object.create(null) }
      }
      throw createStoreUnreadableError()
    }

    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw createStoreUnreadableError()
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.accounts)) {
      throw createStoreUnreadableError()
    }

    return {
      accounts: parsed.accounts,
      accountAliases: normalizeAliasMap(parsed.accountAliases),
    }
  }

  function readStore() {
    const document = readStoreDocument()
    accountAliases = canonicalizeAliases(
      document.accountAliases,
      new Set(document.accounts.map((account) => account?.id).filter(isNonEmptyText)),
    )
    return document.accounts
  }

  function writeStore(accounts, aliases = accountAliases) {
    const normalizedAliases = canonicalizeAliases(
      aliases,
      new Set(accounts.map((account) => account?.id).filter(isNonEmptyText)),
    )
    const document = { accounts }

    if (Object.keys(normalizedAliases).length > 0) {
      document.accountAliases = normalizedAliases
    }

    accountAliases = normalizedAliases
    writeFileAtomically(
      fileSystem,
      storePath,
      `${JSON.stringify(document, null, 2)}\n`,
      'utf8',
    )
  }

  function buildDuplicateGroups(accounts, storedAliases) {
    const canonicalByLabel = new Map()
    const accountsById = new Map(
      accounts.filter((account) => isNonEmptyText(account?.id)).map((account) => [account.id, account]),
    )
    const migratedAccounts = []
    const groupsByCanonicalId = new Map()

    for (const account of accounts) {
      const canGroup =
        isNonEmptyText(account?.id) &&
        isNonEmptyText(account?.providerId) &&
        typeof account?.label === 'string' &&
        normalizeAccountLabel(account.label) !== ''

      if (!canGroup) {
        migratedAccounts.push(account)
        continue
      }

      const key = `${account.providerId}\u0000${normalizeAccountLabel(account.label)}`
      const canonical = canonicalByLabel.get(key)

      if (!canonical) {
        canonicalByLabel.set(key, account)
        migratedAccounts.push(account)
        continue
      }

      if (canonical.id === account.id) {
        continue
      }

      let group = groupsByCanonicalId.get(canonical.id)
      if (!group) {
        group = {
          canonical,
          duplicateIds: [],
          providerId: canonical.providerId,
        }
        groupsByCanonicalId.set(canonical.id, group)
      }

      if (!group.duplicateIds.includes(account.id)) {
        group.duplicateIds.push(account.id)
      }
    }

    const canonicalIds = new Set(
      migratedAccounts.map((account) => account?.id).filter(isNonEmptyText),
    )
    const aliases = canonicalizeAliases(storedAliases, canonicalIds)

    for (const [alias, target] of Object.entries(aliases)) {
      const canonical = accountsById.get(target) ?? migratedAccounts.find((account) => account.id === target)
      if (!canonical) {
        continue
      }

      let group = groupsByCanonicalId.get(canonical.id)
      if (!group) {
        group = {
          canonical,
          duplicateIds: [],
          providerId: canonical.providerId,
        }
        groupsByCanonicalId.set(canonical.id, group)
      }

      if (!group.duplicateIds.includes(alias)) {
        group.duplicateIds.push(alias)
      }
    }

    for (const group of groupsByCanonicalId.values()) {
      for (const duplicateId of group.duplicateIds) {
        aliases[duplicateId] = group.canonical.id
      }
    }

    return {
      accounts: migratedAccounts,
      aliases: canonicalizeAliases(aliases, canonicalIds),
      groups: [...groupsByCanonicalId.values()].filter((group) => group.duplicateIds.length > 0),
    }
  }

  function copyMissingProfileEntries(providerId, canonicalId, duplicateId) {
    let sourceDir
    let targetDir

    try {
      sourceDir = getProfileDir(userData, providerId, duplicateId)
      targetDir = getProfileDir(userData, providerId, canonicalId)
      if (!fileSystem.existsSync(sourceDir)) {
        return
      }

      fileSystem.mkdirSync(targetDir, { recursive: true })
      for (const entry of fileSystem.readdirSync(sourceDir)) {
        const sourcePath = path.join(sourceDir, entry)
        const targetPath = path.join(targetDir, entry)
        if (fileSystem.existsSync(targetPath)) {
          continue
        }
        try {
          fileSystem.cpSync(sourcePath, targetPath, { recursive: true })
        } catch {}
      }
    } catch {}
  }

  function quarantineDuplicateProfile(providerId, duplicateId) {
    try {
      const sourceDir = getProfileDir(userData, providerId, duplicateId)
      if (!fileSystem.existsSync(sourceDir)) {
        return
      }

      const backupDir = path.join(
        userData,
        DUPLICATE_PROFILE_BACKUP_DIRNAME,
        providerId,
        duplicateId,
      )
      if (fileSystem.existsSync(backupDir)) {
        return
      }

      fileSystem.mkdirSync(path.dirname(backupDir), { recursive: true })
      fileSystem.renameSync(sourceDir, backupDir)
    } catch {}
  }

  function getAccountSecret(accountId, secrets) {
    const canonicalId = resolveAccountIdAlias(accountId, accountAliases)
    if (hasSecretValue(secrets?.[canonicalId])) {
      return secrets[canonicalId]
    }

    for (const alias of legacyAccountIdsFor(canonicalId)) {
      if (hasSecretValue(secrets?.[alias])) {
        return secrets[alias]
      }
    }

    return undefined
  }

  /**
   * Passa a chave de um id duplicado para o canônico e apaga as sobras, numa gravação só. Falhar não
   * perde nada: o registro já guarda os apelidos, por onde a chave antiga continua sendo achada.
   */
  async function migrateDuplicateSecrets(groups) {
    try {
      const secrets = await loadSecretsForWrite()
      let changed = false

      for (const group of groups) {
        for (const duplicateId of group.duplicateIds) {
          if (!hasSecretValue(secrets[group.canonical.id])) {
            if (!hasSecretValue(secrets[duplicateId])) {
              continue
            }
            secrets[group.canonical.id] = secrets[duplicateId]
            changed = true
          }
        }
        if (!hasSecretValue(secrets[group.canonical.id])) {
          continue
        }
        for (const duplicateId of group.duplicateIds) {
          if (duplicateId in secrets) {
            delete secrets[duplicateId]
            changed = true
          }
        }
      }

      if (changed) {
        await writeSecrets(secrets)
      }
    } catch {}
  }

  /** @returns grupos cujas chaves ainda precisam ser levadas para o id canônico. */
  function migrateStoredDuplicates() {
    let document
    try {
      document = readStoreDocument()
    } catch (error) {
      if (error?.code === STORE_UNREADABLE_CODE) {
        return []
      }
      throw error
    }

    const migration = buildDuplicateGroups(document.accounts, document.accountAliases)
    const accountsChanged = migration.accounts.length !== document.accounts.length
    const aliasesChanged = !aliasMapsEqual(migration.aliases, document.accountAliases)

    if (!accountsChanged && !aliasesChanged && migration.groups.length === 0) {
      accountAliases = migration.aliases
      return []
    }

    for (const group of migration.groups) {
      for (const duplicateId of group.duplicateIds) {
        copyMissingProfileEntries(group.providerId, group.canonical.id, duplicateId)
      }
    }

    try {
      writeStore(migration.accounts, migration.aliases)
    } catch {
      return []
    }

    for (const group of migration.groups) {
      try {
        mergeAccountReferences?.({
          canonicalId: group.canonical.id,
          duplicateIds: group.duplicateIds,
          providerId: group.providerId,
        })
      } catch {}

      for (const duplicateId of group.duplicateIds) {
        quarantineDuplicateProfile(group.providerId, duplicateId)
      }
    }

    return migration.groups.filter((group) => usesSecret(group.canonical))
  }

  function legacyAccountIdsFor(accountId) {
    return Object.keys(accountAliases).filter(
      (alias) => resolveAccountIdAlias(alias, accountAliases) === accountId,
    )
  }

  function list(providerId) {
    const accounts = readStore()
    const secrets = accounts.some(usesSecret)
      ? readSecrets()
      : {}
    const filtered = providerId
      ? accounts.filter((account) => account.providerId === providerId)
      : accounts
    return filtered.map((account) =>
      toPublicAccount(account, secrets, legacyAccountIdsFor(account.id)),
    )
  }

  function findAccount(accountId) {
    const accounts = readStore()
    const resolvedId = resolveAccountIdAlias(accountId, accountAliases)
    return accounts.find((account) => account.id === resolvedId) ?? null
  }

  /**
   * Confere a conta escolhida contra o provedor que vai nascer no terminal.
   *
   * A checagem fica na loja para que nenhum boundary precise confiar apenas no
   * objeto recebido do renderer antes de pedir o ambiente do perfil.
   */
  function validateAccount(accountId, providerId) {
    if (typeof accountId !== 'string' || !accountId.trim()) {
      return { ok: false, message: appText('O identificador da conta é inválido.', 'The account identifier is invalid.') }
    }

    if (typeof providerId !== 'string' || !providerId.trim()) {
      return { ok: false, message: appText('O identificador do provedor é inválido.', 'The provider identifier is invalid.') }
    }

    let account
    try {
      account = findAccount(accountId.trim())
    } catch (error) {
      if (error?.code === STORE_UNREADABLE_CODE) {
        return { ok: false, message: error.message }
      }
      throw error
    }

    if (!account) {
      return { ok: false, message: appText('A conta selecionada não existe mais.', 'The selected account no longer exists.') }
    }

    if (account.providerId !== providerId.trim()) {
      return {
        ok: false,
        message: appText('A conta selecionada pertence a outro provedor.', 'The selected account belongs to another provider.'),
      }
    }

    if (usesSecret(account) && vaultUnreadable()) {
      return {
        ok: false,
        message: appText('O app não conseguiu ler a chave desta conta: o chaveiro do sistema não a liberou. Se ele está pedindo a senha, responda e abra o terminal de novo; se você negou, feche e abra o app.', 'The app couldn\'t read this account\'s key: the system keychain hasn\'t released it. If it is asking for the password, answer and open the terminal again; if you denied it, close and reopen the app.'),
      }
    }

    if (account.providerId === 'openia' && !hasConfiguredSecret(account.id)) {
      return {
        ok: false,
        message: appText('A conta do Openia não tem uma chave configurada.', 'The Openia account has no key configured.'),
      }
    }

    if (isClaudeApiKeyAccount(account) && !hasConfiguredSecret(account.id)) {
      return {
        ok: false,
        message: appText('A conta do Claude por chave de API não tem uma chave configurada.', 'The Claude API key account has no key configured.'),
      }
    }

    if (isGeminiKeyAccount(account) && !hasConfiguredSecret(account.id)) {
      return {
        ok: false,
        message: appText('A conta do Gemini por chave não tem uma chave configurada.', 'The Gemini key account has no key configured.'),
      }
    }

    return { ok: true, account }
  }

  /**
   * Cria a conta e a pasta de login dela, ainda vazia. O login acontece na
   * primeira vez que um terminal nasce nesse perfil: a CLI percebe que não há
   * credencial e conduz o próprio fluxo, dentro do terminal.
   */
  function create({ providerId, label, authKind }) {
    if (!supportsProfiles(providerId)) {
      throw new Error(appText('Esta CLI não aceita mais de uma conta no app.', 'This CLI does not accept more than one account in the app.'))
    }

    const name = typeof label === 'string' ? label.trim().slice(0, 60) : ''

    if (!name) {
      throw new Error(appText('Informe um nome para a conta.', 'Enter a name for the account.'))
    }

    // Lido antes de criar a pasta: com o registro ilegível, nada é criado.
    const accounts = readStore()
    const normalizedName = normalizeAccountLabel(name)
    const alreadyExists = accounts.some(
      (existing) =>
        existing?.providerId === providerId &&
        typeof existing.label === 'string' &&
        normalizeAccountLabel(existing.label) === normalizedName,
    )

    if (alreadyExists) {
      throw createDuplicateAccountError(name)
    }

    const porChave = authKind !== undefined && authKind !== null && authKind !== 'login'

    // O Openia também guarda chave, mas não tem tipo: pede a chave sempre.
    if (porChave && !isClaudeApiKeyAccount({ providerId, authKind }) && !isGeminiKeyAccount({ providerId, authKind })) {
      throw new Error(appText('Este tipo de conta não existe para esta CLI.', 'This account type does not exist for this CLI.'))
    }

    const account = {
      id: randomUUID(),
      providerId,
      label: name,
      createdAt: new Date().toISOString(),
      ...(porChave ? { authKind } : {}),
    }

    const profileDir = getProfileDir(userData, providerId, account.id)
    fileSystem.mkdirSync(profileDir, { recursive: true })

    try {
      mirrorHomeEntries(providerId, profileDir)
      if (isGeminiKeyAccount(account)) selectGeminiAuthType(profileDir, account.authKind)
      writeStore([...accounts, account])
    } catch (error) {
      // Sem registro a pasta nunca seria achada nem apagada por `remove` — e no
      // Gemini ela já guarda cópia de .ssh. Desfaz o que foi criado; se nem a
      // limpeza for possível, o erro que sobe continua sendo o da criação.
      try {
        fileSystem.rmSync(profileDir, { recursive: true, force: true })
      } catch {
        // Melhor esforço.
      }
      throw error
    }

    return account
  }

  /**
   * Grava dados inertes da conta (só sessões do GitHub): login, nome, avatar e
   * identidade de commit. Lista fechada de campos, para o chamador nunca
   * conseguir trocar `id`, `providerId` nem inventar chave nova no registro.
   */
  function update(accountId, patch) {
    const accounts = readStore()
    const resolvedId = resolveAccountIdAlias(typeof accountId === 'string' ? accountId.trim() : '', accountAliases)
    const index = accounts.findIndex((item) => item?.id === resolvedId)

    if (index === -1) {
      throw new Error(appText('A conta não existe.', 'The account does not exist.'))
    }

    const account = accounts[index]

    if (account.providerId !== 'github') {
      throw new Error(appText('Só as sessões do GitHub aceitam atualização de dados.', 'Only GitHub sessions accept data updates.'))
    }

    const changes = {}

    for (const [field, value] of Object.entries(patch ?? {})) {
      if (!GITHUB_UPDATABLE_FIELDS.includes(field)) {
        throw new Error(appText(`O campo "${field}" não pode ser alterado.`, `The field "${field}" cannot be changed.`))
      }

      if (value !== null && typeof value !== 'string' && typeof value !== 'number') {
        throw new Error(appText(`O valor de "${field}" é inválido.`, `The value of "${field}" is invalid.`))
      }

      changes[field] = typeof value === 'string' ? value.trim() : value
    }

    if ('label' in changes) {
      changes.label = typeof changes.label === 'string' ? changes.label.slice(0, 60) : ''

      if (!changes.label) {
        throw new Error(appText('Informe um nome para a conta.', 'Enter a name for the account.'))
      }

      const normalized = normalizeAccountLabel(changes.label)
      const duplicate = accounts.some(
        (existing) =>
          existing !== account &&
          existing?.providerId === 'github' &&
          typeof existing.label === 'string' &&
          normalizeAccountLabel(existing.label) === normalized,
      )

      if (duplicate) {
        throw createDuplicateAccountError(changes.label)
      }
    }

    const updated = { ...account, ...changes }
    const next = [...accounts]
    next[index] = updated
    writeStore(next)

    return toPublicAccount(updated, {}, legacyAccountIdsFor(updated.id))
  }

  /** Troca o nome de uma conta de CLI. A pasta de login e o id não mudam. */
  function rename(accountId, label) {
    const accounts = readStore()
    const resolvedId = resolveAccountIdAlias(typeof accountId === 'string' ? accountId.trim() : '', accountAliases)
    const account = accounts.find((item) => item?.id === resolvedId)

    if (!account) {
      throw new Error(appText('A conta não existe.', 'The account does not exist.'))
    }

    if (account.providerId === 'github') {
      throw new Error(appText('O nome das sessões do GitHub é trocado no tópico GitHub.', 'GitHub session names are changed in the GitHub topic.'))
    }

    const name = typeof label === 'string' ? label.trim().slice(0, 60) : ''

    if (!name) {
      throw new Error(appText('Informe um nome para a conta.', 'Enter a name for the account.'))
    }

    const normalized = normalizeAccountLabel(name)
    const duplicate = accounts.some(
      (existing) =>
        existing !== account &&
        existing?.providerId === account.providerId &&
        typeof existing.label === 'string' &&
        normalizeAccountLabel(existing.label) === normalized,
    )

    if (duplicate) {
      throw createDuplicateAccountError(name)
    }

    const updated = { ...account, label: name }
    writeStore(accounts.map((item) => (item === account ? updated : item)))

    return toPublicAccount(updated, usesSecret(updated) ? readSecrets() : {}, legacyAccountIdsFor(updated.id))
  }

  /** Terminais vivos que nasceram nesta conta. */
  function listAccountSessions(accountId) {
    return listLiveSessions()
      .filter(
        (session) =>
          resolveAccountIdAlias(session?.accountId, accountAliases) === accountId,
      )
      .map(toAffectedSession)
  }

  /**
   * Remove a conta e apaga a pasta de login dela.
   *
   * Apagar é o certo aqui: o que está lá é credencial daquela conta, e manter
   * pasta órfã com token válido é pior que perder o login. A pessoa refaz o
   * login se recriar a conta.
   *
   * Sem `confirmed === true`, nada é apagado: a resposta traz os terminais
   * vivos na conta para a confirmação listá-los. Com a confirmação, todo
   * terminal vivo precisa estar em `acknowledgedSessionIds`; um que abriu
   * depois da pergunta devolve a confirmação com a lista nova, porque a
   * pessoa não aceitou perder o login dele.
   *
   * `ENOENT` é sucesso idempotente: a pasta pode ter sido removida por fora
   * antes da confirmação. Qualquer outro erro interrompe a operação antes de
   * esquecer a chave ou atualizar o registro, para que a conta continue
   * disponível para uma nova tentativa.
   *
   * @param {string} accountId
   * @param {{ confirmed?: boolean, acknowledgedSessionIds?: string[] }} [options]
   * @returns {Promise<{ removed: boolean, requiresConfirmation?: true, sessions: Array<{ sessionId: string, cwd: string, startedAt: number | null }>, chainCleaned?: boolean }>}
   */
  function remove(accountId, options) {
    return cofre.emFila(() => removeInTurn(accountId, options))
  }

  async function removeInTurn(accountId, { confirmed = false, acknowledgedSessionIds = [] } = {}) {
    // Só o Openia e o Claude por chave de API têm chave. Com o arquivo de
    // chaves ilegível, recusa antes de mexer em qualquer coisa: esquecer a
    // chave regravaria o arquivo sem as das outras contas. Vem antes de tudo,
    // para os terminais serem contados e a pasta apagada sem espera no meio.
    const alvo = findAccount(accountId)
    const hasSecret = Boolean(safeStorage) && Boolean(alvo) && usesSecret(alvo)
    if (confirmed === true && hasSecret) {
      await loadSecretsForWrite()
    }

    const accounts = readStore()
    const resolvedId = resolveAccountIdAlias(accountId, accountAliases)
    const account = accounts.find((item) => item.id === resolvedId)

    if (!account) {
      return { removed: false, sessions: [] }
    }

    const sessions = listAccountSessions(account.id)
    const acknowledged = new Set(Array.isArray(acknowledgedSessionIds) ? acknowledgedSessionIds : [])

    if (confirmed !== true || sessions.some((session) => !acknowledged.has(session.sessionId))) {
      return { removed: false, requiresConfirmation: true, sessions }
    }

    try {
      fileSystem.rmSync(getProfileDir(userData, account.providerId, account.id), {
        recursive: true,
        force: true,
      })
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        const failure = new Error(
          appText('Não foi possível apagar a pasta de login da conta. A conta e a credencial foram preservadas; corrija o bloqueio e tente novamente.', 'Could not delete the account sign-in folder. The account and credential were kept; fix what is locking it and try again.'),
        )
        failure.code = 'CLI_ACCOUNT_PROFILE_REMOVE_FAILED'
        throw failure
      }
    }

    if (hasSecret) {
      await forgetSecretInTurn(account.id)
    }
    // Relido: uma conta pode ter sido criada ou renomeada enquanto a chave era gravada.
    const atuais = readStore()
    const aliases = Object.fromEntries(
      Object.entries(accountAliases).filter(([, target]) => target !== account.id),
    )
    writeStore(atuais.filter((item) => item.id !== account.id), aliases)

    return { removed: true, sessions, chainCleaned: forgetInChain(account.id) }
  }

  /**
   * Limpa a conta nas tabelas da cadeia depois que ela já saiu do registro.
   * Uma falha aqui não desfaz a remoção (a pasta de login já foi apagada):
   * volta como `false` para o chamador registrar, e a recuperação do início
   * tira as linhas de conta que não existe mais.
   */
  function forgetInChain(accountId) {
    if (typeof forgetChainAccount !== 'function') {
      return true
    }

    try {
      forgetChainAccount(accountId)
      return true
    } catch {
      return false
    }
  }

  /**
   * Apaga a cópia de `.ssh` que versões antigas espelhavam para dentro dos
   * perfis com HOME próprio (levava as chaves privadas). Só mexe em
   * `<pasta de dados>/cli-profiles/<cli>/<id>/.ssh`; se `.ssh` for um link,
   * remove o link e nunca o destino. Melhor esforço: falha não impede o app.
   */
  function scrubMirroredSsh() {
    let accounts
    try {
      accounts = readStore()
    } catch {
      return
    }

    for (const account of accounts) {
      if (getIsolation(account.providerId)?.kind !== 'env-home') {
        continue
      }

      try {
        removeTree(path.join(getProfileDir(userData, account.providerId, account.id), '.ssh'))
      } catch {
        // Melhor esforço; tenta de novo na próxima abertura.
      }
    }
  }

  function removeTree(target) {
    let stat
    try {
      stat = fileSystem.lstatSync(target)
    } catch {
      return
    }

    if (!stat.isDirectory()) {
      fileSystem.unlinkSync(target)
      return
    }

    // `rmSync` já falhou em silêncio em caminho com acento; remove arquivo a arquivo.
    for (const name of fileSystem.readdirSync(target)) {
      removeTree(path.join(target, name))
    }
    fileSystem.rmdirSync(target)
  }

  /**
   * Copia da home real o que um perfil com HOME próprio precisa para o
   * trabalho continuar funcionando: identidade do git e registro do npm. O
   * `.ssh` fica de fora de propósito: copiá-lo duplicava as chaves privadas na
   * pasta de dados do app (backup, sincronização). O ssh do git lê o `~/.ssh`
   * real por `GIT_SSH_COMMAND` (cli-account-profiles.cjs).
   */
  /**
   * Deixa o tipo de login já escolhido no perfil. Sem isso a CLI abre a tela de
   * escolha e o campo de chave dela, que grava a chave no cofre do sistema — o
   * mesmo que o Login do sistema lê.
   */
  function selectGeminiAuthType(profileDir, selectedType) {
    const dir = path.join(profileDir, '.gemini')
    fileSystem.mkdirSync(dir, { recursive: true })
    fileSystem.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ security: { auth: { selectedType } } }))
  }

  function mirrorHomeEntries(providerId, profileDir) {
    for (const entry of getMirrorEntries(providerId)) {
      const origin = path.join(homeDir, entry)
      const target = path.join(profileDir, entry)

      try {
        if (!fileSystem.existsSync(origin) || fileSystem.existsSync(target)) {
          continue
        }

        fileSystem.cpSync(origin, target, { recursive: true })
      } catch {
        // O espelho é conveniência: sem ele o terminal ainda abre, só perde a
        // configuração daquela ferramenta.
      }
    }
  }

  // --- Segredo do Openia -------------------------------------------------

  /**
   * Lê as chaves para GRAVAR. Arquivo ausente é o mapa vazio; qualquer outra
   * falha (não decifra, JSON quebrado, formato inesperado) lança
   * `CLI_ACCOUNT_SECRETS_UNREADABLE`. Tratar o ilegível como vazio fazia a
   * próxima gravação regravar o arquivo só com a chave nova, apagando as das
   * outras contas — a mesma proteção que o registro já tem.
   */
  async function loadSecretsForWrite() {
    let parsed
    try {
      parsed = JSON.parse(await cofre.carregar())
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return {}
      }
      throw createSecretsUnreadableError()
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw createSecretsUnreadableError()
    }

    return parsed
  }

  /**
   * Lê as chaves para exibir ou montar o ambiente: ilegível conta como "sem
   * chave" (a conta aparece sem chave configurada e o terminal recusa abrir),
   * sem derrubar a lista. Nunca serve de base para uma gravação.
   */
  function readSecrets() {
    if (!safeStorage) {
      return {}
    }

    try {
      const parsed = JSON.parse(cofre.ler())
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return {}
    }
  }

  /** Há chaves guardadas e o cofre não as abre agora: diferente de a conta não ter chave. */
  function vaultUnreadable() {
    try {
      JSON.parse(cofre.ler())
      return false
    } catch (error) {
      return error?.code !== 'ENOENT'
    }
  }

  function hasConfiguredSecret(accountId) {
    return hasSecretValue(getAccountSecret(accountId, readSecrets()))
  }

  function toPublicAccount(account, secrets, legacyAccountIds = []) {
    const publicAccount =
      legacyAccountIds.length > 0 ? { ...account, legacyAccountIds } : account

    if (!usesSecret(account)) {
      return publicAccount
    }

    return {
      ...publicAccount,
      // Nunca devolve a chave: o renderer só precisa saber se existe uma.
      secretConfigured: hasSecretValue(getAccountSecret(account.id, secrets)),
    }
  }

  function hasSecretValue(secret) {
    return typeof secret === 'string' && secret.trim() !== ''
  }

  /**
   * Contas que guardam chave: o Openia, o Claude por chave de API e o Gemini por
   * chave (API ou Vertex AI). As outras só têm a pasta de login, escrita pela
   * própria CLI.
   */
  function usesSecret(account) {
    return account?.providerId === 'openia' || isClaudeApiKeyAccount(account) || isGeminiKeyAccount(account)
  }

  async function writeSecrets(secrets) {
    // Mesma escrita atômica do registro: um arquivo cifrado pela metade não
    // decifra, e a próxima chave gravada apagaria a das outras contas.
    const anteriores = mirror ? readSecrets() : {}
    await cofre.gravar(JSON.stringify(secrets))
    await mirror?.(anteriores, secrets)
  }

  /**
   * Recusa gravar quando o sistema não tem criptografia de verdade.
   *
   * No Linux o `safeStorage` cai num backend `basic`, que apenas ofusca. Uma
   * chave de API gravada assim está, na prática, em texto — melhor recusar e
   * explicar do que dar a impressão de que está protegida.
   */
  async function canStoreSecret() {
    // `basic_text` é o nome atual (Electron recente) do armazenamento sem
    // chaveiro: o backend vem antes.
    try {
      const backend = safeStorage?.getSelectedStorageBackend?.()
      if (backend === 'basic' || backend === 'basic_text') {
        return {
          ok: false,
          reason:
            appText('O sistema está sem chaveiro (backend "basic"): a chave ficaria praticamente em texto. Instale/desbloqueie o chaveiro para usar uma conta por chave (Openia, Claude ou Gemini).', 'The system has no keyring ("basic" backend): the key would be stored as nearly plain text. Install/unlock the keyring to use a key account (Openia, Claude or Gemini).'),
        }
      }
    } catch {
      // Plataforma sem esse método: o cifraDisponivel abaixo responde.
    }

    if (!(await cifraDisponivel(safeStorage))) {
      return { ok: false, reason: appText('O sistema não oferece armazenamento cifrado.', 'The system does not offer encrypted storage.') }
    }

    return { ok: true, reason: null }
  }

  function setSecret(accountId, secret) {
    return cofre.emFila(() => setSecretInTurn(accountId, secret))
  }

  async function setSecretInTurn(accountId, secret) {
    const account = findAccount(typeof accountId === 'string' ? accountId.trim() : '')
    if (!account || !usesSecret(account)) {
      throw new Error(appText('A conta não existe ou não guarda chave.', 'The account does not exist or holds no key.'))
    }

    const permitido = await canStoreSecret()

    if (!permitido.ok) {
      throw new Error(permitido.reason)
    }

    if (typeof secret !== 'string' || !secret.trim()) {
      throw new Error(appText('Informe a chave da conta.', 'Enter the account key.'))
    }

    if (secret.trim().length > 4096) {
      throw new Error(appText('A chave da conta é longa demais.', 'The account key is too long.'))
    }

    await writeSecrets({ ...(await loadSecretsForWrite()), [account.id]: secret.trim() })
  }

  function forgetSecret(accountId) {
    return cofre.emFila(() => forgetSecretInTurn(accountId))
  }

  async function forgetSecretInTurn(accountId) {
    if (!safeStorage) {
      return
    }

    const secrets = await loadSecretsForWrite()
    const canonicalId = resolveAccountIdAlias(accountId, accountAliases)
    const ids = [canonicalId, ...legacyAccountIdsFor(canonicalId)]
    const found = ids.some((id) => id in secrets)

    if (!found) {
      return
    }

    for (const id of ids) {
      delete secrets[id]
    }
    await writeSecrets(secrets)
  }

  /**
   * Ambiente do terminal para a conta escolhida. O segredo sai daqui direto
   * para o processo filho, sem passar pelo renderer nem por log.
   *
   * Devolve só as variáveis do perfil. Quem junta com o ambiente base usa
   * `applyProfileEnv` (cli-account-profiles.cjs), que também tira as chaves
   * de API herdadas do app: espalhar este objeto por cima do `process.env`
   * deixaria a CLI cobrar pela chave, não pela conta.
   */
  function buildEnv(accountId, expectedProviderId) {
    const hasAccount = accountId !== undefined && accountId !== null && accountId !== ''

    // O login do sistema não depende do registro: um arquivo ilegível não pode
    // impedir o terminal sem conta de abrir.
    if (!hasAccount) {
      return {}
    }

    const account = findAccount(accountId)

    if (!account) {
      if (expectedProviderId) {
        throw new Error(appText('A conta selecionada não existe mais.', 'The selected account no longer exists.'))
      }
      return {}
    }

    if (expectedProviderId && account.providerId !== expectedProviderId) {
      throw new Error(appText('A conta selecionada pertence a outro provedor.', 'The selected account belongs to another provider.'))
    }

    const env = buildProfileEnv({
      providerId: account.providerId,
      profileDir: getProfileDir(userData, account.providerId, account.id),
      secret: usesSecret(account) ? getAccountSecret(account.id, readSecrets()) : undefined,
      homeDir,
      authKind: account.authKind,
    })
    if (platformName === 'win32' && env.USERPROFILE) createAppData(env.USERPROFILE)
    return env
  }

  /**
   * Conta com outra pasta pessoal: o Windows procura `AppData` dentro dela, e sem essas pastas o
   * Edge e o Chrome que o agente abre (MCP de navegador) caem na partida.
   */
  function createAppData(home) {
    for (const pasta of ['Local', 'Roaming']) {
      try {
        fileSystem.mkdirSync(path.join(home, 'AppData', pasta), { recursive: true })
      } catch {
        // O terminal abre do mesmo jeito; só o navegador do agente não.
      }
    }
  }

  /**
   * Onde o leitor de quota deve olhar para esta conta.
   *
   * O painel lia sempre o login do sistema; com login por conta, a quota de
   * cada uma está na pasta dela. Só as CLIs que guardam quota em arquivo têm
   * o que responder aqui.
   */
  function buildProbeOptions(accountId) {
    const accounts = readStore()
    const resolvedId = resolveAccountIdAlias(accountId, accountAliases)
    const account = accounts.find((item) => item.id === resolvedId)

    if (!account) {
      return {}
    }

    const profileDir = getProfileDir(userData, account.providerId, account.id)

    if (account.providerId === 'codex') {
      return { codexHome: profileDir }
    }

    if (account.providerId === 'claude') {
      return { claudeConfigDir: profileDir }
    }

    return {}
  }

  const duplicados = migrateStoredDuplicates()
  scrubMirroredSsh()

  // O arquivo de chaves: decifra o que já existe, termina a migração e, com a cópia
  // ligada (vault-mirror.cjs), leva as chaves ao cofre do sistema.
  const pronto = cofre.emFila(async () => {
    if (!safeStorage) return
    await cofre.carregar().catch(() => {})
    if (duplicados.length > 0) await migrateDuplicateSecrets(duplicados)
    const guardados = mirror ? readSecrets() : {}
    if (Object.keys(guardados).length > 0) await mirror({}, guardados)
  }).catch(() => {})

  return {
    buildEnv,
    buildProbeOptions,
    canStoreSecret,
    create,
    forgetSecret,
    /** `true` quando a conta é do Claude por chave de API (abre o bloco de conversa). */
    isApiKeyAccount: (accountId) => {
      try {
        return isClaudeApiKeyAccount(findAccount(accountId))
      } catch {
        return false
      }
    },
    list,
    pronto,
    remove,
    rename,
    resolveAccountId: (accountId) => {
      const accounts = readStore()
      const resolvedId = resolveAccountIdAlias(accountId, accountAliases)
      return accounts.some((account) => account.id === resolvedId) ? resolvedId : null
    },
    setSecret,
    storePath,
    update,
    validateAccount,
  }
}

module.exports = {
  DUPLICATE_ACCOUNT_CODE,
  STORE_UNREADABLE_CODE,
  createCliAccountStore,
}
