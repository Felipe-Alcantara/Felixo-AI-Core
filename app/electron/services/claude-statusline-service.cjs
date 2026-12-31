'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { getNodeExecutable } = require('../core/node-runtime.cjs')
const { ensureManagedCliRuntime } = require('./managed-cli-runtime.cjs')
const { RISKY_ASK_RULES } = require('./claude-ask-risky-rules.cjs')
const { googlePermissions } = require('./claude-google-connectors.cjs')
const {
  createClaudeStatuslineScript,
  createZapierCounterScript,
} = require('./claude-statusline-script.cjs')

/**
 * Coleta de rate limit do Claude Code pela status line.
 *
 * O Claude Code não publica quota em comando nenhum: `claude auth status` traz
 * conta e plano, e só. Os percentuais existem no JSON que ele envia para a
 * status line depois de cada chamada de API — verificado numa sessão real:
 * `rate_limits.five_hour.used_percentage` e `seven_day`, com `resets_at`.
 *
 * Ligar isso mexe em `~/.claude/settings.json`, que é configuração da pessoa e
 * não do app. Por isso a instalação é explícita, nunca automática; preserva uma
 * status line já configurada em vez de sobrescrever; e a desinstalação devolve
 * exatamente o que havia antes.
 */

const SCRIPT_NAME = 'felixo-statusline.cjs'
const CAPTURE_NAME = 'rate-limits.json'
const SESSION_SCRIPT_NAME = 'felixo-session-statusline.cjs'
const SESSION_SETTINGS_NAME = 'session-settings.json'
const CONFIRM_HOOK_NAME = 'felixo-confirm-hook.cjs'
const SESSIONS_DIR_NAME = 'sessions'
const BACKUP_KEY = 'felixoPreviousStatusLine'
const OWNER_KEY = 'felixoManaged'
const MUDOU = Symbol('settings-mudou')
// Só estes nomes são do app (hash de 12 hex); a pasta pode ter outros arquivos.
const SESSION_SETTINGS_HASHED = /^session-settings-[0-9a-f]{12}\.json$/
// Um terminal vivo já leu o arquivo ao abrir; passada uma semana sem reabrir, é lixo.
const SESSION_SETTINGS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/**
 * O que o preset "Ajustes do PC" pode rodar: o `felixo sistema`, a leitura do contexto que o app
 * entrega em arquivo e a ajuda. Com `dontAsk`, o resto que pediria permissão é negado sem perguntar
 * (o que o Claude trata como só leitura não pede e segue liberado).
 * O começo do comando é fixo: um curinga antes de "felixo" deixaria passar `Remove-Item … felixo sistema`.
 */
function regrasSoAjustes(agentCommandPath) {
  const chamadas = ['felixo', 'felixo.cmd', ...(agentCommandPath ? [`"${agentCommandPath}"`] : [])]
  return chamadas.flatMap((chamada) =>
    ['sistema *', 'context read *', '--help'].flatMap((resto) => [
      `Bash(${chamada} ${resto})`,
      `PowerShell(${chamada.startsWith('"') ? '& ' : ''}${chamada} ${resto})`,
    ]),
  )
}

function createClaudeStatuslineService({
  homeDir = os.homedir(),
  baseDir,
  fileSystem = fs,
  terminalDefaults = null,
  nodeExecutable = getNodeExecutable(),
  platformName = process.platform,
  agentCommandPath = '',
} = {}) {
  const settingsPath = path.join(homeDir, '.claude', 'settings.json')
  const scriptPath = path.join(baseDir, SCRIPT_NAME)
  const capturePath = path.join(baseDir, CAPTURE_NAME)
  const sessionsDir = path.join(baseDir, SESSIONS_DIR_NAME)
  const sessionScriptPath = path.join(baseDir, SESSION_SCRIPT_NAME)
  const sessionSettingsPath = path.join(baseDir, SESSION_SETTINGS_NAME)
  const confirmHookPath = path.join(baseDir, CONFIRM_HOOK_NAME)

  /** O texto vem junto para a gravação conferir se o arquivo mudou desde esta leitura. */
  function readSettingsComTexto() {
    try {
      const texto = fileSystem.readFileSync(settingsPath, 'utf8')
      const parsed = JSON.parse(texto)
      return { texto, settings: parsed && typeof parsed === 'object' ? parsed : {} }
    } catch {
      return null
    }
  }

  function readSettings() {
    return readSettingsComTexto()?.settings ?? null
  }

  /**
   * Temporário + rename, e só se o arquivo não mudou desde a leitura (padrão do mcp/cli-sync): o
   * Claude Code também grava nele enquanto está aberto, e uma gravação direta interrompida deixaria
   * a configuração da pessoa truncada. Devolve `false`, sem tocar no arquivo, se ele mudou.
   */
  function writeSettings(settings, antes) {
    // Quem guarda a configuração como link (dotfiles) continua com o link.
    const alvo = fileSystem.realpathSync(settingsPath)
    const modo = fileSystem.statSync(alvo).mode
    const novo = `${alvo}.felixo-novo`
    let trocado = false
    try {
      fileSystem.writeFileSync(novo, `${JSON.stringify(settings, null, 2)}\n`, { encoding: 'utf8', mode: modo })
      if (fileSystem.readFileSync(settingsPath, 'utf8') !== antes) return false
      fileSystem.renameSync(novo, alvo)
      trocado = true
      return true
    } finally {
      if (!trocado && fileSystem.existsSync(novo)) fileSystem.unlinkSync(novo)
    }
  }

  /** Se o arquivo mudou no meio, relê e reaplica; desiste sem gravar depois de 3 tentativas. */
  function comRelitura(operacao) {
    for (let tentativa = 0; tentativa < 3; tentativa += 1) {
      const resultado = operacao()
      if (resultado !== MUDOU) return resultado
    }
    return {
      ok: false,
      message: 'O ~/.claude/settings.json não parou de mudar; nada foi alterado. Tente de novo.',
    }
  }

  /**
   * É do app a status line que ele marcou ou cujo comando chama o script desta pasta: a marca
   * some quando outra ferramenta regrava o settings.json (aconteceu em 14/10/2026), e o painel
   * passava a chamar de "alheio" o próprio script, sem jeito de desligar.
   */
  function isManagedByApp(statusLine) {
    if (!statusLine || typeof statusLine !== 'object') {
      return false
    }
    if (statusLine[OWNER_KEY] === true) {
      return true
    }
    const commandScript = scriptPathInCommand(statusLine.command)
    return Boolean(commandScript) && samePath(commandScript, scriptPath)
  }

  function status() {
    const settings = readSettings()

    if (settings === null) {
      return {
        installed: false,
        settingsReadable: false,
        conflictingStatusLine: false,
      }
    }

    const statusLine = settings.statusLine

    return {
      installed: isManagedByApp(statusLine),
      settingsReadable: true,
      // Status line de terceiro: instalar por cima apagaria o que a pessoa
      // configurou, então a instalação para aqui e explica.
      conflictingStatusLine: Boolean(statusLine) && !isManagedByApp(statusLine),
    }
  }

  function install() {
    return comRelitura(instalar)
  }

  function instalar() {
    const lido = readSettingsComTexto()
    const settings = lido?.settings ?? null

    if (settings === null) {
      return {
        ok: false,
        message:
          'Não foi possível ler ~/.claude/settings.json; nada foi alterado.',
      }
    }

    const current = status()

    if (current.conflictingStatusLine) {
      return {
        ok: false,
        message:
          'Já existe uma status line configurada no Claude Code. Remova-a antes, para o app não sobrescrever a sua.',
      }
    }

    try {
      fileSystem.mkdirSync(baseDir, { recursive: true })
      fileSystem.writeFileSync(
        scriptPath,
        createClaudeStatuslineScript(capturePath),
        'utf8',
      )
    } catch {
      return {
        ok: false,
        message: 'Não foi possível gravar o script da status line.',
      }
    }

    try {
      const gravou = writeSettings({
        ...settings,
        statusLine: {
          type: 'command',
          command: `node ${JSON.stringify(scriptPath)}`,
          [OWNER_KEY]: true,
          // Guardado para a desinstalação devolver o estado anterior, mesmo
          // que ele fosse "não existia". Religar por cima da própria status line
          // mantém o anterior dela: guardá-la como anterior faria o desligar religar.
          [BACKUP_KEY]: isManagedByApp(settings.statusLine)
            ? settings.statusLine[BACKUP_KEY] ?? null
            : settings.statusLine ?? null,
        },
      }, lido.texto)
      if (!gravou) return MUDOU
    } catch {
      return {
        ok: false,
        message: 'Não foi possível escrever em ~/.claude/settings.json.',
      }
    }

    return {
      ok: true,
      message:
        'Coleta ligada. Os percentuais aparecem depois da próxima resposta de uma sessão do Claude Code.',
    }
  }

  function uninstall() {
    return comRelitura(desinstalar)
  }

  function desinstalar() {
    const lido = readSettingsComTexto()
    const settings = lido?.settings ?? null

    if (settings === null) {
      return {
        ok: false,
        message: 'Não foi possível ler ~/.claude/settings.json.',
      }
    }

    if (!isManagedByApp(settings.statusLine)) {
      return { ok: true, message: 'A coleta já estava desligada.' }
    }

    const previous = settings.statusLine[BACKUP_KEY] ?? null
    const next = { ...settings }

    if (previous) {
      next.statusLine = previous
    } else {
      delete next.statusLine
    }

    try {
      if (!writeSettings(next, lido.texto)) return MUDOU
    } catch {
      return {
        ok: false,
        message: 'Não foi possível escrever em ~/.claude/settings.json.',
      }
    }

    try {
      fileSystem.rmSync(scriptPath, { force: true })
    } catch {
      // O script órfão não faz nada sem a configuração que o chamava.
    }

    return { ok: true, message: 'Coleta desligada e status line restaurada.' }
  }

  /**
   * Último rate limit capturado. Devolve o horário da medição junto, porque a
   * status line só roda quando há sessão do Claude respondendo — entre sessões
   * o valor continua sendo o último conhecido.
   */
  function readCapture() {
    try {
      const parsed = JSON.parse(fileSystem.readFileSync(capturePath, 'utf8'))

      if (!parsed?.rateLimits || typeof parsed.rateLimits !== 'object') {
        return null
      }

      return {
        measuredAt:
          typeof parsed.measuredAt === 'string' ? parsed.measuredAt : null,
        rateLimits: parsed.rateLimits,
      }
    } catch {
      return null
    }
  }

  /**
   * Prepara a captura por terminal: o app lança o Claude com `--settings <este arquivo>`, que
   * liga a status line só naquele processo (vale também para perfil com CLAUDE_CONFIG_DIR) e
   * não toca o `settings.json` da pessoa. Script próprio, para o "desligar" da coleta global
   * não apagar o script de terminais vivos. Devolve `null` se não deu para gravar.
   *
   * O mesmo arquivo carrega o padrão da aba Config (`terminalDefaults`: global e exceção da conta).
   * Com padrão, o arquivo leva o hash do conteúdo no nome, para dois terminais de contas diferentes
   * não trocarem o arquivo um do outro; as opções do `.claude.json` voltam em `args` e `env`.
   *
   * `confirmRisky` acrescenta as regras `ask` das ações de risco (`claude-ask-risky-rules.cjs`).
   * `confirmar` são as ferramentas de MCP que só rodam com o sim (`mcp-injection.cjs`): levam regra
   * `ask`, que pergunta em qualquer modo, e o hook que mostra o aviso e preenche o padrão.
   * `perguntar` acrescenta as dos MCPs que sempre confirmam; com o Zapier entre eles, liga também
   * o gancho que conta as ações dele.
   * As regras do Gmail, do Drive e da Agenda do claude.ai entram sempre; `gmailComEnvio` troca o
   * bloqueio de enviar e-mail por pergunta (`claude-google-connectors.cjs`).
   * `askRules` traz as dos MCPs que exigem confirmação fora do yolo (`mcp-injection.cjs`);
   * `denyRules`, o que a ponte com o VS Code não pode ler.
   * `semNode`: o terminal não tem `node`; `pathDir` é a pasta a pôr no fim do PATH dele.
   */
  /** Só a flag do Chrome do padrão da conta: vale também quando o arquivo de `sessionLaunch` não vai. */
  function chromeArgs(accountId = null) {
    try {
      return (terminalDefaults?.resolve(accountId).args ?? []).filter((flag) => flag === '--chrome' || flag === '--no-chrome')
    } catch {
      return []
    }
  }

  function sessionLaunch({ accountId = null, fastModeConfirmed = false, fastModeByAgent = false, confirmRisky = false, gmailComEnvio = false, confirmar = [], perguntar = [], askRules = [], denyRules = [], terminalId = null, semNode = false, systemRecipesOnly = false } = {}) {
    let defaults = { settings: {}, args: [], env: {} }
    try {
      defaults = terminalDefaults?.resolve(accountId, { fastModeConfirmed, fastModeByAgent }) ?? defaults
    } catch {
      // Padrão ilegível não pode derrubar a abertura do terminal: segue sem ele.
    }
    try {
      fileSystem.mkdirSync(baseDir, { recursive: true })
      fileSystem.writeFileSync(
        sessionScriptPath,
        createClaudeStatuslineScript(capturePath, { sessionsDir }),
        'utf8',
      )
      const google = googlePermissions(gmailComEnvio)
      const comConfirmacao = confirmar.flatMap((regra) => regra.ferramentas)
      const ask = [...(confirmRisky ? RISKY_ASK_RULES : []), ...comConfirmacao, ...perguntar, ...askRules, ...google.ask]
      const hooks = {}
      if (confirmar.length > 0) {
        fileSystem.writeFileSync(confirmHookPath, fs.readFileSync(path.join(__dirname, 'claude-confirm-hook.cjs'), 'utf8'), 'utf8')
        const command = `node ${JSON.stringify(confirmHookPath)} ${Buffer.from(JSON.stringify(confirmar)).toString('base64url')}`
        // Hook que não roda bloqueia a chamada: sem o aviso e o padrão, ela não passa.
        // Lista fechada: o hook vê também toda ferramenta do servidor, para recusar a que o app não conhece.
        const fechados = confirmar.flatMap((regra) => regra.fechada?.servidores.map((servidor) => `${servidor}__.*`) ?? [])
        hooks.PreToolUse = [{ matcher: [...comConfirmacao, ...fechados].join('|'), hooks: [{ type: 'command', command, onFailure: 'block' }] }]
      }
      // Entre os que sempre confirmam, o Zapier também conta as ações que gastam.
      if (perguntar.includes('mcp__zapier__*')) {
        const contador = path.join(baseDir, 'felixo-zapier-contador.cjs')
        fileSystem.writeFileSync(contador, createZapierCounterScript(sessionsDir), 'utf8')
        hooks.PostToolUse = [{ matcher: 'mcp__zapier__.*', hooks: [{ type: 'command', command: `node ${JSON.stringify(contador)}` }] }]
      }
      // O Reiniciar reaproveita o id do terminal: a contagem é do processo que está nascendo.
      if (perguntar.includes('mcp__zapier__*') && terminalId) {
        try {
          fileSystem.unlinkSync(path.join(sessionsDir, `${terminalId}.zapier`))
        } catch {
          // Ainda não havia contagem.
        }
      }
      const content = JSON.stringify({
        ...defaults.settings,
        permissions: {
          ...google,
          ask,
          ...(denyRules.length ? { deny: [...(google.deny ?? []), ...denyRules] } : {}),
          ...(systemRecipesOnly ? { allow: regrasSoAjustes(agentCommandPath), defaultMode: 'dontAsk' } : {}),
        },
        ...(Object.keys(hooks).length > 0 ? { hooks } : {}),
        statusLine: { type: 'command', command: `node ${JSON.stringify(sessionScriptPath)}` },
      })
      // O nome com "risco" fica fora da limpeza: um terminal aberto há semanas não pode perder as regras.
      const protegido = confirmRisky || gmailComEnvio || confirmar.length > 0 || perguntar.length > 0 || askRules.length > 0 || denyRules.length > 0 || systemRecipesOnly
      const prefix = protegido ? 'session-settings-risco' : 'session-settings'
      const hasVariant = protegido || Object.keys(defaults.settings).length > 0
      const launchSettingsPath = hasVariant
        ? path.join(baseDir, `${prefix}-${crypto.createHash('sha256').update(content).digest('hex').slice(0, 12)}.json`)
        : sessionSettingsPath
      fileSystem.writeFileSync(launchSettingsPath, content, 'utf8')
      limparSessionSettingsAntigos(launchSettingsPath)
      const pathDir = semNode ? gravarNodeDoApp() : null
      return { settingsPath: launchSettingsPath, sessionsDir, args: defaults.args, env: defaults.env, ...(pathDir ? { pathDir } : {}) }
    } catch {
      return null
    }
  }

  /**
   * A status line e os ganchos são `node <script>`, e o instalador nativo do Claude não traz Node.
   * Aqui fica o `node` do próprio app; devolve a pasta, ou `null` se não deu para gravar.
   */
  function gravarNodeDoApp() {
    try {
      const runtimeBin = path.join(baseDir, 'node-bin')
      ensureManagedCliRuntime({ layout: { runtimeBin }, nodeExecutable, platformName, fileSystem })
      // No Windows o Claude roda os comandos pelo Git Bash, que não acha `node.cmd` pelo nome.
      if (platformName === 'win32') {
        const exe = nodeExecutable.replaceAll('\\', '/').replaceAll("'", "'\\''")
        fileSystem.writeFileSync(path.join(runtimeBin, 'node'), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '${exe}' "$@"\n`, 'utf8')
      }
      return runtimeBin
    } catch {
      return null
    }
  }

  /** Apaga só os `session-settings-<hash>.json` do app parados há mais de uma semana; nunca o que acabou de ser gravado. */
  function limparSessionSettingsAntigos(emUso) {
    try {
      const limite = Date.now() - SESSION_SETTINGS_MAX_AGE_MS
      for (const nome of fileSystem.readdirSync(baseDir)) {
        const arquivo = path.join(baseDir, nome)
        if (!SESSION_SETTINGS_HASHED.test(nome) || arquivo === emUso) continue
        if (fileSystem.statSync(arquivo).mtimeMs < limite) fileSystem.unlinkSync(arquivo)
      }
    } catch {
      // Limpeza é só higiene: não pode atrapalhar a abertura do terminal.
    }
  }

  return {
    capturePath,
    sessionsDir,
    sessionLaunch,
    nodeDir: gravarNodeDoApp,
    chromeArgs,
    install,
    readCapture,
    scriptPath,
    status,
    uninstall,
  }
}

/** O caminho no `command` que o próprio app grava: `node "<caminho em JSON>"`. */
function scriptPathInCommand(command) {
  const match = /^node\s+("(?:[^"\\]|\\.)*")\s*$/.exec(String(command ?? '').trim())
  if (!match) {
    return null
  }
  try {
    return JSON.parse(match[1])
  } catch {
    return null
  }
}

function samePath(left, right) {
  const a = path.resolve(left)
  const b = path.resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

module.exports = {
  createClaudeStatuslineService,
}
