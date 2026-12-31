/**
 * @module pty-process-manager
 * Interactive PTY session lifecycle for terminal nodes.
 *
 * Unlike {@link module:cli-process-manager}, which spawns CLIs through pipes
 * and parses their JSONL output for orchestration, this manager runs each CLI
 * inside a real pseudo-terminal (PTY). The raw bytes are streamed verbatim to
 * an xterm.js view in the renderer, so interactive CLIs behave exactly as they
 * would in a native terminal — no output parsing, no masking.
 *
 * The two managers intentionally coexist: the pipe-based path keeps powering
 * structured orchestration, while this path powers human-driven terminal nodes.
 *
 * Exceção medida (28/09/2026): terminal de agente com vigia injetada
 * (`createOutputWatcher`) tem a cauda de replay lida, fora do `onData`, pela
 * vigia de falha por conta (`accounts/account-output-watcher.cjs`). Os bytes
 * entregues ao renderer continuam intocados e saem antes da vigia; o custo
 * por pedaço é medido em `scripts/pty-output-path-benchmark.cjs`.
 *
 * `node-pty` is a native addon compiled against a specific ABI. To keep this
 * module loadable under both the test runner (Node) and the app (Electron), the
 * binding is required lazily and can be replaced with an injected factory in
 * tests, so unit tests never touch the native binary.
 */

const os = require('node:os')
// Perguntas ao terminal (atributos, posição do cursor, modo, cor): o xterm responde a cada uma que lê.
const TERMINAL_QUERIES = /\x1b\[(?:[>=?]?\d*c|\??[56]n|>\d*q|\??\d+\$p)|\x1b\]1[0-2];\?(?:\x07|\x1b\\)/g
const { criarFilaDeEscrita } = require('./pty-write-queue.cjs')
const { createReplayBuffer } = require('./pty-replay-buffer.cjs')
const path = require('node:path')
const fs = require('node:fs')
const platform = require('../core/platform/index.cjs')
const { resolveCommandPath } = require('../core/cli-detector.cjs')
const { createAccountCliEnv } = require('./cli-process-manager.cjs')
const { listCredentialsToUnset } = require('./cli-account-profiles.cjs')
const { discoverAgentSession, isSafeSessionId, listAgentSessions, selectDiscoveryContext } = require('./agent-session-discovery.cjs')
const { statuslineFileId } = require('./agent-usage-session-capture.cjs')
const { currentSessionId } = require('./claude-conversation-transcript.cjs')
const { podeSeguir } = require('./agent-session-follow.cjs')
const { normalizeCliVersion } = require('./agent-cli-versions.cjs')
const { applyGithubSessionEnv } = require('./github-session-env.cjs')
const { validatePtyAccountSelection, resolveProviderIdForCommand } = require('./pty-account-validation.cjs')
const { checkAgentFolderArgs } = require('./agent-folder-args.cjs')
const { GOOGLE_SEM_CONFIRMACAO } = require('./claude-google-connectors.cjs')
const { juntarDisallowedTools } = require('./claude-disallowed-tools.cjs')
const { ensureNodePtySpawnHelperExecutable } = require('./pty-native-assets.cjs')
const { createNodePtySpawn } = require('./node-pty-windows-kill.cjs')
const { codexProfileKey } = require('./codex-launch-gate.cjs')
const { CRACHA_ENV } = require('./agent-request-credential.cjs')

const DEFAULT_COLS = 80
/** Com a ponte do VS Code ligada o agente não lê `.env`; a regra também tira dele a seleção e o aviso de arquivo aberto. */
const VSCODE_BRIDGE_DENY_RULES = ['Read(**/.env)', 'Read(**/.env.*)']
const DEFAULT_ROWS = 24
const FORCE_KILL_DELAY_MS = 5000

// Windows-only safety net for the argv-quoting fix in createPtyLaunchSpec below:
// if a PTY launched there with extra args (e.g. codex --model ... -c ...) exits
// this fast, the CLI almost certainly never started — cmd.exe/CreateProcess
// choked on the command line rather than the CLI itself exiting. Retrying with
// the plain command (no extra args) trades those flags for a session that
// actually opens, instead of leaving the user with a frozen pane. Scoped to
// win32 only: on other platforms args are passed straight through (no argv
// re-joining to go wrong), so a fast exit there is a real CLI outcome — e.g.
// `--version`/`--help` — that must reach the caller as-is, not be retried away.
const EARLY_EXIT_THRESHOLD_MS = 800
const MAX_REPLAY_BUFFER_CHARS = 200_000
const AGENT_SESSION_DISCOVERY_WINDOW_MS = 15_000
const AGENT_SESSION_DISCOVERY_INTERVAL_MS = 250
/**
 * Quantas vezes uma mensagem enviada DEPOIS da janela do spawn reabre a
 * descoberta (cada vez, mais uma janela de 15 s). Claude e Codex só criam o
 * arquivo da conversa na primeira mensagem; quem escreve depois de 15 s
 * ficava sem referência, e a retomada caía no seletor sem explicação. O teto
 * existe porque uma CLI cujo histórico nunca aparece (pasta trocada, histórico
 * desligado) faria a busca rodar a cada mensagem para sempre. Três cobre os
 * Enters que vêm antes da primeira mensagem de verdade (diálogo de confiança
 * na pasta, um comando de barra).
 */
const AGENT_SESSION_DISCOVERY_MAX_REARMS = 3
const AGENT_SESSION_DISCOVERY_COMMANDS = Object.freeze(['codex', 'claude', 'gemini'])
/**
 * Marcas do bracketed paste (DECSET 2004, que o Claude e o Codex ligam): o
 * xterm embrulha a colagem entre elas, e um CR ali dentro é texto colado, não
 * o Enter de quem envia.
 */
const BRACKETED_PASTE_START = '\u001b[200~'
const BRACKETED_PASTE_END = '\u001b[201~'
/**
 * Modo da conta do bloco. `pinned` (fixa) é o padrão, inclusive de bloco
 * antigo sem o campo: só vira `chain` o bloco aberto pela cadeia de contas.
 */
const PTY_ACCOUNT_MODES = Object.freeze(['pinned', 'chain'])
const DEFAULT_PTY_ACCOUNT_MODE = 'pinned'
const PTY_SESSION_ACCOUNT_MISMATCH = 'PTY_SESSION_ACCOUNT_MISMATCH'

/**
 * @typedef {object} PtyHandle
 * @property {number} pid
 * @property {(data: string) => void} write
 * @property {(cols: number, rows: number) => void} resize
 * @property {(signal?: string) => void} kill
 * @property {(listener: (data: string) => void) => void} onData
 * @property {(listener: (event: { exitCode: number, signal?: number }) => void) => void} onExit
 */

/**
 * @typedef {(file: string, args: string[], options: object) => PtyHandle} PtyFactory
 */

class PtyProcessManager {
  /**
   * @param {object} [dependencies]
   * @param {PtyFactory} [dependencies.spawnPty] - Injectable PTY factory (tests).
   * @param {() => number} [dependencies.now] - Injectable clock (tests).
   * @param {typeof platform} [dependencies.platform] - Injectable platform adapter (tests).
   * @param {{ warn?: (...args: unknown[]) => void }} [dependencies.logger] - Diagnostic logger.
   * @param {(command: string, env: Record<string, string>) => string | null} [dependencies.resolveCodexPath] - Injectable Codex resolver.
   * @param {(options: object) => object | null} [dependencies.discoverAgentSession] - Provider history resolver.
   * @param {(accountId: string, providerId?: string) => Record<string, string>} [dependencies.buildAccountEnv] - Ambiente da conta escolhida.
   * @param {(accountId: string, providerId: string) => {ok: boolean, message?: string}} [dependencies.validateAccount] - Confere a conta antes de montar o ambiente.
   * @param {((options: object) => import('./accounts/account-output-watcher.cjs').AccountOutputWatcher | null) | null} [dependencies.createOutputWatcher] - Fábrica da vigia de falha por conta; sem ela nenhum terminal é vigiado.
   * @param {((detection: object) => void) | null} [dependencies.onOutputFailure] - Recebe cada detecção da vigia, com a sessão, a conta e o modo.
   * @param {(provider: string) => string | null} [dependencies.getCliVersion] - Última versão lida da CLI (`agent-cli-versions.cjs`), gravada junto de cada conversa.
   * @param {((entry: object) => void) | null} [dependencies.logDiagnostic] - Log de diagnóstico do app (`logQaEvent`).
   * @param {(() => PtyFactory | null) | null} [dependencies.resolveServiceSpawn] - Fábrica do serviço de terminais, quando ligado e conectado (`pty-host-keeper.cjs`).
   * @param {((sessionId: string) => void) | null} [dependencies.releaseSessionMcp] - Apaga os temporários de MCP de um terminal adotado.
   * @param {((sessionId: string, command?: string) => string) | null} [dependencies.agentPass] - Crachá com que o `felixo` deste terminal assina os pedidos (`agent-request-credential.cjs`).
   */
  constructor({ spawnPty, now, platform: platformAdapter, logger, resolveCodexPath, discoverAgentSession: discover = discoverAgentSession, buildAccountEnv, validateAccount, createOutputWatcher = null, onOutputFailure = null, getCliVersion = null, outputArchive = null, claudeSessionLaunch = null, claudeChromeArgs = null, afterUpdateLaunch = null, statuslineSessionsDir = null, buildMcpInjection = null, buildNotionEnv = null, buildGithubEnv = null, logDiagnostic = null, buildMediaDir = null , resolveServiceSpawn = null, releaseSessionMcp = null, agentPass = null, mayRunRemoteControl = null } = {}) {
    this.sessions = new Map()
    // MCPs do registro central entram so no spawn (args, env, arquivo de sessao); nunca na config da CLI.
    this.buildMcpInjection = buildMcpInjection
    this.buildNotionEnv = buildNotionEnv
    // Sessão do GitHub do terminal (ver github-sessions.cjs): só variáveis de ambiente, nunca argumentos.
    this.buildGithubEnv = buildGithubEnv
    this.buildMediaDir = buildMediaDir
    this.agentPass = agentPass
    this.injectedSpawnPty = spawnPty ?? null
    this.resolveServiceSpawn = resolveServiceSpawn
    this.releaseSessionMcp = releaseSessionMcp
    this.now = now ?? (() => Date.now())
    this.platform = platformAdapter ?? platform
    this.logger = logger ?? console
    this.logDiagnostic = logDiagnostic
    this.resolveCodexPath = resolveCodexPath ?? resolveWindowsCodexPath
    // Sem loja de contas o terminal nasce no login do sistema, como antes.
    this.buildAccountEnv = buildAccountEnv ?? (() => ({}))
    this.validateAccount = validateAccount
    this.discoverAgentSession = discover
    // Vigia de falha por conta: só existe com a fábrica e um consumidor. Sem
    // eles (testes antigos, bancada `atual`) o onData fica como era.
    this.createOutputWatcher = typeof createOutputWatcher === 'function' ? createOutputWatcher : null
    this.onOutputFailure = typeof onOutputFailure === 'function' ? onOutputFailure : null
    // Sem leitor de versão (testes antigos), as conversas saem sem versão, como antes.
    this.getCliVersion = typeof getCliVersion === 'function' ? getCliVersion : () => null
    // Arquivo em disco da saída (`pty-output-archive.cjs`). Sem ele (testes
    // antigos, bancada `atual`) a saída vive só no replay, como antes.
    this.outputArchive = outputArchive && typeof outputArchive.append === 'function' ? outputArchive : null
    // Captura de consumo por terminal do Claude (`--settings` + ID do terminal no ambiente).
    this.claudeSessionLaunch = typeof claudeSessionLaunch === 'function' ? claudeSessionLaunch : null
    this.claudeChromeArgs = typeof claudeChromeArgs === 'function' ? claudeChromeArgs : null
    this.mayRunRemoteControl = typeof mayRunRemoteControl === 'function' ? mayRunRemoteControl : () => true
    this.statuslineSessionsDir = statuslineSessionsDir
    // O que a primeira abertura depois de uma atualização soma ao Claude retomado (core/continue-after-update.cjs).
    this.afterUpdateLaunch = afterUpdateLaunch
  }

  /**
   * A conversa com a versão da CLI deste processo carimbada, quando se sabe.
   * O renderer compara essa versão com a instalada na hora de retomar.
   *
   * @param {object} reference
   */
  withCliVersion(reference) {
    const version = this.knownCliVersion(reference.provider)
    return version ? { ...reference, cliVersion: version } : reference
  }

  /** A última versão lida da CLI; um leitor que falha vale "não se sabe". */
  knownCliVersion(provider) {
    try {
      return normalizeCliVersion(this.getCliVersion(provider))
    } catch {
      return null
    }
  }

  /**
   * Start an interactive PTY session and stream its raw output.
   *
   * @param {string} sessionId
   * @param {object} [options]
   * @param {string} [options.command] - Binary to run; defaults to the user shell.
   * @param {string[]} [options.args]
   * @param {string} [options.cwd]
   * @param {number} [options.cols]
   * @param {number} [options.rows]
   * @param {(data: string) => void} [options.onData] - Raw output sink.
   * @param {(event: { exitCode: number, signal?: number }) => void} [options.onExit]
   * @param {(reference: object) => void} [options.onSession] - Provider session metadata, without conversation content.
   * @param {boolean} [options.reuseExisting] - Reattach to a live/completed session with this id.
   * @param {string} [options.defaultShell] - Internal Windows fallback shell.
   * @param {string} [options.fallbackCommand] - Interpreter to retry with when
   *   `command` isn't installed (e.g. Windows `py` → `python`).
   * @param {boolean} [options.keepShellOpen] - Leave an interactive shell behind
   *   once the command exits, for "run this file" sessions where the command is
   *   the whole job and its output must remain readable.
   * @param {string} [options.accountId] - Conta própria do terminal; ausente = login do sistema.
   * @param {string} [options.providerId] - Provedor já validado contra a conta.
   * @param {'pinned' | 'chain'} [options.accountMode] - Modo da conta do bloco; ausente = `pinned`.
   * @param {string} [options.lineageId] - Linhagem da cadeia, devolvida pelo ticket confirmado.
   * @param {boolean} [isFallbackRetry] - Internal: true when this call is a
   *   recovery retry after an early exit. Callers should never pass this
   *   themselves.
   * @returns {PtyHandle}
   */
  /**
   * Perfil do Codex de uma abertura nova (`CODEX_HOME` da conta, ou o padrão
   * do login do sistema), para a vez de `codex-launch-gate.cjs`; `null` quando
   * a sessão não é do Codex.
   *
   * @param {{ command?: string, accountId?: string, providerId?: string | null }} options
   * @returns {string | null}
   */
  codexProfileFor(options = {}) {
    // PTY injetado (testes, CLI roteirizada do smoke) não é o Codex de verdade e não renova token.
    if (this.injectedSpawnPty) return null
    const providerId = options.providerId ?? (isCodexCommand(options.command) ? 'codex' : null)
    if (providerId !== 'codex') return null
    return codexProfileKey(this.buildAccountEnv(options.accountId, 'codex'), this.platform.name)
  }

  /**
   * Conversas da conta do bloco para a faixa de retomada escolher outra (ver
   * `listAgentSessions`): metadados e um nome curto. O ambiente da conta é o
   * mesmo do spawn, então a lista é a da pasta de histórico que a CLI vai usar.
   *
   * @param {{ command?: string, cwd?: string, accountId?: string, providerId?: string }} options
   */
  listAgentSessions(options = {}) {
    const accountValidation = validatePtyAccountSelection({
      accountId: options.accountId,
      providerId: options.providerId,
      command: options.command,
      validateAccount: this.validateAccount,
    })
    if (!accountValidation.ok) throw new Error(accountValidation.message)

    const accountEnv = this.buildAccountEnv(options.accountId, accountValidation.providerId)
    const env = createAccountCliEnv({ providerId: accountValidation.providerId, profileEnv: accountEnv }, this.platform.name)
    const context = selectDiscoveryContext(env)
    return listAgentSessions({
      command: options.command,
      cwd: options.cwd,
      env: context.env,
      ...(context.homeDir ? { homeDir: context.homeDir } : {}),
    })
  }

  /** Argumentos do pedido sem as pastas liberadas que não passam na conferência, avisando no terminal. */
  withCheckedFolders(options) {
    const args = Array.isArray(options.args) ? options.args : []
    const command = options.command
    if (!command || !(isClaudeCommandName(command) || isCodexCommand(command) || isGeminiCommand(command))) return args
    const checked = checkAgentFolderArgs(args)
    for (const { folder, reason } of checked.rejected) {
      // Só o último nome: o aviso vai também para o log, que não guarda caminho.
      this.reportLayer(options, 'pastas do agente', `A pasta "${path.basename(folder)}" não foi liberada: ${reason}.`, 'agent-folder-rejected')
    }
    return checked.args
  }

  /**
   * Liga a status line do app só neste processo do Claude: `--settings <arquivo>` e o ID do
   * terminal no ambiente (o script grava `sessions/<id>.json`). Fica fora de `args`, que é o
   * que o renderer pediu e o que a retomada lê. Fora do Claude devolve os argumentos como vieram.
   * Se o arquivo não puder ir (`--settings` do usuário, falha), o Claude abre sem o que pediria
   * confirmação (Gmail, Drive, Agenda, `confirmar` e `perguntar` dos MCPs), com aviso no terminal. Com
   * `confirmRisky` ele não abre, nunca em silêncio sem as regras.
   *
   * @returns {string[]}
   */
  withClaudeSessionCapture(sessionId, options, args, env, mcp = null, denyRules = []) {
    const confirmar = mcp?.confirmar ?? []
    const perguntar = mcp?.perguntar ?? []
    const askRules = mcp?.ask ?? []
    const withoutCapture = (why) => {
      if (denyRules.length > 0) {
        this.reportLayer(options, 'VS Code', `A regra que deixa o .env fora da ponte não foi ligada: ${why}.`, 'vscode-deny-rules')
      }
      if (options.confirmRisky === true && options.command) {
        throw new Error(`Este agente para nas ações de risco, e ${why}. Ele não foi aberto.`)
      }
      // Codex, Gemini e os demais abrem só com a instrução do preset: a trava por comando é do Claude.
      if (options.systemRecipesOnly === true && isClaudeCommandName(options.command)) {
        throw new Error(`Este agente só pode mexer no computador pelo app, e ${why}. Ele não foi aberto.`)
      }
      // Sem o arquivo de regras não há confirmação: o que a exige sai do alcance do agente.
      // Da lista fechada sai o servidor inteiro: sem o hook, ferramenta nova não teria quem barrasse.
      const semSim = [...confirmar.flatMap((regra) => [...regra.ferramentas, ...(regra.fechada?.servidores ?? [])]), ...perguntar, ...askRules]
      if (semSim.length > 0) {
        mcp.args.push(`--disallowedTools=${semSim.join(',')}`)
        this.reportLayer(options, 'MCP', `As ferramentas que pedem confirmação ficaram desligadas neste terminal, porque ${why}.`, 'mcp-sem-confirmacao')
      }
      // Sem o arquivo, as regras do Google não chegam: o Claude fica sem o que pediria confirmação.
      if (!isClaudeCommandName(options.command)) return args
      const semArquivo = [...this.chromeSemArquivo(options.accountId, args), ...args]
      return this.claudeSessionLaunch ? [GOOGLE_SEM_CONFIRMACAO, ...semArquivo] : semArquivo
    }
    if (options.command && !isClaudeCommandName(options.command)) {
      return withoutCapture('só o Claude Code aceita essas regras')
    }
    // O servidor do Remote Control não sobe com opção antes do verbo; as regras dele vêm no `--settings` dele.
    if (args[0] === 'remote-control' && options.confirmRisky !== true && options.systemRecipesOnly !== true) {
      if (!this.mayRunRemoteControl(args)) throw new Error('Esta pergunta do Claude já foi respondida. Pode fechar este bloco.')
      return args
    }
    if (args.some((arg) => arg === '--settings' || String(arg).startsWith('--settings='))) {
      return withoutCapture('o comando já traz --settings, que impede o app de ligar as regras')
    }
    const failed = 'o app não conseguiu gravar o arquivo das regras'
    if (
      !this.claudeSessionLaunch ||
      !options.command ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(statuslineFileId(sessionId))
    ) {
      return withoutCapture(failed)
    }
    // Sem `node` no PATH do terminal (ou só o `.cmd`, que o Git Bash não acha) o app empresta o dele.
    const node = resolveCommandPath('node', env)
    let launch = null
    try {
      launch = this.claudeSessionLaunch({
        accountId: normalizeSessionAccountId(options.accountId),
        fastModeConfirmed: options.fastModeConfirmed === true,
        fastModeByAgent: options.fastModeByAgent === true,
        confirmRisky: options.confirmRisky === true,
        ...(options.systemRecipesOnly === true ? { systemRecipesOnly: true } : {}),
        ...(confirmar.length > 0 ? { confirmar } : {}),
        ...(perguntar.length > 0 ? { perguntar, terminalId: statuslineFileId(sessionId) } : {}),
        ...(askRules.length > 0 ? { askRules } : {}),
        ...(denyRules.length > 0 ? { denyRules } : {}),
        ...(!node || /\.cmd$/i.test(node) ? { semNode: true } : {}),
      })
    } catch {
      launch = null
    }
    if (!launch?.settingsPath) return withoutCapture(failed)
    try {
      const reabertura = this.afterUpdateLaunch?.({ sessionId, args, env })
      if (reabertura) launch = { ...launch, args: [...(launch.args ?? []), ...reabertura.args], env: { ...launch.env, ...reabertura.env } }
    } catch (error) {
      // Sem o Remote Control, mas com o agente aberto.
      this.logDiagnostic?.({ level: 'warn', scope: 'after-update', message: error instanceof Error ? error.message : String(error) })
    }
    env.FELIXO_PTY_SESSION_ID = statuslineFileId(sessionId)
    if (launch.pathDir) {
      const pathKey = platform.getPathEnvKey(env)
      env[pathKey] = [env[pathKey], launch.pathDir].filter(Boolean).join(path.delimiter)
    }
    // Padrão da aba Config que só tem flag ou variável da CLI (o `.claude.json` não passa pelo
    // `--settings`). O que a pessoa já pediu no próprio comando vale mais que o padrão do app.
    for (const [name, value] of Object.entries(launch.env ?? {})) env[name] ??= value
    const extra = (launch.args ?? []).filter((flag) => !args.includes(flag) && !args.includes(flag.startsWith('--no-') ? `--${flag.slice(5)}` : `--no-${flag.slice(2)}`))
    return ['--settings', launch.settingsPath, ...extra, ...args]
  }

  /** `--chrome`/`--no-chrome` do padrão, que é flag da CLI e não depende do arquivo de regras. */
  chromeSemArquivo(accountId, args) {
    if (args.includes('--chrome') || args.includes('--no-chrome')) return []
    try {
      return this.claudeChromeArgs?.(normalizeSessionAccountId(accountId)) ?? []
    } catch {
      return []
    }
  }

  /** Args/env dos MCPs do registro para este terminal; null se nao ha o que injetar. */
  injectMcp(sessionId, options, providerId, env, args) {
    // Sem ids ainda se consulta o registro: há MCP marcado "em todo agente".
    if (!this.buildMcpInjection || !options.command || args[0] === 'remote-control') return null
    const provider = providerId ?? resolveProviderIdForCommand(options.command)
    const injection = this.buildMcpInjection({
      ids: Array.isArray(options.mcpIds) ? options.mcpIds.filter((id) => typeof id === 'string') : [],
      providerId: provider,
      sessionId,
      env,
      cwd: resolveWorkingDirectory(options.cwd),
      saidas: (pasta) => this.saidasDoStorybook(pasta),
      args,
    })
    if (injection) Object.assign(env, injection.env)
    if (injection?.ignorados?.length) {
      this.reportLayer(
        options,
        'MCP',
        `Não entregue ao ${{ claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }[provider]} porque a configuração dele já tem um servidor ou plugin com o mesmo nome: ${injection.ignorados.join(', ')}. Vale o que já está lá.`,
        'mcp-nome-repetido',
      )
    }
    if (injection?.aviso) this.reportLayer(options, 'MCP', injection.aviso, 'mcp-nao-entregue')
    return injection
  }

  /** `NOTION_TOKEN` da conexao do app, so no ambiente deste terminal (ver notion-agent-env.cjs). Devolve se entrou. */
  injectNotionToken(options, env) {
    if (!this.buildNotionEnv || !options.command || !options.notionConnectionId) return false
    const notionEnv = this.buildNotionEnv(options.notionConnectionId)
    Object.assign(env, notionEnv)
    return Boolean(notionEnv)
  }

  /**
   * Sessão do GitHub escolhida (`githubSessionChoice`: 'default', 'system' ou id) no ambiente deste
   * terminal. Sessão removida ou deslogada recusa o spawn com o motivo, como conta inválida: nunca
   * cai em outra conta em silêncio.
   */
  injectGithubEnv(options, env) {
    if (!this.buildGithubEnv) return
    const escolha = typeof options.githubSessionChoice === 'string' ? options.githubSessionChoice : undefined
    const resultado = this.buildGithubEnv(escolha, env)
    if (!resultado?.ok) throw new Error(resultado?.message || 'A sessão do GitHub escolhida não está disponível.')
    if (!resultado.patch) return
    // `applyGithubSessionEnv` também tira GH_TOKEN etc., que venceriam o GH_CONFIG_DIR da sessão.
    const novo = applyGithubSessionEnv(env, resultado.patch, this.platform.name)
    for (const nome of Object.keys(env)) delete env[nome]
    Object.assign(env, novo)
  }

  spawn(
    sessionId,
    options = {},
    isFallbackRetry = false,
    allowEmergencyShellFallback = true,
  ) {
    const accountValidation = validatePtyAccountSelection({
      accountId: options.accountId,
      providerId: options.providerId,
      command: options.command,
      validateAccount: this.validateAccount,
    })

    if (!accountValidation.ok) {
      throw new Error(accountValidation.message)
    }

    const accountId = normalizeSessionAccountId(options.accountId)

    if (!isFallbackRetry && options.reuseExisting) {
      const existing = this.sessions.get(sessionId)
      if (existing) {
        // Processo vivo nunca troca de conta: o ambiente da conta só entra no
        // spawn. Reanexar um bloco cuja conta mudou (recarga depois de trocar
        // a conta no configurador) entregaria à pessoa um terminal que ainda
        // cobra da conta antiga, com a nova escrita no card.
        if ((existing.accountId ?? null) !== accountId) {
          throw createAccountMismatchError()
        }
        this.attach(sessionId, options)
        return existing.ptyProcess
      }
    }

    if (!isFallbackRetry) {
      this.kill(sessionId, { force: true })
    }

    const spawnPty = this.resolveSpawnPty()
    // A conta escolhida entra por variável de ambiente, depois do PATH: é o
    // que faz duas contas do mesmo provedor conviverem sem logout. Com conta
    // própria o terminal também deixa de herdar as chaves de API do ambiente
    // do app (senão a CLI cobraria pela chave, não pela conta escolhida). Sem
    // conta escolhida o objeto vem vazio e nada muda: é o login do sistema.
    const accountEnv = this.buildAccountEnv(options.accountId, accountValidation.providerId)
    const env = createAccountCliEnv({ providerId: accountValidation.providerId, profileEnv: accountEnv }, this.platform.name)
    // Rolagem no Claude Code: sem alternate screen o xterm guarda scrollback.
    if (options.classicScreen === true && isClaudeCommandName(options.command)) {
      env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = '1'
    }
    env.FELIXO_TERMINAL_ID = sessionId
    // O id é público (está nos pedidos e em `canvas listar`); quem prova de qual terminal veio um pedido é o crachá.
    if (this.agentPass) env[CRACHA_ENV] = this.agentPass(sessionId, options.command)
    else delete env[CRACHA_ENV]
    // Pasta vigiada deste bloco: áudio ou vídeo salvo nela vira um bloco que toca no canvas.
    const mediaDir = this.buildMediaDir?.(sessionId)
    if (mediaDir) env.FELIXO_MEDIA_DIR = mediaDir
    else delete env.FELIXO_MEDIA_DIR
    // Nome do bloco (no time de agentes, é o papel). Vem do renderer: sem caractere de controle, que
    // quebraria o spawn ou a listagem de `felixo revisao`.
    const blockRole = String(options.blockRole ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 80)
    if (blockRole) env.FELIXO_TERMINAL_ROLE = blockRole
    else delete env.FELIXO_TERMINAL_ROLE
    // Herdado quando o app roda dentro de um terminal dele mesmo: só a status line deste terminal o define.
    delete env.FELIXO_PTY_SESSION_ID
    const args = this.withCheckedFolders(options)
    // Os MCPs vêm antes: os que exigem confirmação dizem quais regras `ask` o arquivo de sessão leva.
    const mcp = this.injectMcp(sessionId, options, accountValidation.providerId, env, args)
    // Ponte com o VS Code: a escolha do bloco é o `--ide` no comando. Sem ela vale o que a pessoa pôs
    // na aba Config e, sem nada lá, o Claude não se conecta sozinho.
    const isClaude = isClaudeCommandName(options.command)
    const vsCodeBridge = isClaude && args.includes('--ide')
    if (isClaude) delete env.CLAUDE_CODE_AUTO_CONNECT_IDE
    if (vsCodeBridge) env.CLAUDE_CODE_AUTO_CONNECT_IDE = 'true'
    let launchArgs
    try {
      launchArgs = this.withClaudeSessionCapture(sessionId, options, args, env, mcp, vsCodeBridge ? VSCODE_BRIDGE_DENY_RULES : [])
    } catch (error) {
      mcp?.dispose()
      throw error
    }
    if (isClaude) env.CLAUDE_CODE_AUTO_CONNECT_IDE ??= 'false'
    const comChaveDoNotion = this.injectNotionToken(options, env)
    this.injectGithubEnv(options, env)
    const defaultShell = options.defaultShell || this.platform.getDefaultShell(env)
    const requestedCommand = options.command || defaultShell
    const command = resolvePtyCommand(
      requestedCommand,
      Boolean(options.command),
      env,
      this.platform,
      this.resolveCodexPath,
    )
    const keepShellOpen = Boolean(options.keepShellOpen)
    const launch = options.command
      ? createPtyLaunchSpec(
          command,
          juntarDisallowedTools([
            ...codexNoDaemonArgs(requestedCommand, accountEnv, launchArgs, this.knownCliVersion('codex'), comChaveDoNotion),
            // Sem isto o Codex copia o ambiente, com a chave, em texto para `shell_snapshots` (macOS e Linux).
            ...(comChaveDoNotion && isCodexCommand(requestedCommand) ? ['-c', 'features.shell_snapshot=false'] : []),
            ...(mcp?.args ?? []),
            ...openCodeArgs(requestedCommand, this.knownCliVersion('opencode'), launchArgs),
          ]),
          env,
          this.platform,
          keepShellOpen,
          {
            unset: listCredentialsToUnset({ providerId: accountValidation.providerId, profileEnv: accountEnv }),
            account: accountEnv,
          },
        )
      : { command, args: getDefaultPtyShellArgs(command, this.platform) }
    const cols = normalizeDimension(options.cols, DEFAULT_COLS)
    const rows = normalizeDimension(options.rows, DEFAULT_ROWS)
    const cwd = resolveWorkingDirectory(options.cwd)
    // Retomada por ID: a conversa é conhecida antes de o processo nascer (ver
    // resolveResumeTarget). Muda a descoberta e o fallback de argumentos.
    const resumeTarget = options.command ? resolveResumeTarget(requestedCommand, args) : null

    if (typeof options.cwd === 'string' && options.cwd.trim() && cwd !== options.cwd) {
      this.reportLayer(
        options,
        'diretório de trabalho',
        'O caminho salvo não está disponível; usando a pasta do usuário.',
        'invalid-cwd',
      )
    }

    // Only a first attempt with a real command + extra args, on the platform
    // where the argv-quoting fallback applies (see EARLY_EXIT_THRESHOLD_MS
    // above), gets a retry — a bare shell, a command with no args, or the
    // retry itself has nothing simpler left to fall back to.
    //
    // Run-a-file sessions are excluded: the retry drops the extra args, which
    // for a CLI means losing optional flags but for a file means losing the
    // file itself — `py script.py` would silently become a bare `py` REPL,
    // running something the user never asked for.
    //
    // Retomada por ID também fica de fora: a CLI recusa uma retomada (conversa
    // inexistente, login) imprimindo o motivo e saindo com erro, às vezes em
    // menos de 800 ms, e tirar os argumentos transformava a recusa num Codex
    // sem argumentos (conversa nova, sem os flags do bloco) antes de a pessoa
    // escolher. O processo encerra e o renderer mostra a faixa da retomada.
    const allowFallback =
      !isFallbackRetry &&
      this.platform.name === 'win32' &&
      Boolean(options.command) &&
      !keepShellOpen &&
      args.length > 0 &&
      !resumeTarget
    const allowCodexPathFallback =
      !isFallbackRetry &&
      this.platform.name === 'win32' &&
      Boolean(options.command) &&
      isCodexCommand(requestedCommand)
    // Unlike the other fallbacks this one may run on a retry: the caller names
    // a specific replacement interpreter, so there is exactly one alternative
    // to try and no risk of looping (the retry clears fallbackCommand).
    const allowInterpreterFallback =
      Boolean(options.command) &&
      typeof options.fallbackCommand === 'string' &&
      Boolean(options.fallbackCommand) &&
      options.fallbackCommand !== command

    let ptyProcess
    try {
      const spawnOptions = {
        name: 'xterm-256color',
        cols,
        rows,
        // No project selected → open in the user's home, like a fresh terminal,
        // instead of inheriting the app's working directory.
        cwd,
        env,
      }
      // Só o Claude: a ConPTY do Windows engole o aviso de estado dele (OSC 7501); a conpty.dll do
      // node-pty deixa passar. É o único lugar que decide; os outros terminais não mudam.
      ptyProcess = this.platform.name === 'win32' && isClaudeCommandName(options.command)
        ? this.spawnWithConptyDll(spawnPty, launch, spawnOptions)
        : spawnPty(launch.command, launch.args, spawnOptions)
    } catch (error) {
      mcp?.dispose()
      throw new Error(this.reportSpawnFailure(options, cwd, error), { cause: error })
    }

    const entry = {
      ptyProcess,
      cols,
      rows,
      killTimer: null,
      spawnedAt: this.now(),
      // Guardados para responder "quais terminais usam esta CLI?" antes de uma
      // operação que mexe na credencial dela. Sem isso, a troca de conta só
      // poderia avisar "pode afetar algum terminal", que é aviso que ninguém lê.
      requestedCommand: options.command ? requestedCommand : null,
      args: [...args],
      disposeMcp: mcp?.dispose,
      cwd,
      outputBuffer: createReplayBuffer(MAX_REPLAY_BUFFER_CHARS),
      // Tudo que o processo emitiu; passou do replay = o reanexo vem cortado.
      outputChars: 0,
      exitEvent: null,
      onData: options.onData,
      onExit: options.onExit,
      onSession: options.onSession,
      discoveryTimer: null,
      // Estado da descoberta da conversa (ver scheduleAgentSessionDiscovery):
      // comando a procurar, fim da janela do spawn, prazo corrente, instante
      // da última mensagem que reabriu a busca, quantas reaberturas já foram
      // gastas e se a entrada está no meio de uma colagem (bracketed paste).
      discoveryCommand: null,
      discoverySpawnWindowEnd: 0,
      discoveryDeadline: 0,
      discoverySubmitAt: null,
      discoveryRearms: 0,
      discoveryInPaste: false,
      // Retomada por ID já nasce com a conversa; o resto espera a descoberta.
      agentSession: resumeTarget
        ? this.withCliVersion(createResumeAgentSession(resumeTarget, cwd, accountId, this.now()))
        : null,
      filaDeEscrita: null,
      // Conta com que o processo nasceu. Não muda depois do spawn: é o que o
      // reattach confere e o que a cadeia de contas lê para saber de quem é
      // cada terminal vivo. Sem conta = login do sistema.
      accountId,
      providerId: accountValidation.providerId ?? null,
      accountMode: accountId ? normalizeAccountMode(options.accountMode) : DEFAULT_PTY_ACCOUNT_MODE,
      // Sequência de trocas da cadeia que criou este bloco (entra com o
      // ticket confirmado); `null` em todo bloco aberto à mão.
      lineageId: accountId && typeof options.lineageId === 'string' && options.lineageId ? options.lineageId : null,
      // Onde a CLI deste terminal grava o histórico (pasta do perfil da conta,
      // ou a do login do sistema). Só as variáveis de pasta, nunca o ambiente.
      agentSessionContext: selectDiscoveryContext(env),
      // A variável só existe com a status line do app ligada neste terminal (a herdada saiu acima).
      temStatusline: Boolean(this.statuslineSessionsDir && env.FELIXO_PTY_SESSION_ID),
      // Horário do último pedaço de saída; `null` = ainda não imprimiu nada.
      // A cadeia de contas pergunta por ele antes de abrir a continuação de um
      // terminal que ainda está trabalhando.
      lastOutputAt: null,
      watcher: null,
      // Colagem entre colchetes aberta para a vigia: o Enter dentro dela não é envio.
      watcherInPaste: false,
    }
    entry.watcher = this.createSessionOutputWatcher(sessionId, entry, options)

    // Escrita grande vai fatiada e em ordem: o ConPTY do Windows descarta em
    // silêncio o excedente de uma escrita única grande, e era isso que cortava
    // o prompt inicial de contexto.
    entry.filaDeEscrita = criarFilaDeEscrita({
      escrever: (dados) => ptyProcess.write(dados),
      ativa: () => this.sessions.get(sessionId) === entry && !entry.exitEvent,
    })

    this.sessions.set(sessionId, entry)
    if (!isFallbackRetry) {
      this.archiveRunMarker(sessionId)
    }
    if (entry.agentSession) {
      // Retomada por ID: nada de descoberta nem de reabertura na mensagem. A
      // CLI grava a retomada no arquivo ANTIGO da conversa, nascido antes de
      // qualquer mensagem deste processo, que nunca passa na busca ancorada;
      // a busca acabava adotando a conversa de outro terminal da mesma pasta.
      this.emitKnownAgentSession(sessionId, entry)
    } else {
      this.scheduleAgentSessionDiscovery(sessionId, options)
    }
    this.publishSession(sessionId, entry)

    ptyProcess.onData((data) => {
      const text = String(data)
      this.recordOutput(entry, text)
      try {
        entry.onData?.(data)
      } catch {
        // A renderer callback must not bring down the PTY process.
      }
      this.keepOutput(sessionId, entry, text)
    })

    ptyProcess.onExit((event) => {
      // A kill()/re-spawn may have already replaced this session's entry by
      // the time this fires — only the still-current attempt gets to retry
      // or report its exit; a superseded attempt's exit is not this session's
      // outcome anymore.
      const isCurrentAttempt = this.sessions.get(sessionId) === entry
      if (!isCurrentAttempt) {
        return
      }

      // A última mensagem antes de sair costuma ser o motivo ("Not logged
      // in", o aviso de limite): varre já, sem esperar o debounce, e desliga.
      this.finishSessionOutputWatcher(entry, { flush: true })

      // O node-pty 1.2 cria o processo depois que o spawn() volta: a falha chega como um fim sem pid, com o
      // código do Windows. Vale como falha de abertura, sem as recuperações de quem abriu e saiu cedo.
      const neverStarted = this.platform.name === 'win32' && ptyProcess.pid === 0 && !entry.killed
      if (neverStarted && !event.spawnError) {
        this.reportSpawnFailure(
          { ...options, onData: entry.onData },
          cwd,
          new Error(`Cannot create process, error code: ${event.exitCode}`),
          `Não foi possível criar a sessão do terminal (erro ${event.exitCode}).`,
        )
      }

      // A recusa da chave pelo `openia run` também é resposta, não lançamento
      // quebrado (ver isOpeniaKeyRefusal): o fim chega ao renderer como veio.
      const exitedEarly =
        isCurrentAttempt &&
        this.platform.name === 'win32' &&
        event.exitCode !== 0 &&
        // O serviço não lança como o node-pty: a falha chega aqui, já com o motivo na tela.
        !event.spawnError &&
        !neverStarted &&
        this.now() - entry.spawnedAt < EARLY_EXIT_THRESHOLD_MS &&
        !isOpeniaKeyRefusal(requestedCommand, args, event.exitCode)

      if (exitedEarly) {
        // Tried before every other recovery: a missing interpreter is the
        // likeliest cause of an instant failure for a run-a-file session, and
        // swapping it keeps the user's actual file running — unlike the args
        // retry or the emergency shell, which both abandon the request.
        if (allowInterpreterFallback) {
          this.reportLayer(
            options,
            'interpretador',
            `O comando "${command}" não pôde ser executado; tentando "${options.fallbackCommand}".`,
            'interpreter-fallback',
          )
          this.spawn(
            sessionId,
            { ...options, command: options.fallbackCommand, fallbackCommand: undefined },
            true,
            allowEmergencyShellFallback,
          )
          return
        }

        if (!isFallbackRetry && allowCodexPathFallback) {
          const resolvedCodexPath = this.resolveCodexPath(requestedCommand, env)
          if (resolvedCodexPath && resolvedCodexPath !== command) {
            this.reportLayer(
              options,
              'localização do Codex',
              'O Codex falhou cedo; um executável local foi encontrado e será usado.',
              'codex-path-resolved',
            )
            this.spawn(
              sessionId,
              { ...options, command: resolvedCodexPath },
              true,
              allowEmergencyShellFallback,
            )
            return
          }
          this.reportLayer(
            options,
            'localização do Codex',
            'O Codex falhou cedo e não foi localizado nos caminhos conhecidos.',
            'codex-path-not-found',
          )
        }

        if (!isFallbackRetry && allowFallback) {
          this.reportLayer(
            options,
            'argumentos da CLI',
            'A CLI encerrou cedo; tentando iniciar sem os argumentos adicionais.',
            'early-exit-args-retry',
          )
          this.spawn(sessionId, { ...options, args: [] }, true, allowEmergencyShellFallback)
          return
        }

        // Retomada por ID que sai cedo é a resposta da CLI (recusou a
        // retomada), não um lançamento que falhou: trocá-la por um shell na
        // pasta do usuário esconderia o fim do processo do renderer, que é
        // quem mostra a faixa da retomada.
        if (allowEmergencyShellFallback && !resumeTarget) {
          // The emergency shell throws away the command, the args and the cwd,
          // so whatever the process printed before dying is the only remaining
          // evidence of WHY it died — a Python traceback, a missing
          // interpreter, a bad path. Replaying it into the new session turns an
          // unactionable "the terminal opened somewhere else" report into one
          // that names the actual error.
          this.replayFailureOutput(options, entry.outputBuffer.toString(), event.exitCode)
          this.reportLayer(
            options,
            'shell de emergência',
            'As tentativas da CLI falharam; abrindo um shell limpo do Windows.',
            'emergency-shell-fallback',
          )
          this.spawn(
            sessionId,
            { cwd: os.homedir(), onData: options.onData, onExit: options.onExit },
            true,
            false,
          )
          return
        }
      }

      this.finishExit(entry, event)
    })

    return ptyProcess
  }

  /** O que todo pedaço de saída alimenta antes de chegar à tela. */
  recordOutput(entry, text) {
    entry.outputBuffer.append(text)
    entry.outputChars += text.length
    entry.lastOutputAt = this.now()
  }

  /** Arquivo em disco e vigia, sempre depois do renderer: não atrasam o pedaço que a pessoa vê. */
  keepOutput(sessionId, entry, text) {
    // Por pedaço o arquivo só empilha (O(1)); o disco é um lote assíncrono que nunca lança aqui.
    // Morto à força não grava mais: o resto que o SO ainda entrega recriaria o
    // histórico que o "Limpar o canvas" acabou de apagar.
    if (!entry.killed) this.outputArchive?.append(sessionId, text)
    // Por pedaço a vigia só marca "há texto novo" (O(1)).
    if (entry.watcher !== null) {
      try {
        entry.watcher.push(entry.lastOutputAt)
      } catch {
        // A vigia é segurança de custo, não pode derrubar o terminal.
      }
    }
  }

  /**
   * Keep a completed entry until the renderer explicitly kills/removes the
   * node. A renderer reload can then restore the final output and status
   * instead of spawning a fresh agent for a task that already ended.
   *
   * The entry stays, but the pending SIGKILL timer must not: the process
   * is already gone, so the escalation has nothing left to do and would
   * just sit armed until it fires.
   */
  finishExit(entry, event) {
    if (entry.killTimer) {
      clearTimeout(entry.killTimer)
      entry.killTimer = null
    }
    entry.exitEvent = event
    // O arquivo de sessao dos MCPs leva segredo: nao fica ate o bloco ser fechado.
    entry.disposeMcp?.()
    // O que ainda estava na fila não tem mais para onde ir; escrever num
    // processo encerrado só produziria erro dentro do node-pty.
    entry.filaDeEscrita?.descartar()
    entry.onExit?.(event)
  }

  /**
   * Grava no serviço o que o app seguinte precisa para reconhecer o terminal;
   * só o PTY do serviço tem `setMeta`. Nunca o ambiente nem segredo: só pastas,
   * o pedido do bloco e a referência da conversa.
   */
  publishSession(sessionId, entry) {
    entry.ptyProcess.setMeta?.({
      sessionId,
      requestedCommand: entry.requestedCommand,
      args: entry.args,
      cwd: entry.cwd,
      spawnedAt: entry.spawnedAt,
      accountId: entry.accountId,
      providerId: entry.providerId,
      accountMode: entry.accountMode,
      lineageId: entry.lineageId,
      agentSession: entry.agentSession,
      agentSessionContext: entry.agentSessionContext,
      temStatusline: entry.temStatusline,
      discoveryCommand: entry.discoveryCommand,
      contextFiles: entry.contextFiles ?? [],
    })
  }

  /** Os arquivos de contexto entregues a este terminal, para o app seguinte não os expirar. */
  noteContextFiles(sessionId, files) {
    const entry = this.sessions.get(sessionId)
    if (!entry) return
    entry.contextFiles = [...files]
    this.publishSession(sessionId, entry)
  }

  /**
   * Retoma um processo que continuou vivo no serviço de terminais enquanto o app
   * esteve fora. O reanexo do canvas (`attach`) segue o caminho de sempre.
   *
   * @param {string} sessionId
   * @param {object} ptyProcess O do `attach` do cliente do serviço, com o `meta` de `publishSession`.
   * @returns {boolean} `false` quando o bloco já tem processo aqui.
   */
  adopt(sessionId, ptyProcess) {
    if (this.sessions.has(sessionId)) return false
    const { meta, tail = '', chars = tail.length, missed = 0 } = ptyProcess
    // O que o app anterior já mostrou já teve resposta: relido no reanexo, o xterm responderia de novo e a
    // resposta entraria como digitação no agente. O que saiu com o app fora segue inteiro, à espera dela.
    const seen = tail.length - Math.min(missed, tail.length)
    const replay = tail.slice(0, seen).replace(TERMINAL_QUERIES, '') + tail.slice(seen)
    const emitted = chars - (tail.length - replay.length)
    const entry = {
      ptyProcess,
      cols: ptyProcess.cols,
      rows: ptyProcess.rows,
      killTimer: null,
      spawnedAt: meta.spawnedAt,
      requestedCommand: meta.requestedCommand,
      args: [...(meta.args ?? [])],
      disposeMcp: this.releaseSessionMcp ? () => this.releaseSessionMcp(sessionId) : undefined,
      cwd: meta.cwd,
      outputBuffer: createReplayBuffer(MAX_REPLAY_BUFFER_CHARS),
      outputChars: emitted,
      // Só o que saiu com o app fora (e depois) é novo para a vigia: a falha já vista não volta.
      watchFrom: emitted - missed,
      exitEvent: null,
      discoveryTimer: null,
      discoveryCommand: meta.discoveryCommand ?? null,
      discoverySpawnWindowEnd: 0,
      discoveryDeadline: 0,
      discoverySubmitAt: null,
      discoveryRearms: 0,
      discoveryInPaste: false,
      agentSession: meta.agentSession ?? null,
      contextFiles: meta.contextFiles ?? [],
      accountId: meta.accountId ?? null,
      providerId: meta.providerId ?? null,
      accountMode: meta.accountMode ?? DEFAULT_PTY_ACCOUNT_MODE,
      lineageId: meta.lineageId ?? null,
      agentSessionContext: meta.agentSessionContext,
      temStatusline: Boolean(meta.temStatusline),
      lastOutputAt: missed > 0 ? this.now() : null,
      watcher: null,
      watcherInPaste: false,
    }
    entry.outputBuffer.append(replay)
    entry.watcher = this.createSessionOutputWatcher(sessionId, entry, { command: entry.requestedCommand })
    entry.filaDeEscrita = criarFilaDeEscrita({
      escrever: (dados) => ptyProcess.write(dados),
      ativa: () => this.sessions.get(sessionId) === entry && !entry.exitEvent,
    })
    this.sessions.set(sessionId, entry)
    if (missed > 0) {
      this.outputArchive?.append(sessionId, tail.slice(-missed))
      entry.watcher?.push(entry.lastOutputAt)
    }
    ptyProcess.onData((data) => {
      const text = String(data)
      this.recordOutput(entry, text)
      try {
        entry.onData?.(data)
      } catch {
        // A renderer callback must not bring down the PTY process.
      }
      this.keepOutput(sessionId, entry, text)
    })
    ptyProcess.onExit((event) => {
      if (this.sessions.get(sessionId) !== entry) return
      this.finishSessionOutputWatcher(entry, { flush: true })
      this.finishExit(entry, event)
    })
    return true
  }

  /** Os terminais que vivem no serviço e sobrevivem ao app. */
  sessoesNoServico() {
    return [...this.sessions].filter(([, entry]) => entry.ptyProcess.setMeta).map(([sessionId]) => sessionId)
  }

  /** Adotados que o canvas ainda não reanexou: se o bloco sumir, o renderer não tem o que encerrar. */
  sessoesSemTela() {
    return this.sessoesNoServico().filter((sessionId) => !this.sessions.get(sessionId).onData)
  }

  /**
   * O app vai sair e os terminais do serviço seguem: solta-os sem encerrar o
   * processo nem apagar o que ele ainda usa.
   */
  releaseService() {
    for (const sessionId of this.sessoesNoServico()) {
      const entry = this.sessions.get(sessionId)
      entry.killed = true
      entry.onData = undefined
      clearTimeout(entry.killTimer)
      clearTimeout(entry.discoveryTimer)
      entry.filaDeEscrita?.descartar()
      this.finishSessionOutputWatcher(entry, { flush: false })
      void this.outputArchive?.close(sessionId)
      this.sessions.delete(sessionId)
    }
  }

  /**
   * @param {string} sessionId
   * @returns {PtyHandle | null}
   */
  get(sessionId) {
    return this.sessions.get(sessionId)?.ptyProcess ?? null
  }

  /**
   * @param {string} sessionId
   * @returns {boolean}
   */
  has(sessionId) {
    return this.sessions.has(sessionId)
  }

  /**
   * Quantas sessões ainda têm processo vivo.
   *
   * Uma entrada com `exitEvent` já preenchido é histórico: o processo morreu e
   * o registro só continua ali para responder ao renderer. Contar essas daria
   * "tem agente rodando" para uma janela vazia — e a guarda de fechamento, que
   * é quem consome este número, passaria a perguntar sem motivo. Guarda que
   * pergunta à toa é guarda que a pessoa aprende a ignorar.
   *
   * @param {object} [options]
   * @param {boolean} [options.foraDoServico] - Só os que morrem com o app (o serviço de terminais mantém os dele).
   * @returns {number}
   */
  contarSessoesVivas({ foraDoServico = false } = {}) {
    let vivas = 0

    for (const entry of this.sessions.values()) {
      if (!entry.exitEvent && !(foraDoServico && entry.ptyProcess.setMeta)) {
        vivas += 1
      }
    }

    return vivas
  }

  /**
   * Saída dos terminais abertos em `pasta` que podem ter um Storybook no ar (o shell ou o próprio
   * comando), para achar a porta que ele escolheu (ver `mcp/storybook-mcp.cjs`).
   */
  saidasDoStorybook(pasta) {
    return [...this.sessions.values()]
      .filter((entry) => !entry.exitEvent && (!entry.requestedCommand || `${entry.requestedCommand} ${entry.args.join(' ')}`.includes('storybook')))
      .filter((entry) => {
        const dentro = path.relative(pasta, entry.cwd)
        return !dentro.startsWith('..') && !path.isAbsolute(dentro)
      })
      .map((entry) => entry.outputBuffer.toString())
  }

  /**
   * Sessões com processo vivo, com o comando que cada uma pediu.
   *
   * Só o comando pedido pelo renderer entra aqui — nunca o caminho resolvido
   * nem o shell padrão de uma sessão sem comando explícito. Quem consome quer
   * saber "esta sessão é do Codex?", e é o comando pedido que responde isso de
   * forma estável entre plataformas.
   *
   * A conta, o provedor e o modo vão junto: a troca do login do sistema só
   * afeta terminal sem conta própria, e a cadeia precisa saber de quem é cada
   * terminal vivo. Nunca sai caminho de perfil nem ambiente.
   *
   * `lastOutputAt` (ms) diz à cadeia se a origem ainda trabalha, e
   * `lineageId` liga o bloco à sequência de trocas que o criou.
   *
   * @returns {Array<{ sessionId: string, command: string | null, args: string[], cwd: string, startedAt: number, accountId: string | null, providerId: string | null, accountMode: 'pinned' | 'chain', lastOutputAt: number | null, lineageId: string | null }>}
   */
  /** As sessões vivas com o que a captura de consumo precisa para achar o arquivo da conversa. Só no processo principal. */
  listarSessoesParaUso() {
    return this.listarSessoesVivas().map((session) => {
      const entry = this.sessions.get(session.sessionId)
      return {
        ...session,
        agentSessionId: entry?.agentSession?.sessionId ?? null,
        codexHome: entry?.agentSessionContext?.env?.CODEX_HOME,
        homeDir: entry?.agentSessionContext?.homeDir,
      }
    })
  }

  /**
   * O que é preciso para achar o arquivo da conversa de um terminal Claude (vivo ou já encerrado).
   * Só no processo principal: o renderer manda o ID do terminal e nunca um caminho.
   *
   * @param {string} sessionId
   */
  getClaudeConversationTarget(sessionId) {
    const entry = this.sessions.get(sessionId)
    if (!entry || !isClaudeCommandName(entry.requestedCommand ?? '')) return null
    return {
      ptySessionId: sessionId,
      agentSessionId: entry.agentSession?.sessionId ?? null,
      configDir: entry.agentSessionContext?.env?.CLAUDE_CONFIG_DIR,
      homeDir: entry.agentSessionContext?.homeDir,
      spawnedAt: entry.spawnedAt,
    }
  }

  listarSessoesVivas() {
    const sessoes = []

    for (const [sessionId, entry] of this.sessions.entries()) {
      if (entry.exitEvent) {
        continue
      }

      sessoes.push({
        sessionId,
        command: entry.requestedCommand ?? null,
        args: [...(entry.args ?? [])],
        cwd: entry.cwd ?? '',
        startedAt: entry.spawnedAt,
        accountId: entry.accountId ?? null,
        providerId: entry.providerId ?? null,
        accountMode: entry.accountMode ?? DEFAULT_PTY_ACCOUNT_MODE,
        lastOutputAt: entry.lastOutputAt ?? null,
        lineageId: entry.lineageId ?? null,
        ...(entry.agentSession ? { agentSession: entry.agentSession } : {}),
      })
    }

    return sessoes
  }

  /**
   * Muda o modo da conta de um terminal vivo (fixar ou pôr na cadeia). A
   * conta do processo não muda: só quem decide o que fazer numa falha. Sem
   * conta própria (login do sistema) não há `chain`.
   *
   * @param {string} sessionId
   * @param {'pinned' | 'chain'} mode
   * @returns {boolean} `true` quando a sessão viva aceitou o modo.
   */
  setAccountMode(sessionId, mode) {
    const entry = this.sessions.get(sessionId)
    if (!entry || entry.exitEvent || !PTY_ACCOUNT_MODES.includes(mode)) {
      return false
    }
    if (mode === 'chain' && !entry.accountId) {
      return false
    }
    entry.accountMode = mode
    this.publishSession(sessionId, entry)
    return true
  }

  /** Replaces renderer callbacks and replays output after an HMR/navigation reload. */
  attach(sessionId, options = {}) {
    const entry = this.sessions.get(sessionId)

    if (!entry) {
      return false
    }

    entry.onData = options.onData
    entry.onExit = options.onExit
    entry.onSession = options.onSession
    // O xterm que pediu a pausa não existe mais (recarga, volta do Chat): o
    // novo nunca mandaria o "retomar", e a CLI ficaria presa escrevendo.
    this.setFlowPaused(sessionId, false)

    // O reanexo (todo remonte do canvas com reuseExisting) só reemite a
    // conversa já conhecida. Sem ela, não mexe na descoberta: a janela é do
    // spawn, e reabri-la aqui esticava o prazo com o spawnedAt antigo e
    // desligava a âncora de uma reabertura em curso, e o bloco adotava a
    // conversa mexida há pouco por outro terminal. A busca que estiver
    // correndo segue no processo principal e responde pelo `onSession` novo;
    // a próxima mensagem reabre, se ainda houver reabertura.
    if (entry.agentSession) {
      this.emitKnownAgentSession(sessionId, entry)
    }

    const replay = entry.outputBuffer.toString()
    if (replay) {
      try {
        entry.onData?.(replay)
      } catch {
        // A renderer callback must not affect the retained PTY session.
      }
    }

    if (entry.exitEvent) {
      queueMicrotask(() => {
        entry.onExit?.(entry.exitEvent)
      })
    }

    return true
  }

  /**
   * Forward user keystrokes (or programmatic input) to the PTY.
   *
   * @param {string} sessionId
   * @param {string} input
   * @returns {boolean} Whether the input was delivered.
   */
  write(sessionId, input) {
    const entry = this.sessions.get(sessionId)

    if (!entry || entry.exitEvent) {
      return false
    }

    let delivered = true
    if (entry.filaDeEscrita) {
      delivered = entry.filaDeEscrita.enfileirar(input)
    } else {
      entry.ptyProcess.write(input)
    }
    if (delivered) {
      this.rearmAgentSessionDiscoveryOnSubmit(sessionId, entry, input)
      this.markWatcherSubmit(entry, input)
    }
    return delivered
  }

  /** Enter da pessoa: o que a CLI imprimir depois é ocorrência nova para a vigia de contas. */
  markWatcherSubmit(entry, input) {
    if (!entry.watcher || typeof input !== 'string') return
    const scan = scanSubmittedInput(input, entry.watcherInPaste)
    entry.watcherInPaste = scan.inPaste
    if (!scan.submitted) return
    try {
      entry.watcher.markSubmit(entry.outputChars)
    } catch {
      // A vigia é segurança de custo, não pode derrubar a escrita no terminal.
    }
  }

  /**
   * Resolve quando tudo que foi enfileirado para a sessao ja saiu.
   *
   * Quem envia um texto grande precisa saber quando a entrega **terminou**, e
   * nao so que foi aceita: o verificador do renderer decide reescrever o
   * contexto se nao o enxergar na tela, e sem esperar o dreno ele reescreveria
   * um texto que ainda estava saindo.
   *
   * @param {string} sessionId
   * @returns {Promise<boolean>} `false` quando a sessao acabou antes de o texto
   *   sair inteiro.
   */
  async aguardarEscritas(sessionId) {
    return (await this.sessions.get(sessionId)?.filaDeEscrita?.aguardar()) !== false
  }

  /**
   * Resize the PTY so the CLI redraws for the current view dimensions.
   *
   * @param {string} sessionId
   * @param {number} cols
   * @param {number} rows
   * @returns {boolean} Whether the resize was applied.
   */
  resize(sessionId, cols, rows) {
    const entry = this.sessions.get(sessionId)

    if (!entry || entry.exitEvent) {
      return false
    }

    const nextCols = normalizeDimension(cols, entry.cols)
    const nextRows = normalizeDimension(rows, entry.rows)

    if (nextCols === entry.cols && nextRows === entry.rows) {
      return true
    }

    entry.cols = nextCols
    entry.rows = nextRows
    entry.ptyProcess.resize(nextCols, nextRows)
    return true
  }

  /**
   * Terminate a session. A graceful SIGTERM is escalated to SIGKILL after a
   * delay; `force` kills immediately and drops the session right away.
   *
   * @param {string} sessionId
   * @param {object} [options]
   * @param {boolean} [options.force]
   * @returns {boolean}
   */
  kill(sessionId, options = {}) {
    const entry = this.sessions.get(sessionId)

    if (!entry) {
      return false
    }

    if (options.force) {
      entry.killed = true
      // Fechado com a saída parada: o resto que o node-pty ainda lê não vai para o
      // bloco, nem para um terminal reaberto com o mesmo id.
      if (entry.flowPaused) entry.onData = undefined
      this.safeKill(entry.ptyProcess, 'SIGKILL')
      this.cleanup(sessionId, entry.ptyProcess)
      return true
    }

    this.safeKill(entry.ptyProcess, 'SIGTERM')

    if (!entry.killTimer) {
      entry.killTimer = setTimeout(() => {
        const current = this.sessions.get(sessionId)

        if (current === entry) {
          this.safeKill(entry.ptyProcess, 'SIGKILL')
        }
      }, FORCE_KILL_DELAY_MS)

      if (typeof entry.killTimer.unref === 'function') {
        entry.killTimer.unref()
      }
    }

    return true
  }

  /** `keepService`: não encerra o que vive no serviço de terminais (atualização e reinício). */
  killAll({ keepService = false, ...options } = {}) {
    for (const [sessionId, entry] of [...this.sessions]) {
      if (keepService && entry.ptyProcess.setMeta) continue
      this.kill(sessionId, options)
    }
  }

  /**
   * @param {string} sessionId
   * @param {PtyHandle} ptyProcess
   */
  cleanup(sessionId, ptyProcess) {
    const entry = this.sessions.get(sessionId)

    if (!entry || entry.ptyProcess !== ptyProcess) {
      return
    }

    entry.disposeMcp?.()

    if (entry.killTimer) {
      clearTimeout(entry.killTimer)
    }
    if (entry.discoveryTimer) {
      clearTimeout(entry.discoveryTimer)
    }
    entry.filaDeEscrita?.descartar()
    this.finishSessionOutputWatcher(entry, { flush: false })
    // Grava o último lote e solta o segmento aberto; o arquivo fica (14 dias).
    void this.outputArchive?.close(sessionId)

    this.sessions.delete(sessionId)
  }

  /**
   * Controle de fluxo PTY↔xterm: o renderer pede pausa quando o xterm acumula
   * saída demais para processar, e retomada quando ele escoa. Pausar o socket
   * do node-pty enche o buffer do sistema e a CLI bloqueia ao escrever, sem
   * perder nada. PTY sem `pause` (os falsos dos testes) ignora o pedido.
   *
   * @param {string} sessionId
   * @param {boolean} paused
   * @returns {boolean} Se o estado mudou.
   */
  setFlowPaused(sessionId, paused) {
    const entry = this.sessions.get(sessionId)
    const wanted = Boolean(paused)
    if (!entry || Boolean(entry.flowPaused) === wanted) {
      return false
    }
    const method = wanted ? entry.ptyProcess.pause : entry.ptyProcess.resume
    if (typeof method !== 'function') {
      return false
    }
    try {
      method.call(entry.ptyProcess)
    } catch {
      // Processo já encerrado: não há o que pausar nem retomar.
      return false
    }
    entry.flowPaused = wanted
    return true
  }

  /**
   * Cauda crua da saída da sessão (o mesmo buffer do reanexo) e o tamanho do
   * PTY, para quem precisa renderizar a tela sem anexar um renderer.
   *
   * @param {string} sessionId
   * @returns {{ output: string, cols: number, rows: number } | null}
   */
  readOutput(sessionId) {
    const entry = this.sessions.get(sessionId)
    if (!entry) return null
    return { output: entry.outputBuffer.toString(), cols: entry.cols, rows: entry.rows }
  }

  /**
   * O que `felixo canvas esperar` olha numa sessão, viva ou já encerrada.
   *
   * @param {string} sessionId
   * @returns {{ lastOutputAt: number | null, encerrada: boolean, exitCode: number | null } | null}
   */
  readStatus(sessionId) {
    const entry = this.sessions.get(sessionId)
    if (!entry) return null
    return {
      lastOutputAt: entry.lastOutputAt ?? null,
      encerrada: Boolean(entry.exitEvent),
      exitCode: entry.exitEvent?.exitCode ?? null,
    }
  }

  /**
   * O reanexo desta sessão devolve só a cauda do replay: o processo já emitiu
   * mais do que `MAX_REPLAY_BUFFER_CHARS`, e o começo está só no arquivo.
   *
   * @param {string} sessionId
   * @returns {boolean}
   */
  replayTruncated(sessionId) {
    const entry = this.sessions.get(sessionId)
    return Boolean(entry && entry.outputChars > entry.outputBuffer.length)
  }

  /**
   * Separa no arquivo a saída de um processo novo da do anterior do mesmo
   * bloco (Reiniciar, reabrir o app). Sai da tela alternativa e zera o estilo
   * que o processo anterior deixou, para quem relê não herdar o modo dele.
   *
   * @param {string} sessionId
   */
  archiveRunMarker(sessionId) {
    if (!this.outputArchive) {
      return
    }
    const when = new Date(this.now()).toLocaleString('pt-BR')
    this.outputArchive.append(
      sessionId,
      `\u001b[?1049l\u001b[0m\r\n\u001b[2m── [Felixo] novo processo em ${when} ──\u001b[0m\r\n`,
    )
  }

  /**
   * Cria a vigia de falha por conta de um terminal de agente. Shell (sem
   * comando), comando sem provedor conhecido e provedor sem frase para vigiar
   * (Openia) ficam sem vigia e não pagam nada além de um `if` por pedaço.
   *
   * A vigia vale também para o login do sistema (sem conta): lá a detecção
   * só vira aviso; quem decide é o consumidor.
   *
   * @returns {import('./accounts/account-output-watcher.cjs').AccountOutputWatcher | null}
   */
  createSessionOutputWatcher(sessionId, entry, options) {
    if (!this.createOutputWatcher || !this.onOutputFailure || !options.command || !entry.providerId) {
      return null
    }

    try {
      return this.createOutputWatcher({
        providerId: entry.providerId,
        readTail: (count) => entry.outputBuffer.tail(Math.min(count, entry.outputChars - (entry.watchFrom ?? 0))),
        readOutputChars: () => entry.outputChars,
        now: this.now,
        logger: this.logger,
        // Conta e modo são lidos na hora da detecção: o modo do bloco pode
        // mudar depois do spawn (fixar ou pôr na cadeia).
        onDetection: (detection) => this.onOutputFailure?.({
          ...detection,
          sessionId,
          accountId: entry.accountId ?? null,
          providerId: entry.providerId,
          accountMode: entry.accountMode ?? DEFAULT_PTY_ACCOUNT_MODE,
          // A linhagem só existe em bloco aberto pela cadeia (entra com o ticket).
          lineageId: entry.lineageId ?? null,
        }),
      }) ?? null
    } catch (error) {
      this.logger?.warn?.('[pty] vigia de contas indisponível para este terminal:', error instanceof Error ? error.message : error)
      return null
    }
  }

  /** Desliga a vigia da entrada; com `flush`, varre antes o que ainda não foi lido. */
  finishSessionOutputWatcher(entry, { flush }) {
    const watcher = entry.watcher
    if (!watcher) return
    entry.watcher = null
    try {
      if (flush) watcher.flush()
    } catch {
      // A última varredura é o melhor esforço; a saída do processo segue.
    }
    try {
      watcher.dispose()
    } catch {
      // Idem.
    }
  }

  /**
   * Provider history is metadata-only and best effort. A missing or ambiguous
   * candidate deliberately produces no event; the renderer then keeps its
   * honest generic /resume fallback instead of guessing another conversation.
   *
   * A janela de 15 s nasce só no spawn real (o reanexo não a toca, e a
   * retomada por ID nem a abre). Como Claude e Codex só criam o arquivo na
   * primeira mensagem, `write` a reabre quando uma mensagem é enviada sem
   * referência ainda (ver rearmAgentSessionDiscoveryOnSubmit): custo limitado
   * a algumas janelas por terminal, nunca uma busca contínua.
   */
  scheduleAgentSessionDiscovery(sessionId, options) {
    if (!options.command || !AGENT_SESSION_DISCOVERY_COMMANDS.includes(options.command)) {
      return
    }

    const entry = this.sessions.get(sessionId)
    if (!entry || typeof this.discoverAgentSession !== 'function') return

    entry.discoveryCommand = options.command
    const windowEnd = this.now() + AGENT_SESSION_DISCOVERY_WINDOW_MS
    entry.discoverySpawnWindowEnd = Math.max(entry.discoverySpawnWindowEnd, windowEnd)
    entry.discoveryDeadline = Math.max(entry.discoveryDeadline, windowEnd)
    this.queueAgentSessionDiscoveryAttempt(sessionId, entry)
  }

  /**
   * Reabre a descoberta quando uma mensagem é enviada (a entrada tem Enter)
   * e o terminal ainda não tem conversa: é nesse momento que Claude e Codex
   * criam o arquivo da sessão. Dentro da janela do spawn só estica o prazo;
   * depois dela, cada reabertura gasta uma das
   * {@link AGENT_SESSION_DISCOVERY_MAX_REARMS}. Tecla sem Enter não conta:
   * digitar não cria arquivo nenhum. Shift+Enter e colagem multilinha também
   * não (ver scanSubmittedInput): gastavam o teto sem mensagem enviada.
   */
  rearmAgentSessionDiscoveryOnSubmit(sessionId, entry, input) {
    if (entry.agentSession || !entry.discoveryCommand) return
    if (typeof input !== 'string') return
    const scan = scanSubmittedInput(input, entry.discoveryInPaste)
    entry.discoveryInPaste = scan.inPaste
    if (!scan.submitted) return

    const now = this.now()
    if (now > entry.discoverySpawnWindowEnd) {
      if (entry.discoveryRearms >= AGENT_SESSION_DISCOVERY_MAX_REARMS) return
      entry.discoveryRearms += 1
    }
    // A última mensagem é a âncora: um "/help" seguido da mensagem de verdade
    // não pode ancorar a busca no "/help", senão a conversa que outro terminal
    // abriu entre os dois ganharia por estar mais perto.
    entry.discoverySubmitAt = now
    entry.discoveryDeadline = Math.max(entry.discoveryDeadline, now + AGENT_SESSION_DISCOVERY_WINDOW_MS)
    this.queueAgentSessionDiscoveryAttempt(sessionId, entry)
  }

  /**
   * A status line mostrou outra conversa neste terminal (`/resume` ou `/clear`
   * feitos dentro do Claude): é ela que a próxima abertura tem de retomar.
   *
   * @param {string} sessionId
   * @param {string | null | undefined} agentSessionId
   * @returns {boolean} A referência mudou.
   */
  followAgentSession(sessionId, agentSessionId) {
    const entry = this.sessions.get(sessionId)
    const de = entry?.agentSession
    if (!entry?.temStatusline || entry.exitEvent || de?.provider !== 'claude') return false
    const contexto = entry.agentSessionContext
    if (!podeSeguir({ de: de.sessionId, para: agentSessionId, configDir: contexto?.env?.CLAUDE_CONFIG_DIR, homeDir: contexto?.homeDir })) return false

    entry.agentSession = { ...de, sessionId: agentSessionId, capturedAt: this.now() }
    this.publishSession(sessionId, entry)
    this.emitKnownAgentSession(sessionId, entry)
    return true
  }

  /**
   * Entrega a conversa já conhecida (retomada por ID, reanexo) pelo mesmo
   * caminho da descoberta (`onSession`, que vira `pty:session`), depois do
   * spawn ou reanexo em curso, e só se a entrada ainda for a desta sessão.
   */
  emitKnownAgentSession(sessionId, entry) {
    queueMicrotask(() => {
      if (this.sessions.get(sessionId) !== entry || !entry.agentSession) return
      try {
        entry.onSession?.(entry.agentSession)
      } catch {
        // A renderer callback must not affect the PTY session.
      }
    })
  }

  /** Uma tentativa pendente por terminal, no máximo: spawn e Enter não empilham laços. */
  queueAgentSessionDiscoveryAttempt(sessionId, entry) {
    if (entry.discoveryTimer) return
    entry.discoveryTimer = setTimeout(
      () => this.runAgentSessionDiscoveryAttempt(sessionId, entry),
      AGENT_SESSION_DISCOVERY_INTERVAL_MS,
    )
    if (typeof entry.discoveryTimer.unref === 'function') {
      entry.discoveryTimer.unref()
    }
  }

  runAgentSessionDiscoveryAttempt(sessionId, entry) {
    if (this.sessions.get(sessionId) !== entry || entry.agentSession || !entry.discoveryCommand) {
      entry.discoveryTimer = null
      return
    }

    const now = this.now()
    // Dentro da janela do spawn vale a regra de sempre: arquivo mexido perto
    // do nascimento do processo. Depois dela a âncora é a mensagem que
    // reabriu a busca, e só conta arquivo NASCIDO depois dela; minutos após o
    // spawn, "mexido perto do spawn" pegaria a conversa de outro terminal.
    const createdAfter = now > entry.discoverySpawnWindowEnd && Number.isFinite(entry.discoverySubmitAt)
      ? entry.discoverySubmitAt
      : undefined

    // O timer só é solto quando a varredura termina: um Enter no meio dela
    // estica o prazo sem abrir um segundo laço.
    const finish = (reference) => {
      entry.discoveryTimer = null
      if (this.sessions.get(sessionId) !== entry || entry.agentSession) return

      // Enquanto a varredura corria, outro terminal pode ter ficado com a
      // conversa, ou uma mensagem nova pode ter mudado a âncora da busca.
      const stale = (createdAfter !== undefined && entry.discoverySubmitAt !== createdAfter) ||
        this.collectClaimedAgentSessionIds(sessionId).includes(reference?.sessionId)

      if (reference?.sessionId && !stale) {
        // A conversa pertence à conta em que o processo nasceu: retomá-la em
        // outra conta abriria o histórico de uma pessoa na cobrança de outra.
        const stamped = this.withCliVersion(reference)
        entry.agentSession = entry.accountId ? { ...stamped, accountId: entry.accountId } : stamped
        this.publishSession(sessionId, entry)
        try {
          entry.onSession?.(entry.agentSession)
        } catch {
          // A renderer callback must not affect the PTY session.
        }
        return
      }

      if (now >= entry.discoveryDeadline) return
      this.queueAgentSessionDiscoveryAttempt(sessionId, entry)
    }

    // A status line diz qual conversa ESTE terminal usa, e aí a data do arquivo não decide.
    // Antes de ela falar, só vale conversa nascida depois do spawn: a antiga que o processo
    // recém-fechado gravou ao sair não é deste terminal.
    const daStatusline = entry.temStatusline
      ? currentSessionId({ ptySessionId: sessionId, statuslineSessionsDir: this.statuslineSessionsDir, spawnedAt: entry.spawnedAt })
      : null
    const nascidaDepoisDe = createdAfter ?? (entry.temStatusline ? entry.spawnedAt : undefined)

    let found = null
    try {
      found = this.discoverAgentSession({
        command: entry.discoveryCommand,
        cwd: entry.cwd,
        startedAt: entry.spawnedAt,
        ...(daStatusline
          ? { onlySessionId: daStatusline }
          : nascidaDepoisDe === undefined ? {} : { createdAfter: nascidaDepoisDe }),
        excludeSessionIds: this.collectClaimedAgentSessionIds(sessionId),
        now,
        env: entry.agentSessionContext?.env,
        homeDir: entry.agentSessionContext?.homeDir,
      })
    } catch {
      found = null
    }

    // A descoberta real é assíncrona, para não travar o processo principal.
    if (typeof found?.then === 'function') found.then(finish, () => finish(null))
    else finish(found)
  }

  /**
   * Conversas já associadas a outros terminais deste app. Com a janela maior
   * (reaberta na mensagem), a conversa de um terminal vizinho no mesmo
   * diretório não pode concorrer com a deste nem transformá-lo em "ambíguo".
   */
  collectClaimedAgentSessionIds(ownSessionId) {
    const claimed = []
    for (const [sessionId, entry] of this.sessions.entries()) {
      if (sessionId !== ownSessionId && entry.agentSession?.sessionId) {
        claimed.push(entry.agentSession.sessionId)
      }
    }
    return claimed
  }

  /**
   * Resolve the PTY factory: injected one in tests, lazily required `node-pty`
   * in production. The require is deferred so importing this module never loads
   * the native binary unless a real session is actually started.
   *
   * @returns {PtyFactory}
   */
  resolveSpawnPty() {
    if (this.injectedSpawnPty) {
      return this.injectedSpawnPty
    }

    // Serviço de terminais ligado: o processo nasce nele e sobrevive ao app.
    const service = this.resolveServiceSpawn?.()
    if (service) return service

    // The npm package ships the macOS helper without execute permission. The
    // afterPack hook fixes release artifacts; this idempotent check also keeps
    // `npm run dev` working and is harmless when the bit is already present.
    const helperState = ensureNodePtySpawnHelperExecutable({
      platformName: this.platform.name,
    })
    if (!helperState.ok) {
      this.warn('PTY: não foi possível preparar o spawn-helper nativo.', {
        reason: 'pty-helper-permission',
        platform: this.platform.name,
        detail: helperState.reason,
      })
    }

    return createNodePtySpawn(require('node-pty'), { platformName: this.platform.name })
  }

  /** Abre com a conpty.dll do node-pty; se ela faltar ou não carregar, abre como os outros terminais. */
  spawnWithConptyDll(spawnPty, launch, spawnOptions) {
    try {
      return spawnPty(launch.command, launch.args, { ...spawnOptions, useConptyDll: true })
    } catch (error) {
      const message = 'PTY: a conpty.dll não abriu o terminal do Claude; usando a ConPTY do Windows.'
      // O erro do node-pty traz o caminho da DLL, que leva o nome da pessoa: sai do registro.
      const detail = String(error?.message ?? error).replace(/[A-Za-z]:\\.*?conpty\.dll/i, 'conpty.dll')
      const details = { reason: 'conpty-dll-fallback', platform: this.platform.name, detail }
      this.warn(message, details)
      try {
        this.logDiagnostic?.({ level: 'warn', scope: 'pty', message, details })
      } catch {
        // Diagnostics are never part of the terminal's control flow.
      }
      return spawnPty(launch.command, launch.args, spawnOptions)
    }
  }

  /**
   * @param {PtyHandle} ptyProcess
   * @param {string} signal
   */
  safeKill(ptyProcess, signal) {
    try {
      // node-pty rejects an explicit signal on Windows. Passing SIGKILL here
      // used to be swallowed by this guard, leaving ConPTY handles and child
      // processes alive after a timeout or a drawer restart.
      if (this.platform.name === 'win32') {
        ptyProcess.kill()
      } else {
        ptyProcess.kill(signal)
      }
    } catch {
      // The PTY may already be gone; treating kill as idempotent keeps the
      // lifecycle predictable for callers.
    }
  }

  /**
   * Keep diagnostics best-effort: logging must never prevent a terminal from
   * starting, especially in packaged builds where console methods may be absent.
   * Paths are intentionally omitted from the log payload.
   *
   * @param {string} message
   * @param {Record<string, string>} details
   */
  warn(message, details) {
    try {
      this.logger?.warn?.(message, details)
    } catch {
      // Diagnostics are never part of the terminal's control flow.
    }
  }

  /**
   * Surface the dead process's own output before a recovery path discards the
   * session it came from. Without this the user only sees the replacement
   * shell, and the error that actually broke their run is lost — which is what
   * made these failures impossible to diagnose from user reports.
   *
   * @param {object} options
   * @param {string} outputBuffer - Raw bytes the failed process emitted.
   * @param {number} exitCode
   */
  replayFailureOutput(options, outputBuffer, exitCode) {
    const output = String(outputBuffer ?? '').trim()

    try {
      if (output) {
        options.onData?.(
          `\r\n[Felixo] O processo encerrou com código ${exitCode}. Saída original:\r\n${output}\r\n`,
        )
        return
      }

      // No output at all is itself the diagnosis: the process never started,
      // so the command could not be found or executed.
      options.onData?.(
        `\r\n[Felixo] O processo encerrou com código ${exitCode} sem produzir saída ` +
          `(o comando provavelmente não foi encontrado).\r\n`,
      )
    } catch {
      // A renderer listener must not alter the PTY recovery path.
    }
  }

  /**
   * Reports the recovery layer to diagnostics and the visible terminal.
   * Paths and command arguments are intentionally omitted from the notice.
   *
   * @param {object} options
   * @param {string} layer
   * @param {string} notice
   * @param {string} reason
   */
  reportLayer(options, layer, notice, reason) {
    this.warn(`PTY: ${notice}`, { reason, platform: this.platform.name })
    try {
      options.onData?.(`\r\n[Felixo] Camada: ${layer}. ${notice}\r\n`)
    } catch {
      // A renderer listener must not alter the PTY recovery path.
    }
  }

  /**
   * Diz no terminal por que ele não abriu e devolve a mensagem do erro.
   *
   * @param {object} options
   * @param {string} cwd
   * @param {unknown} error
   * @param {string} [notice]
   * @returns {string}
   */
  reportSpawnFailure(options, cwd, error, notice = 'Não foi possível criar a sessão do terminal.') {
    if (isWindowsLongPathFailure(error, cwd, this.platform.name)) {
      // Medido ao vivo em 12/09/2026 (release-smoke, v0.1.311): o
      // WindowsPtyAgent nativo do node-pty recusa abrir sessão quando o
      // cwd passa do MAX_PATH clássico (260 caracteres) — "Cannot create
      // process, error code: 267" — mesmo a pasta existindo de verdade no
      // disco. Sem esta checagem o usuário só via "não foi possível criar
      // a sessão", sem entender por quê. O comprimento é informação
      // segura de expor (não vaza o caminho em si).
      this.reportLayer(
        options,
        'inicialização do PTY',
        `A pasta de trabalho tem um caminho longo demais para o Windows abrir um terminal aqui (${cwd.length} caracteres, limite prático é ~260). Mova o projeto para um caminho mais curto.`,
        'pty-spawn-error-long-path',
      )
      return `Camada de inicialização do PTY: cwd excede o limite de caminho do Windows (${cwd.length} caracteres).`
    }

    this.reportLayer(options, 'inicialização do PTY', notice, 'pty-spawn-error')
    const detalhe = error instanceof Error ? error.message : String(error)
    return `Camada de inicialização do PTY: não foi possível criar a sessão: ${detalhe}`
  }
}

/**
 * Resolve a Windows Codex shim before creating the PTY. Unlike an interactive
 * user terminal, node-pty launches through CreateProcess and may not inherit
 * the same PATHEXT/PATH resolution behaviour. An absolute codex.cmd removes
 * that environmental difference while preserving the normal bare command when
 * no known shim exists.
 *
 * @param {string} command
 * @param {boolean} isExplicitCommand
 * @param {Record<string, string>} env
 * @param {typeof platform} adapter
 * @param {(command: string, env: Record<string, string>) => string | null} resolveCodexPath
 * @returns {string}
 */
function resolvePtyCommand(command, isExplicitCommand, env, adapter, resolveCodexPath) {
  if (!isExplicitCommand || adapter.name !== 'win32' || !isCodexCommand(command)) {
    return command
  }

  return resolveCodexPath(command, env) ?? command
}

/**
 * Wrap an explicit CLI command so the OS can actually find and launch it.
 *
 * - macOS: GUI apps inherit a reduced environment from LaunchServices, so we run
 *   through the user's interactive login shell to mirror Terminal.app and load
 *   version-manager setup from the shell configuration.
 * - Windows: `node-pty` spawns via `CreateProcess`, which does NOT honour
 *   `PATHEXT` or search the way a shell does — so a bare `claude` (installed as
 *   `claude.cmd`) fails with "Cannot create process, error code: 2". Launching
 *   through `cmd.exe /c` lets the shell resolve the `.cmd`/`.exe`/`.ps1` shim and
 *   the full PATH, exactly like typing the command in a real terminal.
 * - Linux: the binary is on PATH as-is, so the command runs directly.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {Record<string, string>} env
 * @param {typeof platform} [adapter]
 * @param {boolean} [keepShellOpen] - Keep an interactive shell alive after the
 *   command exits, instead of letting the PTY close with it.
 * @returns {{ command: string, args: string[] }}
 */
function createPtyLaunchSpec(command, args, env, adapter = platform, keepShellOpen = false, launchOptions = {}) {
  if (adapter.name === 'darwin') {
    const shell = adapter.getDefaultShell(env)
    const { before, wrapper, copies } = undoRcFiles(shell, launchOptions.unset, launchOptions.account)
    Object.assign(env, copies)
    const commandLine = wrapper + [command, ...args]
      .map((value) => adapter.escapeArg(String(value)))
      .join(' ')

    // `exec` replaces the shell with the command, so the PTY dies the moment
    // the command does. A run-a-file session must outlive it: drop the `exec`
    // and hand control back to an interactive shell in the same cwd, so the
    // user can read the output and keep working.
    return {
      command: shell,
      args: keepShellOpen
        ? ['-l', '-i', '-c', `${before}${commandLine}; exec ${adapter.escapeArg(shell)} -i`]
        : ['-l', '-i', '-c', `${before}exec ${commandLine}`],
    }
  }

  if (adapter.name === 'win32') {
    const powerShellLaunch = createWindowsPowerShellScriptLaunch(command, args, env, adapter, keepShellOpen, launchOptions)
    if (powerShellLaunch) {
      return powerShellLaunch
    }

    // cmd.exe resolves PATHEXT (.com/.exe/.bat/.cmd — not .ps1, which is
    // handled above) and searches PATH; `/d /s /c`
    // skips AutoRun and runs the command that follows. Passed as separate argv
    // entries (not pre-joined into one string) so node-pty's own Windows
    // command-line builder — which already quotes each argument correctly for
    // CreateProcess/ConPTY — does the joining, instead of risking a second,
    // divergent round of escaping here.
    //
    // `/k` instead of `/c` for run-a-file sessions: `/c` exits as soon as the
    // command finishes, closing the PTY before the user can read the output or
    // type anything — the "the file doesn't open" report on Windows. `/k`
    // leaves the same cmd.exe interactive in the file's directory.
    // CMD's `/c` parser does not safely execute a quoted first token when it
    // is supplied as the command itself. `call` is CMD's built-in dispatcher:
    // with it, node-pty can continue passing the path and every argument as
    // individual argv values, while CMD correctly executes a `.cmd` shim such
    // as `C:\\Users\\Pessoa Exemplo\\...\\claude.cmd`. Do not use the common
    // extra-outer-quotes form here: under ConPTY it becomes part of the command
    // name and produces "O caminho da rede nÃ£o foi encontrado".
    const usesCallDispatcher = /\s/.test(String(command))
    // Caminho absoluto, não `cmd.exe` solto: o node-pty devolve "File not
    // found: " vazio quando o nome existe na pasta atual do processo (app
    // aberto no login costuma nascer no System32). Ver `getCmdPath`.
    const cmdPath = typeof adapter.getCmdPath === 'function'
      ? adapter.getCmdPath(env, launchOptions.exists)
      : 'cmd.exe'

    return {
      command: cmdPath,
      args: [
        '/d',
        '/s',
        keepShellOpen ? '/k' : '/c',
        ...(usesCallDispatcher ? ['call'] : []),
        command,
        ...args,
      ],
    }
  }

  if (keepShellOpen) {
    // Same reasoning as the darwin branch, without the login-shell wrapper:
    // on Linux the command is on PATH as-is, so we only need a shell to stay
    // behind once it exits.
    const shell = adapter.getDefaultShell(env)
    const commandLine = [command, ...args]
      .map((value) => adapter.escapeArg(String(value)))
      .join(' ')

    return {
      command: shell,
      args: ['-i', '-c', `${commandLine}; exec ${adapter.escapeArg(shell)} -i`],
    }
  }

  return { command, args }
}

/**
 * O que pôr na linha do shell de login do macOS para o `.zprofile`/`.zshrc`, relidos pelo `-l`,
 * não desfazerem a conta: as credenciais que o app tirou saem de novo, e a pasta (ou a chave) da
 * conta volta ao valor do perfil.
 *
 * @param {string} shell
 * @param {string[]} [names] - Nomes fixos da política de contas, nunca texto de fora.
 * @param {Record<string, string>} [account] - Variáveis do perfil da conta.
 * @returns {{ before: string, wrapper: string, copies: Record<string, string> }} `before` abre a
 * linha, `wrapper` vai antes do comando e `copies` entra no ambiente do processo.
 */
function undoRcFiles(shell, names = [], account = {}) {
  const fish = /(^|\/)fish$/.test(shell)
  // O valor volta de uma cópia no ambiente, apagada antes da CLI: escrita na linha, uma chave
  // apareceria na lista de processos.
  const copies = {}
  let restore = ''
  for (const [name, value] of Object.entries(account)) {
    const copy = `FELIXO_CONTA_${name}`
    copies[copy] = value
    restore += fish ? `set -gx ${name} "$${copy}"; set -e ${copy}; ` : `export ${name}="$${copy}"; unset ${copy}; `
  }
  if (names.length === 0) return { before: restore, wrapper: '', copies }
  // O fish não tem `unset`, e o `set -e` dele apagaria para sempre uma variável universal da pessoa.
  if (fish) return { before: restore, wrapper: `env ${names.map((name) => `-u ${name}`).join(' ')} `, copies }
  return { before: `unset ${names.join(' ')}; ${restore}`, wrapper: '', copies }
}

/**
 * Lançamento de um comando que, no Windows, só existe como `.ps1`.
 *
 * O `cmd.exe` não roda `.ps1` (o PATHEXT padrão não inclui `.PS1`), então um
 * Openia instalado só como `openia.ps1` abria o terminal com "não é
 * reconhecido". O PowerShell roda o script com `-File`. Só entra quando o nome
 * resolve para um `.ps1` — e `resolveCommandPath` só escolhe `.ps1` quando
 * nada que o `cmd.exe` execute existe no PATH —, então todo comando que já
 * funcionava continua indo pelo `cmd.exe` como antes.
 *
 * @returns {{ command: string, args: string[] } | null}
 */
function createWindowsPowerShellScriptLaunch(command, args, env, adapter, keepShellOpen, { resolvePath = resolveCommandPath, exists } = {}) {
  if (typeof adapter.isPowerShellScript !== 'function' || typeof adapter.createPowerShellScriptLaunch !== 'function') {
    return null
  }

  const raw = String(command)
  // Nome solto ("openia" ou "openia.ps1") é procurado no PATH do terminal;
  // caminho explícito é usado como veio.
  const candidate = /[\\/]/.test(raw) ? raw : resolvePath(raw, env, { platform: 'win32', exists })
  if (!candidate || !adapter.isPowerShellScript(candidate)) {
    return null
  }

  return adapter.createPowerShellScriptLaunch(candidate, args.map(String), env, {
    interactive: true,
    keepOpen: keepShellOpen,
    exists,
  })
}

/** Mesma regra de "tem conta" da validação: string não vazia. */
function hasSelectedAccount(accountId) {
  return typeof accountId === 'string' && accountId.trim() !== ''
}

/** Conta como a sessão a guarda: id aparado, ou `null` no login do sistema. */
function normalizeSessionAccountId(accountId) {
  return hasSelectedAccount(accountId) ? accountId.trim() : null
}

function normalizeAccountMode(mode) {
  return PTY_ACCOUNT_MODES.includes(mode) ? mode : DEFAULT_PTY_ACCOUNT_MODE
}

function createAccountMismatchError() {
  const error = new Error(
    'A sessão viva deste bloco está em outra conta. Reinicie o terminal para abri-lo na conta do bloco.',
  )
  error.code = PTY_SESSION_ACCOUNT_MISMATCH
  return error
}

/**
 * Clamp a terminal dimension to a sane positive integer.
 *
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function normalizeDimension(value, fallback) {
  const numeric = Number(value)

  if (!Number.isFinite(numeric) || numeric < 1) {
    return fallback
  }

  return Math.floor(numeric)
}

/**
 * A PTY needs a persistent shell, unlike one-shot shell command execution.
 * On Windows start it without AutoRun/profile scripts, which can emit startup
 * errors or immediately exit before the user has a usable terminal.
 *
 * @param {string} command
 * @param {typeof platform} adapter
 * @returns {string[]}
 */
function getDefaultPtyShellArgs(command, adapter) {
  if (adapter.name !== 'win32') {
    return []
  }

  if (typeof adapter.getShellArgs === 'function') {
    return adapter.getShellArgs(command)
  }

  return /(?:powershell|pwsh)/i.test(command) ? ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass'] : ['/d']
}

/**
 * A canvas project can be moved or deleted after a terminal node is saved.
 * node-pty fails before the shell starts when cwd no longer exists, which is
 * especially opaque on Windows (the pane only shows "path not found").
 * Starting in the user's home keeps the terminal usable and lets the user
 * navigate to the project again.
 *
 * @param {unknown} requested
 * @returns {string}
 */

/** MAX_PATH clássico do Windows. Acima disto, WinAPIs sem o prefixo `\\?\` recusam o caminho. */
const WIN32_MAX_PATH = 260

/**
 * Distingue a falha real de path longo (medida ao vivo: `error code: 267`,
 * `ERROR_DIRECTORY`, vindo do `WindowsPtyAgent` nativo) de qualquer outra
 * falha de spawn — sem essa distinção, um cwd comprido por coincidência
 * junto de um erro não relacionado geraria um aviso enganoso.
 *
 * @param {unknown} error
 * @param {string} cwd
 * @param {string} platformName
 * @returns {boolean}
 */
function isWindowsLongPathFailure(error, cwd, platformName) {
  if (platformName !== 'win32' || typeof cwd !== 'string' || cwd.length < WIN32_MAX_PATH) {
    return false
  }
  const message = error instanceof Error ? error.message : String(error)
  return /error code:\s*267\b/i.test(message) || /ERROR_DIRECTORY/i.test(message)
}

function resolveWorkingDirectory(requested) {
  const fallback = os.homedir()
  if (typeof requested !== 'string' || !requested.trim()) {
    return fallback
  }

  try {
    return fs.statSync(requested).isDirectory() ? requested : fallback
  } catch {
    return fallback
  }
}

/**
 * Locate the Windows Codex shim without invoking a shell. This covers PATH
 * entries plus the npm global directory used by the standard Windows install.
 *
 * @param {string} command
 * @param {Record<string, string>} env
 * @param {(candidate: string) => boolean} [exists]
 * @returns {string | null}
 */
function resolveWindowsCodexPath(command, env, exists = fs.existsSync) {
  if (!isCodexCommand(command)) {
    return null
  }

  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path')
  const pathEntries = String(pathKey ? env[pathKey] : '')
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
  const home = env.USERPROFILE || env.HOME || os.homedir()
  const knownDirectories = [
    ...pathEntries,
    env.APPDATA ? path.win32.join(env.APPDATA, 'npm') : null,
    env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'npm') : null,
    home ? path.win32.join(home, 'AppData', 'Roaming', 'npm') : null,
  ].filter(Boolean)
  const commandName = path.win32.basename(command).replace(/\.(?:cmd|exe|bat|ps1)$/i, '')

  for (const directory of [...new Set(knownDirectories)]) {
    for (const extension of ['.cmd', '.exe', '.bat', '.ps1', '']) {
      const candidate = path.win32.join(directory, `${commandName}${extension}`)
      try {
        if (exists(candidate)) {
          return candidate
        }
      } catch {
        continue
      }
    }
  }

  return null
}

/**
 * O TUI do Codex sobe um daemon com socket em `<CODEX_HOME>/app-server-control/
 * app-server-control.sock` (43 caracteres além da pasta). O caminho de um socket
 * AF_UNIX cabe em 107 bytes no Windows e no Linux e em 103 no macOS; a pasta de
 * perfil de uma conta do app passa disso, e o bloco nem abre ("path must be
 * shorter than SUN_LEN"). Medido no Windows com o Codex 0.171.0-alpha.12:
 * 64 caracteres abrem, 65 falham; com `--no-daemon` abrem com 156. A pasta de
 * conta sempre passa do limite, então o que poupa a CLI antiga é a versão: a
 * flag existe desde a 0.156.0, e a 0.155.0 recusa o argumento e nem abre
 * (medido no Linux, macOS e Windows em 22/12/2026).
 * shortcut: o limite é o menor entre os sistemas (macOS); com 100 caracteres e sem
 * a flag, a 0.171.0 e a 0.179.0 abriram nas máquinas do GitHub, então ela fica
 * por segurança onde o SUN_LEN já foi visto.
 *
 * O daemon também nasce com o ambiente do primeiro terminal e atende os seguintes. Um terminal com
 * segredo próprio no ambiente fica fora dele: medido na 0.180.0 (macOS e Linux), a chave do Notion de
 * uma task ia para o `shell_snapshots` de todo Codex aberto depois, e a segunda task usava a da primeira.
 */
const CODEX_DAEMON_SOCKET_SUFFIX = 43
const CODEX_MIN_SOCKET_PATH_LIMIT = 103

/**
 * @param {string} command
 * @param {Record<string, string> | undefined} accountEnv - Ambiente da conta (só ele traz o CODEX_HOME do perfil).
 * @param {string[]} args
 * @param {string | null} [version] - Versão lida do Codex; sem ela, vale a CLI atual.
 * @param {boolean} [hasSecret] - O ambiente deste terminal leva um segredo só dele.
 * @returns {string[]}
 */
function codexNoDaemonArgs(command, accountEnv, args, version, hasSecret = false) {
  const home = accountEnv?.CODEX_HOME
  const longHome = typeof home === 'string' && home.length + CODEX_DAEMON_SOCKET_SUFFIX > CODEX_MIN_SOCKET_PATH_LIMIT
  if (!isCodexCommand(command) || !(hasSecret || longHome)) return []
  if (Number(/^0\.(\d+)/.exec(version ?? '')?.[1]) < 156) return []
  return args.includes('--no-daemon') ? [] : ['--no-daemon']
}

function isOpenCodeCommand(command) {
  return /^opencode(\.exe|\.cmd)?$/i.test(String(command ?? ''))
}

/**
 * O OpenCode 2 divide um serviço em segundo plano entre todos os terminais, com
 * o ambiente de quem o abriu primeiro: o `felixo`, o GitHub e o Notion deste
 * bloco não chegariam às ferramentas dele. `--standalone` dá um servidor por
 * bloco. A 1.x é estrita e recusa `--standalone` e `--auto` (e já libera tudo
 * por padrão), então sem uma versão 2+ lida nenhuma das duas sai.
 *
 * @param {string} command
 * @param {string | null | undefined} version
 * @param {string[]} args
 * @returns {string[]}
 */
function openCodeArgs(command, version, args) {
  // Subcomando (`opencode run`, `opencode upgrade`) fica como veio.
  if (!isOpenCodeCommand(command) || args.some((arg) => !String(arg).startsWith('-'))) return args
  const rest = args.filter((arg) => arg !== '--standalone' && arg !== '--auto')
  if (!(Number.parseInt(version ?? '', 10) >= 2)) return rest
  return ['--standalone', ...(args.includes('--auto') ? ['--auto'] : []), ...rest]
}

function isCodexCommand(command) {
  return path.win32
    .basename(String(command ?? ''))
    .replace(/\.(?:cmd|exe|bat|ps1)$/i, '')
    .toLowerCase() === 'codex'
}

/**
 * Código de saída do `openia run` quando o OpenRouter recusa a chave (Openia
 * 0.2.0, o mesmo da autenticação do `openia image`). O renderer usa o mesmo
 * número para a faixa do bloco (`openia-key-refused-banner.ts`).
 */
const OPENIA_CHAVE_RECUSADA = 3

/**
 * O `openia run` recusou a chave antes de lançar a ferramenta? É a resposta do
 * Openia, como a recusa de uma retomada: sai em ~0,5 s, abaixo da saída
 * precoce, e o retry sem argumentos abriria o menu interativo do Openia no
 * lugar da mensagem — e o shell de emergência esconderia o código 3.
 */
function isOpeniaKeyRefusal(command, args, exitCode) {
  return (
    exitCode === OPENIA_CHAVE_RECUSADA &&
    Array.isArray(args) &&
    args[0] === 'run' &&
    path.win32
      .basename(String(command ?? ''))
      .replace(/\.(?:cmd|exe|bat|ps1)$/i, '')
      .toLowerCase() === 'openia'
  )
}

/** O comando é o Gemini CLI (o `gemini.cmd` do npm no Windows incluído)? */
function isGeminiCommand(command) {
  return path.win32
    .basename(String(command ?? ''))
    .replace(/\.(?:cmd|exe|bat|ps1)$/i, '')
    .toLowerCase() === 'gemini'
}

/** O comando é o Claude Code? A variável de tela clássica só existe nele. */
function isClaudeCommandName(command) {
  if (typeof command !== 'string') return false
  const name = command.replace(/\\/g, '/').split('/').pop() || ''
  return /^claude(\.exe|\.cmd)?$/i.test(name)
}

/**
 * A conversa que um spawn retoma pelo ID, no formato que o renderer monta
 * (`buildAgentResumeArgs` em agent-session.ts): Codex `resume …args <id>`,
 * com o ID no fim, e Claude e Gemini `--resume <id> …args`. O ID passa pela
 * mesma regra do renderer; fora dela (`codex resume --last`, `claude
 * --resume` sem ID, `gemini --resume latest` ou um índice, que não apontam
 * uma conversa fixa) não há conversa conhecida e a descoberta segue como num
 * terminal novo.
 *
 * O comando pode vir como caminho (o Codex resolvido no Windows), por isso a
 * comparação é pelo nome do executável.
 *
 * @param {string} command
 * @param {string[]} args
 * @returns {{ provider: 'codex' | 'claude' | 'gemini', sessionId: string } | null}
 */
function resolveResumeTarget(command, args) {
  if (!Array.isArray(args) || args.length < 2) return null
  if (isCodexCommand(command) && args[0] === 'resume') {
    const sessionId = args[args.length - 1]
    return isSafeSessionId(sessionId) ? { provider: 'codex', sessionId } : null
  }
  const provider = isClaudeCommandName(command) ? 'claude' : isGeminiCommand(command) ? 'gemini' : null
  if (provider && args[0] === '--resume') {
    const sessionId = args[1]
    return isSafeSessionId(sessionId) ? { provider, sessionId } : null
  }
  return null
}

/**
 * Referência de uma retomada por ID, no mesmo formato da que a descoberta
 * entrega: a pasta é a efetiva do PTY e a conta do processo vai carimbada do
 * mesmo jeito (retomar em outra conta abriria o histórico de uma conta na
 * cobrança de outra). Sem conta = login do sistema, sem o campo.
 *
 * @param {{ provider: 'codex' | 'claude' | 'gemini', sessionId: string }} target
 * @param {string} cwd
 * @param {string | null} accountId
 * @param {number} capturedAt
 */
function createResumeAgentSession({ provider, sessionId }, cwd, accountId, capturedAt) {
  return {
    version: 1,
    provider,
    sessionId,
    cwd,
    capturedAt,
    source: 'resume-args',
    ...(accountId ? { accountId } : {}),
  }
}

/**
 * A entrada envia uma mensagem? Só o CR (o Enter do xterm) envia: o LF puro é
 * o Shift+Enter do bloco (nova linha, sem enviar), e o que vem dentro do
 * bracketed paste é texto colado, mesmo com CR. A colagem pode chegar partida
 * em mais de uma escrita, então quem chama guarda se ela ficou aberta.
 *
 * @param {string} input
 * @param {boolean} inPaste - Havia colagem aberta antes desta entrada.
 * @returns {{ submitted: boolean, inPaste: boolean }}
 */
function scanSubmittedInput(input, inPaste) {
  let submitted = false
  let open = Boolean(inPaste)
  let index = 0
  while (index < input.length) {
    if (open) {
      const end = input.indexOf(BRACKETED_PASTE_END, index)
      if (end === -1) break
      open = false
      index = end + BRACKETED_PASTE_END.length
      continue
    }
    const start = input.indexOf(BRACKETED_PASTE_START, index)
    const typed = start === -1 ? input.slice(index) : input.slice(index, start)
    if (typed.includes('\r')) submitted = true
    if (start === -1) break
    open = true
    index = start + BRACKETED_PASTE_START.length
  }
  return { submitted, inPaste: open }
}

module.exports = {
  PtyProcessManager,
  AGENT_SESSION_DISCOVERY_MAX_REARMS,
  AGENT_SESSION_DISCOVERY_WINDOW_MS,
  MAX_REPLAY_BUFFER_CHARS,
  PTY_ACCOUNT_MODES,
  PTY_SESSION_ACCOUNT_MISMATCH,
  isClaudeCommandName,
  scanSubmittedInput,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  WIN32_MAX_PATH,
  codexNoDaemonArgs,
  isOpenCodeCommand,
  openCodeArgs,
  createPtyLaunchSpec,
  undoRcFiles,
  getDefaultPtyShellArgs,
  isWindowsLongPathFailure,
  resolvePtyCommand,
  resolveWorkingDirectory,
  resolveWindowsCodexPath,
}
