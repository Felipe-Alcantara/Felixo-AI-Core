require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { removeTreeSync } = require('../../scripts/build-output.cjs')
const test = require('node:test')
const { registerProjectsIpcHandlers } = require('./projects-ipc-handlers.cjs')
const { registerTextFileIpcHandlers } = require('./text-file-ipc-handlers.cjs')
const {
  criarCaminhoDeArquivoQueEscapa,
  criarLinkDeDiretorio,
} = require('../__fixtures__/link-fixtures.cjs')

function createHarness({ projects = [], selection = [], openPath, createThumbnail } = {}) {
  const storedProjects = projects.map((project) => ({ ...project }))
  const handlers = new Map()
  const ipcMain = {
    handle(channel, handler) {
      handlers.set(channel, handler)
    },
  }
  const repository = {
    list() {
      return storedProjects.map((project) => ({ ...project }))
    },
    save(project) {
      const index = storedProjects.findIndex((item) => item.id === project.id)
      if (index === -1) {
        storedProjects.push({ ...project })
      } else {
        storedProjects[index] = { ...project }
      }
      return { ...project }
    },
    delete(projectId) {
      const index = storedProjects.findIndex((project) => project.id === projectId)
      if (index === -1) return false
      storedProjects.splice(index, 1)
      return true
    },
  }
  let nextSelection = [...selection]
  const dialog = {
    async showOpenDialog() {
      return { canceled: false, filePaths: nextSelection }
    },
  }

  const projectsApi = registerProjectsIpcHandlers(() => null, {
    ipcMain,
    dialog,
    getFocusedWindow: () => null,
    projectsRepository: repository,
    openPath,
    createThumbnail,
  })

  return {
    handlers,
    projectsApi,
    repository,
    setSelection(filePaths) {
      nextSelection = [...filePaths]
    },
  }
}

function project(id, projectPath) {
  return { id, name: id, path: projectPath }
}

function createTempDirectory(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

test('projects:save rejeita raiz do sistema e diretorio inexistente', (t) => {
  const tempRoot = createTempDirectory('felixo-project-ipc-save-')
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }))

  const { handlers, repository } = createHarness()
  const save = handlers.get('projects:save')

  const rootResult = save(null, project('root', path.parse(tempRoot).root))
  assert.equal(rootResult.ok, false)
  assert.match(rootResult.message, /raiz do sistema/i)

  const missingResult = save(null, project('missing', path.join(tempRoot, 'missing')))
  assert.equal(missingResult.ok, false)
  assert.match(missingResult.message, /nao encontrado/i)
  assert.deepEqual(repository.list(), [])
})

test('projects:save so aceita uma pasta concedida pelo dialogo nativo', async (t) => {
  const selectedRoot = createTempDirectory('felixo-project-ipc-selected-')
  const externalRoot = createTempDirectory('felixo-project-ipc-external-')
  t.after(() => {
    fs.rmSync(selectedRoot, { recursive: true, force: true })
    fs.rmSync(externalRoot, { recursive: true, force: true })
  })

  const repoPath = path.join(selectedRoot, 'repo')
  fs.mkdirSync(path.join(repoPath, '.git'), { recursive: true })
  const { handlers, setSelection } = createHarness()
  const save = handlers.get('projects:save')
  const detect = handlers.get('projects:detect-repos')
  const pickFolder = handlers.get('projects:pick-folder')

  const beforeGrant = save(null, project('external', externalRoot))
  assert.equal(beforeGrant.ok, false)
  assert.match(beforeGrant.message, /nao autorizado/i)
  assert.deepEqual(detect(null, externalRoot), [])

  setSelection([path.parse(selectedRoot).root])
  assert.equal(await pickFolder(null), null)

  setSelection([selectedRoot])
  assert.equal(await pickFolder(null), fs.realpathSync(selectedRoot))
  const detected = detect(null, selectedRoot)
  assert.deepEqual(detected, [{ name: 'repo', path: fs.realpathSync(repoPath) }])

  const saved = save(null, project('repo', detected[0].path))
  assert.equal(saved.ok, true)
  assert.equal(saved.project.path, fs.realpathSync(repoPath))
})

test('listagem, indexacao e texto usam somente a raiz registrada', async (t) => {
  const projectRoot = createTempDirectory('felixo-project-ipc-internal-')
  const externalRoot = createTempDirectory('felixo-project-ipc-outside-')
  t.after(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true })
    fs.rmSync(externalRoot, { recursive: true, force: true })
  })

  const internalFile = path.join(projectRoot, 'README.md')
  const docsDirectory = path.join(projectRoot, 'docs')
  const externalFile = path.join(externalRoot, 'private.md')
  fs.mkdirSync(docsDirectory)
  fs.writeFileSync(internalFile, '# Interno\nconteudo', 'utf8')
  fs.writeFileSync(path.join(docsDirectory, 'guia.md'), '# Guia\nconteudo', 'utf8')
  fs.writeFileSync(externalFile, '# Privado\nconteudo', 'utf8')

  const harness = createHarness({ selection: [projectRoot] })
  const { handlers, projectsApi } = harness
  const pickFolder = handlers.get('projects:pick-folder')
  const save = handlers.get('projects:save')
  const listDirectory = handlers.get('projects:list-directory')
  const buildDocsIndex = handlers.get('projects:build-docs-index')

  // A concessao e feita pelo proprio canal nativo antes do registro.
  const picked = await pickFolder(null)
  const saved = save(null, project('internal', picked))
  assert.equal(saved.ok, true)

  const root = fs.realpathSync(projectRoot)
  const listed = await listDirectory(null, {
    rootPath: root,
    subPath: '',
  })
  assert.equal(listed.ok, true)
  const resolvedInternalFile = fs.realpathSync(internalFile)
  assert.equal(
    listed.entries.some((entry) => entry.path === resolvedInternalFile),
    true,
  )

  const indexed = buildDocsIndex(null, {
    projectPath: root,
    docsDirectory: 'docs',
  })
  assert.equal(indexed.ok, true)
  assert.deepEqual(indexed.entries, [{ filename: 'guia.md', summary: 'Guia' }])

  const inventedRoot = await listDirectory(null, { rootPath: externalRoot, subPath: '' })
  assert.equal(inventedRoot.ok, false)
  assert.match(inventedRoot.message, /nao autorizado/i)
  const inventedDocsRoot = buildDocsIndex(null, {
    projectPath: externalRoot,
    docsDirectory: '.',
  })
  assert.equal(inventedDocsRoot.ok, false)
  assert.match(inventedDocsRoot.message, /nao autorizado/i)

  const textHandlers = new Map()
  const textIpcMain = {
    handle(channel, handler) {
      textHandlers.set(channel, handler)
    },
  }
  registerTextFileIpcHandlers(() => null, {
    ipcMain: textIpcMain,
    dialog: {
      showOpenDialog: async () => ({
        canceled: false,
        filePaths: [externalFile],
      }),
    },
    listProjectRoots: projectsApi.listProjectRoots,
  })
  const textRead = await textHandlers.get('text-file:read')(null, { path: internalFile })
  assert.equal(textRead.ok, true)
  assert.equal(textRead.content, '# Interno\nconteudo')
  const textWrite = await textHandlers.get('text-file:write')(null, {
    path: internalFile,
    content: '# Atualizado',
  })
  assert.equal(textWrite.ok, true)
  const textReadAfterWrite = await textHandlers.get('text-file:read')(null, {
    path: internalFile,
  })
  assert.equal(textReadAfterWrite.content, '# Atualizado')
  const textOpenOutside = textHandlers.get('text-file:open-in-project')(null, {
    path: externalFile,
  })
  assert.equal(textOpenOutside.ok, false)
  assert.match(textOpenOutside.message, /fora dos projetos/i)

  const nativePicked = await textHandlers.get('text-file:pick')(null)
  assert.equal(nativePicked.ok, true)
  assert.equal(nativePicked.path, fs.realpathSync(externalFile))
  const textReadGranted = await textHandlers.get('text-file:read')(null, {
    path: externalFile,
  })
  assert.equal(textReadGranted.ok, true)
})

test('listagem, indexacao e texto rejeitam link simbolico para fora', async (t) => {
  // Sem skip por plataforma: o helper de fixture cria o link com o recurso
  // disponivel (symlink real, ou junction no Windows sem privilegio) e
  // verifica que ele de fato escapa da raiz, entao a regra e exercida em
  // todo sistema suportado. Ver electron/__fixtures__/link-fixtures.cjs.
  const projectRoot = createTempDirectory('felixo-project-ipc-symlink-')
  const outsideRoot = createTempDirectory('felixo-project-ipc-symlink-outside-')
  t.after(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true })
    fs.rmSync(outsideRoot, { recursive: true, force: true })
  })

  const outsideDocs = path.join(outsideRoot, 'docs')
  const outsideFile = path.join(outsideRoot, 'secret.md')
  fs.mkdirSync(outsideDocs)
  fs.writeFileSync(outsideFile, '# Secreto', 'utf8')
  const linkedDirectory = path.join(projectRoot, 'linked-docs')
  criarLinkDeDiretorio(outsideDocs, linkedDirectory)
  const { caminho: linkedFile } = criarCaminhoDeArquivoQueEscapa({
    dentro: projectRoot,
    arquivoExterno: outsideFile,
    nome: 'linked-secret.md',
  })

  const harness = createHarness({ selection: [projectRoot] })
  const picked = await harness.handlers.get('projects:pick-folder')(null)
  const save = harness.handlers.get('projects:save')
  const saveEscape = save(null, project('escape', linkedDirectory))
  assert.equal(saveEscape.ok, false)
  assert.match(saveEscape.message, /nao autorizado/i)
  assert.equal(save(null, project('symlink', picked)).ok, true)

  const root = fs.realpathSync(projectRoot)
  const listEscape = await harness.handlers.get('projects:list-directory')(null, {
    rootPath: root,
    subPath: 'linked-docs',
  })
  assert.equal(listEscape.ok, false)
  assert.match(listEscape.message, /fora do projeto/i)

  const docsEscape = harness.handlers.get('projects:build-docs-index')(null, {
    projectPath: root,
    docsDirectory: 'linked-docs',
  })
  assert.equal(docsEscape.ok, false)
  assert.match(docsEscape.message, /fora do projeto/i)

  const textHandlers = new Map()
  registerTextFileIpcHandlers(() => null, {
    ipcMain: {
      handle(channel, handler) {
        textHandlers.set(channel, handler)
      },
    },
    listProjectRoots: harness.projectsApi.listProjectRoots,
  })
  const textEscape = await textHandlers.get('text-file:read')(null, { path: linkedFile })
  assert.equal(textEscape.ok, false)
  assert.match(textEscape.message, /fora dos projetos/i)
})

test('projects:open-folder só abre a raiz registrada que é uma pasta', async (t) => {
  // Caminho real: no macOS a pasta temporária é um link simbólico, e a raiz gravada não aceita link.
  const projectRoot = fs.realpathSync(createTempDirectory('felixo-project-ipc-open-'))
  const outsideRoot = fs.realpathSync(createTempDirectory('felixo-project-ipc-open-outside-'))
  t.after(() => {
    removeTreeSync(projectRoot)
    removeTreeSync(outsideRoot)
  })
  // Um "projeto" que é arquivo: o sistema o executaria em vez de mostrar.
  const script = path.join(outsideRoot, 'script.bat')
  fs.writeFileSync(script, '')
  const opened = []
  let failure = ''
  const harness = createHarness({
    projects: [project('ok', projectRoot), project('arquivo', script)],
    openPath: async (target) => {
      opened.push(target)
      return failure
    },
  })
  const open = harness.handlers.get('projects:open-folder')

  assert.deepEqual(await open(null, projectRoot), { ok: true })
  for (const refused of [outsideRoot, script, '', undefined]) {
    assert.equal((await open(null, refused)).ok, false, String(refused))
  }
  assert.deepEqual(opened, [fs.realpathSync(projectRoot)])

  failure = 'sem gerenciador de arquivos'
  assert.deepEqual(await open(null, projectRoot), { ok: false, message: failure })
})

test('pasta aberta no seletor: navega, mas não vira projeto nem leva para fora', async (t) => {
  const picked = fs.realpathSync(createTempDirectory('felixo-browse-'))
  const outside = fs.realpathSync(createTempDirectory('felixo-browse-outside-'))
  t.after(() => {
    removeTreeSync(picked)
    removeTreeSync(outside)
  })
  fs.mkdirSync(path.join(picked, 'sub'))
  fs.mkdirSync(path.join(picked, 'node_modules'))
  fs.writeFileSync(path.join(picked, 'sub', 'nota.txt'), 'abc')
  fs.writeFileSync(path.join(picked, '.env'), '')
  fs.writeFileSync(path.join(outside, 'segredo.txt'), 'x')
  criarLinkDeDiretorio(outside, path.join(picked, 'fuga'))
  criarLinkDeDiretorio(path.join(picked, 'sub'), path.join(picked, 'atalho'))

  const { handlers, projectsApi, setSelection } = createHarness()
  const list = handlers.get('projects:list-directory')
  const pick = handlers.get('projects:pick-browse-folder')

  // Sem passar pelo seletor, nada é listado: o renderer não nomeia a raiz.
  const antes = await list(null, { rootPath: picked })
  assert.equal(antes.ok, false)
  assert.match(antes.message, /nao autorizado/i)

  setSelection([])
  assert.deepEqual(await pick(null), { ok: true, path: null })
  setSelection([path.parse(picked).root])
  assert.equal((await pick(null)).ok, false)
  setSelection([picked])
  assert.deepEqual(await pick(null), { ok: true, path: picked })
  assert.deepEqual(handlers.get('projects:list')().openedFolders, [picked])

  const raiz = await list(null, { rootPath: picked })
  assert.equal(raiz.ok, true)
  const porNome = Object.fromEntries(raiz.entries.map((entry) => [entry.name, entry]))
  // O link que sai da pasta some; o que fica dentro dela aparece como a pasta que é.
  assert.deepEqual(Object.keys(porNome).sort(), ['.env', 'atalho', 'node_modules', 'sub'])
  assert.equal(porNome.atalho.isDirectory, true)
  assert.equal(porNome.atalho.path, path.join(picked, 'sub'))
  assert.equal(porNome['.env'].hidden, true)
  assert.equal(porNome.node_modules.hidden, true)
  assert.equal(porNome.sub.hidden, false)
  assert.equal(porNome.sub.size, null)

  const dentro = await list(null, { rootPath: picked, subPath: 'sub' })
  assert.equal(dentro.entries[0].size, 3)
  assert.ok(dentro.entries[0].modifiedAt > 0)

  for (const subPath of ['..', '../..', 'fuga', outside]) {
    const escape = await list(null, { rootPath: picked, subPath })
    assert.equal(escape.ok, false, subPath)
    assert.match(escape.message, /fora do projeto/i)
  }
  // Uma subpasta não vira raiz, nem a pasta de fora.
  for (const rootPath of [path.join(picked, 'sub'), outside]) {
    assert.equal((await list(null, { rootPath })).ok, false, rootPath)
  }
  // Abrir para navegar não é cadastrar.
  assert.equal(handlers.get('projects:save')(null, project('browse', picked)).ok, false)

  // Os blocos de arquivo aceitam o que está nela, e só isso.
  const textHandlers = new Map()
  registerTextFileIpcHandlers(() => null, {
    ipcMain: { handle: (channel, handler) => textHandlers.set(channel, handler) },
    listProjectRoots: projectsApi.listFileRoots,
  })
  const abrir = textHandlers.get('text-file:open-in-project')
  assert.equal(abrir(null, { path: path.join(picked, 'sub', 'nota.txt') }).ok, true)
  assert.equal(abrir(null, { path: path.join(outside, 'segredo.txt') }).ok, false)
  assert.equal(abrir(null, { path: path.join(picked, 'fuga', 'segredo.txt') }).ok, false)

  projectsApi.revokeBrowsedFolders()
  assert.equal((await list(null, { rootPath: picked })).ok, false)
  assert.equal(abrir(null, { path: path.join(picked, 'sub', 'nota.txt') }).ok, false)
})

test('miniatura só de imagem que está dentro da raiz autorizada', async (t) => {
  const picked = fs.realpathSync(createTempDirectory('felixo-thumb-'))
  const outside = fs.realpathSync(createTempDirectory('felixo-thumb-outside-'))
  t.after(() => {
    removeTreeSync(picked)
    removeTreeSync(outside)
  })
  fs.writeFileSync(path.join(picked, 'foto.png'), 'png')
  fs.writeFileSync(path.join(picked, 'grande.png'), Buffer.alloc(1024 * 1024 + 1))
  fs.writeFileSync(path.join(picked, 'texto.txt'), 'abc')
  fs.writeFileSync(path.join(outside, 'foto.png'), 'fora')
  criarLinkDeDiretorio(outside, path.join(picked, 'fuga'))

  let sistema = async () => {
    throw new Error('sem miniatura do sistema')
  }
  const { handlers } = createHarness({
    selection: [picked],
    createThumbnail: (...args) => sistema(...args),
  })
  const thumbnail = handlers.get('projects:thumbnail')
  const pedir = (file, rootPath = picked) => thumbnail(null, { rootPath, path: file })

  assert.equal((await pedir(path.join(picked, 'foto.png'))).ok, false)
  await handlers.get('projects:pick-browse-folder')(null)

  assert.deepEqual(await pedir(path.join(picked, 'foto.png')), {
    ok: true,
    dataUrl: `data:image/png;base64,${Buffer.from('png').toString('base64')}`,
  })
  const recusados = [
    path.join(outside, 'foto.png'),
    path.join(picked, 'fuga', 'foto.png'),
    path.join(picked, 'texto.txt'),
    path.join(picked, 'grande.png'),
    picked,
  ]
  for (const file of recusados) assert.equal((await pedir(file)).ok, false, file)
  assert.equal((await pedir(path.join(outside, 'foto.png'), outside)).ok, false)

  // Com miniatura do sistema, a imagem grande também tem a sua.
  sistema = async () => ({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,mini' })
  assert.deepEqual(await pedir(path.join(picked, 'grande.png')), {
    ok: true,
    dataUrl: 'data:image/png;base64,mini',
  })
})
