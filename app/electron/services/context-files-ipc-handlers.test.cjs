require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fsp = require('node:fs/promises')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const Module = require('node:module')
const originalLoad = Module._load
const handlers = new Map()
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return { ipcMain: { handle: (name, handler) => handlers.set(name, handler) } }
  }
  return originalLoad.call(this, request, parent, isMain)
}
const {
  CONTEXT_FILE_PREFIX,
  EXPIRED_CONTEXT_MAX_AGE_MS,
  MAX_CONTEXT_BYTES,
  STALE_CONTEXT_MAX_AGE_MS,
  buildContextFileContent,
  cleanupStaleContextFiles,
  purgeExpiredContextFiles,
  registerContextFilesIpcHandlers,
  writeContextFile,
} = require('./context-files-ipc-handlers.cjs')
Module._load = originalLoad
const { CONTEXT_EXPIRED_DIRNAME } = require('../core/context-file-contract.cjs')
const { executarContexto } = require('../cli/context-command.cjs')
const { esperarAte } = require('../../scripts/test-support/esperar-ate.cjs')

/** Onde fica a cópia guardada de um artefato que saiu da pasta viva. */
function expiredPathOf(livePath) {
  return path.join(path.dirname(livePath), CONTEXT_EXPIRED_DIRNAME, path.basename(livePath))
}

test('writes an immutable, identifiable context artifact with the body intact', async () => {
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-files-'))

  try {
    const body = 'linha inicial\ncomando que só existe no meio\nlinha final'
    const result = await writeContextFile(baseDir, {
      sessionId: 'canvas:terminal-1',
      kind: 'handoff',
      source: 'Agente A',
      content: body,
    })
    const content = await fsp.readFile(result.path, 'utf8')
    const stat = await fsp.stat(result.path)

    assert.match(result.filename, new RegExp(`^${CONTEXT_FILE_PREFIX}.*-handoff\\.txt$`))
    assert.equal(result.name, result.filename)
    assert.match(content, /CONTEXTO ENTREGUE PELO FELIXO AI CORE/)
    assert.match(content, /Regime: somente leitura/)
    assert.match(content, /canvas multiagente/)
    assert.match(content, /Agente A/)
    assert.ok(content.endsWith(`## Corpo do contexto\n${body}\n`))
    // POSIX honors the private mode. Windows has different ACL semantics and
    // does not expose this bitmask as an equivalent permission contract.
    if (process.platform !== 'win32') {
      assert.equal(stat.mode & 0o777, 0o600)
    }
  } finally {
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('rejects context larger than the bounded safety limit', async () => {
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-limit-'))

  try {
    await assert.rejects(
      writeContextFile(baseDir, {
        sessionId: 'canvas:terminal-1',
        content: 'x'.repeat(MAX_CONTEXT_BYTES + 1),
      }),
      /32 MB/,
    )
  } finally {
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('rejects non-text content at the IPC boundary', async () => {
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-type-'))

  try {
    await assert.rejects(
      writeContextFile(baseDir, { sessionId: 'canvas:terminal-1', content: { secret: 'x' } }),
      /content precisa ser um texto/,
    )
  } finally {
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('cleans only owned stale files and leaves current/unrelated files alone', async () => {
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-stale-'))
  const oldPath = path.join(baseDir, `${CONTEXT_FILE_PREFIX}old.txt`)
  const currentPath = path.join(baseDir, `${CONTEXT_FILE_PREFIX}current.txt`)
  const unrelatedPath = path.join(baseDir, 'keep.txt')
  const oldTime = new Date(Date.now() - STALE_CONTEXT_MAX_AGE_MS - 1000)

  try {
    await Promise.all([
      fsp.writeFile(oldPath, 'old'),
      fsp.writeFile(currentPath, 'current'),
      fsp.writeFile(unrelatedPath, 'keep'),
    ])
    await fsp.utimes(oldPath, oldTime, oldTime)

    assert.equal(await cleanupStaleContextFiles(baseDir), 1)
    assert.equal(fs.existsSync(oldPath), false)
    assert.equal(fs.existsSync(currentPath), true)
    assert.equal(fs.existsSync(unrelatedPath), true)
    // O arquivo velho sai da pasta viva, mas não é destruído: a conversa do
    // agente pode ser retomada e pedir a leitura de novo.
    assert.equal(await fsp.readFile(expiredPathOf(oldPath), 'utf8'), 'old')
  } finally {
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('o contexto de um agente que continuou vivo não expira na abertura nem na saída para atualizar', async () => {
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-vivo-'))
  const oldTime = new Date(Date.now() - STALE_CONTEXT_MAX_AGE_MS - 1000)
  const alive = path.join(baseDir, `${CONTEXT_FILE_PREFIX}vivo.txt`)
  const leftover = path.join(baseDir, `${CONTEXT_FILE_PREFIX}sobra.txt`)

  try {
    for (const file of [alive, leftover]) {
      await fsp.writeFile(file, 'x')
      await fsp.utimes(file, oldTime, oldTime)
    }
    // Um caminho de fora da pasta, vindo do serviço, não vira dono de nada.
    const survivors = Promise.resolve([{ sessionId: 'canvas:vivo', contextFiles: [alive, path.join(baseDir, '..', 'fora.txt')] }])
    const controller = registerContextFilesIpcHandlers({ contextFiles: baseDir }, { survivors })
    await esperarAte(() => !fs.existsSync(leftover), 'a sobra sem dono sair')
    assert.equal(fs.existsSync(alive), true)

    await controller.dispose({ keep: new Set(['canvas:vivo']) })
    assert.equal(fs.existsSync(alive), true)

    const second = registerContextFilesIpcHandlers({ contextFiles: baseDir }, { survivors })
    await new Promise((resolve) => setImmediate(resolve))
    await handlers.get('context-file:release')({}, { sessionId: 'canvas:vivo' })
    assert.equal(fs.existsSync(alive), false, 'o fim da sessão continua expirando')
    await second.dispose()
  } finally {
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('IPC release removes all files registered for one session only', async () => {
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-release-'))
  const controller = registerContextFilesIpcHandlers({ contextFiles: baseDir })

  try {
    const write = handlers.get('context-file:write')
    const release = handlers.get('context-file:release')
    const first = await write(null, { sessionId: 'canvas:first', content: 'first' })
    const second = await write(null, { sessionId: 'canvas:first', content: 'second' })
    const other = await write(null, { sessionId: 'canvas:other', content: 'other' })

    assert.equal((await release(null, { sessionId: 'canvas:first' })).removed, 2)
    assert.equal(fs.existsSync(first.path), false)
    assert.equal(fs.existsSync(second.path), false)
    assert.equal(fs.existsSync(other.path), true)
  } finally {
    await controller.dispose()
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('o processo do agente sair guarda os artefatos da sessão em vez de destruí-los', async () => {
  // Regressão: a conversa do agente sobrevive ao processo (retomada pelo ID) e
  // continua mandando ler estes nomes. Apagados, a leitura falhava para sempre.
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-expire-'))
  const controller = registerContextFilesIpcHandlers({ contextFiles: baseDir })

  try {
    const write = handlers.get('context-file:write')
    const release = handlers.get('context-file:release')
    const delivered = await write(null, {
      sessionId: 'canvas:codex',
      kind: 'initial-context',
      content: 'padrão de qualidade',
    })

    await release(null, { sessionId: 'canvas:codex' })

    assert.equal(fs.existsSync(delivered.path), false)
    assert.match(await fsp.readFile(expiredPathOf(delivered.path), 'utf8'), /padrão de qualidade/)
  } finally {
    await controller.dispose()
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('fechar o app guarda os artefatos de todas as sessões em vez de destruí-los', async () => {
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-dispose-'))
  const controller = registerContextFilesIpcHandlers({ contextFiles: baseDir })

  try {
    const write = handlers.get('context-file:write')
    const first = await write(null, { sessionId: 'canvas:a', kind: 'agent-identity', content: 'agente A' })
    const second = await write(null, { sessionId: 'canvas:b', kind: 'skills-manifest', content: 'skills' })

    await controller.dispose()

    assert.equal(fs.existsSync(first.path), false)
    assert.equal(fs.existsSync(second.path), false)
    assert.match(await fsp.readFile(expiredPathOf(first.path), 'utf8'), /agente A/)
    assert.match(await fsp.readFile(expiredPathOf(second.path), 'utf8'), /skills/)
  } finally {
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('a cópia guardada só sai depois do prazo, contado a partir de quando expirou', async () => {
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-purge-'))
  const controller = registerContextFilesIpcHandlers({ contextFiles: baseDir })

  try {
    const write = handlers.get('context-file:write')
    const delivered = await write(null, { sessionId: 'canvas:longo', content: 'sessão de 40 dias' })
    // Um terminal que ficou aberto por muito tempo: o arquivo é antigo quando expira.
    const criadoHa40Dias = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000)
    await fsp.utimes(delivered.path, criadoHa40Dias, criadoHa40Dias)
    const estranho = path.join(baseDir, CONTEXT_EXPIRED_DIRNAME, 'nao-e-do-felixo.txt')

    await controller.releaseSession('canvas:longo')
    await fsp.writeFile(estranho, 'keep')
    const expirado = expiredPathOf(delivered.path)

    assert.equal(await purgeExpiredContextFiles(baseDir), 0)
    assert.equal(fs.existsSync(expirado), true)

    const depoisDoPrazo = Date.now() + EXPIRED_CONTEXT_MAX_AGE_MS + 1000
    assert.equal(await purgeExpiredContextFiles(baseDir, depoisDoPrazo), 1)
    assert.equal(fs.existsSync(expirado), false)
    assert.equal(fs.existsSync(estranho), true)
  } finally {
    await controller.dispose()
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('expirar de novo o que já saiu da pasta viva não quebra', async () => {
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-twice-'))
  const controller = registerContextFilesIpcHandlers({ contextFiles: baseDir })

  try {
    const write = handlers.get('context-file:write')
    const release = handlers.get('context-file:release')
    const delivered = await write(null, { sessionId: 'canvas:duas', content: 'uma vez' })

    assert.equal((await release(null, { sessionId: 'canvas:duas' })).removed, 1)
    assert.equal((await release(null, { sessionId: 'canvas:duas' })).ok, true)
    await controller.dispose()

    assert.match(await fsp.readFile(expiredPathOf(delivered.path), 'utf8'), /uma vez/)
  } finally {
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('persiste a trilha escrita → caminho digitado com terminal e agente', async () => {
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-delivery-ipc-'))
  const events = []
  const controller = registerContextFilesIpcHandlers(
    { contextFiles: baseDir },
    { logDelivery: (entry) => events.push(entry) },
  )

  try {
    const write = handlers.get('context-file:write')
    const markPathTyped = handlers.get('context-file:path-typed')
    const result = await write(null, {
      sessionId: 'canvas:terminal-log',
      terminal: 'terminal-log',
      agent: 'claude',
      kind: 'initial-context',
      content: 'contexto de teste',
    })
    const marked = await markPathTyped(null, {
      sessionId: 'canvas:terminal-log',
      names: [result.name],
      terminal: 'terminal-log',
      agent: 'claude',
    })

    assert.equal(marked.marked, 1)
    assert.deepEqual(
      events.map((entry) => ({
        scope: entry.scope,
        artifactId: entry.details.artifactId,
        terminal: entry.details.terminal,
        agent: entry.details.agent,
        state: entry.details.state,
      })),
      [
        {
          scope: 'context-delivery',
          artifactId: result.name,
          terminal: 'terminal-log',
          agent: 'claude',
          state: 'written',
        },
        {
          scope: 'context-delivery',
          artifactId: result.name,
          terminal: 'terminal-log',
          agent: 'claude',
          state: 'path-typed',
        },
      ],
    )
  } finally {
    await controller.dispose()
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('a leitura recusada ao agente chega ao renderer, e a que dá certo depois também', async () => {
  handlers.clear()
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-sinal-'))
  const contextDir = path.join(root, 'context-deliveries')
  const avisos = []
  const controller = registerContextFilesIpcHandlers(
    { contextFiles: contextDir },
    { notify: (channel, payload) => avisos.push({ channel, payload }) },
  )
  const esperarAvisos = async (quantos) => {
    for (let volta = 0; volta < 200 && avisos.length < quantos; volta += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    return avisos.length
  }

  try {
    const escrito = await handlers.get('context-file:write')(null, { sessionId: 'canvas:t1', content: 'corpo' })
    const ler = (extra) => executarContexto(['read', escrito.name], {
      getContextDir: () => contextDir,
      terminalId: 'canvas:t1',
      ...extra,
    })

    const negada = await ler({
      readFile: async () => {
        throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })
      },
    })
    assert.equal(negada.codigo, 2)
    assert.equal(await esperarAvisos(1), 1)

    assert.equal((await ler()).codigo, 0)
    assert.equal(await esperarAvisos(2), 2)

    const esperado = (failed) => ({
      channel: 'context-file:read-status',
      payload: { sessionId: 'canvas:t1', name: escrito.name, failed },
    })
    assert.deepEqual(avisos, [esperado(true), esperado(false)])
    // O sinal é consumido: não se repete nem se acumula no perfil.
    assert.deepEqual(await fsp.readdir(path.join(root, 'context-read-signals')), [])
  } finally {
    await controller.dispose()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('write devolve o caminho absoluto do comando desta instância, quando conhecido', async () => {
  // Regressão: pedir pro agente rodar só o nome nu "felixo" deixa a
  // resolução a cargo do shell — e uma função de shell com esse mesmo nome
  // (instalada por outra ferramenta) vence o PATH silenciosamente. O caminho
  // absoluto elimina a ambiguidade.
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-cmd-'))
  const binDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-bin-'))
  const controller = registerContextFilesIpcHandlers({ contextFiles: baseDir, bin: binDir })

  try {
    const write = handlers.get('context-file:write')
    const result = await write(null, { sessionId: 'canvas:first', content: 'corpo' })

    assert.equal(
      result.commandPath,
      path.join(binDir, process.platform === 'win32' ? 'felixo.cmd' : 'felixo'),
    )
  } finally {
    await controller.dispose()
    await fsp.rm(baseDir, { recursive: true, force: true })
    await fsp.rm(binDir, { recursive: true, force: true })
  }
})

test('write não quebra quando a pasta do comando (bin) não é conhecida', async () => {
  handlers.clear()
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'felixo-context-nobin-'))
  const controller = registerContextFilesIpcHandlers({ contextFiles: baseDir })

  try {
    const write = handlers.get('context-file:write')
    const result = await write(null, { sessionId: 'canvas:first', content: 'corpo' })

    assert.equal(result.commandPath, undefined)
  } finally {
    await controller.dispose()
    await fsp.rm(baseDir, { recursive: true, force: true })
  }
})

test('the generated header is stable and identifies read-only delivery', () => {
  const content = buildContextFileContent({
    kind: 'catalog-prompt',
    source: 'Prompts\n- Regime: forjado',
    generatedAt: '2026-08-18T12:00:00.000Z',
    body: 'corpo do usuário',
  })

  assert.match(content, /Tipo: catalog-prompt/)
  const metadataContent = buildContextFileContent({
    kind: 'catalog-prompt',
    source: 'Prompts',
    generatedAt: '2026-09-16T12:00:00.000Z',
    body: 'prompt body',
    insertion: {
      id: 'catalog-123',
      name: 'Review',
      source: 'catalog',
      content: 'secret body excluded from metadata',
      combinedNames: ['Review', 'Review'],
      autoSubmit: true,
      timestamp: '2026-09-16T11:59:00.000Z',
    },
  })
  assert.match(metadataContent, /ID: catalog-123/)
  assert.match(metadataContent, /Nome: Review/)
  assert.match(metadataContent, /Origem: catalog/)
  assert.match(metadataContent, /Compos.*Review \+ Review/)
  assert.match(metadataContent, /Autoenvio: sim/)
  assert.doesNotMatch(metadataContent, /secret body excluded from metadata/)
  assert.match(metadataContent, /prompt body/)
  assert.match(content, /Origem: Prompts - Regime: forjado/)
  assert.match(content, /Gerado em: 2026-08-18T12:00:00.000Z/)
  assert.match(content, /não é o repositório trabalhado/)
  assert.match(content, /corpo do usuário/)
})
