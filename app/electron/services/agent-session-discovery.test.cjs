require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { discoverAgentSession, listAgentSessions, selectDiscoveryContext } = require('./agent-session-discovery.cjs')

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-session-'))
  return {
    root,
    cwd: path.join(root, 'repo'),
    dispose: () => fs.rmSync(root, { recursive: true, force: true }),
  }
}

test('descobre somente o metadata do rollout Codex criado para o cwd', async () => {
  const item = fixture()
  try {
    const file = path.join(item.root, '.codex', 'sessions', '2026', '08', '25', 'rollout-test.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(
      file,
      `${JSON.stringify({ type: 'session_meta', payload: { id: 'codex-session-123', cwd: item.cwd } })}\n` +
        `${JSON.stringify({ role: 'user', content: 'não deve ser lido' })}\n`,
    )
    const startedAt = Date.now()
    const result = await discoverAgentSession({
      command: 'codex',
      cwd: item.cwd,
      startedAt,
      homeDir: item.root,
      now: Date.now(),
    })

    assert.deepEqual(result, {
      version: 1,
      provider: 'codex',
      sessionId: 'codex-session-123',
      cwd: item.cwd,
      capturedAt: result.capturedAt,
      source: 'cli-history',
    })
  } finally {
    item.dispose()
  }
})

test('a varredura deixa o laço de eventos girar: não congela o processo principal', async () => {
  const item = fixture()
  try {
    const dir = path.join(item.root, '.codex', 'sessions', '2026', '08', '25')
    fs.mkdirSync(dir, { recursive: true })
    for (let i = 0; i < 200; i += 1) fs.writeFileSync(path.join(dir, `rollout-${i}.jsonl`), '')

    let voltas = 0
    let correndo = true
    const contar = () => {
      voltas += 1
      if (correndo) setImmediate(contar)
    }
    setImmediate(contar)
    await discoverAgentSession({ command: 'codex', cwd: item.cwd, startedAt: Date.now(), homeDir: item.root, now: Date.now() })
    correndo = false

    // Um lote de `stat` por vez: cada um devolve o laço ao resto do app.
    assert.ok(voltas > 5, `o laço só girou ${voltas} vez(es) durante a varredura`)
  } finally {
    item.dispose()
  }
})

test('não associa rollout de outro diretório nem sessão antiga', async () => {
  const item = fixture()
  try {
    const file = path.join(item.root, '.codex', 'sessions', '2026', '08', '25', 'rollout-old.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ payload: { id: 'old-session', cwd: path.join(item.root, 'outro') } }))
    const result = await discoverAgentSession({
      command: 'codex',
      cwd: item.cwd,
      startedAt: Date.now(),
      homeDir: item.root,
      now: Date.now(),
    })
    assert.equal(result, null)
  } finally {
    item.dispose()
  }
})

test('descobre a sessão Gemini usando somente a raiz de projeto e o cabeçalho', async () => {
  const item = fixture()
  try {
    const project = path.join(item.root, '.gemini', 'tmp', 'hash')
    const file = path.join(project, 'chats', 'session-test.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(path.join(project, '.project_root'), `${item.cwd}\n`)
    fs.writeFileSync(file, `${JSON.stringify({ sessionId: 'gemini-session-123' })}\n`)
    const result = await discoverAgentSession({
      command: 'gemini',
      cwd: item.cwd,
      startedAt: Date.now(),
      homeDir: item.root,
      now: Date.now(),
    })
    assert.equal(result?.provider, 'gemini')
    assert.equal(result?.sessionId, 'gemini-session-123')
    assert.equal(result?.cwd, item.cwd)
  } finally {
    item.dispose()
  }
})

test('descobre a sessão Claude no diretório de projeto codificado pela própria CLI', async () => {
  const item = fixture()
  try {
    const encoded = item.cwd
      .split(path.sep)
      .join('-')
      .replace(/[^A-Za-z0-9_-]/g, '-')
    const file = path.join(item.root, '.claude', 'projects', encoded, 'session.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `${JSON.stringify({ type: 'mode', sessionId: 'claude-session-123' })}\n`)
    const result = await discoverAgentSession({
      command: 'claude',
      cwd: item.cwd,
      startedAt: Date.now(),
      homeDir: item.root,
      now: Date.now(),
    })
    assert.equal(result?.provider, 'claude')
    assert.equal(result?.sessionId, 'claude-session-123')
  } finally {
    item.dispose()
  }
})

function writeClaudeSession(configRoot, cwd, sessionId) {
  const encoded = cwd
    .split(path.sep)
    .join('-')
    .replace(/[^A-Za-z0-9_-]/g, '-')
  const file = path.join(configRoot, 'projects', encoded, `${sessionId}.jsonl`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify({ type: 'mode', sessionId })}\n`)
}

test('Claude de conta própria: procura em CLAUDE_CONFIG_DIR/projects, não no ~/.claude do sistema', async () => {
  const item = fixture()
  try {
    const perfil = path.join(item.root, 'cli-profiles', 'claude', 'conta-max')
    writeClaudeSession(perfil, item.cwd, 'claude-sessao-da-conta')
    // Outra conversa no MESMO diretório, aberta pelo login do sistema.
    writeClaudeSession(path.join(item.root, '.claude'), item.cwd, 'claude-sessao-do-sistema')

    const daConta = await discoverAgentSession({
      command: 'claude',
      cwd: item.cwd,
      startedAt: Date.now(),
      homeDir: item.root,
      env: { CLAUDE_CONFIG_DIR: perfil },
      now: Date.now(),
    })
    assert.equal(daConta?.sessionId, 'claude-sessao-da-conta')

    const doSistema = await discoverAgentSession({
      command: 'claude',
      cwd: item.cwd,
      startedAt: Date.now(),
      homeDir: item.root,
      env: {},
      now: Date.now(),
    })
    assert.equal(doSistema?.sessionId, 'claude-sessao-do-sistema')
  } finally {
    item.dispose()
  }
})

test('o contexto da descoberta leva só as pastas de histórico e a HOME do perfil', () => {
  assert.deepEqual(
    selectDiscoveryContext({
      PATH: '/usr/bin',
      CODEX_HOME: '/perfis/codex/a',
      CLAUDE_CONFIG_DIR: '',
      OPENAI_API_KEY: 'sk-sentinela',
      OPENROUTER_API_KEY: 'sk-or-sentinela',
      HOME: '/home/pessoa',
    }),
    { env: { CODEX_HOME: '/perfis/codex/a' }, homeDir: undefined },
  )
  assert.deepEqual(
    selectDiscoveryContext({ HOME: '/perfis/gemini/b', FELIXO_PROFILE_HOME: '/perfis/gemini/b', GEMINI_API_KEY: 'x' }),
    { env: {}, homeDir: '/perfis/gemini/b' },
  )
  assert.deepEqual(selectDiscoveryContext(undefined), { env: {}, homeDir: undefined })
})

function writeGeminiSession(homeDir, slug, projectRoot, sessionId) {
  const project = path.join(homeDir, '.gemini', 'tmp', slug)
  const file = path.join(project, 'chats', `session-${sessionId}.jsonl`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(path.join(project, '.project_root'), projectRoot)
  fs.writeFileSync(file, `${JSON.stringify({ sessionId, kind: 'main' })}\n`)
}

test('Gemini que demorou a abrir: o arquivo nascido antes da mensagem ainda é deste terminal, se for o único', async () => {
  const item = fixture()
  try {
    const cwd = path.join(item.root, 'repo-lento')
    // No Linux a data do arquivo vem de um relógio até 4 ms atrasado: sem a folga ele "nasceria" antes do spawn.
    const spawnEm = Date.now() - 50
    // O Gemini cria o arquivo quando abre; a pessoa só escreve depois.
    writeGeminiSession(item.root, 'repo-lento', cwd, 'gemini-deste-terminal')
    sleepSync(1200)
    const escritaEm = Date.now()
    const procurar = () => discoverAgentSession({
      command: 'gemini', cwd, startedAt: spawnEm, createdAfter: escritaEm, homeDir: item.root, now: Date.now(),
    })

    assert.equal((await procurar())?.sessionId, 'gemini-deste-terminal')

    // Outra conversa aberta na mesma pasta: não há como saber qual é a deste terminal.
    writeGeminiSession(item.root, 'repo-lento', cwd, 'gemini-de-outro-terminal')
    assert.equal(await procurar(), null)
  } finally {
    item.dispose()
  }
})

test('Gemini no Windows:casa o .project_root gravado em minúsculas com o cwd em outra caixa', async () => {
  const item = fixture()
  try {
    // Medido no Gemini 0.57.0 instalado: no win32 o `.project_root` sai de
    // `path.resolve(cwd).toLowerCase()` (até a letra do disco e o "ç").
    const cwd = path.join(item.root, 'Programação', 'Repo-Felixo')
    writeGeminiSession(item.root, 'repo-felixo', cwd.toLowerCase(), 'gemini-sessao-win')

    const noWindows = await discoverAgentSession({
      command: 'gemini',
      cwd,
      startedAt: Date.now(),
      homeDir: item.root,
      now: Date.now(),
      platform: 'win32',
    })
    assert.equal(noWindows?.sessionId, 'gemini-sessao-win')
    assert.equal(noWindows?.cwd, cwd, 'a referência leva o cwd do terminal, não o normalizado')

    // Fora do Windows o Gemini preserva a caixa: pastas que diferem só na
    // caixa podem ser projetos diferentes, então não casam.
    for (const platform of ['linux', 'darwin']) {
      const fora = await discoverAgentSession({
        command: 'gemini',
        cwd,
        startedAt: Date.now(),
        homeDir: item.root,
        now: Date.now(),
        platform,
      })
      assert.equal(fora, null, `${platform} não deveria ignorar a caixa`)
    }
  } finally {
    item.dispose()
  }
})

function writeClaudeFile(configRoot, cwd, relativeFile, firstLine) {
  const encoded = cwd
    .split(path.sep)
    .join('-')
    .replace(/[^A-Za-z0-9_-]/g, '-')
  const file = path.join(configRoot, 'projects', encoded, relativeFile)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(firstLine)}\n`)
  return file
}

function setMtime(file, ms) {
  const seconds = ms / 1000
  fs.utimesSync(file, seconds, seconds)
}

/** Espera de verdade (síncrona): a data de criação só o sistema escreve. */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

test('Claude: subagente com o mesmo sessionId não vira falso "ambíguo"', async () => {
  const item = fixture()
  try {
    const configRoot = path.join(item.root, '.claude')
    const sessionId = 'claude-sessao-com-subagente'
    const principal = writeClaudeFile(configRoot, item.cwd, `${sessionId}.jsonl`, { type: 'mode', sessionId })
    // Formato real (conferido em ~/.claude/projects): o subagente mora em
    // `<sessionId>/subagents/` e a primeira linha repete o sessionId da mãe.
    const subagente = writeClaudeFile(
      configRoot,
      item.cwd,
      path.join(sessionId, 'subagents', 'agent-a1b2c3.jsonl'),
      { isSidechain: true, agentId: 'a1b2c3', sessionId },
    )
    const agora = Date.now()
    setMtime(principal, agora)
    setMtime(subagente, agora)

    const result = await discoverAgentSession({
      command: 'claude',
      cwd: item.cwd,
      startedAt: agora,
      homeDir: item.root,
      now: agora,
    })
    assert.equal(result?.sessionId, sessionId)
  } finally {
    item.dispose()
  }
})

test('a mesma sessão em dois arquivos conta uma vez; duas sessões juntas continuam ambíguas', async () => {
  const item = fixture()
  try {
    const pasta = path.join(item.root, '.codex', 'sessions', '2026', '09', '29')
    fs.mkdirSync(pasta, { recursive: true })
    const agora = Date.now()
    const gravar = (nome, id) => {
      const file = path.join(pasta, nome)
      fs.writeFileSync(file, `${JSON.stringify({ type: 'session_meta', payload: { id, cwd: item.cwd } })}\n`)
      setMtime(file, agora)
    }
    gravar('rollout-a.jsonl', 'codex-sessao-unica')
    gravar('rollout-b.jsonl', 'codex-sessao-unica')
    const pedido = { command: 'codex', cwd: item.cwd, startedAt: agora, homeDir: item.root, now: agora }

    assert.equal((await discoverAgentSession(pedido))?.sessionId, 'codex-sessao-unica')

    // Outra conversa mexida no mesmo instante: aí é ambíguo de verdade, e
    // recusar continua sendo melhor que retomar a conversa errada.
    gravar('rollout-c.jsonl', 'codex-sessao-outra')
    assert.equal(await discoverAgentSession(pedido), null)

    // A que já pertence a outro terminal do app não concorre.
    assert.equal(
      (await discoverAgentSession({ ...pedido, excludeSessionIds: ['codex-sessao-outra'] }))?.sessionId,
      'codex-sessao-unica',
    )
  } finally {
    item.dispose()
  }
})

test('busca ancorada na escrita: conversa ativa de outro terminal, nascida antes, não passa pela nova', async (t) => {
  const item = fixture()
  try {
    const configRoot = path.join(item.root, '.claude')
    const spawnEm = Date.now() - 60_000
    const irma = writeClaudeFile(configRoot, item.cwd, 'claude-irma-antiga.jsonl', {
      type: 'mode',
      sessionId: 'claude-irma-antiga',
    })
    sleepSync(1200)

    // A pessoa escreve a primeira mensagem agora; só então a CLI cria o
    // arquivo desta conversa.
    const escritaEm = Date.now()
    const nova = writeClaudeFile(configRoot, item.cwd, 'claude-conversa-nova.jsonl', {
      type: 'mode',
      sessionId: 'claude-conversa-nova',
    })
    // O subagente da irmã nasce depois da escrita: não pode passar por
    // conversa nova.
    const subagenteDaIrma = writeClaudeFile(
      configRoot,
      item.cwd,
      path.join('claude-irma-antiga', 'subagents', 'agent-x.jsonl'),
      { isSidechain: true, sessionId: 'claude-irma-antiga' },
    )
    // As duas conversas seguem ativas: mtime idêntico e recente.
    const agora = Date.now()
    for (const file of [irma, nova, subagenteDaIrma]) setMtime(file, agora)

    const nascimentoDaIrma = fs.statSync(irma).birthtimeMs
    if (!(nascimentoDaIrma > 0 && nascimentoDaIrma < escritaEm - 1000)) {
      t.skip('sistema de arquivos sem data de criação confiável')
      return
    }

    // Pela regra da janela do spawn (mtime perto do spawn), as duas empatam.
    assert.equal(
      await discoverAgentSession({ command: 'claude', cwd: item.cwd, startedAt: spawnEm, homeDir: item.root, now: agora }),
      null,
    )
    const ancorada = await discoverAgentSession({
      command: 'claude',
      cwd: item.cwd,
      startedAt: spawnEm,
      createdAfter: escritaEm,
      homeDir: item.root,
      now: agora,
    })
    assert.equal(ancorada?.sessionId, 'claude-conversa-nova')
  } finally {
    item.dispose()
  }
})

test('busca ancorada na escrita: quem nasceu antes do Enter só vale quando ninguém nasceu depois', async (t) => {
  const item = fixture()
  try {
    const configRoot = path.join(item.root, '.claude')
    const escritaEm = Date.now()
    const agora = escritaEm + 5_000
    const alheia = writeClaudeFile(configRoot, item.cwd, 'claude-alheia-antes.jsonl', {
      type: 'mode',
      sessionId: 'claude-alheia-antes',
    })
    const propria = writeClaudeFile(configRoot, item.cwd, 'claude-propria-depois.jsonl', {
      type: 'mode',
      sessionId: 'claude-propria-depois',
    })
    // A conversa de outro terminal nasceu 300 ms ANTES do Enter (dentro da
    // folga do disco) e a deste, 600 ms DEPOIS: pela distância absoluta, a
    // alheia ganhava. A data de criação só o sistema escreve, então o stat
    // devolve datas fixas: o teste não depende do disco nem do relógio.
    const nascimentos = new Map([
      [alheia, escritaEm - 300],
      [propria, escritaEm + 600],
    ])
    const statReal = fs.promises.stat
    t.mock.method(fs.promises, 'stat', async (file, ...resto) => {
      const nascimento = nascimentos.get(file)
      return nascimento === undefined ? statReal(file, ...resto) : { mtimeMs: agora, birthtimeMs: nascimento }
    })
    const pedido = {
      command: 'claude',
      cwd: item.cwd,
      startedAt: escritaEm - 60_000,
      createdAfter: escritaEm,
      homeDir: item.root,
      now: agora,
    }

    assert.equal((await discoverAgentSession(pedido))?.sessionId, 'claude-propria-depois')

    // Nascidas dos dois lados a menos de 250 ms uma da outra: a de antes não
    // concorre, então também não vira "ambíguo".
    nascimentos.set(alheia, escritaEm - 100)
    nascimentos.set(propria, escritaEm + 100)
    assert.equal((await discoverAgentSession(pedido))?.sessionId, 'claude-propria-depois')

    // Ninguém nasceu depois do Enter: a folga para trás continua valendo
    // (disco que trunca a data no segundo), e a de fora da folga, não.
    nascimentos.set(alheia, escritaEm - 300)
    nascimentos.set(propria, escritaEm - 2_000)
    assert.equal((await discoverAgentSession(pedido))?.sessionId, 'claude-alheia-antes')
  } finally {
    item.dispose()
  }
})

test('Gemini de conta própria procura dentro da HOME do perfil', async () => {
  const item = fixture()
  try {
    const perfil = path.join(item.root, 'cli-profiles', 'gemini', 'conta-g')
    const project = path.join(perfil, '.gemini', 'tmp', 'hash')
    const file = path.join(project, 'chats', 'session-perfil.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(path.join(project, '.project_root'), `${item.cwd}\n`)
    fs.writeFileSync(file, `${JSON.stringify({ sessionId: 'gemini-sessao-do-perfil' })}\n`)

    const contexto = selectDiscoveryContext({ HOME: perfil, FELIXO_PROFILE_HOME: perfil })
    const result = await discoverAgentSession({
      command: 'gemini',
      cwd: item.cwd,
      startedAt: Date.now(),
      now: Date.now(),
      ...contexto,
    })
    assert.equal(result?.sessionId, 'gemini-sessao-do-perfil')
  } finally {
    item.dispose()
  }
})

test('CODEX_HOME e CLAUDE_CONFIG_DIR herdados pelo processo não desviam a descoberta sem env', async () => {
  const item = fixture()
  const anteriores = { CODEX_HOME: process.env.CODEX_HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR }
  try {
    const file = path.join(item.root, '.codex', 'sessions', '2026', '08', '25', 'rollout-herdado.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `${JSON.stringify({ type: 'session_meta', payload: { id: 'codex-herdado', cwd: item.cwd } })}\n`)
    // Pastas inexistentes: se a descoberta as lesse, não acharia a sessão da fixture.
    process.env.CODEX_HOME = path.join(item.root, 'perfil-codex-inexistente')
    process.env.CLAUDE_CONFIG_DIR = path.join(item.root, 'perfil-claude-inexistente')

    const result = await discoverAgentSession({ command: 'codex', cwd: item.cwd, startedAt: Date.now(), homeDir: item.root, now: Date.now() })

    assert.equal(result?.sessionId, 'codex-herdado')
  } finally {
    for (const [chave, valor] of Object.entries(anteriores)) {
      if (valor === undefined) delete process.env[chave]
      else process.env[chave] = valor
    }
    item.dispose()
  }
})

test('acha o rollout Codex de hoje mesmo com mais de 3000 rollouts antigos', async () => {
  const item = fixture()
  try {
    const antigos = path.join(item.root, '.codex', 'sessions', '2025', '01', '01')
    fs.mkdirSync(antigos, { recursive: true })
    for (let i = 0; i < 3100; i += 1) fs.writeFileSync(path.join(antigos, `rollout-${i}.jsonl`), '')
    const hoje = path.join(item.root, '.codex', 'sessions', '2026', '08', '25', 'rollout-hoje.jsonl')
    fs.mkdirSync(path.dirname(hoje), { recursive: true })
    fs.writeFileSync(hoje, `${JSON.stringify({ type: 'session_meta', payload: { id: 'codex-de-hoje', cwd: item.cwd } })}
`)

    const result = await discoverAgentSession({ command: 'codex', cwd: item.cwd, startedAt: Date.now(), homeDir: item.root, now: Date.now() })

    assert.equal(result?.sessionId, 'codex-de-hoje')
  } finally {
    item.dispose()
  }
})

function writeJsonl(file, lines, mtime) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
  fs.utimesSync(file, new Date(mtime), new Date(mtime))
}

// Resposta do agente sem mensagem da pessoa: a conversa entra na lista, sem nome.
const codexReply = (text = 'ok') => ({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } })

test('lista as conversas do Codex da pasta e das outras pastas da conta, só com metadados', async () => {
  const item = fixture()
  try {
    const sessions = path.join(item.root, '.codex', 'sessions', '2026', '11', '17')
    const other = path.join(item.root, 'outra-pasta')
    const segredo = 'texto da conversa que a lista nunca devolve'
    writeJsonl(path.join(sessions, 'rollout-a.jsonl'), [{ payload: { id: 'codex-aaaaaaaa', cwd: item.cwd } }, codexReply(segredo)], 3000)
    writeJsonl(path.join(sessions, 'rollout-b.jsonl'), [{ payload: { id: 'codex-bbbbbbbb', cwd: other } }, codexReply()], 5000)
    writeJsonl(path.join(sessions, 'rollout-c.jsonl'), [{ payload: { id: 'codex-cccccccc', cwd: item.cwd } }, codexReply()], 4000)
    writeJsonl(path.join(sessions, 'rollout-d.jsonl'), [{ payload: { id: 'curto', cwd: item.cwd } }], 6000)

    const result = await listAgentSessions({ command: 'codex', cwd: item.cwd, homeDir: item.root })

    assert.deepEqual(result.folder, [
      { sessionId: 'codex-cccccccc', cwd: item.cwd, modifiedAt: 4000 },
      { sessionId: 'codex-aaaaaaaa', cwd: item.cwd, modifiedAt: 3000 },
    ])
    assert.deepEqual(result.account, [{ sessionId: 'codex-bbbbbbbb', cwd: other, modifiedAt: 5000 }])
    assert.equal(JSON.stringify(result).includes(segredo), false)
  } finally {
    item.dispose()
  }
})

test('a lista respeita o CODEX_HOME da conta e o teto por grupo', async () => {
  const item = fixture()
  try {
    const profile = path.join(item.root, 'perfil')
    for (let index = 0; index < 5; index += 1) {
      writeJsonl(
        path.join(profile, 'sessions', `rollout-${index}.jsonl`),
        [{ payload: { id: `codex-perfil-${index}`, cwd: item.cwd } }, codexReply()],
        1000 + index,
      )
    }
    writeJsonl(path.join(item.root, '.codex', 'sessions', 'rollout-login.jsonl'), [{ payload: { id: 'codex-do-login', cwd: item.cwd } }], 9000)

    const result = await listAgentSessions({
      command: 'codex',
      cwd: item.cwd,
      homeDir: item.root,
      env: { CODEX_HOME: profile },
      limit: 3,
    })

    assert.deepEqual(result.folder.map((entry) => entry.sessionId), ['codex-perfil-4', 'codex-perfil-3', 'codex-perfil-2'])
    assert.deepEqual(result.account, [])
  } finally {
    item.dispose()
  }
})

test('lista as conversas do Claude: pasta pelo nome codificado, outras pastas pelo cwd gravado, sem subagente', async () => {
  const item = fixture()
  try {
    const projects = path.join(item.root, '.claude', 'projects')
    const encoded = (value) => value.split(path.sep).join('-').replace(/[^A-Za-z0-9_-]/g, '-')
    const other = path.join(item.root, 'outra-pasta')
    writeJsonl(path.join(projects, encoded(item.cwd), 'a.jsonl'), [{ sessionId: 'claude-aaaaaaaa' }, { type: 'assistant', message: { content: 'ok' } }], 2000)
    writeJsonl(path.join(projects, encoded(item.cwd), 'sub', 'agent-x.jsonl'), [{ isSidechain: true, sessionId: 'claude-aaaaaaaa' }], 9000)
    // Sem `cwd` nas primeiras linhas, a pasta de fora do bloco não se conhece: fica de fora.
    writeJsonl(path.join(projects, encoded(other), 'sem-cwd.jsonl'), [{ sessionId: 'claude-semcwd00' }], 4000)
    writeJsonl(path.join(projects, encoded(other), 'c.jsonl'), [{ sessionId: 'claude-cccccccc' }, { type: 'assistant', cwd: other, message: { content: 'segredo' } }], 5000)

    const result = await listAgentSessions({ command: 'claude', cwd: item.cwd, homeDir: item.root })

    assert.deepEqual(result.folder, [{ sessionId: 'claude-aaaaaaaa', cwd: item.cwd, modifiedAt: 2000 }])
    assert.deepEqual(result.account, [{ sessionId: 'claude-cccccccc', cwd: other, modifiedAt: 5000 }])
    assert.equal(JSON.stringify(result).includes('segredo'), false)
  } finally {
    item.dispose()
  }
})

test('lista as conversas do Gemini pelo .project_root, comparando a pasta como o Gemini', async () => {
  const item = fixture()
  try {
    const tmp = path.join(item.root, '.gemini', 'tmp')
    const other = path.join(item.root, 'outra-pasta')
    fs.mkdirSync(path.join(tmp, 'p1'), { recursive: true })
    fs.mkdirSync(path.join(tmp, 'p2'), { recursive: true })
    fs.writeFileSync(path.join(tmp, 'p1', '.project_root'), item.cwd)
    fs.writeFileSync(path.join(tmp, 'p2', '.project_root'), other)
    writeJsonl(path.join(tmp, 'p1', 'chats', 'session-1.jsonl'), [{ sessionId: 'gemini-aaaaaaaa' }, { type: 'gemini', content: 'ok' }], 2000)
    writeJsonl(path.join(tmp, 'p2', 'chats', 'session-2.jsonl'), [{ sessionId: 'gemini-bbbbbbbb' }, { type: 'gemini', content: 'ok' }], 3000)

    const result = await listAgentSessions({ command: 'gemini', cwd: item.cwd, homeDir: item.root })

    assert.deepEqual(result.folder, [{ sessionId: 'gemini-aaaaaaaa', cwd: item.cwd, modifiedAt: 2000 }])
    assert.deepEqual(result.account, [{ sessionId: 'gemini-bbbbbbbb', cwd: other, modifiedAt: 3000 }])
  } finally {
    item.dispose()
  }
})

test('a lista deixa o laço de eventos girar: não congela o processo principal', async () => {
  const item = fixture()
  try {
    const dir = path.join(item.root, '.codex', 'sessions', '2026', '08', '25')
    fs.mkdirSync(dir, { recursive: true })
    for (let i = 0; i < 200; i += 1) fs.writeFileSync(path.join(dir, `rollout-${i}.jsonl`), '')

    let voltas = 0
    let correndo = true
    const contar = () => {
      voltas += 1
      if (correndo) setImmediate(contar)
    }
    setImmediate(contar)
    await listAgentSessions({ command: 'codex', cwd: item.cwd, homeDir: item.root })
    correndo = false

    assert.ok(voltas > 5, `o laço só girou ${voltas} vez(es) durante a lista`)
  } finally {
    item.dispose()
  }
})

test('a lista segue com pasta sem permissão e arquivo corrompido ou ilegível', async (t) => {
  const item = fixture()
  try {
    const dir = path.join(item.root, '.codex', 'sessions')
    fs.mkdirSync(path.join(dir, 'fechada'), { recursive: true })
    const rollout = (id) => [
      JSON.stringify({ type: 'session_meta', payload: { id, cwd: item.cwd } }),
      JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'oi' } }),
    ].join('\n')
    fs.writeFileSync(path.join(dir, 'rollout-boa.jsonl'), rollout('codex-boa-0001'))
    fs.writeFileSync(path.join(dir, 'rollout-ruim.jsonl'), '{quebrado')
    fs.writeFileSync(path.join(dir, 'rollout-trancada.jsonl'), rollout('codex-trancada-01'))
    fs.writeFileSync(path.join(dir, 'fechada', 'rollout-x.jsonl'), rollout('codex-fechada-01'))

    // Erro simulado: `chmod` não nega leitura no Windows.
    const negar = (name, alvo) => {
      const original = fs.promises[name]
      t.mock.method(fs.promises, name, (file, ...rest) =>
        String(file).endsWith(alvo)
          ? Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' }))
          : original(file, ...rest))
    }
    negar('readdir', 'fechada')
    negar('open', 'rollout-trancada.jsonl')

    const result = await listAgentSessions({ command: 'codex', cwd: item.cwd, homeDir: item.root })
    assert.deepEqual(result.folder.map((entry) => entry.sessionId), ['codex-boa-0001'])
    assert.deepEqual(result.account, [])
  } finally {
    item.dispose()
  }
})

test('a lista sai vazia para agente desconhecido, sem pasta ou sem histórico', async () => {
  const item = fixture()
  try {
    const empty = { folder: [], account: [] }
    assert.deepEqual(await listAgentSessions({ command: 'openia', cwd: item.cwd, homeDir: item.root }), empty)
    assert.deepEqual(await listAgentSessions({ command: 'codex', cwd: '', homeDir: item.root }), empty)
    assert.deepEqual(await listAgentSessions({ command: 'codex', cwd: item.cwd, homeDir: item.root }), empty)
  } finally {
    item.dispose()
  }
})

const claudeFolder = (item) => path.join(item.root, '.claude', 'projects', item.cwd.split(path.sep).join('-').replace(/[^A-Za-z0-9_-]/g, '-'))
const claudeUser = (content, extra) => ({ type: 'user', message: { role: 'user', content }, ...extra })
const claudeAnswer = { type: 'assistant', message: { model: 'claude-x', content: [{ type: 'text', text: 'resposta que não sai' }] } }
// O que `claude -p /model` deixa no disco (formato conferido na 2.1.355).
const claudeModelQuery = (sessionId) => [
  { type: 'api-request-route', sessionId },
  claudeUser('<local-command-caveat>comando local</local-command-caveat>', { isMeta: true }),
  claudeUser('<command-name>/model</command-name>'),
  { type: 'system', subtype: 'local_command', content: '<local-command-stdout>modelos</local-command-stdout>' },
]
const titles = (result) => result.folder.map((entry) => [entry.sessionId, entry.title])

test('o nome da conversa do Claude é o título da CLI ou o começo da primeira mensagem, até 60 letras', async () => {
  const item = fixture()
  try {
    const write = (name, lines, mtime) =>
      writeJsonl(path.join(claudeFolder(item), `${name}.jsonl`), [{ sessionId: `claude-${name}` }, ...lines], mtime)
    write('dapessoa', [claudeUser('pedido'), { type: 'custom-title', customTitle: 'Nome que eu dei' }, { type: 'ai-title', aiTitle: 'Automático' }], 6000)
    write('automatc', [claudeUser('pedido'), { type: 'ai-title', aiTitle: 'Velho' }, { type: 'ai-title', aiTitle: 'Corrigir o botão' }], 5000)
    write('primeira', [
      claudeUser('contexto injetado', { isMeta: true }),
      claudeUser([{ type: 'tool_result', content: 'saída de ferramenta' }]),
      claudeUser([{ type: 'text', text: '<ide_opened_file>x</ide_opened_file>' }, { type: 'text', text: `  arrumar\n\n  o menu ${'a'.repeat(80)}` }]),
      claudeUser('segunda mensagem'),
      claudeAnswer,
    ], 4000)
    // Anexo grande antes da primeira mensagem: a procura passa dos primeiros 64 KB.
    write('anexogrd', [{ type: 'attachment', content: 'x'.repeat(200 * 1024) }, claudeUser('depois do anexo')], 3000)
    write('soimagem', [claudeUser([{ type: 'image', source: {} }])], 2000)

    const result = await listAgentSessions({ command: 'claude', cwd: item.cwd, homeDir: item.root })

    assert.deepEqual(titles(result), [
      ['claude-dapessoa', 'Nome que eu dei'],
      ['claude-automatc', 'Corrigir o botão'],
      ['claude-primeira', `arrumar o menu ${'a'.repeat(44)}…`],
      ['claude-anexogrd', 'depois do anexo'],
      ['claude-soimagem', undefined],
    ])
    assert.equal(result.folder[2].title.length, 60)
    assert.equal(JSON.stringify(result).includes('resposta que não sai'), false)
    assert.equal(JSON.stringify(result).includes('segunda mensagem'), false)
  } finally {
    item.dispose()
  }
})

test('conversa sem mensagem nem resposta fica de fora e não gasta o teto de leitura', async () => {
  const item = fixture()
  try {
    writeJsonl(path.join(claudeFolder(item), 'real.jsonl'), [{ sessionId: 'claude-de-verdade' }, claudeUser('oi'), claudeAnswer], 1000)
    // Mais consultas de modelo, e mais novas, do que o teto de conversas abertas (400).
    for (let index = 0; index < 401; index += 1) {
      const sessionId = `claude-consulta-${index}`
      writeJsonl(path.join(claudeFolder(item), `q${index}.jsonl`), claudeModelQuery(sessionId), 2000 + index)
    }

    const result = await listAgentSessions({ command: 'claude', cwd: item.cwd, homeDir: item.root })

    assert.deepEqual(titles(result), [['claude-de-verdade', 'oi']])
  } finally {
    item.dispose()
  }
})

test('o nome da conversa do Codex vem do session_index ou da primeira mensagem, sem o contexto injetado', async () => {
  const item = fixture()
  try {
    const sessions = path.join(item.root, '.codex', 'sessions', '2026', '12', '22')
    const meta = (id) => ({ type: 'session_meta', payload: { id, cwd: item.cwd } })
    const user = (...texts) => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: texts.map((text) => ({ type: 'input_text', text })) } })
    const injected = user('# AGENTS.md instructions for /repo', '<environment_context>pasta</environment_context>')
    writeJsonl(path.join(sessions, 'rollout-a.jsonl'), [meta('codex-com-nome'), injected, user('pedido')], 3000)
    writeJsonl(path.join(sessions, 'rollout-b.jsonl'), [meta('codex-sem-nome'), injected, user('revisar o login')], 2000)
    writeJsonl(path.join(sessions, 'rollout-c.jsonl'), [meta('codex-so-contexto'), injected], 4000)
    writeJsonl(path.join(item.root, '.codex', 'session_index.jsonl'), [
      { id: 'codex-com-nome', thread_name: 'nome antigo' },
      { id: 'codex-com-nome', thread_name: 'Nome do Codex' },
    ], 3000)

    const result = await listAgentSessions({ command: 'codex', cwd: item.cwd, homeDir: item.root })

    assert.deepEqual(titles(result), [['codex-com-nome', 'Nome do Codex'], ['codex-sem-nome', 'revisar o login']])
  } finally {
    item.dispose()
  }
})

test('o nome da conversa do Gemini vem do summary ou da primeira mensagem regravada em $set', async () => {
  const item = fixture()
  try {
    const project = path.join(item.root, '.gemini', 'tmp', 'p1')
    fs.mkdirSync(project, { recursive: true })
    fs.writeFileSync(path.join(project, '.project_root'), item.cwd)
    const meta = (sessionId) => ({ sessionId, projectHash: 'h', kind: 'main' })
    const context = { type: 'user', content: [{ text: '<session_context>pasta</session_context>' }] }
    const history = (...extra) => ({ $set: { messages: [context, ...extra] } })
    const chat = (name) => path.join(project, 'chats', `session-${name}.jsonl`)
    writeJsonl(chat('a'), [meta('gemini-com-resumo'), history({ type: 'user', content: 'pedido' }), { $set: { summary: 'Resumo do Gemini' } }], 3000)
    writeJsonl(chat('b'), [meta('gemini-sem-resumo'), history({ type: 'user', content: [{ text: 'listar os testes' }] })], 2000)
    writeJsonl(chat('c'), [meta('gemini-so-contexto'), history()], 4000)

    const result = await listAgentSessions({ command: 'gemini', cwd: item.cwd, homeDir: item.root })

    assert.deepEqual(titles(result), [['gemini-com-resumo', 'Resumo do Gemini'], ['gemini-sem-resumo', 'listar os testes']])
  } finally {
    item.dispose()
  }
})

test('conversa criada no celular não é adotada por terminal nem entra na lista de retomar', async () => {
  // O servidor do Remote Control grava em `<id>/remote-control/<id>.jsonl`. Retomá-la num terminal
  // copiaria o histórico e abriria uma segunda sessão no celular.
  const item = fixture()
  try {
    const sessionId = 'aaaaaaaa-1111-4222-8333-444444444444'
    const project = path.join(item.root, '.claude', 'projects', item.cwd.split(path.sep).join('-').replace(/[^A-Za-z0-9_-]/g, '-'))
    const file = path.join(project, sessionId, 'remote-control', `${sessionId}.jsonl`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `${JSON.stringify({ type: 'user', sessionId, cwd: item.cwd, message: { role: 'user', content: 'do celular' } })}\n`)

    const request = { command: 'claude', cwd: item.cwd, homeDir: item.root }
    assert.equal(await discoverAgentSession({ ...request, startedAt: Date.now() }), null)
    assert.deepEqual(await listAgentSessions(request), { folder: [], account: [] })
  } finally {
    item.dispose()
  }
})
