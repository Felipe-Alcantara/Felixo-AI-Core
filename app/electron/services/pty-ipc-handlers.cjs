/**
 * @module pty-ipc-handlers
 * IPC bridge for interactive PTY terminal sessions.
 *
 * Wires the renderer (xterm.js views) to {@link module:pty-process-manager}.
 * Raw PTY bytes are streamed to the renderer via `pty:data`; exits via
 * `pty:exit`. Keystrokes, resizes and lifecycle come back through invokable
 * `pty:*` channels. This path is deliberately separate from the JSONL `cli:*`
 * orchestration path — here we never parse output, we just move bytes.
 *
 * Nota (28/09/2026) — exceção medida: o processo principal passou a LER a
 * saída dos terminais de agente, para a vigia de falha por conta
 * (`accounts/account-output-watcher.cjs`, criada pelo `PtyProcessManager`)
 * reconhecer limite, login e crédito da CLI. Os bytes continuam indo ao
 * renderer sem mudança e antes da vigia; por pedaço ela só marca "há texto
 * novo", e a leitura é uma varredura adiada da cauda de 4 KiB. O custo por
 * pedaço e o da varredura têm teto no `--check` de
 * `scripts/pty-output-path-benchmark.cjs` (variante `atual+vigia`).
 */

const { ipcMain } = require('electron')
const { toErrorResult } = require('./ipc-result.cjs')
const {
  PTY_ACCOUNT_MODES,
  PTY_SESSION_ACCOUNT_MISMATCH,
  PtyProcessManager,
  scanSubmittedInput,
  isOpenCodeCommand,
} = require('./pty-process-manager.cjs')
const { validatePtyAccountSelection } = require('./pty-account-validation.cjs')
const { createPtyDataBatcher } = require('./pty-data-batcher.cjs')
const { codexLaunchGate } = require('./codex-launch-gate.cjs')
const { readClaudeConversation } = require('./claude-conversation-transcript.cjs')

/** Código do `pty:spawn` quando o ticket da cadeia não vale (contrato `account-chain.ts`). */
const CHAIN_TICKET_REFUSED = 'CHAIN_TICKET_REFUSED'
/** Código do `pty:spawn` fechado (`pty:kill`) enquanto esperava a vez do Codex. */
const PTY_SPAWN_CANCELLED = 'PTY_SPAWN_CANCELLED'
/** Código do `pty:spawn` recusado porque a CLI do app está incompleta (o reparo já começou). */
const CLI_INCOMPLETE = 'CLI_INCOMPLETE'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Motivo pt-BR de cada recusa do serviço da cadeia (`beginTicketSpawn`). */
const CHAIN_TICKET_MESSAGES = Object.freeze({
  TICKET_INVALID: 'O ticket da cadeia de contas é inválido.',
  TICKET_NOT_FOUND: 'O ticket da cadeia de contas não existe.',
  TICKET_EXPIRED: 'A confirmação da troca venceu; confirme de novo.',
  TICKET_NOT_CONFIRMED: 'A troca de conta ainda não foi confirmada.',
  TICKET_ACCOUNT_MISMATCH: 'A troca foi confirmada para outra conta.',
  TICKET_USED: 'Esta troca já abriu outro bloco.',
  TICKET_IN_USE: 'Esta troca já está abrindo outro bloco.',
  UNAVAILABLE: 'A cadeia de contas não está disponível para abrir este bloco.',
})

/** Marcador que o bloco do Claude põe nos argumentos quando o "Modo fast" está marcado (agent-launch-options.ts). */
const CLAUDE_FAST_FLAG = '--felixo-claude-fast'

function refuseChainTicket(reason) {
  return {
    ok: false,
    code: CHAIN_TICKET_REFUSED,
    message: CHAIN_TICKET_MESSAGES[reason] ?? CHAIN_TICKET_MESSAGES.TICKET_INVALID,
  }
}

/**
 * @param {() => (import('electron').BrowserWindow | null)} getMainWindow
 * @param {object} [dependencies]
 * @param {PtyProcessManager} [dependencies.manager] - Injectable for tests.
 * @param {(accountId: string, providerId: string) => {ok: boolean, message?: string}} [dependencies.validateAccount]
 * @param {(sessionId: string) => void} [dependencies.onSessionExit] - Avisado quando o processo da sessão sai.
 * @param {{ begin: Function, finish: Function, lineage?: Function } | null} [dependencies.chainTickets] - `beginTicketSpawn`/`finishTicketSpawn`/`lineageForSession` do serviço da cadeia.
 * @param {{ snapshot: () => Promise<Record<string, string | null>> }} [dependencies.cliVersions] - Versão de cada CLI de agente (`agent-cli-versions.cjs`).
 * @param {(request: { command: string, accountId: string | null }) => boolean} [dependencies.fastModeRequested] - O padrão do app pede o modo fast neste terminal?
 * @param {(request: { accountId?: string }) => Promise<boolean>} [dependencies.confirmFastMode] - Pergunta ao usuário (aviso de crédito pago).
 * @param {{ check: Function } | null} [dependencies.cliHealthGate] - `pty-cli-health-gate.cjs`.
 * @param {{ pending: () => Promise<unknown> | null, survivors: () => string[], keepsSessions: () => boolean } | null} [dependencies.service] - `pty-host-keeper.cjs`.
 * @returns {{ manager: PtyProcessManager, dispose: (options?: { keepService?: boolean }) => void }}
 */
function registerPtyIpcHandlers(getMainWindow, dependencies = {}) {
  const manager = dependencies.manager ?? new PtyProcessManager()

  const send = (channel, payload) => {
    const window = getMainWindow()

    if (window && !window.isDestroyed()) {
      window.webContents.send(channel, payload)
    }
  }
  // `pty:data` sai em lote (`pty-data-batcher.cjs`); o preload desdobra.
  const batcher = dependencies.batcher ?? createPtyDataBatcher({ send: (batch) => send('pty:data', batch) })
  // A vez de cada perfil do Codex (compartilhada com o painel); `null` desliga.
  const launchGate = dependencies.codexLaunchGate === undefined ? codexLaunchGate : dependencies.codexLaunchGate
  /** Aberturas do Codex esperando a vez; o `pty:kill` e o `dispose` as cancelam. */
  const waitingSpawns = new Map()
  // Registro de sessões (opcional): nunca pode atrapalhar o terminal.
  const sessionSubmitPaste = new Map()
  const closing = new Set()
  const sessionLog = (fn) => {
    if (!dependencies.sessionLog) return
    try {
      fn()
    } catch (error) {
      console.error('[felixo] falha ao gravar o registro de sessões:', error instanceof Error ? error.message : error)
    }
  }

  // Na abertura, o que continuou vivo no serviço de terminais é adotado antes de
  // abrir ou fechar qualquer terminal: senão o bloco ganharia um segundo agente.
  const afterAdoption = (handler) => (event, params) => {
    const pending = dependencies.service?.pending()
    return pending ? pending.then(() => handler(event, params)) : handler(event, params)
  }

  ipcMain.handle('pty:survivors', afterAdoption(() => ({ ok: true, sessionIds: dependencies.service?.survivors() ?? [] })))

  // Modo texto: quem está de pé, sem abrir um xterm por agente para descobrir.
  ipcMain.handle('pty:live-sessions', afterAdoption(() => ({
    ok: true,
    sessions: (manager.listarSessoesVivas?.() ?? []).map(({ sessionId, lastOutputAt, agentSession }) => ({
      sessionId,
      lastOutputAt,
      ...(agentSession ? { agentSession } : {}),
    })),
  })))

  ipcMain.handle('pty:spawn', afterAdoption((_event, received = {}) => {
    // "Modo fast" marcado no bloco do Claude chega como marcador nos argumentos: sai aqui e vira um pedido.
    const askedByAgent = Array.isArray(received.args) && received.args.includes(CLAUDE_FAST_FLAG)
    const params = askedByAgent ? { ...received, args: received.args.filter((arg) => arg !== CLAUDE_FAST_FLAG) } : received
    // Modo fast cobra crédito pago: pergunta a cada terminal Claude novo em que o bloco ou o padrão do app o pede.
    // Sem pergunta possível ou sem "sim", o terminal abre sem o fast.
    const reattach = Boolean(params.reuseExisting && manager.has?.(params.sessionId))
    const wantsFast = !reattach && typeof params.command === 'string' && dependencies.fastModeRequested?.({
      command: params.command,
      accountId: typeof params.accountId === 'string' ? params.accountId : null,
      askedByAgent,
    }) === true
    if (!wantsFast) return spawnTerminal(params, false, askedByAgent)
    return Promise.resolve()
      .then(() => dependencies.confirmFastMode?.({ accountId: params.accountId }))
      .then((confirmed) => confirmed === true, () => false)
      .then((confirmed) => spawnTerminal(params, confirmed, askedByAgent))
  }))

  function spawnTerminal(params, fastModeConfirmed, fastModeByAgent) {
    try {
      const sessionId = requireSessionId(params.sessionId)
      const accountValidation = validatePtyAccountSelection({
        accountId: params.accountId,
        providerId: params.providerId,
        command: params.command,
        validateAccount: dependencies.validateAccount,
      })

      if (!accountValidation.ok) {
        return accountValidation
      }

      const accountMode = parseAccountMode(params.accountMode, params.accountId)
      if (!accountMode.ok) {
        return accountMode
      }

      // A troca da cadeia só abre o bloco novo com o ticket que o `confirm`
      // devolveu (§4.1): uso único, só para a conta confirmada. Sem ticket é
      // o spawn comum na conta pedida (conferida acima por validateAccount):
      // é assim que um bloco da cadeia reabre no reinício, no "Reiniciar" e
      // no reanexo depois de recarregar a janela; reanexar a um processo vivo
      // de outra conta continua barrado pelo gerenciador.
      const ticket = beginChainTicket(params, sessionId, accountMode.value)
      if (!ticket.ok) {
        return ticket
      }

      const reused = Boolean(params.reuseExisting && manager.has?.(sessionId))
      // O replay do reanexo já contém o que estava no lote: mandar os dois
      // duplicaria o fim da saída no xterm novo.
      if (reused) {
        batcher.discard(sessionId)
      }

      // CLI incompleta: o terminal não abre (o erro cru do sistema não ajuda) e
      // o reparo começa; a do sistema só ganha um aviso no terminal.
      const health = reused ? null : checkCliHealth(params, accountValidation)
      if (health?.block) {
        finishChainTicket(ticket, sessionId, false)
        return { ok: false, code: CLI_INCOMPLETE, message: health.message }
      }

      const open = () => {
        // Antes do processo: a saída dele vem depois do aviso, nunca por cima.
        if (health?.warn) {
          batcher.push(sessionId, `\r\n\x1b[33m[Felixo] ${health.message}\x1b[0m\r\n`)
        }
        try {
          spawnSession(sessionId, params, accountValidation, accountMode, ticket.lineageId, fastModeConfirmed, fastModeByAgent)
          if (!reused) {
            sessionLog(() => dependencies.sessionLog.start({
              sessionId,
              command: params.command,
              args: params.args,
              cwd: params.cwd,
              accountId: params.accountId,
              providerId: accountValidation.providerId,
              responsible: params.responsible,
            }))
          }
        } catch (error) {
          finishChainTicket(ticket, sessionId, false)
          throw error
        }
        finishChainTicket(ticket, sessionId, true)

        // No reanexo, o renderer só recebe a cauda do replay: avisa quando o
        // começo ficou só no arquivo em disco ("carregar mais" da gaveta).
        const replayTruncated = reused && manager.replayTruncated?.(sessionId) === true
        return {
          ok: true,
          sessionId,
          ...(reused ? { reused: true } : {}),
          ...(replayTruncated ? { replayTruncated: true } : {}),
        }
      }

      // Codex aberto logo depois de outro do mesmo perfil espera a vez: o
      // anterior renova o token velho e grava o auth.json antes de este o ler
      // (`codex-launch-gate.cjs`). O reanexo não abre processo e não espera.
      const profile = reused || !launchGate
        ? null
        : manager.codexProfileFor?.({ command: params.command, accountId: params.accountId, providerId: accountValidation.providerId })
      const waitMs = profile ? launchGate.reserve(profile) : 0
      // As flags do OpenCode dependem da versão (`openCodeArgs`): um bloco
      // restaurado na abertura do app espera ela ser lida.
      const versionRead = !reused && isOpenCodeCommand(params.command) ? dependencies.cliVersions?.get?.('opencode') : null
      if (waitMs <= 0 && !versionRead) {
        return open()
      }
      const waiting = { cancelled: false }
      const previous = waitingSpawns.get(sessionId)
      if (previous) previous.cancelled = true
      waitingSpawns.set(sessionId, waiting)
      const waited = waitMs > 0 ? new Promise((resolve) => setTimeout(resolve, waitMs)) : null
      // Sem versão lida o OpenCode abre sem as flags, o que serve a qualquer versão.
      return Promise.all([waited, versionRead?.catch(() => null)])
        .then(() => {
          if (waitingSpawns.get(sessionId) === waiting) waitingSpawns.delete(sessionId)
          if (waiting.cancelled) {
            finishChainTicket(ticket, sessionId, false)
            return { ok: false, code: PTY_SPAWN_CANCELLED, message: 'O terminal foi fechado antes de abrir.' }
          }
          return open()
        })
        .catch(spawnErrorResult)
    } catch (error) {
      return spawnErrorResult(error)
    }
  }

  function checkCliHealth(params, accountValidation) {
    if (!params.command || !dependencies.cliHealthGate) return null
    try {
      return dependencies.cliHealthGate.check({ command: params.command, providerId: accountValidation.providerId })
    } catch {
      // A conferência é um aviso; nunca impede o terminal de abrir.
      return null
    }
  }

  function spawnErrorResult(error) {
    const result = toErrorResult(error, 'Nao foi possivel iniciar o terminal.')
    // O código deixa o renderer distinguir "a sessão viva é de outra conta"
    // de uma falha qualquer de spawn.
    return error?.code === PTY_SESSION_ACCOUNT_MISMATCH ? { ...result, code: error.code } : result
  }

  function beginChainTicket(params, sessionId, mode) {
    const hasTicket = params.chainTicket !== undefined && params.chainTicket !== null
    if (!hasTicket) {
      return { ok: true, ticket: null, lineageId: mode === 'chain' ? lineageFor(sessionId, params.accountId) : null }
    }
    if (typeof params.chainTicket !== 'string' || !UUID_PATTERN.test(params.chainTicket) || mode !== 'chain') {
      return refuseChainTicket('TICKET_INVALID')
    }
    const tickets = dependencies.chainTickets
    if (!tickets) {
      return refuseChainTicket('UNAVAILABLE')
    }
    const result = tickets.begin({ ticket: params.chainTicket, accountId: params.accountId, sessionId })
    if (!result?.ok) {
      return refuseChainTicket(result?.code)
    }
    return {
      ok: true,
      ticket: params.chainTicket,
      // Ticket já usado por esta mesma sessão (reload, reinício): spawn comum.
      pending: result.alreadySpawned !== true,
      lineageId: typeof result.lineageId === 'string' ? result.lineageId : null,
    }
  }

  /** Linhagem da troca que fez nascer esta sessão, na mesma conta; senão, nenhuma. */
  function lineageFor(sessionId, accountId) {
    try {
      const lineageId = dependencies.chainTickets?.lineage?.({ sessionId, accountId })
      return typeof lineageId === 'string' && lineageId ? lineageId : null
    } catch {
      // Sem a linhagem o bloco abre do mesmo jeito; a detecção começa uma nova.
      return null
    }
  }

  function finishChainTicket(ticket, sessionId, ok) {
    if (!ticket.ticket || !ticket.pending) {
      return
    }
    try {
      dependencies.chainTickets.finish({ ticket: ticket.ticket, sessionId, ok })
    } catch {
      // O registro é da cadeia; o terminal já nasceu (ou já falhou) de todo jeito.
    }
  }

  function spawnSession(sessionId, params, accountValidation, accountMode, lineageId, fastModeConfirmed = false, fastModeByAgent = false) {
    manager.spawn(sessionId, {
      command: params.command,
      args: params.args,
      cwd: params.cwd,
      cols: params.cols,
      rows: params.rows,
      reuseExisting: Boolean(params.reuseExisting),
      fallbackCommand: params.fallbackCommand,
      keepShellOpen: Boolean(params.keepShellOpen),
      // Só um booleano atravessa: o processo principal decide qual variável
      // isso vira, e só para o Claude Code (nunca ambiente arbitrário).
      classicScreen: params.classicScreen === true,
      // Vem só da confirmação do usuário no main, nunca dos parâmetros do renderer.
      fastModeConfirmed,
      fastModeByAgent,
      // Só ids do registro de MCP atravessam; comando, segredo e arquivo
      // saem do processo principal (mcp-injection.cjs).
      mcpIds: Array.isArray(params.mcpIds) ? params.mcpIds.filter((id) => typeof id === 'string') : undefined,
      confirmRisky: params.confirmRisky === true,
      systemRecipesOnly: params.systemRecipesOnly === true,
      // Id (nao segredo) da conexao Notion do app; o token sai do cofre no main.
      notionConnectionId: typeof params.notionConnectionId === 'string' ? params.notionConnectionId : undefined,
      // Só o id/'default'/'system' atravessa; o ambiente do GitHub sai no main.
      githubSessionChoice: typeof params.githubSessionChoice === 'string' ? params.githubSessionChoice : undefined,
      // Conta escolhida no configurador do agente; ausente = login do
      // sistema, que é o comportamento de antes desta feature.
      accountId: typeof params.accountId === 'string' ? params.accountId : undefined,
      providerId: accountValidation.providerId,
      // Nome do bloco: vira FELIXO_TERMINAL_ROLE, para `felixo revisao` dizer quem produziu.
      blockRole: typeof params.blockRole === 'string' ? params.blockRole : undefined,
      // Fixa (padrão) ou da cadeia de contas; só o enum atravessa.
      accountMode: accountMode.value,
      onData: (data) => batcher.push(sessionId, data),
      onExit: (event) => {
        // O fim nunca chega antes do último dado do lote.
        batcher.flush(sessionId)
        send('pty:exit', {
          sessionId,
          exitCode: event.exitCode,
          signal: event.signal,
        })
        sessionSubmitPaste.delete(sessionId)
        sessionLog(() => dependencies.sessionLog.end(sessionId, closing.delete(sessionId) ? 'killed' : 'exit'))
        // A cadeia de contas vence as propostas abertas desta sessão.
        try {
          dependencies.onSessionExit?.(sessionId)
        } catch {
          // Diagnóstico da cadeia não pode atrapalhar o fim do terminal.
        }
      },
      onSession: (reference) => {
        sessionLog(() => dependencies.sessionLog.setCliSession(sessionId, reference?.sessionId))
        send('pty:session', { ptySessionId: sessionId, ...reference })
      },
      // Linhagem da cadeia: só o bloco nascido de um ticket confirmado a tem.
      ...(lineageId ? { lineageId } : {}),
    })
  }

  ipcMain.handle('pty:write', async (_event, params = {}) => {
    try {
      const sessionId = requireSessionId(params.sessionId)
      // Entrada: a saída das próximas dezenas de ms (o eco) vai sem esperar o lote.
      batcher.noteInput(sessionId)
      let delivered = manager.write(sessionId, String(params.data ?? ''))
      // Só responde depois que a carga saiu de verdade. Texto grande vai
      // fatiado, e quem escreve precisa distinguir "aceito" de "entregue" —
      // senão confere a tela cedo demais e reescreve o que ainda estava saindo.
      if (delivered) {
        if (dependencies.sessionLog) {
          const data = String(params.data ?? '')
          const scan = scanSubmittedInput(data, sessionSubmitPaste.get(sessionId))
          sessionSubmitPaste.set(sessionId, scan.inPaste)
          // Só o tamanho e a identidade do prompt; o texto nunca chega ao registro.
          // `automatic`: Enter que o app aperta para aceitar uma tela da CLI, não é interação.
          if (scan.submitted && params.automatic !== true) {
            sessionLog(() => dependencies.sessionLog.interaction(sessionId, data.length, params.insertion))
          }
        }
        // A sessão pode acabar com o texto pela metade: aceito não é entregue.
        delivered = (await manager.aguardarEscritas?.(sessionId)) !== false
      }
      return { ok: true, delivered }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel enviar dados ao terminal.')
    }
  })

  ipcMain.handle('pty:resize', (_event, params = {}) => {
    try {
      const sessionId = requireSessionId(params.sessionId)
      const applied = manager.resize(sessionId, params.cols, params.rows)
      return { ok: true, applied }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel redimensionar o terminal.')
    }
  })

  ipcMain.handle('pty:kill', afterAdoption((_event, params = {}) => {
    try {
      const sessionId = requireSessionId(params.sessionId)
      // Fechado enquanto esperava a vez do Codex: não abre depois.
      const waiting = waitingSpawns.get(sessionId)
      if (waiting) {
        waiting.cancelled = true
        waitingSpawns.delete(sessionId)
      }
      batcher.flush(sessionId)
      batcher.forget(sessionId)
      if (manager.has?.(sessionId)) closing.add(sessionId)
      const killed = manager.kill(sessionId, { force: Boolean(params.force) })
      return { ok: true, killed }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel encerrar o terminal.')
    }
  }))

  // Conversas da pasta e da conta do bloco para "Escolher outra conversa":
  // ID, pasta, data e nome curto. O ID vai ao renderer porque é o que a
  // retomada usa, mas a interface nunca o mostra. Nada disto vai para log.
  ipcMain.handle('pty:list-sessions', async (_event, params = {}) => {
    try {
      const sessions = await manager.listAgentSessions?.({
        command: typeof params.command === 'string' ? params.command : undefined,
        cwd: typeof params.cwd === 'string' ? params.cwd : undefined,
        accountId: typeof params.accountId === 'string' ? params.accountId : undefined,
        providerId: typeof params.providerId === 'string' ? params.providerId : undefined,
      }) ?? { folder: [], account: [] }
      return { ok: true, ...sessions }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel listar as conversas.')
    }
  })

  // A conversa do Claude do arquivo da própria CLI, para a passagem e a troca de
  // conta (em tela cheia o xterm só tem a tela). Somente leitura; o texto ainda
  // passa pela redação de segredos antes de ir a outro terminal.
  ipcMain.handle('pty:read-conversation', async (_event, params = {}) => {
    try {
      const target = manager.getClaudeConversationTarget?.(requireSessionId(params.sessionId))
      const conversation = target
        ? await readClaudeConversation({ ...target, statuslineSessionsDir: dependencies.statuslineSessionsDir })
        : null
      return conversation ? { ok: true, ...conversation } : { ok: false }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel ler a conversa.')
    }
  })

  // Versão instalada de cada CLI de agente, para o plano de retomada do
  // canvas (ver `agent-cli-versions.cjs`). Sem o serviço, nada se sabe: o
  // renderer trata toda versão como desconhecida.
  ipcMain.handle('pty:cli-versions', async () => {
    try {
      const versions = dependencies.cliVersions ? await dependencies.cliVersions.snapshot() : {}
      return { ok: true, versions }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel ler a versao das CLIs.')
    }
  })

  // Controle de fluxo PTY↔xterm: o renderer pede pausa quando o xterm acumula
  // saída demais e retomada quando escoa (marcas d'água em
  // `terminal-flow-control.ts`). Só um booleano atravessa.
  ipcMain.handle('pty:flow', (_event, params = {}) => {
    try {
      const sessionId = requireSessionId(params.sessionId)
      const changed = manager.setFlowPaused?.(sessionId, params.paused === true) ?? false
      return { ok: true, changed }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel ajustar o fluxo do terminal.')
    }
  })

  // Página do arquivo em disco da saída, do fim para o começo: o renderer
  // passa o `start` da página que já tem como `before` da próxima.
  ipcMain.handle('pty:archive-read', async (_event, params = {}) => {
    try {
      const sessionId = requireSessionId(params.sessionId)
      const archive = manager.outputArchive
      if (!archive) {
        return { ok: false, message: 'O arquivo da saída dos terminais não está disponível.' }
      }
      const page = await archive.read(sessionId, {
        before: Number.isSafeInteger(params.before) && params.before >= 0 ? params.before : undefined,
        maxBytes: Number.isSafeInteger(params.maxBytes) && params.maxBytes > 0 ? params.maxBytes : undefined,
      })
      return { ok: true, ...page }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel ler o arquivo da saida do terminal.')
    }
  })

  // "Limpar o canvas" com a caixa marcada. O renderer chama depois de encerrar
  // os terminais: vivos, eles voltariam a escrever.
  ipcMain.handle('pty:archive-clear', async () => {
    try {
      const archive = manager.outputArchive
      if (!archive) {
        return { ok: false, message: 'O arquivo da saída dos terminais não está disponível.' }
      }
      await archive.clear()
      return { ok: true }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel apagar o historico salvo dos terminais.')
    }
  })

  const dispose = ({ keepService = Boolean(dependencies.service?.keepsSessions?.()) } = {}) => {
    // Antes de matar: o processo sai sem esperar promessa, e o último lote
    // (até 250 ms de saída) só chega ao disco se for gravado agora, síncrono.
    try {
      manager.outputArchive?.flushAllSync?.()
    } catch {
      // Melhor esforço no fechamento do app.
    }
    batcher.flushAll()
    // O app fecha: nada que esperava a vez do Codex abre depois.
    for (const waiting of waitingSpawns.values()) waiting.cancelled = true
    waitingSpawns.clear()
    // Atualização e reinício: o que vive no serviço segue, o resto encerra.
    if (keepService) manager.releaseService()
    manager.killAll({ force: true })
  }

  return { manager, dispose }
}

/**
 * Valida o formato do modo de conta pedido pelo renderer. Ausente vale
 * `pinned` (decidido no gerenciador); `chain` sem conta não existe, porque o
 * login do sistema não é membro da cadeia.
 *
 * @param {unknown} mode
 * @param {unknown} accountId
 * @returns {{ ok: true, value: 'pinned' | 'chain' | undefined } | { ok: false, message: string }}
 */
function parseAccountMode(mode, accountId) {
  if (mode === undefined || mode === null) {
    return { ok: true, value: undefined }
  }

  if (!PTY_ACCOUNT_MODES.includes(mode)) {
    return { ok: false, message: 'Modo de conta do terminal inválido.' }
  }

  if (mode === 'chain' && !(typeof accountId === 'string' && accountId.trim())) {
    return { ok: false, message: 'Um bloco da cadeia de contas precisa de uma conta.' }
  }

  return { ok: true, value: mode }
}

function requireSessionId(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.trim() === '') {
    throw new Error('sessionId is required.')
  }

  return sessionId
}

module.exports = {
  CHAIN_TICKET_REFUSED,
  CLI_INCOMPLETE,
  PTY_SPAWN_CANCELLED,
  parseAccountMode,
  registerPtyIpcHandlers,
  requireSessionId,
  // Reexportado a partir de ./ipc-result.cjs para não quebrar quem já importa
  // daqui (inclusive o teste deste módulo).
  toErrorResult,
}
