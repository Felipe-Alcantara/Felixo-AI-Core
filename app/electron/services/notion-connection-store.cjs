'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { writeFileAtomically } = require('../core/atomic-write.cjs')
const { cifraDisponivel, createEncryptedFile } = require('../core/encrypted-file.cjs')

const STORE_FILE = 'notion-connections.json'
const SECRETS_FILE = 'notion-connection-secrets.bin'

/**
 * Stores the public metadata of a person's own Notion connections separately
 * from their credential. The renderer never sees a token: it only receives
 * `hasToken`, and the main process obtains the decrypted value immediately
 * before making an API request.
 */
function createNotionConnectionStore({
  userData,
  safeStorage,
  fileSystem = fs,
  idFactory = randomUUID,
  now = () => new Date().toISOString(),
  mirror = null,
} = {}) {
  if (typeof userData !== 'string' || !userData.trim()) {
    throw new Error('createNotionConnectionStore requer userData.')
  }

  const configDir = path.join(userData, 'config')
  const storePath = path.join(configDir, STORE_FILE)
  const secretsPath = path.join(configDir, SECRETS_FILE)
  const cofre = createEncryptedFile({ safeStorage, fileSystem, filePath: secretsPath })

  function readMetadata() {
    try {
      const parsed = JSON.parse(fileSystem.readFileSync(storePath, 'utf8'))
      return Array.isArray(parsed?.connections) ? parsed.connections : []
    } catch {
      return []
    }
  }

  function writeMetadata(connections) {
    writeFileAtomically(
      fileSystem,
      storePath,
      `${JSON.stringify({ connections }, null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600 },
    )
    chmodPrivate(storePath)
  }

  function readSecrets() {
    if (!safeStorage) return {}

    try {
      const parsed = JSON.parse(cofre.ler())
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : {}
    } catch {
      return {}
    }
  }

  /**
   * Lê o cofre para GRAVAR: arquivo ausente é o mapa vazio; qualquer outra
   * falha (chaveiro trocado, arquivo corrompido) recusa. Tratar o ilegível como
   * vazio regravaria só o token novo e apagaria o das outras conexões.
   */
  async function loadSecretsForWrite() {
    if (!safeStorage) return {}

    try {
      const parsed = JSON.parse(await cofre.carregar())
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch (error) {
      if (error?.code === 'ENOENT') return {}
      // Cai na recusa abaixo.
    }
    throw createSecretsUnreadableError()
  }

  function createSecretsUnreadableError() {
    return new Error(
      `O arquivo de tokens do Notion (${SECRETS_FILE}) está ilegível — por exemplo, depois de trocar o chaveiro do sistema. Nada foi gravado para não apagar os tokens das outras conexões; restaure o arquivo ou o chaveiro e tente de novo.`,
    )
  }

  async function writeSecrets(secrets) {
    const storage = await canStoreSecret()
    if (!storage.ok) {
      throw new Error(storage.reason)
    }

    const anteriores = mirror ? readSecrets() : {}
    await cofre.gravar(JSON.stringify(secrets), { mode: 0o600 })
    chmodPrivate(secretsPath)
    await mirror?.(anteriores, secrets)
  }

  function chmodPrivate(filePath) {
    try {
      fileSystem.chmodSync(filePath, 0o600)
    } catch {
      // Windows and some virtual filesystems do not expose POSIX modes.
    }
  }

  async function canStoreSecret() {
    // O Electron recente chama o armazenamento sem chaveiro de `basic_text`; o `basic` antigo ainda vale.
    // O backend vem antes: sem chaveiro, a mensagem útil é a do chaveiro.
    try {
      const backend = safeStorage?.getSelectedStorageBackend?.()
      if (backend === 'basic' || backend === 'basic_text') {
        return {
          ok: false,
          reason:
            'O chaveiro do sistema está indisponível (backend basic). Desbloqueie o chaveiro para guardar o token do Notion com segurança.',
        }
      }
    } catch {
      // Plataforma sem esse método: `cifraDisponivel` responde.
    }

    if (!(await cifraDisponivel(safeStorage))) {
      return {
        ok: false,
        reason: 'O sistema não oferece armazenamento cifrado para a conexão Notion.',
      }
    }

    return { ok: true, reason: null }
  }

  function normalizeLabel(value) {
    const label = typeof value === 'string' ? value.trim().slice(0, 80) : ''
    if (!label) throw new Error('Informe um nome para a conexão Notion.')
    return label
  }

  function normalizeToken(value) {
    const token = typeof value === 'string' ? value.trim() : ''
    if (!token || token.length > 4096 || /[\r\n]/.test(token)) {
      throw new Error('Informe um token Notion válido.')
    }
    return token
  }

  function normalizeProfileId(value) {
    const profileId = typeof value === 'string' ? value.trim().slice(0, 120) : ''
    return profileId || 'default'
  }

  function toPublic(connection, secrets = readSecrets()) {
    return {
      id: connection.id,
      label: connection.label,
      profileId: connection.profileId || 'default',
      createdAt: connection.createdAt,
      updatedAt: connection.updatedAt,
      lastTestedAt: connection.lastTestedAt || null,
      hasToken: hasSecret(secrets[connection.id]),
    }
  }

  function list() {
    const secrets = readSecrets()
    return readMetadata().map((connection) => toPublic(connection, secrets))
  }

  function find(connectionId) {
    const id = typeof connectionId === 'string' ? connectionId.trim() : ''
    return readMetadata().find((connection) => connection.id === id) || null
  }

  function getCredential(connectionId) {
    const connection = find(connectionId)
    if (!connection) return null

    const token = readSecrets()[connection.id]
    if (!hasSecret(token)) {
      return { connection: toPublic(connection), token: null }
    }

    return { connection: toPublic(connection), token }
  }

  function save(input = {}) {
    return cofre.emFila(() => salvar(input))
  }

  async function salvar(input) {
    await cofre.carregar().catch(() => {})
    const connections = readMetadata()
    const existingId = typeof input.id === 'string' ? input.id.trim() : ''
    const existing = existingId
      ? connections.find((connection) => connection.id === existingId)
      : null
    const id = existing?.id || idFactory()
    const previousToken = existing ? readSecrets()[id] : null
    const rawToken = typeof input.token === 'string' ? input.token.trim() : ''
    const token = rawToken || previousToken

    if (!hasSecret(token)) {
      throw new Error('Informe o token da conexão Notion.')
    }

    // Check this before mutating metadata. A failed encryption must not leave
    // a connection that can never be used.
    const storage = await canStoreSecret()
    if (!storage.ok) throw new Error(storage.reason)

    const timestamp = now()
    const connection = {
      id,
      label: normalizeLabel(input.label ?? existing?.label),
      profileId: normalizeProfileId(input.profileId ?? existing?.profileId),
      createdAt: existing?.createdAt || timestamp,
      updatedAt: timestamp,
      lastTestedAt: existing?.lastTestedAt || null,
    }

    await writeSecrets({ ...(await loadSecretsForWrite()), [id]: token })
    // Relido: `markTested` pode ter gravado enquanto o token era cifrado.
    const atuais = readMetadata()
    writeMetadata(
      existing
        ? atuais.map((item) => (item.id === id ? connection : item))
        : [...atuais, connection],
    )

    return toPublic(connection, { [id]: token })
  }

  function remove(connectionId) {
    return cofre.emFila(() => remover(connectionId))
  }

  async function remover(connectionId) {
    const connection = find(connectionId)
    if (!connection) return false

    const secrets = await loadSecretsForWrite()
    const antesDeRemover = { ...secrets }
    delete secrets[connection.id]
    if (Object.keys(secrets).length > 0) {
      await writeSecrets(secrets)
    } else {
      try {
        fileSystem.rmSync(secretsPath, { force: true })
      } catch {
        // Removing an already absent secret file is idempotent.
      }
      // O último token sai sem passar por `writeSecrets`.
      await mirror?.(antesDeRemover, {})
    }
    // Mutate public metadata last. If re-encrypting the remaining secrets
    // fails because a keyring disappeared, the connection remains usable and
    // the token is not orphaned behind a deleted metadata row.
    writeMetadata(readMetadata().filter((item) => item.id !== connection.id))
    return true
  }

  function markTested(connectionId) {
    const connections = readMetadata()
    const id = typeof connectionId === 'string' ? connectionId.trim() : ''
    const testedAt = now()
    let updated = null

    const next = connections.map((connection) => {
      if (connection.id !== id) return connection
      updated = { ...connection, lastTestedAt: testedAt, updatedAt: testedAt }
      return updated
    })

    if (!updated) return null
    writeMetadata(next)
    return toPublic(updated)
  }

  // Decifra o que já existe e, com a cópia ligada (vault-mirror.cjs), leva os tokens ao cofre do sistema.
  const pronto = cofre.emFila(async () => {
    if (!safeStorage) return
    await cofre.carregar()
    const guardados = mirror ? readSecrets() : {}
    if (Object.keys(guardados).length > 0) await mirror({}, guardados)
  }).catch(() => {})

  return {
    canStoreSecret,
    find,
    getCredential,
    list,
    markTested,
    pronto,
    remove,
    save,
    secretsPath,
    storePath,
  }
}

function hasSecret(value) {
  return typeof value === 'string' && value.trim() !== ''
}

module.exports = {
  SECRETS_FILE,
  STORE_FILE,
  createNotionConnectionStore,
  hasSecret,
}
