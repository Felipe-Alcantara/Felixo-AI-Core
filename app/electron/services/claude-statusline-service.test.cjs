'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const { spawnSync } = require('node:child_process')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  createClaudeStatuslineService,
} = require('./claude-statusline-service.cjs')
const { googlePermissions } = require('./claude-google-connectors.cjs')

function createEnvironment(settings) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-statusline-'))
  const homeDir = path.join(root, 'home')
  const baseDir = path.join(root, 'userData', 'claude-statusline')

  fs.mkdirSync(path.join(homeDir, '.claude'), { recursive: true })

  if (settings !== undefined) {
    fs.writeFileSync(
      path.join(homeDir, '.claude', 'settings.json'),
      JSON.stringify(settings, null, 2),
      'utf8',
    )
  }

  return {
    root,
    homeDir,
    baseDir,
    service: createClaudeStatuslineService({ homeDir, baseDir }),
    readSettings: () =>
      JSON.parse(
        fs.readFileSync(path.join(homeDir, '.claude', 'settings.json'), 'utf8'),
      ),
  }
}

test('instalar preserva o resto das configurações e marca a status line como do app', () => {
  const env = createEnvironment({ model: 'sonnet', permissions: { allow: ['Bash(ls)'] } })

  try {
    const result = env.service.install()
    assert.equal(result.ok, true)

    const settings = env.readSettings()
    assert.equal(settings.model, 'sonnet')
    assert.deepEqual(settings.permissions.allow, ['Bash(ls)'])
    assert.equal(settings.statusLine.type, 'command')
    assert.equal(settings.statusLine.felixoManaged, true)
    assert.match(settings.statusLine.command, /felixo-statusline\.cjs/)
    assert.equal(fs.existsSync(env.service.scriptPath), true)
    assert.deepEqual(env.service.status(), {
      installed: true,
      settingsReadable: true,
      conflictingStatusLine: false,
    })
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('instalar recusa sobrescrever uma status line que a pessoa configurou', () => {
  const env = createEnvironment({
    statusLine: { type: 'command', command: 'meu-script.sh' },
  })

  try {
    const result = env.service.install()

    assert.equal(result.ok, false)
    assert.match(result.message, /Já existe uma status line/)
    // O ponto do teste: a configuração de terceiro sai intacta.
    assert.deepEqual(env.readSettings().statusLine, {
      type: 'command',
      command: 'meu-script.sh',
    })
    assert.equal(env.service.status().conflictingStatusLine, true)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('desinstalar remove a chave quando não havia status line antes', () => {
  const env = createEnvironment({ model: 'sonnet' })

  try {
    env.service.install()
    const result = env.service.uninstall()

    assert.equal(result.ok, true)
    const settings = env.readSettings()
    assert.equal('statusLine' in settings, false)
    assert.equal(settings.model, 'sonnet')
    assert.equal(fs.existsSync(env.service.scriptPath), false)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('desinstalar é seguro quando a coleta nunca foi ligada', () => {
  const env = createEnvironment({ model: 'sonnet' })

  try {
    const result = env.service.uninstall()

    assert.equal(result.ok, true)
    assert.deepEqual(env.readSettings(), { model: 'sonnet' })
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('o script capturado alimenta o probe com o rate limit e o horário da medição', () => {
  const env = createEnvironment({})

  try {
    env.service.install()

    fs.writeFileSync(
      env.service.capturePath,
      JSON.stringify({
        measuredAt: '2026-08-29T02:40:00.000Z',
        rateLimits: {
          five_hour: { used_percentage: 74, resets_at: 1_787_973_600 },
          seven_day: { used_percentage: 76, resets_at: 1_788_325_200 },
        },
      }),
      'utf8',
    )

    assert.deepEqual(env.service.readCapture(), {
      measuredAt: '2026-08-29T02:40:00.000Z',
      rateLimits: {
        five_hour: { used_percentage: 74, resets_at: 1_787_973_600 },
        seven_day: { used_percentage: 76, resets_at: 1_788_325_200 },
      },
    })
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('sem captura o probe não devolve número nenhum', () => {
  const env = createEnvironment({})

  try {
    assert.equal(env.service.readCapture(), null)

    fs.mkdirSync(env.baseDir, { recursive: true })
    fs.writeFileSync(env.service.capturePath, 'não é json', 'utf8')
    assert.equal(env.service.readCapture(), null)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('settings ilegível não vira instalação silenciosa', () => {
  const env = createEnvironment()
  fs.writeFileSync(
    path.join(env.homeDir, '.claude', 'settings.json'),
    '{ quebrado',
    'utf8',
  )

  try {
    const status = env.service.status()
    assert.equal(status.settingsReadable, false)
    assert.equal(status.installed, false)

    const result = env.service.install()
    assert.equal(result.ok, false)
    assert.match(result.message, /Não foi possível ler/)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('o script instalado grava a captura e ainda imprime uma linha de status', () => {
  const env = createEnvironment({})

  try {
    env.service.install()

    const { execFileSync } = require('node:child_process')
    const output = execFileSync(process.execPath, [env.service.scriptPath], {
      input: JSON.stringify({
        model: { display_name: 'Opus 5' },
        workspace: { current_dir: '/home/pessoa/projeto' },
        rate_limits: { five_hour: { used_percentage: 74 } },
      }),
      encoding: 'utf8',
    })

    assert.match(output, /Opus 5/)
    assert.match(output, /projeto/)
    assert.match(output, /74% do limite/)
    assert.equal(env.service.readCapture().rateLimits.five_hour.used_percentage, 74)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('payload sem rate limit não apaga a captura anterior nem quebra a linha', () => {
  const env = createEnvironment({})

  try {
    env.service.install()

    const { execFileSync } = require('node:child_process')
    execFileSync(process.execPath, [env.service.scriptPath], {
      input: JSON.stringify({ rate_limits: { five_hour: { used_percentage: 12 } } }),
      encoding: 'utf8',
    })

    // O Claude só manda rate_limits depois de uma chamada de API; no início da
    // sessão o payload vem sem ele, e o último valor conhecido tem de ficar.
    const output = execFileSync(process.execPath, [env.service.scriptPath], {
      input: JSON.stringify({ model: { display_name: 'Sonnet 5' } }),
      encoding: 'utf8',
    })

    assert.equal(output, 'Sonnet 5')
    assert.equal(env.service.readCapture().rateLimits.five_hour.used_percentage, 12)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('a status line do app sem a marca é reconhecida: aparece ligada e desligar funciona', () => {
  // Caso real de 14/10/2026: o settings.json ficou só com `type` e `command`, e o painel dizia
  // "status line alheia" enquanto o script do app seguia entregando leituras.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-statusline-'))
  const baseDir = path.join(root, 'userData', 'claude-statusline')
  const scriptPath = path.join(baseDir, 'felixo-statusline.cjs')
  const env = createEnvironment({ model: 'sonnet', statusLine: { type: 'command', command: `node ${JSON.stringify(scriptPath)}` } })
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir })

  try {
    assert.deepEqual(service.status(), { installed: true, settingsReadable: true, conflictingStatusLine: false })

    const result = service.uninstall()

    assert.equal(result.ok, true)
    assert.match(result.message, /desligada/)
    assert.deepEqual(env.readSettings(), { model: 'sonnet' })
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('ligar de novo regrava a marca sem guardar a própria status line do app como a anterior', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-statusline-'))
  const baseDir = path.join(root, 'userData', 'claude-statusline')
  const command = `node ${JSON.stringify(path.join(baseDir, 'felixo-statusline.cjs'))}`
  const env = createEnvironment({ statusLine: { type: 'command', command } })
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir })

  try {
    assert.equal(service.install().ok, true)
    const statusLine = env.readSettings().statusLine
    assert.equal(statusLine.felixoManaged, true)
    // Guardar o próprio script como "anterior" faria o desligar religá-lo.
    assert.equal(statusLine.felixoPreviousStatusLine, null)

    assert.equal(service.uninstall().ok, true)
    assert.equal(env.readSettings().statusLine, undefined)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('o script com o mesmo nome em outra pasta continua sendo de outra instalação', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-statusline-'))
  const baseDir = path.join(root, 'userData', 'claude-statusline')
  const other = `node ${JSON.stringify(path.join(root, 'outro-perfil', 'claude-statusline', 'felixo-statusline.cjs'))}`
  const env = createEnvironment({ statusLine: { type: 'command', command: other } })
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir })

  try {
    assert.equal(service.status().conflictingStatusLine, true)
    assert.equal(service.install().ok, false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('escrita concorrente: arquivo que não para de mudar não é sobrescrito nem deixa temporário', () => {
  const env = createEnvironment({ model: 'sonnet' })
  const settingsFile = path.join(env.homeDir, '.claude', 'settings.json')
  let gravacoes = 0
  // O Claude Code grava no settings.json logo depois do temporário do app, a cada tentativa.
  const fileSystem = {
    ...fs,
    writeFileSync(arquivo, ...resto) {
      fs.writeFileSync(arquivo, ...resto)
      if (String(arquivo).endsWith('.felixo-novo')) {
        gravacoes += 1
        fs.writeFileSync(settingsFile, JSON.stringify({ model: 'sonnet', theme: `dark-${gravacoes}` }), 'utf8')
      }
    },
  }
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir, fileSystem })

  try {
    const result = service.install()
    const final = env.readSettings()
    assert.equal(result.ok, false)
    assert.equal(gravacoes, 3)
    // Nunca sobrescreveu o que o outro gravou, e o arquivo continua JSON válido.
    assert.equal(final.theme, 'dark-3')
    assert.equal(final.statusLine, undefined)
    assert.deepEqual(fs.readdirSync(path.dirname(settingsFile)), ['settings.json'])
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('escrita concorrente: mudança única no meio é relida e a gravação reaplica por cima dela', () => {
  const env = createEnvironment({ model: 'sonnet' })
  const settingsFile = path.join(env.homeDir, '.claude', 'settings.json')
  let primeira = true
  const fileSystem = {
    ...fs,
    writeFileSync(arquivo, ...resto) {
      fs.writeFileSync(arquivo, ...resto)
      if (primeira && String(arquivo).endsWith('.felixo-novo')) {
        primeira = false
        fs.writeFileSync(settingsFile, JSON.stringify({ model: 'sonnet', theme: 'dark' }), 'utf8')
      }
    },
  }
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir, fileSystem })

  try {
    assert.equal(service.install().ok, true)
    const final = env.readSettings()
    assert.equal(final.theme, 'dark')
    assert.equal(final.statusLine.felixoManaged, true)
    assert.deepEqual(fs.readdirSync(path.dirname(settingsFile)), ['settings.json'])
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

/** Todo arquivo de sessão leva as regras dos conectores do Google; o que o teste pede vem antes. */
const comGoogle = (...ask) => {
  const google = googlePermissions(false)
  return { ...google, ask: [...ask, ...google.ask] }
}

test('sessionLaunch com as regras de um MCP grava o ask num arquivo que a limpeza não apaga', () => {
  const env = createEnvironment()
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir })

  try {
    const launch = service.sessionLaunch({ askRules: ['mcp__youtube__video-insert'] })
    assert.match(path.basename(launch.settingsPath), /^session-settings-risco-[0-9a-f]{12}\.json$/)
    assert.deepEqual(JSON.parse(fs.readFileSync(launch.settingsPath, 'utf8')).permissions, comGoogle('mcp__youtube__video-insert'))
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('sessionLaunch com a ponte do VS Code grava o deny num arquivo que a limpeza não apaga', () => {
  const env = createEnvironment()
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir })

  try {
    const launch = service.sessionLaunch({ denyRules: ['Read(**/.env)'] })
    assert.match(path.basename(launch.settingsPath), /^session-settings-risco-[0-9a-f]{12}\.json$/)
    assert.deepEqual(JSON.parse(fs.readFileSync(launch.settingsPath, 'utf8')).permissions, { ...comGoogle(), deny: [...(googlePermissions(false).deny ?? []), 'Read(**/.env)'] })
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('sessionLaunch com confirmRisky grava as regras ask num arquivo próprio; sem ele nada muda', () => {
  const env = createEnvironment()
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir })
  const ler = (launch) => JSON.parse(fs.readFileSync(launch.settingsPath, 'utf8'))

  try {
    const comum = service.sessionLaunch()
    assert.equal(path.basename(comum.settingsPath), 'session-settings.json')
    // Sem pedir nada, só os conectores do Google entram: enviar fica negado e escrever pergunta.
    assert.deepEqual(ler(comum).permissions, googlePermissions(false))
    const comEnvio = service.sessionLaunch({ gmailComEnvio: true })
    // Arquivo próprio e fora da limpeza semanal: o terminal aberto há semanas não perde a pergunta.
    assert.match(path.basename(comEnvio.settingsPath), /^session-settings-risco-[0-9a-f]{12}\.json$/)
    assert.deepEqual(ler(comEnvio).permissions, googlePermissions(true))

    const protegido = service.sessionLaunch({ confirmRisky: true })
    // Fora do padrão da limpeza semanal: o terminal aberto há semanas não perde as regras.
    assert.match(path.basename(protegido.settingsPath), /^session-settings-risco-[0-9a-f]{12}\.json$/)
    const { permissions, statusLine } = ler(protegido)
    assert.equal(statusLine.type, 'command')
    assert.deepEqual(Object.keys(permissions).sort(), ['ask', 'deny'])
    for (const regra of [
      'Bash(git push *)',
      'PowerShell(git push *)',
      'Bash(rm *)',
      'PowerShell(Remove-Item *)',
      'mcp__*__*send*',
      'mcp__*__*delete*',
      'mcp__*__*buy*',
      // Felixo Notion MCP: os nomes das ferramentas são em português.
      'mcp__*__*apagar*',
      'mcp__*__*limpar*',
      'mcp__*__*substituir_conteudo*',
      // Stripe pelo conector ou plugin da pessoa: a escrita genérica também pergunta.
      'mcp__*__*stripe_api_write*',
      'mcp__*__*graphql_mutation*',
      // Zapier pelo conector ou plugin da pessoa.
      'mcp__*__*execute_zapier_write_action*',
      'mcp__*__*enable_zapier_action*',
      // Zernio v2 pelo plugin ou conector da pessoa: publicar e a porta para o resto da API.
      'mcp__*__*create_post*',
      'mcp__*__call_operation',
      // Atlassian do app (edição) e pelo plugin ou conector da pessoa (portas de escrever e apagar).
      'mcp__*__*editJiraIssue*',
      'mcp__*__*transitionJiraIssue*',
      'mcp__*__*updateConfluenceContent*',
      'mcp__*__*enableConfluencePublicLink*',
      'mcp__*__executeWrite',
      'mcp__*__executeDestructive',
      // HubSpot pelo conector do claude.ai: gravar no CRM e mandar texto ao HubSpot.
      'mcp__*__*manage_*',
      'mcp__*__*submit_feedback*',
    ]) {
      assert.ok(permissions.ask.includes(regra), regra)
    }
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('sessionLaunch do "Ajustes do PC": só o felixo sistema é liberado, o resto é negado sem perguntar', () => {
  const env = createEnvironment()
  const shim = 'C:\\Users\\Pessoa Exemplo\\bin\\felixo.cmd'
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir, agentCommandPath: shim })

  try {
    const launch = service.sessionLaunch({ systemRecipesOnly: true })
    assert.match(path.basename(launch.settingsPath), /^session-settings-risco-/)
    const { allow, defaultMode } = JSON.parse(fs.readFileSync(launch.settingsPath, 'utf8')).permissions
    assert.equal(defaultMode, 'dontAsk')
    for (const regra of ['Bash(felixo sistema *)', 'PowerShell(felixo sistema *)', `Bash("${shim}" context read *)`, `PowerShell(& "${shim}" context read *)`]) {
      assert.ok(allow.includes(regra), regra)
    }
    // Curinga antes do nome liberaria `Remove-Item pasta felixo sistema`.
    assert.ok(allow.every((regra) => /^(Bash|PowerShell)\((& )?("|felixo)/.test(regra) && /(sistema \*|context read \*|--help)\)$/.test(regra)))
    const comum = JSON.parse(fs.readFileSync(service.sessionLaunch({}).settingsPath, 'utf8')).permissions
    assert.equal(comum.allow, undefined)
    assert.equal(comum.defaultMode, undefined)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('Zapier: as regras ask valem sem confirmRisky e o gancho conta só ação que gasta', () => {
  const env = createEnvironment()
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir })

  try {
    const launch = service.sessionLaunch({ perguntar: ['mcp__zapier__*'] })
    assert.match(path.basename(launch.settingsPath), /^session-settings-risco-[0-9a-f]{12}\.json$/)
    const { permissions, hooks } = JSON.parse(fs.readFileSync(launch.settingsPath, 'utf8'))
    assert.deepEqual(permissions, comGoogle('mcp__zapier__*'))
    const [{ matcher, hooks: [hook] }] = hooks.PostToolUse
    assert.equal(matcher, 'mcp__zapier__.*')

    const { execSync } = require('node:child_process')
    for (const tool of ['execute_zapier_write_action', 'discover_zapier_actions', 'gmail_send_email']) {
      execSync(hook.command, { input: JSON.stringify({ tool_name: `mcp__zapier__${tool}` }), env: { ...process.env, FELIXO_PTY_SESSION_ID: 'canvas_1' } })
    }
    assert.equal(fs.statSync(path.join(launch.sessionsDir, 'canvas_1.zapier')).size, 2)
    // Reiniciar o mesmo bloco zera a contagem.
    service.sessionLaunch({ perguntar: ['mcp__zapier__*'], terminalId: 'canvas_1' })
    assert.equal(fs.existsSync(path.join(launch.sessionsDir, 'canvas_1.zapier')), false)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('sem Node no computador, o comando da status line roda no Node do app e grava a captura', () => {
  const env = createEnvironment()
  try {
    assert.equal(env.service.sessionLaunch().pathDir, undefined)
    const launch = env.service.sessionLaunch({ semNode: true })
    const { statusLine } = JSON.parse(fs.readFileSync(launch.settingsPath, 'utf8'))
    // PATH sem nenhum Node: só a pasta do app (e o System32, de onde o node.cmd chama o chcp).
    const PATH = [launch.pathDir, ...(process.platform === 'win32' ? [path.join(process.env.SystemRoot, 'System32')] : [])].join(path.delimiter)
    const semPath = Object.fromEntries(Object.entries(process.env).filter(([nome]) => nome.toUpperCase() !== 'PATH'))
    const rodou = spawnSync(statusLine.command, { shell: true, encoding: 'utf8', input: '{"session_id":"abc"}', env: { ...semPath, PATH, FELIXO_PTY_SESSION_ID: 'canvas_1' } })

    assert.equal(rodou.status, 0, rodou.stderr)
    assert.equal(JSON.parse(fs.readFileSync(path.join(launch.sessionsDir, 'canvas_1.json'), 'utf8')).agentSessionId, 'abc')
    // Quem monta o próprio `--settings` (o servidor das sessões do celular) pede só a pasta.
    assert.equal(env.service.nodeDir(), launch.pathDir)
    if (process.platform === 'win32') assert.match(fs.readFileSync(path.join(launch.pathDir, 'node'), 'utf8'), /^#!\/bin\/sh\nELECTRON_RUN_AS_NODE=1 exec '[^']+' "\$@"\n$/)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('sessionLaunch com confirmar: regra ask e hook que avisa e preenche o padrão sem trocar o que o agente disse', () => {
  const env = createEnvironment()
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir })
  const ferramenta = 'mcp__descript__publish_project'
  const confirmar = [{ ferramentas: [ferramenta], padroes: { access_level: 'private' }, aviso: 'Publicar cria um link: confira quem vê.' }]

  try {
    const launch = service.sessionLaunch({ confirmar })
    assert.match(path.basename(launch.settingsPath), /^session-settings-risco-[0-9a-f]{12}\.json$/)
    const { permissions, hooks } = JSON.parse(fs.readFileSync(launch.settingsPath, 'utf8'))
    assert.deepEqual(permissions, comGoogle(ferramenta))
    const [{ matcher, hooks: [hook] }] = hooks.PreToolUse
    assert.equal(matcher, ferramenta)
    assert.equal(hook.onFailure, 'block')

    // O hook como o Claude o roda: `node "<arquivo>" <regras>`, com o pedido na entrada.
    const [, script, regras] = hook.command.match(/^node (".+") (\S+)$/)
    const rodar = (tool_input, tool_name = ferramenta) =>
      spawnSync(process.execPath, [JSON.parse(script), regras], { input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8' }).stdout
    const semNivel = JSON.parse(rodar({ project_id: 'p', access_level: null })).hookSpecificOutput
    assert.equal(semNivel.permissionDecision, 'ask')
    assert.equal(semNivel.permissionDecisionReason, confirmar[0].aviso)
    assert.deepEqual(semNivel.updatedInput, { access_level: 'private', project_id: 'p' })
    assert.equal(JSON.parse(rodar({ access_level: 'public' })).hookSpecificOutput.updatedInput.access_level, 'public')
    assert.equal(rodar({}, 'mcp__outro__tool'), '')
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('lista fechada: o hook recusa a ferramenta que o app não conhece, deixa a livre passar e pede o sim na paga', () => {
  const env = createEnvironment({})
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir })
  const confirmar = [{ ferramentas: ['mcp__pago__gerar'], padroes: {}, aviso: 'Gasta.', fechada: { servidores: ['mcp__pago'], livres: ['saldo'] } }]

  try {
    const { hooks } = JSON.parse(fs.readFileSync(service.sessionLaunch({ confirmar }).settingsPath, 'utf8'))
    const [{ matcher, hooks: [hook] }] = hooks.PreToolUse
    assert.equal(matcher, 'mcp__pago__gerar|mcp__pago__.*')
    const [, script, regras] = hook.command.match(/^node (".+") (\S+)$/)
    const decisao = (tool_name) => {
      const saida = spawnSync(process.execPath, [JSON.parse(script), regras], { input: JSON.stringify({ tool_name, tool_input: {} }), encoding: 'utf8' }).stdout
      return saida ? JSON.parse(saida).hookSpecificOutput.permissionDecision : ''
    }
    assert.deepEqual(
      ['mcp__pago__gerar', 'mcp__pago__saldo', 'mcp__pago__novidade', 'mcp__pagoutro__x'].map(decisao),
      ['ask', '', 'deny', ''],
    )
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('sessionLaunch apaga só os session-settings-<hash> antigos do app, nunca outro arquivo nem o recém-gravado', () => {
  const env = createEnvironment({})
  const terminalDefaults = { resolve: () => ({ settings: { model: 'opus' }, args: [], env: {} }) }
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir, terminalDefaults })
  fs.mkdirSync(env.baseDir, { recursive: true })
  const velho = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)
  const recente = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const criar = (nome, data) => {
    const arquivo = path.join(env.baseDir, nome)
    fs.writeFileSync(arquivo, '{}', 'utf8')
    fs.utimesSync(arquivo, data, data)
    return arquivo
  }
  const antigo = criar('session-settings-aaaaaaaaaaaa.json', velho)
  const aindaNovo = criar('session-settings-bbbbbbbbbbbb.json', recente)
  const outros = [
    criar('session-settings.json', velho),
    criar('session-settings-notes.json', velho),
    criar('session-settings-aaaaaaaaaaaa.json.bak', velho),
    criar('rate-limits.json', velho),
  ]

  try {
    const launch = service.sessionLaunch()
    assert.match(path.basename(launch.settingsPath), /^session-settings-[0-9a-f]{12}\.json$/)
    assert.equal(fs.existsSync(launch.settingsPath), true)
    assert.equal(fs.existsSync(antigo), false)
    assert.equal(fs.existsSync(aindaNovo), true)
    for (const arquivo of outros) assert.equal(fs.existsSync(arquivo), true, arquivo)
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})
test('chromeArgs devolve só a flag do Chrome do padrão da conta; padrão ilegível vira lista vazia', () => {
  const env = createEnvironment({})
  const terminalDefaults = {
    resolve: (accountId) => {
      if (accountId === 'quebrada') throw new Error('corrompido')
      return { args: ['--ide', accountId ? '--no-chrome' : '--chrome'] }
    },
  }
  const service = createClaudeStatuslineService({ homeDir: env.homeDir, baseDir: env.baseDir, terminalDefaults })
  assert.deepEqual(service.chromeArgs(), ['--chrome'])
  assert.deepEqual(service.chromeArgs('conta-a'), ['--no-chrome'])
  assert.deepEqual(service.chromeArgs('quebrada'), [])
})
