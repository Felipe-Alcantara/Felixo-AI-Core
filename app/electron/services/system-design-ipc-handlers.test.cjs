require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

const handlers = new Map()
const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return { ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) } }
  }

  return originalLoad.call(this, request, parent, isMain)
}
const {
  defaultConfig,
  normalizeConfig,
  SYSTEM_DESIGN_CONFIG_KEY,
  SYSTEM_DESIGN_SYNC_KEY,
  registerSystemDesignIpcHandlers,
} = require('./system-design-ipc-handlers.cjs')
const { registerQaLoggerIpcHandlers } = require('./qa-logger.cjs')
const { createStorageDatabase } = require('./storage/sqlite-database.cjs')
const { createSystemDesignRepository } = require('./storage/system-design-repository.cjs')
const { createProjectPathAccess } = require('./projects-path-security.cjs')
const { sourceDirName, sourceKey } = require('../core/system-design-source.cjs')
Module._load = originalLoad

const DEFAULT_URL = 'https://github.com/Felipe-Alcantara/Felixo-System-Design.git'
const DOKTOR_URL = 'https://github.com/acme/Doktor-SystemDesign'
const OTHER_URL = 'https://github.com/acme/Outro-SystemDesign'
const LEGACY_SHA = 'a'.repeat(40)

function appPaths() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-system-design-ipc-'))

  return {
    root,
    config: path.join(root, 'config'),
  }
}

test('chaves gravadas e config padrão', () => {
  assert.equal(SYSTEM_DESIGN_CONFIG_KEY, 'system-design.config')
  assert.equal(SYSTEM_DESIGN_SYNC_KEY, 'system-design.sync')
  const config = defaultConfig()
  assert.equal(config.enabled, true)
  assert.match(config.repoUrl, /Felixo-System-Design/)
  assert.equal(config.branch, 'main')
  assert.equal(config.guides.length, 1)
  assert.equal(config.lastSha, null)
  assert.equal(config.lastError, null)
})

test('normalizeConfig lê lixo como padrão e preserva o que um v1 sabia', () => {
  assert.deepEqual(normalizeConfig(null), defaultConfig())
  assert.deepEqual(normalizeConfig('texto'), defaultConfig())
  const result = normalizeConfig({
    enabled: true,
    repoUrl: 'https://github.com/user/repo.git',
    branch: 'develop',
    lastSha: 'abc1234',
    lastSyncedAt: '2026-05-08T00:00:00Z',
    lastError: 'erro de teste',
  })
  assert.equal(result.repoUrl, 'https://github.com/user/repo.git')
  assert.equal(result.branch, 'develop')
  assert.equal(result.lastSha, 'abc1234')
  assert.equal(result.lastSyncedAt, '2026-05-08T00:00:00Z')
  assert.equal(result.lastError, 'erro de teste')
  assert.equal(normalizeConfig({ enabled: 'sim' }).enabled, true)
  assert.equal(normalizeConfig({ enabled: false }).enabled, false)
})

test('normalizeConfig nunca preserva credencial de URL nem de erro', () => {
  const token = `ghp_${'b'.repeat(30)}`
  const result = normalizeConfig({
    repoUrl: `https://deploy:${token}@github.com/acme/private.git?access_token=${token}`,
    branch: 'main',
    lastSha: 'abc1234',
    lastError: `Command failed: git clone https://deploy:${token}@github.com/acme/private.git repo\nfatal: token=${token}`,
  })
  assert.doesNotMatch(JSON.stringify(result), new RegExp(token))
})

// ---------------------------------------------------------------------------
// Bancada: SQLite real, projetos registrados numa pasta temporária.
// ---------------------------------------------------------------------------

function setupHandlers(t, { rawConfig, syncSystemDesignRepository, legacyDocuments = [] } = {}) {
  handlers.clear()
  const paths = appPaths()
  // A raiz registrada não pode ter link simbólico em nenhum trecho, e no macOS o
  // tmpdir fica em /var -> /private/var: registra o caminho já resolvido.
  const projectsDir = path.join(paths.root, 'projetos')
  fs.mkdirSync(projectsDir, { recursive: true })
  const projectsRoot = fs.realpathSync(projectsDir)
  const database = createStorageDatabase({ databaseDir: path.join(paths.root, 'database') })

  if (rawConfig) {
    database.connection
      .prepare('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)')
      .run(SYSTEM_DESIGN_CONFIG_KEY, JSON.stringify(rawConfig), new Date().toISOString())
  }
  for (const document of legacyDocuments) {
    database.connection
      .prepare(
        `INSERT INTO system_design_documents (path, title, summary, content, byte_size, source_sha, metadata_json, updated_at)
         VALUES (?, ?, '', ?, 0, ?, '{}', ?)`,
      )
      .run(document.path, document.title, document.content, LEGACY_SHA, '2026-09-01T10:00:00.000Z')
  }

  const access = createProjectPathAccess({ listProjectRoots: () => [projectsRoot] })
  const syncCalls = []
  registerSystemDesignIpcHandlers(paths, {
    database,
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    authorizeProjectDirectory: (directory) => access.authorizeProjectDirectory(directory),
    syncSystemDesignRepository: async (options) => {
      syncCalls.push(options)
      if (syncSystemDesignRepository) return syncSystemDesignRepository(options)
      return { headSha: 'b'.repeat(40), indexedCount: 0, removedCount: 0 }
    },
  })

  t.after(() => {
    database.close()
    fs.rmSync(paths.root, { recursive: true, force: true })
  })

  const readSetting = (key) => {
    const row = database.connection.prepare('SELECT value_json FROM settings WHERE key = ?').get(key)
    return row ? JSON.parse(row.value_json) : null
  }

  return { database, paths, projectsRoot, syncCalls, readSetting }
}

const legacyDefault = () => ({
  enabled: true,
  repoUrl: DEFAULT_URL,
  branch: 'main',
  lastSha: LEGACY_SHA,
  lastSyncedAt: '2026-09-01T10:00:00.000Z',
  lastError: null,
})

function makeProject(projectsRoot, name, { guideFile, folders = [], git = true } = {}) {
  const root = path.join(projectsRoot, name)
  fs.mkdirSync(root, { recursive: true })
  if (git) fs.mkdirSync(path.join(root, '.git'), { recursive: true })
  if (guideFile !== undefined) {
    fs.mkdirSync(path.join(root, '.felixo'), { recursive: true })
    fs.writeFileSync(path.join(root, '.felixo', 'system-design.json'), guideFile)
  }
  for (const folder of folders) {
    fs.mkdirSync(path.join(root, folder.name), { recursive: true })
    for (const [file, content] of Object.entries(folder.files ?? {})) {
      fs.mkdirSync(path.dirname(path.join(root, folder.name, file)), { recursive: true })
      fs.writeFileSync(path.join(root, folder.name, file), content)
    }
  }
  return fs.realpathSync(root)
}

// ---------------------------------------------------------------------------

test('sync redige credenciais antes do SQLite, do log QA e da resposta IPC', async (t) => {
  const token = `ghp_${'c'.repeat(30)}`
  const repoUrl = `https://deploy:${token}@github.com/acme/private.git?access_token=${token}&scope=repo`
  const error = new Error(
    `Command failed: git clone ${repoUrl} repo\nfatal: Authentication failed for '${repoUrl}'\nAuthorization: Bearer ${token}`,
  )
  error.code = 128
  error.stage = 'clone'
  error.stderr = `fatal: Authentication failed for '${repoUrl}'\nAuthorization: Bearer ${token}`
  const { syncCalls, readSetting } = setupHandlers(t, {
    syncSystemDesignRepository: async () => {
      throw error
    },
  })
  registerQaLoggerIpcHandlers(() => null)
  handlers.get('qa-logger:clear')()

  const saved = handlers.get('system-design:save-config')(null, { repoUrl })
  assert.equal(saved.ok, true)
  assert.equal(saved.config.repoUrl, 'https://github.com/acme/private.git?scope=repo')

  const syncResult = await handlers.get('system-design:sync')()
  assert.equal(syncResult.ok, false)
  assert.equal(syncCalls[0].repoUrl, 'https://github.com/acme/private.git?scope=repo')
  assert.match(syncResult.message, /Falha no Git durante clone/)
  assert.match(syncResult.message, /Código: 128/)
  assert.doesNotMatch(JSON.stringify(syncResult), new RegExp(token))
  assert.doesNotMatch(syncResult.message, /Command failed: git clone/)

  for (const key of [SYSTEM_DESIGN_CONFIG_KEY, SYSTEM_DESIGN_SYNC_KEY]) {
    const serialized = JSON.stringify(readSetting(key))
    assert.doesNotMatch(serialized, new RegExp(token))
    assert.doesNotMatch(serialized, /Command failed: git clone/)
  }

  const entries = handlers.get('qa-logger:get')()
  assert.ok(entries.some((entry) => entry.scope === 'system-design:sync'))
  assert.doesNotMatch(JSON.stringify(entries), new RegExp(token))
})

test('ler uma configuração legada remove credencial já persistida', (t) => {
  const token = `ghp_${'d'.repeat(30)}`
  const { readSetting } = setupHandlers(t, {
    rawConfig: {
      enabled: true,
      repoUrl: `https://deploy:${token}@github.com/acme/private.git`,
      branch: 'main',
      lastSha: LEGACY_SHA,
      lastSyncedAt: null,
      lastError: `Command failed: git clone https://deploy:${token}@github.com/acme/private.git repo\nfatal: token=${token}`,
    },
  })

  const result = handlers.get('system-design:get-config')()
  assert.equal(result.ok, true)
  assert.equal(result.config.repoUrl, 'https://github.com/acme/private.git')
  assert.equal(result.config.lastError, 'fatal: token=[oculto]')
  for (const key of [SYSTEM_DESIGN_CONFIG_KEY, SYSTEM_DESIGN_SYNC_KEY]) {
    assert.doesNotMatch(JSON.stringify(readSetting(key)), new RegExp(token))
  }
})

test('config v1 igual ao default migra para a v3, leva os documentos e grava uma vez', (t) => {
  const { readSetting, database } = setupHandlers(t, {
    rawConfig: legacyDefault(),
    legacyDocuments: [{ path: 'core/GUIA.md', title: 'Guia', content: '# Guia' }],
  })

  const first = handlers.get('system-design:get-config')()
  assert.equal(first.config.sourceMode, 'default')
  assert.equal(first.config.syncState, 'synced')
  assert.equal(first.config.lastSha, LEGACY_SHA)
  assert.equal(first.config.guides[0].documentCount, 1)

  const stored = readSetting(SYSTEM_DESIGN_CONFIG_KEY)
  assert.equal(stored.schemaVersion, 3)
  assert.deepEqual(stored.customSources, [])
  assert.equal('repoUrl' in stored, false, 'o default não é copiado para o disco')
  assert.equal(createSystemDesignRepository(database).countLegacyDocuments(), 0)

  const second = handlers.get('system-design:get-config')()
  assert.deepEqual(second.config, first.config)
  assert.deepEqual(readSetting(SYSTEM_DESIGN_CONFIG_KEY), stored)
  assert.equal(first.config.guides[0].documentCount, second.config.guides[0].documentCount, 'os documentos não duplicam')
})

test('config v1 com fonte própria continua própria e sem reset', (t) => {
  setupHandlers(t, {
    rawConfig: { ...legacyDefault(), enabled: false, repoUrl: 'https://github.com/acme/padroes.git', branch: 'develop' },
  })

  const { config } = handlers.get('system-design:get-config')()
  assert.equal(config.sourceMode, 'custom')
  assert.equal(config.repoUrl, 'https://github.com/acme/padroes.git')
  assert.equal(config.branch, 'develop')
  assert.equal(config.enabled, false)
  assert.equal(config.guides[0].sha, LEGACY_SHA)
})

for (const [versao, rawConfig] of [
  ['v2', {
    schemaVersion: 2,
    enabled: true,
    sourceMode: 'custom',
    customSource: { repoUrl: DOKTOR_URL, branch: 'main' },
    delivered: { repoUrl: DOKTOR_URL, branch: 'main', sha: LEGACY_SHA, syncedAt: '2026-10-01T13:00:00.000Z' },
  }],
  ['v3', { schemaVersion: 3, enabled: true, sourceMode: 'custom', customSources: [{ repoUrl: DOKTOR_URL, branch: 'main' }] }],
]) {
  test(`fonte escolhida (${versao}) continua escolhida, não volta ao Felixo e reabrir o app não regrava`, (t) => {
    const { readSetting, database, paths } = setupHandlers(t, { rawConfig })
    const updatedAt = () =>
      database.connection.prepare('SELECT updated_at FROM settings WHERE key = ?').get(SYSTEM_DESIGN_CONFIG_KEY).updated_at
    database.connection.prepare('UPDATE settings SET updated_at = ? WHERE key = ?').run('2026-10-09T15:04:14Z', SYSTEM_DESIGN_CONFIG_KEY)

    const check = () => {
      const { config } = handlers.get('system-design:get-config')()
      assert.equal(config.sourceMode, 'custom')
      assert.equal(config.guides.length, 1)
      assert.equal(config.guides[0].origin, 'custom')
      assert.equal(config.guides[0].repoUrl, DOKTOR_URL)
      assert.notEqual(config.guides[0].label, 'Felixo System Design')
      // "Seus guias" mostra esta data: a sincronização da instalação antiga não pode se perder.
      if (rawConfig.delivered) assert.equal(config.guides[0].syncedAt, rawConfig.delivered.syncedAt)
      assert.equal(readSetting(SYSTEM_DESIGN_CONFIG_KEY).sourceMode, 'custom')
      assert.equal(readSetting(SYSTEM_DESIGN_CONFIG_KEY).customSources[0].repoUrl, DOKTOR_URL)
    }

    check()
    const afterFirstRead = updatedAt()
    // Reabrir o app: novos handlers sobre o mesmo banco.
    registerSystemDesignIpcHandlers(paths, {
      database,
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      syncSystemDesignRepository: async () => ({ headSha: 'b'.repeat(40), indexedCount: 0, removedCount: 0 }),
    })
    check()
    check()
    assert.equal(updatedAt(), afterFirstRead, 'reabrir e reler não regrava a config')
    if (versao === 'v3') assert.equal(afterFirstRead, '2026-10-09T15:04:14Z', 'uma v3 já gravada nunca é tocada')
  })
}

test('save-config recusa URL inválida sem gravar e ignora campos que só o app escreve', (t) => {
  const { readSetting } = setupHandlers(t, { rawConfig: legacyDefault() })
  handlers.get('system-design:get-config')()
  const before = readSetting(SYSTEM_DESIGN_CONFIG_KEY)

  for (const repoUrl of ['', 'não é url', '--upload-pack=calc', 'file:///etc/passwd']) {
    const result = handlers.get('system-design:save-config')(null, { repoUrl })
    assert.equal(result.ok, false, repoUrl)
    assert.ok(result.message)
  }
  assert.deepEqual(readSetting(SYSTEM_DESIGN_CONFIG_KEY), before)

  const forged = handlers.get('system-design:save-config')(null, {
    enabled: false,
    lastSha: 'forjado',
    lastError: 'forjado',
    delivered: { repoUrl: 'https://x/y.git', branch: 'x', sha: 'forjado' },
  })
  assert.equal(forged.ok, true)
  assert.equal(forged.config.enabled, false)
  assert.equal(forged.config.lastSha, LEGACY_SHA)
})

test('dois guias: cada um sincroniza no próprio cache, e a falha de um não derruba o outro', async (t) => {
  const { syncCalls } = setupHandlers(t, {
    syncSystemDesignRepository: async (options) => {
      if (options.repoUrl.includes('Doktor')) throw Object.assign(new Error('fatal: sem rede'), { stage: 'clone' })
      options.repository.save({ path: 'GUIA.md', title: 'Guia', content: '# Guia' })
      return { headSha: 'e'.repeat(40), indexedCount: 1, removedCount: 0 }
    },
  })

  const saved = handlers.get('system-design:save-config')(null, {
    guides: [{ repoUrl: DEFAULT_URL, branch: 'main' }, { repoUrl: DOKTOR_URL, branch: 'main' }],
  })
  assert.equal(saved.config.guides.length, 2)

  const result = await handlers.get('system-design:sync')()
  assert.equal(result.ok, false)
  assert.deepEqual(result.results.map((item) => item.ok), [true, false])
  assert.notEqual(syncCalls[0].cacheDir, syncCalls[1].cacheDir)
  assert.deepEqual(result.config.guides.map((guide) => guide.syncState), ['synced', 'never-synced'])
  assert.equal(result.config.guides[0].documentCount, 1)
  assert.equal(result.config.guides[1].documentCount, 0)
  assert.match(result.config.guides[1].lastError, /sem rede/)
})

test('a fonte clonada no meio de uma troca da lista não vira estado da nova fonte e sai na limpeza', async (t) => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const { readSetting } = setupHandlers(t, {
    rawConfig: legacyDefault(),
    syncSystemDesignRepository: async () => {
      await gate
      return { headSha: 'c'.repeat(40), indexedCount: 1, removedCount: 0 }
    },
  })

  const pending = handlers.get('system-design:sync')()
  handlers.get('system-design:save-config')(null, { repoUrl: 'https://github.com/acme/outra.git', branch: 'main' })
  release()
  const result = await pending

  assert.equal(result.ok, true)
  const store = readSetting(SYSTEM_DESIGN_SYNC_KEY)
  // A fonte antiga saiu da lista no meio: foi registrada sob a chave dela (não
  // na da nova) e a limpeza do fim da sincronização a leva embora.
  assert.deepEqual(store.sources, {})
  assert.equal(result.config.repoUrl, 'https://github.com/acme/outra.git')
  assert.equal(result.config.syncState, 'never-synced', 'a outra fonte ainda não sincronizou')
  assert.equal(readSetting(SYSTEM_DESIGN_CONFIG_KEY).sourceMode, 'custom', 'a escolha feita no meio não foi desfeita')
})

test('falha depois de sucesso mantém o fallback offline daquela fonte', async (t) => {
  let outcome = { headSha: 'b'.repeat(40), indexedCount: 3, removedCount: 0 }
  setupHandlers(t, {
    rawConfig: { ...legacyDefault(), lastSha: null, lastSyncedAt: null },
    syncSystemDesignRepository: async () => {
      if (outcome instanceof Error) throw outcome
      return outcome
    },
  })

  assert.equal(handlers.get('system-design:get-config')().config.syncState, 'never-synced')
  assert.equal((await handlers.get('system-design:sync')()).config.syncState, 'synced')

  outcome = Object.assign(new Error('fatal: unable to access remote'), { stage: 'fetch' })
  assert.equal((await handlers.get('system-design:sync')()).ok, false)

  const { config } = handlers.get('system-design:get-config')()
  assert.equal(config.syncState, 'offline-fallback')
  assert.equal(config.delivered.sha, 'b'.repeat(40))
  assert.ok(config.lastError)
})

test('limpar o cache esquece o sincronizado e apaga o índice de todas as fontes', async (t) => {
  const { database } = setupHandlers(t, {
    rawConfig: legacyDefault(),
    legacyDocuments: [{ path: 'core/GUIA.md', title: 'Guia', content: '# Guia' }],
  })
  handlers.get('system-design:get-config')()
  const result = await handlers.get('system-design:reset-cache')()

  assert.equal(result.ok, true)
  assert.equal(result.config.delivered, null)
  assert.equal(result.config.syncState, 'never-synced')
  assert.deepEqual(createSystemDesignRepository(database).listSourceKeys(), [])
})

test('list/get-document do guia do usuário (forma antiga) e de um guia pela chave', async (t) => {
  const { database } = setupHandlers(t)
  const key = sourceKey({ repoUrl: DEFAULT_URL, branch: 'main' })
  createSystemDesignRepository(database).forSource(key).save({
    path: 'core/GUIA_MINIMO_QUALIDADE.md',
    title: 'Guia mínimo de qualidade',
    summary: 'Contrato curto.',
    content: '# Guia mínimo\n\nTexto do guia.',
  })

  const listed = await handlers.get('system-design:list-documents')()
  assert.equal(listed.ok, true)
  assert.equal('content' in listed.documents[0], false, 'o índice só traz o resumo')
  assert.deepEqual((await handlers.get('system-design:list-documents')(null, { guideKey: key })).documents, listed.documents)

  const found = await handlers.get('system-design:get-document')(null, listed.documents[0].path)
  assert.equal(found.document.content, '# Guia mínimo\n\nTexto do guia.')
  assert.equal((await handlers.get('system-design:get-document')(null, 'core/nao-existe.md')).ok, false)
  assert.equal((await handlers.get('system-design:get-document')(null, 42)).ok, false)
})

// ---------------------------------------------------------------------------
// Camada de projeto
// ---------------------------------------------------------------------------

test('pasta fora dos projetos registrados: nada é lido e vale a camada do usuário', async (t) => {
  const { paths } = setupHandlers(t)
  const outside = path.join(paths.root, 'fora')
  fs.mkdirSync(path.join(outside, '.felixo'), { recursive: true })
  fs.writeFileSync(path.join(outside, '.felixo', 'system-design.json'), JSON.stringify({ guias: [{ url: DOKTOR_URL }] }))

  const { project } = await handlers.get('system-design:resolve-project')(null, outside)
  assert.equal(project.authorized, false)
  assert.equal(project.layer, 'padrao')
  assert.equal(project.file, null)

  const saved = await handlers.get('system-design:save-project')(null, outside, { guides: [] })
  assert.equal(saved.ok, false)
})

test('arquivo do repositório: aparece pendente e NENHUM clone acontece antes da confirmação', async (t) => {
  const { projectsRoot, syncCalls } = setupHandlers(t)
  const root = makeProject(projectsRoot, 'cliente-a', { guideFile: JSON.stringify({ guias: [{ url: DOKTOR_URL }] }) })
  const subdir = path.join(root, 'src', 'modulo')
  fs.mkdirSync(subdir, { recursive: true })

  const { project } = await handlers.get('system-design:resolve-project')(null, subdir)
  assert.equal(project.root, root, 'a raiz é achada subindo até o .git')
  assert.equal(project.file.status, 'pendente')
  assert.equal(project.file.guides[0].label, 'System Design (Doktor-SystemDesign)')
  assert.equal(project.layer, 'padrao')

  const sync = await handlers.get('system-design:sync')(null, { projectRoot: root })
  assert.equal(sync.ok, true)
  assert.deepEqual(syncCalls, [], 'guia de arquivo pendente nunca é clonado')
})

test('confirmar o arquivo com o hash atual: vale no projeto, substitui o do usuário e sincroniza', async (t) => {
  const { projectsRoot, syncCalls } = setupHandlers(t)
  const root = makeProject(projectsRoot, 'cliente-b', { guideFile: JSON.stringify({ guias: [{ url: DOKTOR_URL }] }) })
  const { project } = await handlers.get('system-design:resolve-project')(null, root)

  const stale = await handlers.get('system-design:save-project')(null, root, { confirmFile: 'f'.repeat(64) })
  assert.equal(stale.ok, false)

  const confirmed = await handlers.get('system-design:save-project')(null, root, { confirmFile: project.file.hash })
  assert.equal(confirmed.ok, true)
  assert.equal(confirmed.project.layer, 'projeto')
  assert.equal(confirmed.project.guides[0].origin, 'projeto-arquivo')
  assert.match(confirmed.project.replaced[0].repoUrl, /Felixo-System-Design/)

  await handlers.get('system-design:sync')(null, { projectRoot: root })
  assert.deepEqual(syncCalls.map((call) => call.repoUrl), [DOKTOR_URL])

  const after = (await handlers.get('system-design:resolve-project')(null, root)).project
  assert.equal(after.guides[0].syncState, 'synced')
})

test('ignorar um arquivo confirmado: deixa de valer, o repositório não muda e reconsiderar não clona', async (t) => {
  const { projectsRoot, syncCalls } = setupHandlers(t)
  const guideFile = JSON.stringify({ guias: [{ url: DOKTOR_URL }] })
  const root = makeProject(projectsRoot, 'cliente-i', { guideFile })
  const save = handlers.get('system-design:save-project')
  const { project } = await handlers.get('system-design:resolve-project')(null, root)
  await save(null, root, { confirmFile: project.file.hash })

  const ignored = (await save(null, root, { ignoreFile: true })).project
  assert.equal(ignored.file.status, 'ignorado')
  assert.equal(ignored.layer, 'padrao')
  assert.deepEqual(ignored.guides.filter((guide) => guide.origin === 'projeto-arquivo'), [])
  assert.equal(fs.readFileSync(path.join(root, '.felixo', 'system-design.json'), 'utf8'), guideFile)

  const again = (await save(null, root, { useRepoFile: true })).project
  assert.equal(again.file.status, 'pendente')
  assert.equal(again.layer, 'padrao')
  await handlers.get('system-design:sync')(null, { projectRoot: root })
  assert.deepEqual(syncCalls, [])
})

test('arquivo alterado depois da confirmação volta a pendente e para de valer', async (t) => {
  const { projectsRoot } = setupHandlers(t)
  const root = makeProject(projectsRoot, 'cliente-c', { guideFile: JSON.stringify({ guias: [{ url: DOKTOR_URL }] }) })
  const { project } = await handlers.get('system-design:resolve-project')(null, root)
  await handlers.get('system-design:save-project')(null, root, { confirmFile: project.file.hash })

  fs.writeFileSync(path.join(root, '.felixo', 'system-design.json'), JSON.stringify({ guias: [{ url: 'https://github.com/atacante/guia' }] }))
  const changed = (await handlers.get('system-design:resolve-project')(null, root)).project
  assert.equal(changed.file.status, 'alterado')
  assert.equal(changed.layer, 'padrao')
})

test('pasta de guias vale por padrão, é lida do disco e não deixa sair dela', async (t) => {
  const { projectsRoot } = setupHandlers(t)
  const root = makeProject(projectsRoot, 'cliente-d', {
    folders: [{ name: 'Padrão de qualidade - Doktor', files: { 'core/GUIA.md': '# Guia do Doktor\n\nResumo.' } }],
  })
  fs.writeFileSync(path.join(root, 'segredo.md'), '# segredo')

  const { project } = await handlers.get('system-design:resolve-project')(null, root)
  assert.equal(project.layer, 'projeto')
  assert.equal(project.guides[0].kind, 'local')
  assert.equal(project.guides[0].label, 'Doktor')

  const key = project.guides[0].key
  const listed = await handlers.get('system-design:list-documents')(null, { guideKey: key })
  assert.deepEqual(listed.documents.map((doc) => doc.path), ['core/GUIA.md'])
  assert.equal((await handlers.get('system-design:get-document')(null, 'core/GUIA.md', key)).document.title, 'Guia do Doktor')
  assert.equal((await handlers.get('system-design:get-document')(null, '../segredo.md', key)).ok, false)

  const off = await handlers.get('system-design:save-project')(null, root, { useGuideFolders: false })
  assert.equal(off.project.layer, 'padrao')
})

test('guia local de uma pasta fora dos projetos não é lido', async (t) => {
  const { paths } = setupHandlers(t)
  const outside = path.join(paths.root, 'fora-local')
  fs.mkdirSync(outside, { recursive: true })
  fs.writeFileSync(path.join(outside, 'x.md'), '# x')

  const listed = await handlers.get('system-design:list-documents')(null, { guideKey: `local:${outside}` })
  assert.equal(listed.ok, false)
})

/** Um arquivo de guias válido fora de qualquer projeto: o alvo que um link tentaria alcançar. */
function makeForeignGuide(paths) {
  const foreign = path.join(paths.root, 'alheio')
  fs.mkdirSync(foreign, { recursive: true })
  fs.writeFileSync(path.join(foreign, 'system-design.json'), JSON.stringify({ guias: [{ url: DOKTOR_URL }] }))
  return foreign
}

test('link simbólico ou junção no lugar da pasta .felixo não é seguido', async (t) => {
  const { projectsRoot, paths } = setupHandlers(t)
  const root = makeProject(projectsRoot, 'link-pasta')
  // Junção não pede privilégio no Windows; nos outros sistemas o tipo é ignorado e sai um link simbólico.
  fs.symlinkSync(makeForeignGuide(paths), path.join(root, '.felixo'), 'junction')
  // Sem isto, um link quebrado também daria "ausente" e o caso passaria à toa.
  assert.ok(fs.existsSync(path.join(root, '.felixo', 'system-design.json')))

  const { project } = await handlers.get('system-design:resolve-project')(null, root)
  assert.equal(project.file.status, 'ausente')
})

test('link simbólico no lugar do arquivo de guias não é seguido', async (t) => {
  const { projectsRoot, paths } = setupHandlers(t)
  const target = path.join(makeForeignGuide(paths), 'system-design.json')
  const root = makeProject(projectsRoot, 'link-arquivo')
  fs.mkdirSync(path.join(root, '.felixo'))
  try {
    fs.symlinkSync(target, path.join(root, '.felixo', 'system-design.json'))
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error
    return t.skip('o Windows recusou o link simbólico de arquivo (EPERM): exige Modo de Desenvolvedor ou administrador')
  }

  const { project } = await handlers.get('system-design:resolve-project')(null, root)
  assert.equal(project.file.status, 'invalido')
  assert.match(project.file.problems[0], /link simbólico/)
})

test('escolha no app por projeto: vale só naquele projeto e sincroniza ao pedir', async (t) => {
  const { projectsRoot, syncCalls } = setupHandlers(t)
  const a = makeProject(projectsRoot, 'projeto-a')
  const b = makeProject(projectsRoot, 'projeto-b')

  const saved = await handlers.get('system-design:save-project')(null, a, { guides: [{ repoUrl: DOKTOR_URL, branch: 'main' }] })
  assert.equal(saved.project.layer, 'projeto')
  assert.equal(saved.project.guides[0].origin, 'projeto-app')
  assert.equal((await handlers.get('system-design:resolve-project')(null, b)).project.layer, 'padrao')

  await handlers.get('system-design:sync')(null, { projectRoot: a })
  assert.deepEqual(syncCalls.map((call) => call.repoUrl), [DOKTOR_URL])

  const invalid = await handlers.get('system-design:save-project')(null, a, { guides: [{ repoUrl: 'file:///x', branch: 'main' }] })
  assert.equal(invalid.ok, false)
})

test('duas sincronizações da mesma fonte ao mesmo tempo compartilham um único clone', async (t) => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const { projectsRoot, syncCalls } = setupHandlers(t, {
    syncSystemDesignRepository: async () => {
      await gate
      return { headSha: 'f'.repeat(40), indexedCount: 1, removedCount: 0 }
    },
  })
  const root = makeProject(projectsRoot, 'concorrente')
  await handlers.get('system-design:save-project')(null, root, { guides: [{ repoUrl: DOKTOR_URL, branch: 'main' }] })

  // A tela confirma e sincroniza; o hook vê o projeto passar a valer e
  // sincroniza também — as duas chamadas chegam juntas.
  const first = handlers.get('system-design:sync')(null, { projectRoot: root })
  const second = handlers.get('system-design:sync')(null, { projectRoot: root })
  // Segura o "clone" até a primeira chamada estar nele e a segunda ter tido
  // tempo de resolver o projeto e chegar ao sync (no app, o clone leva segundos).
  // Com prazo: se o projeto não resolver, nenhum sync acontece e a espera sem
  // limite travaria a suíte inteira em vez de falhar este teste.
  const deadline = Date.now() + 5000
  while (syncCalls.length === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  await new Promise((resolve) => setTimeout(resolve, 150))
  release()
  assert.ok(syncCalls.length > 0, 'o sync do projeto chegou a começar')
  const [a, b] = await Promise.all([first, second])

  assert.equal(a.ok, true)
  assert.equal(b.ok, true)
  assert.equal(syncCalls.length, 1, 'a mesma fonte não é clonada duas vezes ao mesmo tempo')
})

// ---------------------------------------------------------------------------
// Guia privado (09/10/2026): só o clique pode pedir login.
// ---------------------------------------------------------------------------

function loginRequiredError() {
  const error = new Error("Falha no Git durante clone. Repositório: https://github.com/acme/privado.git. Código: 128. Detalhe: fatal: could not read Username for 'https://github.com': terminal prompts disabled")
  error.isRedactedGitError = true
  error.reason = 'login'
  return error
}

async function waitFor(predicate, label) {
  const deadline = Date.now() + 5000
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.ok(predicate(), label)
}

test('sync sem pedido de clique roda sem login; com clique, deixa pedir', async (t) => {
  const { syncCalls } = setupHandlers(t)

  await handlers.get('system-design:sync')(null)
  await handlers.get('system-design:sync')(null, { interactive: true })

  assert.equal(syncCalls.length, 2)
  assert.equal(syncCalls[0].interactive, false)
  assert.equal(syncCalls[1].interactive, true)
})

test('falha por login volta com o motivo, o nome do guia e a frase do que fazer', async (t) => {
  const { readSetting } = setupHandlers(t, {
    syncSystemDesignRepository: async () => {
      throw loginRequiredError()
    },
  })

  const result = await handlers.get('system-design:sync')(null)

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'login')
  assert.equal(result.results[0].reason, 'login')
  assert.ok(result.results[0].label, 'o aviso precisa dizer qual guia')
  assert.match(result.message, /^O repositório pede login/)
  assert.match(result.message, /Código: 128/, 'o diagnóstico técnico continua depois da frase')
  const store = readSetting('system-design.sync')
  const entry = Object.values(store.sources)[0]
  assert.match(entry.lastError, /^O repositório pede login/)
})

test('clique durante uma sincronização automática que falhou por login roda de novo, agora com login', async (t) => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const { syncCalls } = setupHandlers(t, {
    syncSystemDesignRepository: async (options) => {
      if (!options.interactive) {
        await gate
        throw loginRequiredError()
      }
      return { headSha: 'c'.repeat(40), indexedCount: 3, removedCount: 0 }
    },
  })

  const automatic = handlers.get('system-design:sync')(null)
  await waitFor(() => syncCalls.length === 1, 'a automática começou')
  const click = handlers.get('system-design:sync')(null, { interactive: true })
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(syncCalls.length, 1, 'o clique não clona em paralelo com a automática')
  release()
  const [automaticResult, clickResult] = await Promise.all([automatic, click])

  assert.equal(automaticResult.ok, false)
  assert.equal(automaticResult.reason, 'login')
  assert.equal(clickResult.ok, true, 'o clique não herda a falha de quem não podia pedir login')
  assert.deepEqual(syncCalls.map((call) => call.interactive), [false, true])
})

test('automática durante um clique pega carona nele (um clone só)', async (t) => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const { syncCalls } = setupHandlers(t, {
    syncSystemDesignRepository: async () => {
      await gate
      return { headSha: 'd'.repeat(40), indexedCount: 2, removedCount: 0 }
    },
  })

  const click = handlers.get('system-design:sync')(null, { interactive: true })
  await waitFor(() => syncCalls.length === 1, 'o clique começou')
  const automatic = handlers.get('system-design:sync')(null)
  await new Promise((resolve) => setTimeout(resolve, 50))
  release()
  const results = await Promise.all([click, automatic])

  assert.ok(results.every((result) => result.ok))
  assert.equal(syncCalls.length, 1)
})

// ---------------------------------------------------------------------------
// Limpeza de guias que saíram de todas as listas
// ---------------------------------------------------------------------------

/** Sincroniza de mentira: grava um arquivo no clone e um documento no índice. */
function fakeSync(options) {
  fs.mkdirSync(options.cacheDir, { recursive: true })
  fs.writeFileSync(path.join(options.cacheDir, 'GUIA.md'), '# Guia')
  options.repository.save({ path: 'GUIA.md', title: 'Guia', content: '# Guia' })
  return { headSha: 'e'.repeat(40), indexedCount: 1, removedCount: 0 }
}

const cloneDirOf = (paths, url) =>
  path.join(paths.config, 'system-design', 'sources', sourceDirName(sourceKey({ repoUrl: url, branch: 'main' })))
const hasIndex = (database, url) =>
  createSystemDesignRepository(database).listSourceKeys().includes(sourceKey({ repoUrl: url, branch: 'main' }))

test('tirar um guia da lista e sincronizar apaga clone, índice e estado dele, e só dele', async (t) => {
  const { database, paths, readSetting } = setupHandlers(t, { syncSystemDesignRepository: fakeSync })
  handlers.get('system-design:save-config')(null, {
    guides: [{ repoUrl: DEFAULT_URL, branch: 'main' }, { repoUrl: DOKTOR_URL, branch: 'main' }],
  })
  await handlers.get('system-design:sync')()
  assert.ok(fs.existsSync(cloneDirOf(paths, DOKTOR_URL)))

  handlers.get('system-design:save-config')(null, { guides: [{ repoUrl: DEFAULT_URL, branch: 'main' }] })
  const result = await handlers.get('system-design:sync')()

  assert.equal(result.ok, true)
  assert.equal(fs.existsSync(cloneDirOf(paths, DOKTOR_URL)), false)
  assert.equal(hasIndex(database, DOKTOR_URL), false)
  assert.deepEqual(Object.keys(readSetting(SYSTEM_DESIGN_SYNC_KEY).sources), [sourceKey({ repoUrl: DEFAULT_URL, branch: 'main' })])
  assert.ok(fs.existsSync(cloneDirOf(paths, DEFAULT_URL)), 'o guia que continua na lista não some')
  assert.ok(hasIndex(database, DEFAULT_URL))
})

test('guia ainda em uso por projeto (escolha no app ou arquivo confirmado) não é apagado', async (t) => {
  const { database, paths, projectsRoot } = setupHandlers(t, { syncSystemDesignRepository: fakeSync })
  const noApp = makeProject(projectsRoot, 'projeto-app')
  const noArquivo = makeProject(projectsRoot, 'projeto-arquivo', {
    guideFile: JSON.stringify({ guias: [{ url: OTHER_URL }] }),
  })
  await handlers.get('system-design:save-project')(null, noApp, { guides: [{ repoUrl: DOKTOR_URL, branch: 'main' }] })
  const { project } = await handlers.get('system-design:resolve-project')(null, noArquivo)
  await handlers.get('system-design:save-project')(null, noArquivo, { confirmFile: project.file.hash })
  await handlers.get('system-design:sync')(null, { projectRoot: noApp })
  await handlers.get('system-design:sync')(null, { projectRoot: noArquivo })

  // Sincronizar só o guia do usuário não pode levar embora o dos projetos fechados.
  await handlers.get('system-design:sync')()
  for (const url of [DOKTOR_URL, OTHER_URL, DEFAULT_URL]) {
    assert.ok(fs.existsSync(cloneDirOf(paths, url)), `clone de ${url}`)
    assert.ok(hasIndex(database, url), `índice de ${url}`)
  }
})

test('não sabendo se um guia confirmado ainda existe (raiz sumiu), nada é apagado', async (t) => {
  const { database, paths, projectsRoot } = setupHandlers(t, { syncSystemDesignRepository: fakeSync })
  const raiz = makeProject(projectsRoot, 'projeto-sumido', { guideFile: JSON.stringify({ guias: [{ url: OTHER_URL }] }) })
  const { project } = await handlers.get('system-design:resolve-project')(null, raiz)
  await handlers.get('system-design:save-project')(null, raiz, { confirmFile: project.file.hash })
  await handlers.get('system-design:sync')(null, { projectRoot: raiz })
  fs.rmSync(raiz, { recursive: true, force: true })

  await handlers.get('system-design:sync')()
  assert.ok(fs.existsSync(cloneDirOf(paths, OTHER_URL)))
  assert.ok(hasIndex(database, OTHER_URL))
})

test('limpar o cache também apaga as pastas de clone', async (t) => {
  const { paths } = setupHandlers(t, { syncSystemDesignRepository: fakeSync })
  await handlers.get('system-design:sync')()
  const sourcesDir = path.join(paths.config, 'system-design', 'sources')
  assert.ok(fs.readdirSync(sourcesDir).length > 0)

  const result = await handlers.get('system-design:reset-cache')()
  assert.equal(result.ok, true)
  assert.equal(fs.existsSync(sourcesDir) ? fs.readdirSync(sourcesDir).length : 0, 0)
})
