import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Terminal } from '@xterm/xterm'
import * as screenState from './terminal-screen-state'
import { CODEX_RELAUNCH_NEW_CONVERSATION_NOTICE, TerminalSessionStore } from './terminal-session-store'
import { isActionRequired } from './session-notifications'
import type { TerminalFixture } from './__fixtures__/terminal-output/replay-fixture'
import { closeLinkChooser, getLinkChooserState } from '../../shared/links/link-chooser-store'
import { createCatalogPromptInsertion, createManualPromptInsertion } from '../../shared/types/prompt-insertion'
import type { AgentResumeChoice, AgentResumeFailure, AgentSessionReference } from '../services/agent-session'
import { TERMINAL_URL_REGEX } from './terminal-url-regex'

/**
 * Entrega do texto inicial, exercitada contra a saída real de uma CLI.
 *
 * O arquivo do store nunca teve suíte porque depende de PTY — mas o que decide a
 * entrega não é o PTY, é o que está desenhado na tela. Aqui a ponte é falsa e a
 * tela é de verdade: o xterm do próprio store recebe os mesmos bytes que o
 * `claude --dangerously-skip-permissions` emite, com as mesmas etapas de boot,
 * e os testes olham o que o store escreve de volta.
 *
 * Os trechos abaixo foram capturados da CLI 2.1.227 num PTY real.
 */

/** Preâmbulo do boot: só sequências de escape, nada desenhado na tela ainda. */
const BOOT_ESCAPES = [
  '\x1b7\x1b[r\x1b8\x1b[?25h',
  '\x1b[?25l',
  '\x1b[?2004h\x1b[?1004h\x1b[?2031h',
  '\x1b[>0q\x1b[c',
  '\x1b[?1049h\x1b[2J\x1b[H\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h',
  '\x1b]0;Claude Code\x07',
].join('')

/** Aviso do modo yolo, que a CLI desenha antes do REPL. */
const BYPASS_WARNING = [
  '─'.repeat(60),
  '  WARNING: Claude Code running in Bypass Permissions mode',
  '  In Bypass Permissions mode, Claude Code will not ask for your approval before',
  '  running potentially dangerous commands.',
  '  https://code.claude.com/docs/en/security',
  '  ❯ 1. No, exit',
  '    2. Yes, I accept',
  '  Enter to confirm · Esc to cancel',
].join('\r\n')

/**
 * Checagem de confiança de workspace, que a CLI mostra na primeira vez que
 * abre uma pasta nova — inclusive em modo yolo. Capturada ao vivo com
 * `claude --dangerously-skip-permissions` numa pasta nunca aberta antes: a
 * flag pula a aprovação de ferramenta, não esta tela.
 */
const TRUST_PROMPT = [
  '─'.repeat(60),
  '  Accessing workspace: /tmp/projeto-novo',
  '  Quick safety check: Is this a project you created or one you trust?',
  "  Claude Code'll be able to read, edit, and execute files here.",
  '  ❯ No, exit',
  '    Yes, I trust this folder',
  '  Enter to confirm · Esc to cancel',
].join('\r\n')

/** REPL pronto, com a sugestão que a CLI desenha na entrada vazia. */
const READY_PROMPT = [
  '  Claude Code v2.1.227',
  '  Opus 5 with high effort · Claude Pro',
  '─'.repeat(60),
  '❯ Try "how does ChatWorkspace.tsx work?"',
  '─'.repeat(60),
  '⏵⏵ bypass permissions on (shift+tab to cycle)',
].join('\r\n')

/** Codex TUI pronto: o compositor de pé é o único sinal necessário. */
const CODEX_READY_PROMPT = ['OpenAI Codex', 'gpt-5.6 · medium', '›'].join('\r\n')

/**
 * O que o Codex realmente desenha quando fica pronto: o compositor vazio traz
 * uma sugestão da própria CLI, nunca uma linha em branco.
 */
const CODEX_READY_PROMPT_WITH_HINT = [
  'OpenAI Codex (v0.147.0)',
  '',
  '› Summarize recent commits',
  'gpt-5.6 · xhigh',
].join('\r\n')

const CONTEXT = 'Antes de qualquer tarefa: siga o PADRÃO DE QUALIDADE\n\nContexto do canvas: ...'
const DELIVERED_QUALITY_CONTEXT = 'Antes de qualquer tarefa: siga o PADRÃO DE QUALIDADE'

type Harness = {
  store: TerminalSessionStore
  /** Tudo que o store escreveu no PTY, na ordem. */
  writes: string[]
  /** As mesmas escritas com o que vai junto para o registro de sessões. */
  writeParams: Array<{ data: string; insertion?: object; automatic?: boolean }>
  /** Corpos que seriam gravados pelo processo principal nos arquivos temporários. */
  contextBodies: string[]
  /** Entrega bytes da CLI para o terminal do store, como a ponte faria. */
  feed: (data: string) => void
  feedSession: (reference: object) => void
  /** Encerra o processo, como a ponte faria com `pty:exit`. */
  emitExit: (event: { exitCode: number; signal?: number }) => void
  /** O `felixo context read` rodado por um agente, como o processo principal o repassa. */
  emitContextRead: (name: string, failed: boolean, sessionId?: string) => void
  spawnArgs: string[]
  /**
   * Resolve a promise do `pty:spawn`. Só existe quando a bancada foi criada com
   * `deferSpawn`; nos demais casos o spawn já resolveu sozinho.
   */
  resolveSpawn: () => void
  /** Opções de autenticação recebidas pela ponte, na ordem dos spawns. */
  spawnRequests: SpawnRequest[]
  /** Pasta pedida em cada spawn, na ordem (à parte de `spawnRequests`, que só fala de conta). */
  spawnCwds: Array<string | undefined>
  /** Troca a resposta dos próximos `pty:spawn` (ex.: um reanexo, `reused: true`). */
  /** Um `Error` faz o `pty:spawn` REJEITAR (IPC caído, handler que lançou) em vez de responder `{ ok: false }`. */
  setSpawnResult: (result: { ok: boolean; reused?: boolean; message?: string } | Error) => void
  /** Nomes dos arquivos de contexto "criados" pela ponte, na ordem de escrita. */
  contextFileNames: string[]
  /** sessionId de cada chamada a `contextFiles.release`, na ordem em que ocorreram. */
  releaseCalls: string[]
  /** Eventos gravados no log de QA pelo store, na ordem. */
  qaLogs: Array<{ level: string; scope: string; message: string; details: Record<string, unknown> }>
  /** Quantos ouvintes da ponte (`pty.onData`/`onExit`/`onSession`) estão assinados agora. */
  activeListeners: () => { data: number; exit: number; session: number }
}

type SpawnRequest = {
  accountId?: string
  providerId?: string
  accountMode?: 'pinned' | 'chain'
  chainTicket?: string
}

const SESSION_ID = 'terminal-1'
const PTY_SESSION_ID = `canvas:${SESSION_ID}`

/** Espera um `sendText` com o relógio de mentira: o Enter sai numa escrita à parte, depois de uma pausa. */
async function entregue<T>(envio: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(100)
  return envio
}

function createHarness(
  initialText = CONTEXT,
  command = 'claude',
  contextFilesAvailable = true,
  deferSpawn = false,
  terminalCount = 1,
  extraOptions: {
    args?: string[]
    initialTextIsHandoff?: boolean
    contextWithoutRequest?: string
    accountId?: string
    providerId?: string
    accountMode?: 'pinned' | 'chain'
    chainTicket?: string
    cwd?: string
    agentSession?: AgentSessionReference
    resumeAgentSession?: boolean
    resumeFailure?: AgentResumeFailure
    resumeChoice?: AgentResumeChoice
    cliVersion?: string | null
    onResumeFailure?: (reason: AgentResumeFailure['reason'], reference: AgentSessionReference) => void
  } = {},
): Harness {
  const writes: string[] = []
  const writeParams: Harness['writeParams'] = []
  const contextBodies: string[] = []
  const dataListeners = new Set<(event: { sessionId: string; data: string }) => void>()
  const exitListeners = new Set<(event: { sessionId: string; exitCode: number; signal?: number }) => void>()
  const sessionListeners = new Set<(event: object) => void>()
  const contextReadListeners = new Set<(event: { sessionId: string; name: string; failed: boolean }) => void>()
  const spawnArgs: string[] = []
  const spawnRequests: SpawnRequest[] = []
  const spawnCwds: Array<string | undefined> = []
  const contextFileNames: string[] = []
  const releaseCalls: string[] = []
  const qaLogs: Harness['qaLogs'] = []

  // Com `deferSpawn`, a resposta do `pty:spawn` fica pendurada até o teste
  // soltá-la, reproduzindo a ordem que o ConPTY impõe no Windows: a CLI pinta
  // a primeira tela antes de a promise do IPC voltar ao renderer.
  let releaseSpawn = () => {}
  let spawnResult: { ok: boolean; reused?: boolean; message?: string } | Error = { ok: true, reused: false }
  const spawnGate = deferSpawn
    ? new Promise<void>((resolve) => {
        releaseSpawn = resolve
      })
    : Promise.resolve()

  ;(globalThis as { window?: unknown }).window = {
    // O renderer sempre tem `navigator`: o gesto de link do terminal lê a
    // plataforma (no macOS, Ctrl+clique é o clique secundário do sistema).
    navigator: { platform: 'Linux x86_64' },
    felixo: {
      pty: {
        onData: (listener: (event: { sessionId: string; data: string }) => void) => {
          dataListeners.add(listener)
          return () => dataListeners.delete(listener)
        },
        onExit: (listener: (event: { sessionId: string; exitCode: number; signal?: number }) => void) => {
          exitListeners.add(listener)
          return () => exitListeners.delete(listener)
        },
        onSession: (listener: (event: object) => void) => {
          sessionListeners.add(listener)
          return () => sessionListeners.delete(listener)
        },
        spawn: async ({
          args,
          cwd,
          accountId,
          providerId,
          accountMode,
          chainTicket,
        }: { args?: string[]; cwd?: string } & SpawnRequest) => {
          spawnArgs.splice(0, spawnArgs.length, ...(args ?? []))
          spawnRequests.push({ accountId, providerId, accountMode, chainTicket })
          spawnCwds.push(cwd)
          await spawnGate
          if (spawnResult instanceof Error) throw spawnResult
          return spawnResult
        },
        write: async (params: Harness['writeParams'][number]) => {
          writes.push(params.data)
          writeParams.push(params)
          return { ok: true, delivered: true }
        },
        resize: async () => {},
        kill: async () => {},
      },
      contextFiles: {
        write: async ({ content }: { content: string }) => {
          if (!contextFilesAvailable) {
            return { ok: false, message: 'simulated context directory failure' }
          }
          contextBodies.push(content)
          const name = `felixo-context-${contextBodies.length}-initial-context.txt`
          contextFileNames.push(name)
          return { ok: true, name }
        },
        release: async ({ sessionId }: { sessionId: string }) => {
          releaseCalls.push(sessionId)
          return { ok: true }
        },
        onReadStatus: (listener: (event: { sessionId: string; name: string; failed: boolean }) => void) => {
          contextReadListeners.add(listener)
          return () => contextReadListeners.delete(listener)
        },
      },
      qaLogger: {
        log: async (entry: Harness['qaLogs'][number]) => {
          qaLogs.push(entry)
          return { ok: true }
        },
      },
    },
  }

  const store = new TerminalSessionStore()
  store.ensure(SESSION_ID, {
    command,
    args:
      command === 'codex'
        ? ['--dangerously-bypass-approvals-and-sandbox']
        : ['--dangerously-skip-permissions'],
    cwd: '/tmp',
    initialText,
    terminalCount,
    ...extraOptions,
  })

  return {
    store,
    writes,
    writeParams,
    contextBodies,
    spawnArgs,
    spawnRequests,
    spawnCwds,
    setSpawnResult: (result) => {
      spawnResult = result
    },
    contextFileNames,
    releaseCalls,
    qaLogs,
    feed: (data: string) => {
      for (const listener of dataListeners) {
        listener({ sessionId: PTY_SESSION_ID, data })
      }
    },
    feedSession: (reference: object) => {
      for (const listener of sessionListeners) listener(reference)
    },
    emitExit: (event) => {
      for (const listener of [...exitListeners]) listener({ sessionId: PTY_SESSION_ID, ...event })
    },
    resolveSpawn: () => releaseSpawn(),
    emitContextRead: (name, failed, sessionId = PTY_SESSION_ID) => {
      for (const listener of contextReadListeners) listener({ sessionId, name, failed })
    },
    activeListeners: () => ({ data: dataListeners.size, exit: exitListeners.size, session: sessionListeners.size }),
  }
}

/** Só o que é texto de contexto: descarta as respostas do próprio terminal. */
function contextWrites(writes: string[]): string[] {
  return writes.filter((data) => data.includes('CONTEXTO ENTREGUE EM'))
}

/*
 * Relógio falso nas suítes que dependem dos prazos do store.
 *
 * As esperas do store (silêncio antes de digitar, reenvio do aceite, prazo de
 * emergência, confirmação do contexto) são `setTimeout` + `Date.now`. Com o
 * relógio real o arquivo levava ~44 s só esperando. O `vi.useFakeTimers()` do
 * vitest 4 falsifica timers, `Date` e `performance`; Promises nativas nunca são
 * falsificadas. `vi.advanceTimersByTimeAsync(ms)` cede um turno real antes de
 * cada timer vencido e entre um e outro, então as promises das escritas na
 * ponte resolvem entre um timer e o próximo, na mesma ordem que teriam com o
 * relógio real. (A notificação de ouvintes do store é síncrona e não depende
 * de nada disso.)
 *
 * O relógio falso é ligado ANTES de `createHarness`, para o xterm e o store
 * agendarem nele, e desligado DEPOIS do `store.clear()`: timers que sobrarem
 * são descartados em vez de dispararem no teste seguinte.
 */

describe('TerminalSessionStore: entrega do texto de contexto', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  it('cria o xterm compacto quando o canvas já tem dez terminais', () => {
    harness = createHarness('', 'claude', true, false, 10)

    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback).toMatchObject({
      limit: 5_000,
      outputLines: 0,
      historyTruncated: false,
      replayLimitChars: 200_000,
    })
  })

  // A capacidade real do xterm é linhas visíveis (24) + scrollback (5.000).
  // Cada teste abaixo confere o marcador contra o próprio buffer: a primeira
  // linha ainda está lá (nada descartado) ou já saiu (descartado).
  it('marca quando a saída passa da capacidade do buffer visual compacto', async () => {
    harness = createHarness('', 'claude', true, false, 10)
    const output = `${Array.from({ length: 5_100 }, (_, index) => `output-${index}`).join('\r\n')}\r\n`

    harness.feed(output)
    await vi.advanceTimersByTimeAsync(50)

    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback).toMatchObject({
      limit: 5_000,
      outputLines: 5_100,
      historyTruncated: true,
      nearLimit: false,
    })
    expect(harness.store.getTranscript(SESSION_ID).text).not.toMatch(/^output-0$/m)
  })

  it('não acusa descarte quando a saída ainda cabe, mas avisa que está perto do limite', async () => {
    harness = createHarness('', 'claude', true, false, 10)
    // Mais linhas lógicas que o scrollback, menos que a capacidade: nada saiu.
    // A contagem anterior (`\n` > limite) acusava descarte aqui.
    const output = `${Array.from({ length: 5_001 }, (_, index) => `output-${index}`).join('\r\n')}\r\n`

    harness.feed(output)
    await vi.advanceTimersByTimeAsync(50)

    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback).toMatchObject({
      limit: 5_000,
      historyTruncated: false,
      nearLimit: true,
    })
    expect(harness.store.getTranscript(SESSION_ID).text).toMatch(/^output-0$/m)
  })

  it('conta linhas quebradas pela largura: 3.000 linhas longas já descartam o começo', async () => {
    harness = createHarness('', 'claude', true, false, 10)
    // 120 caracteres em 80 colunas: cada linha lógica ocupa duas visuais.
    const output = `${Array.from({ length: 3_000 }, (_, index) =>
      `linha-${String(index).padStart(5, '0')} ${'x'.repeat(108)}`,
    ).join('\r\n')}\r\n`

    harness.feed(output)
    await vi.advanceTimersByTimeAsync(50)

    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback).toMatchObject({
      limit: 5_000,
      outputLines: 3_000,
      historyTruncated: true,
    })
    expect(harness.store.getTranscript(SESSION_ID).text).not.toContain('linha-00000')
  })

  it('o descarte continua marcado quando a gaveta abre e o terminal ganha linhas', async () => {
    harness = createHarness('', 'claude', true, false, 10)
    harness.feed(`${Array.from({ length: 5_100 }, (_, index) => `output-${index}`).join('\r\n')}\r\n`)
    await vi.advanceTimersByTimeAsync(50)
    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback?.historyTruncated).toBe(true)

    // O `fit()` da gaveta só age com o xterm aberto no DOM; aqui redimensionamos
    // o xterm da sessão direto, que é o efeito dele: mais linhas, capacidade
    // maior (24 + 5.000 → 45 + 5.000) e as linhas perdidas continuam perdidas.
    const sessions = (harness.store as unknown as {
      sessions: Map<string, { terminal: { resize: (cols: number, rows: number) => void } }>
    }).sessions
    sessions.get(SESSION_ID)?.terminal.resize(160, 45)
    harness.feed('mais uma linha depois de abrir a gaveta\r\n')
    await vi.advanceTimersByTimeAsync(50)

    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback).toMatchObject({
      historyTruncated: true,
      nearLimit: false,
    })
    expect(harness.store.getTranscript(SESSION_ID).text).not.toMatch(/^output-0$/m)
  })

  it('o aviso de perto do limite continua quando a CLI entra na tela alternativa', async () => {
    harness = createHarness('', 'claude', true, false, 10)
    harness.feed(`${Array.from({ length: 4_500 }, (_, index) => `output-${index}`).join('\r\n')}\r\n`)
    await vi.advanceTimersByTimeAsync(50)
    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback?.nearLimit).toBe(true)

    // O histórico continua no buffer normal; o alternativo tem só a tela (24
    // linhas). Medir o buffer ativo apagaria o aviso aqui.
    harness.feed('\x1b[?1049h')
    harness.feed(`${Array.from({ length: 100 }, (_, index) => `repintura-${index}`).join('\r\n')}\r\n`)
    await vi.advanceTimersByTimeAsync(50)

    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback).toMatchObject({
      historyTruncated: false,
      nearLimit: true,
    })
  })

  it('saída na tela alternativa não entra no histórico e não acende aviso', async () => {
    harness = createHarness('', 'claude', true, false, 10)
    harness.feed('antes da tela cheia\r\n\x1b[?1049h')
    harness.feed(`${Array.from({ length: 6_000 }, (_, index) => `repintura-${index}`).join('\r\n')}\r\n`)
    await vi.advanceTimersByTimeAsync(50)

    // Nenhuma transição de estado: o snapshot nem é republicado (a contagem de
    // `\n` segue só no store), que é exatamente o que evita render por pedaço.
    expect(harness.store.getSnapshot(SESSION_ID)?.scrollback).toMatchObject({
      limit: 5_000,
      historyTruncated: false,
      nearLimit: false,
    })
  })

  it('não escreve enquanto a CLI só emitiu sequências de escape', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)

    // Bem depois do delay inicial (1200 ms) e de várias voltas da espera: sem
    // nada desenhado na tela, não existe linha de entrada para receber o texto.
    await vi.advanceTimersByTimeAsync(2200)

    expect(contextWrites(harness.writes)).toEqual([])
  })

  it('não escreve o contexto dentro do aviso do modo yolo', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(BYPASS_WARNING)

    await vi.advanceTimersByTimeAsync(2200)

    expect(contextWrites(harness.writes)).toEqual([])
  })

  it('aceita o aviso do modo yolo escolhendo "Yes, I accept"', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(BYPASS_WARNING)

    await vi.advanceTimersByTimeAsync(600)

    // Seta para baixo e Enter em escritas separadas: a seleção começa em
    // "1. No, exit", e as duas teclas juntas a CLI ignora.
    expect(harness.writes).toContain('\x1b[B')
    expect(harness.writes).toContain('\r')
    expect(harness.writes.indexOf('\x1b[B')).toBeLessThan(harness.writes.indexOf('\r'))
    // Enter do app, não da pessoa: fora do registro de sessões.
    expect(harness.writeParams.find((params) => params.data === '\r')?.automatic).toBe(true)
  })

  it('reenvia o aceite enquanto o aviso continuar na tela', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(BYPASS_WARNING)

    // A tela nunca sai do aviso: as teclas se perderam no redesenho.
    await vi.advanceTimersByTimeAsync(1600)

    expect(harness.writes.filter((data) => data === '\x1b[B').length).toBeGreaterThan(1)
  })

  it('escreve o contexto quando a linha de entrada aparece', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(BYPASS_WARNING)
    await vi.advanceTimersByTimeAsync(1500)
    expect(contextWrites(harness.writes)).toEqual([])

    // A pessoa (ou o aceite automático) respondeu o aviso: o REPL subiu.
    harness.feed('\x1b[2J\x1b[H')
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(1600)

    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT])
    const [reference] = contextWrites(harness.writes)
    expect(reference).toContain('felixo context read "felixo-context-1-initial-context.txt"')
    expect(reference).not.toMatch(/(?:\/Users|[A-Za-z]:\\|\/home\/|\/tmp\/)/)
  })

  // Bug real: a checagem de confiança de workspace aparece mesmo em modo
  // yolo (`--dangerously-skip-permissions`), e o código antes assumia que o
  // modo yolo a dispensava — o contexto inicial era digitado dentro deste
  // menu de "No, exit / Yes, I trust this folder" e a sessão começava sem
  // contexto nenhum. Ver `isClaudeTrustPrompt`.
  it('o Enter separado do contexto inicial leva a identidade dele, sem o texto', async () => {
    harness = createHarness('Revise o módulo de pagamentos\r')
    harness.feed(BOOT_ESCAPES)
    harness.feed(READY_PROMPT)

    await vi.advanceTimersByTimeAsync(5000)

    const envio = harness.writeParams.find((params) => params.data === '\r')
    expect(envio?.insertion).toMatchObject({ source: 'handoff', autoSubmit: true })
    expect(envio?.insertion).not.toHaveProperty('content')
  })

  it('não escreve o contexto dentro da checagem de confiança de workspace', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(TRUST_PROMPT)

    await vi.advanceTimersByTimeAsync(2200)

    expect(contextWrites(harness.writes)).toEqual([])
  })

  it('aceita a checagem de confiança de workspace escolhendo "Yes, I trust this folder"', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(TRUST_PROMPT)

    await vi.advanceTimersByTimeAsync(600)

    // Seta para baixo e Enter em escritas separadas: a seleção começa em
    // "No, exit", e as duas teclas juntas a CLI ignora.
    expect(harness.writes).toContain('\x1b[B')
    expect(harness.writes).toContain('\r')
    expect(harness.writes.indexOf('\x1b[B')).toBeLessThan(harness.writes.indexOf('\r'))
  })

  it('reenvia o aceite enquanto a checagem de confiança continuar na tela', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(TRUST_PROMPT)

    // A tela nunca sai da checagem: as teclas se perderam no redesenho.
    await vi.advanceTimersByTimeAsync(1600)

    expect(harness.writes.filter((data) => data === '\x1b[B').length).toBeGreaterThan(1)
  })

  it('não manda o Enter do reenvio se o REPL subiu entre a seta e o Enter', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(TRUST_PROMPT)

    // Primeiro par completo e a seta do reenvio: a CLI lenta ainda não redesenhou.
    await vi.advanceTimersByTimeAsync(550)
    expect(harness.writes.filter((data) => data === '\x1b[B')).toHaveLength(2)

    // O primeiro Enter só agora surtiu efeito. Um segundo Enter cairia no REPL,
    // onde o contexto já pode estar digitado, e o submeteria sem pedido.
    harness.feed('\x1b[2J\x1b[H')
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(1000)

    expect(harness.writes.filter((data) => data === '\r')).toHaveLength(1)
  })

  it('escreve o contexto quando o REPL sobe depois da checagem de confiança', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(TRUST_PROMPT)
    await vi.advanceTimersByTimeAsync(1500)
    expect(contextWrites(harness.writes)).toEqual([])

    // A pessoa (ou o aceite automático) confiou na pasta: o REPL subiu.
    harness.feed('\x1b[2J\x1b[H')
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(1600)

    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT])
  })

  it('não força o contexto num prompt de decisão nem depois do prazo de emergência de uma CLI desconhecida', async () => {
    // `gemini` não tem leitor de linha de entrada dedicado (INPUT_LINE_READERS),
    // então cai no teto genérico de 10s — o mesmo caminho que, sem a checagem
    // de tela de decisão, digitava o contexto dentro de qualquer menu parado.
    harness = createHarness(CONTEXT, 'gemini')
    harness.feed(BOOT_ESCAPES)
    harness.feed(['Apply this change?', '❯ 1. Yes', '  2. No'].join('\r\n'))

    await vi.advanceTimersByTimeAsync(10400)

    expect(contextWrites(harness.writes)).toEqual([])
  })

  it('escreve no Codex assim que o compositor aparece, sem esperar silêncio extra', async () => {
    harness = createHarness(CONTEXT, 'codex')
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)

    // O detector do compositor já confirma que o TUI aceita entrada; não há
    // motivo para aguardar os 500 ms usados apenas pelo fallback genérico.
    await vi.advanceTimersByTimeAsync(400)

    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT])
  })

  it('escreve no Codex mesmo com a sugestão da CLI dentro do compositor', async () => {
    harness = createHarness(CONTEXT, 'codex')
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT_WITH_HINT)

    // Enquanto a prontidão exigia o compositor em branco — tela que o Codex não
    // mostra — o contexto só saía quando a espera de emergência estourava, e o
    // agente parecia demorar dezenas de segundos para receber o prompt.
    await vi.advanceTimersByTimeAsync(400)

    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT])
  })

  it('volta ao inline com aviso quando a entrega por arquivo falha', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)

    await vi.advanceTimersByTimeAsync(400)

    const fallback = harness.writes.find((data) =>
      data.startsWith('AVISO DO FELIXO AI CORE'),
    )
    expect(fallback).toBeDefined()
    expect(fallback).toContain('PADRÃO DE QUALIDADE')
    expect(fallback).toContain('Contexto do canvas: ...')
    expect(harness.contextBodies).toEqual([])
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toContain(
      'fallback inline',
    )
  })

  it('avisa no bloco a leitura de contexto recusada ao agente e tira o aviso quando ela dá certo', () => {
    harness = createHarness('', 'claude')
    const warning = () => harness?.store.getSnapshot(SESSION_ID)?.contextWarning

    harness.emitContextRead('felixo-context-1-regras.txt', true, 'canvas:outro-terminal')
    expect(warning()).toBeUndefined()

    harness.emitContextRead('felixo-context-1-regras.txt', true)
    harness.emitContextRead('felixo-context-2-prompt.txt', true)
    expect(warning()).toContain('não conseguiu ler o contexto')

    // Ler um não basta: o outro segue sem ter sido lido.
    harness.emitContextRead('felixo-context-2-prompt.txt', false)
    expect(warning()).toContain('não conseguiu ler o contexto')

    harness.emitContextRead('felixo-context-1-regras.txt', false)
    expect(warning()).toBeUndefined()
  })

  it.each([
    { caso: 'o agente não leu o contexto', comando: 'claude', lido: false, avisa: true },
    { caso: 'o agente já tinha lido', comando: 'claude', lido: true, avisa: false },
    { caso: 'o terminal não é de agente', comando: 'bash', lido: false, avisa: false },
  ])('fim da sessão quando $caso: aviso no bloco = $avisa', async ({ comando, lido, avisa }) => {
    harness = createHarness('', comando)
    await vi.advanceTimersByTimeAsync(0)
    await harness.store.sendText(SESSION_ID, 'Revise o PR', { kind: 'catalog-prompt' })
    const [nome] = harness.contextFileNames
    harness.feed('pronto\r\n')
    if (lido) harness.emitContextRead(nome, false)

    harness.emitExit({ exitCode: 0 })
    await vi.advanceTimersByTimeAsync(100)

    const aviso = () => harness?.store.getSnapshot(SESSION_ID)?.contextWarning
    expect(harness.store.getSnapshot(SESSION_ID)?.activity).toBe('exited')
    expect(aviso()?.includes('não há registro de que o agente leu') ?? false).toBe(avisa)

    // O sinal da leitura pode chegar depois do fim do processo: o aviso sai.
    harness.emitContextRead(nome, false)
    expect(aviso()).toBeUndefined()
  })

  it('não aplica o recorte de handoff a um prompt de catálogo no fallback', async () => {
    harness = createHarness('', 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    const longPrompt = `catálogo começo\n${'x'.repeat(160_100)}\ncatálogo fim`
    await entregue(harness.store.sendText(SESSION_ID, `${longPrompt}\r`, { kind: 'catalog-prompt' }))

    const fallback = harness.writes.find((data) =>
      data.startsWith('\u001b[200~AVISO DO FELIXO AI CORE'),
    )
    expect(fallback).toContain('catálogo começo')
    expect(fallback).toContain('catálogo fim')
    expect(fallback).not.toContain('trecho do meio do histórico omitido')
  })

  it('sendText devolve delivered:true quando a PTY confirma a escrita', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    const result = await entregue(harness.store.sendText(SESSION_ID, 'olá\r', { kind: 'catalog-prompt' }))

    expect(result).toEqual({ delivered: true, inline: true })
  })

  it('typeText digita o texto ditado SEM Enter e SEM arquivo de contexto', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    const antes = harness.writes.length

    const result = await harness.store.typeText(SESSION_ID, 'listar os arquivos do projeto')

    expect(result).toEqual({ delivered: true })
    const novos = harness.writes.slice(antes)
    expect(novos).toEqual(['listar os arquivos do projeto'])
    // Nada de Enter, e o texto curto não vira "arquivo de contexto".
    expect(novos.join('')).not.toMatch(/[\r\n]/)
    expect(contextWrites(novos)).toEqual([])
  })

  it('typeText RECUSA controle (Enter/ESC) mesmo se o chamador esquecer de limpar', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    const antes = harness.writes.length

    for (const perigoso of ['rm -rf /\r', 'ls\n', 'x\x1b[2Jy', 'a\x00b']) {
      const result = await harness.store.typeText(SESSION_ID, perigoso)
      expect(result.delivered).toBe(false)
    }
    expect(harness.writes.length).toBe(antes)
  })

  it('pasteText cola entre as marcas e aperta um único Enter, numa escrita à parte, com quem enviou', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    const antes = harness.writes.length
    const insertion = createManualPromptInsertion('um\ndois', { autoSubmit: true })

    const envio = harness.store.pasteText(SESSION_ID, 'um\ndois', { submit: true, insertion })
    await vi.advanceTimersByTimeAsync(400)

    expect(await envio).toEqual({ delivered: true })
    expect(harness.writes.slice(antes)).toEqual(['\x1b[200~um\rdois\x1b[201~', '\r'])
    expect(harness.store.getSnapshot(SESSION_ID)?.lastPromptInsertion).toEqual(insertion)

    const depois = harness.writes.length
    await harness.store.pasteText(SESSION_ID, 'sem enter', { submit: false, insertion })
    expect(harness.writes.slice(depois)).toEqual(['\x1b[200~sem enter\x1b[201~'])
  })

  it('pasteText recusa controle e, sem colagem entre marcas, texto de várias linhas', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    await vi.advanceTimersByTimeAsync(400)
    const antes = harness.writes.length
    const insertion = createManualPromptInsertion('x', { autoSubmit: true })

    for (const texto of ['fecha\x1b[201~a colagem', 'linha 1\nlinha 2']) {
      const resultado = await harness.store.pasteText(SESSION_ID, texto, { submit: true, insertion })
      expect(resultado.delivered).toBe(false)
    }
    expect(harness.writes.length).toBe(antes)
  })

  it('typeText sem sessão ou com texto vazio não entrega nada', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    expect(await harness.store.typeText('nao-existe', 'oi')).toEqual({ delivered: false, reason: 'no-session' })
    expect(await harness.store.typeText(SESSION_ID, '')).toEqual({ delivered: false, reason: 'no-session' })
  })

  it('typeText devolve a mensagem do processo principal quando a PTY rejeita a escrita', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    ;(
      globalThis as unknown as {
        window: { felixo: { pty: { write: () => Promise<unknown> } } }
      }
    ).window.felixo.pty.write = async () => ({ ok: false, message: 'sessão fechada' })

    const result = await harness.store.typeText(SESSION_ID, 'texto ditado')

    expect(result).toEqual({ delivered: false, reason: 'rejected', message: 'sessão fechada' })
  })

  it('guarda a identidade do catálogo ao lado do payload enviado', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    const insertion = createCatalogPromptInsertion(
      { id: 'catalog-123', name: 'Revisão', prompt: 'revisar o diff' },
      'revisar o diff',
      { autoSubmit: true, timestamp: '2026-09-16T12:00:00.000Z' },
    )
    const result = await entregue(harness.store.sendText(SESSION_ID, 'revisar o diff\r', {
      kind: 'catalog-prompt',
      insertion,
    }))

    expect(result).toEqual({ delivered: true, inline: true })
    expect(harness.store.getSnapshot(SESSION_ID)?.lastPromptInsertion).toMatchObject({
      id: 'catalog-123',
      name: 'Revisão',
      source: 'catalog',
      content: 'revisar o diff',
      combinedNames: ['Revisão'],
      autoSubmit: true,
      timestamp: '2026-09-16T12:00:00.000Z',
    })
    expect(harness.store.getSessionMetadata(SESSION_ID)?.lastPromptInsertion?.id).toBe('catalog-123')
  })

  it('mantém a mesma metadata quando o arquivo cai no fallback inline', async () => {
    const insertion = createCatalogPromptInsertion(
      { id: 'catalog-fallback', name: 'Fallback', prompt: 'instrução protegida' },
      'instrução protegida',
      { autoSubmit: true, timestamp: '2026-09-16T12:00:00.000Z' },
    )
    const delivered = createHarness('', 'codex', true)
    delivered.feed(BOOT_ESCAPES)
    delivered.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    await entregue(delivered.store.sendText(SESSION_ID, 'instrução protegida\r', {
      kind: 'catalog-prompt',
      insertion,
    }))
    const deliveredMetadata = delivered.store.getSnapshot(SESSION_ID)?.lastPromptInsertion
    delivered.store.clear()

    const fallback = createHarness('', 'codex', false)
    fallback.feed(BOOT_ESCAPES)
    fallback.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    await entregue(fallback.store.sendText(SESSION_ID, 'instrução protegida\r', {
      kind: 'catalog-prompt',
      insertion,
    }))

    expect(fallback.store.getSnapshot(SESSION_ID)?.lastPromptInsertion).toEqual(
      deliveredMetadata,
    )
    expect(fallback.store.getSnapshot(SESSION_ID)?.contextWarning).toContain('fallback inline')
    // Este teste não usa o `harness` do afterEach: sem o clear, os timers do
    // store do fallback ficariam pendurados para além deste teste.
    fallback.store.clear()
  })

  it('marca envio digitado pelo painel como manual e sem nome', async () => {
    harness = createHarness('', 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    const result = await entregue(harness.store.sendText(SESSION_ID, 'texto escrito\r', {
      kind: 'manual-prompt',
      insertion: createManualPromptInsertion('texto escrito\r', {
        timestamp: '2026-09-16T12:00:00.000Z',
      }),
    }))

    expect(result).toEqual({ delivered: true, inline: true })
    expect(harness.store.getSnapshot(SESSION_ID)?.lastPromptInsertion).toMatchObject({
      source: 'manual',
      combinedNames: [],
      content: 'texto escrito',
      autoSubmit: true,
    })
    expect(harness.store.getSnapshot(SESSION_ID)?.lastPromptInsertion?.name).toBeUndefined()
  })

  it('sendText devolve delivered:false quando a PTY rejeita a escrita', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    ;(
      globalThis as unknown as {
        window: { felixo: { pty: { write: () => Promise<unknown> } } }
      }
    ).window.felixo.pty.write = async () => ({ ok: false, message: 'sessão fechada' })

    const result = await entregue(harness.store.sendText(SESSION_ID, 'olá\r', { kind: 'catalog-prompt' }))

    expect(result).toEqual({ delivered: false, reason: 'rejected', message: 'sessão fechada' })
  })

  it('sendText devolve delivered:false quando o IPC de escrita lança', async () => {
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    ;(
      globalThis as unknown as {
        window: { felixo: { pty: { write: () => Promise<unknown> } } }
      }
    ).window.felixo.pty.write = async () => {
      throw new Error('ponte indisponível')
    }

    const result = await entregue(harness.store.sendText(SESSION_ID, 'olá\r', { kind: 'catalog-prompt' }))

    expect(result).toEqual({ delivered: false, reason: 'error', message: 'ponte indisponível' })
  })

  const setPtyWrite = (write: () => Promise<unknown>) => {
    ;(
      globalThis as unknown as {
        window: { felixo: { pty: { write: () => Promise<unknown> } } }
      }
    ).window.felixo.pty.write = write
  }
  const writeFailures: Array<[string, () => Promise<unknown>]> = [
    ['lança', async () => { throw new Error('ponte indisponível') }],
    ['recusa', async () => ({ ok: false, message: 'sessão fechada' })],
    ['não entrega', async () => ({ ok: true, delivered: false })],
  ]

  it.each(writeFailures)('não diz que usou o fallback inline quando o pty:write %s no envio', async (_caso, write) => {
    harness = createHarness('', 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    setPtyWrite(write)

    const result = await entregue(harness.store.sendText(SESSION_ID, 'olá\r', { kind: 'catalog-prompt' }))

    expect(result).toMatchObject({ delivered: false })
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toBeUndefined()
  })

  it('mantém o aviso de uma entrega inline anterior quando a seguinte falha', async () => {
    harness = createHarness('', 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    await entregue(harness.store.sendText(SESSION_ID, 'primeiro\r', { kind: 'catalog-prompt' }))
    setPtyWrite(async () => ({ ok: false, message: 'sessão fechada' }))

    await entregue(harness.store.sendText(SESSION_ID, 'segundo\r', { kind: 'catalog-prompt' }))

    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toContain('fallback inline')
  })

  it.each(writeFailures)('não diz que usou o fallback inline quando o pty:write %s no contexto inicial', async (_caso, write) => {
    harness = createHarness(CONTEXT, 'codex', false)
    const attempts = vi.fn(write)
    setPtyWrite(attempts)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)

    await vi.advanceTimersByTimeAsync(400)

    expect(attempts).toHaveBeenCalled()
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toBeUndefined()
  })

  /** Nomes de cada chamada a `contextFiles.markPathTyped`, na ordem. */
  const recordPathTyped = () => {
    const calls: string[][] = []
    ;(
      globalThis as unknown as {
        window: { felixo: { contextFiles: { markPathTyped: (params: { names: string[] }) => Promise<unknown> } } }
      }
    ).window.felixo.contextFiles.markPathTyped = async ({ names }) => {
      calls.push(names)
      return { ok: true }
    }
    return calls
  }
  const ptyAccepts = async () => ({ ok: true, delivered: true })

  it.each(writeFailures)('não marca como digitada a referência quando o pty:write %s no envio', async (_caso, write) => {
    harness = createHarness('', 'codex')
    const typed = recordPathTyped()
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    setPtyWrite(write)
    await entregue(harness.store.sendText(SESSION_ID, 'olá\r', { kind: 'catalog-prompt' }))
    setPtyWrite(ptyAccepts)

    const command = await entregue(harness.store.sendText(SESSION_ID, '/clear\r'))

    expect(command).toEqual({ delivered: true })
    expect(harness.contextFileNames).toHaveLength(1)
    expect(typed).toEqual([])
  })

  it.each(writeFailures)('não marca como digitada a referência quando o pty:write %s no contexto inicial', async (_caso, write) => {
    harness = createHarness(CONTEXT, 'codex')
    const typed = recordPathTyped()
    const attempts = vi.fn(write)
    setPtyWrite(attempts)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    expect(attempts).toHaveBeenCalled()
    setPtyWrite(ptyAccepts)

    await entregue(harness.store.sendText(SESSION_ID, '/clear\r'))

    expect(harness.contextFileNames).not.toHaveLength(0)
    expect(typed).toEqual([])
  })

  it('marca cada referência uma única vez, só quando ela mesma é digitada', async () => {
    harness = createHarness(CONTEXT, 'codex')
    const typed = recordPathTyped()
    await vi.advanceTimersByTimeAsync(0)
    // O arquivo inicial já existe, mas a CLI ainda não mostrou a entrada.
    await entregue(harness.store.sendText(SESSION_ID, '/clear\r'))
    expect(typed).toEqual([])

    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    const initialNames = [...harness.contextFileNames]
    await entregue(harness.store.sendText(SESSION_ID, 'olá\r', { kind: 'catalog-prompt' }))
    await entregue(harness.store.sendText(SESSION_ID, '/clear\r'))

    expect(typed).toEqual([initialNames, harness.contextFileNames.slice(initialNames.length)])
  })

  it('sendText devolve delivered:false sem terminal correspondente', async () => {
    harness = createHarness(CONTEXT, 'codex', false)

    const result = await entregue(harness.store.sendText('inexistente', 'olá\r', { kind: 'catalog-prompt' }))

    expect(result).toEqual({ delivered: false, reason: 'no-session' })
  })

  it('duas chamadas de sendText na mesma sessão são serializadas, nunca intercaladas', async () => {
    // Dois cliques (duplo clique burlando o botão desabilitado, ou dois
    // painéis distintos mandando pra mesma sessão ao mesmo tempo) não podem
    // interleave a escrita na PTY. `sendChain` já garante isso; este teste
    // prova a ordem observável em vez de só confiar na leitura do código.
    harness = createHarness(CONTEXT, 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    const first = harness.store.sendText(SESSION_ID, 'primeiro\r', { kind: 'catalog-prompt' })
    const second = harness.store.sendText(SESSION_ID, 'segundo\r', { kind: 'catalog-prompt' })
    const [firstResult, secondResult] = await entregue(entregue(Promise.all([first, second])))

    expect(firstResult).toEqual({ delivered: true, inline: true })
    expect(secondResult).toEqual({ delivered: true, inline: true })
    // A escrita do segundo texto só aparece depois da do primeiro — nunca
    // fragmentos dos dois textos intercalados no mesmo write.
    const primeiroIndex = harness.writes.findIndex((data) => data.includes('primeiro'))
    const segundoIndex = harness.writes.findIndex((data) => data.includes('segundo'))
    expect(primeiroIndex).toBeGreaterThanOrEqual(0)
    expect(segundoIndex).toBeGreaterThan(primeiroIndex)
    // Texto, Enter, texto, Enter: sem o Enter do primeiro antes do segundo texto, os dois iriam num pedido só.
    expect(segundoIndex).toBe(primeiroIndex + 2)
    expect([harness.writes[primeiroIndex + 1], harness.writes[segundoIndex + 1]]).toEqual(['\r', '\r'])
    expect(harness.writes).toHaveLength(segundoIndex + 2)
  })

  it('texto de várias linhas sai num envio só, também quando vai direto na entrada', async () => {
    harness = createHarness('', 'codex', false)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    harness.writes.length = 0

    await entregue(harness.store.sendText(SESSION_ID, 'linha 1\r\nlinha 2\n\nlinha 4\r', { kind: 'manual-prompt' }))

    expect(harness.writes).toHaveLength(2)
    // O Codex liga as marcas de colagem ao abrir: sem elas, ele segura o Enter que vem logo depois do texto.
    expect(harness.writes[0]).toSatisfy((data: string) => data.startsWith('\u001b[200~'))
    expect(harness.writes[0]).toContain('linha 1\rlinha 2\r\rlinha 4')
    expect(harness.writes[0].endsWith('\u001b[201~')).toBe(true)
    expect(harness.writes[1]).toBe('\r')
  })

  it('texto vazio com Enter não vai ao terminal: sozinho, o Enter responderia uma pergunta da CLI', async () => {
    harness = createHarness('', 'codex')
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    harness.writes.length = 0

    for (const vazio of ['\r', ' \n\r']) {
      expect(await entregue(harness.store.sendText(SESSION_ID, vazio, { kind: 'manual-prompt' }))).toMatchObject({ delivered: false })
    }

    expect(harness.writes).toEqual([])
    expect(harness.contextFileNames).toEqual([])
  })

  it('retry após falha não apaga o artefato de outra entrega da mesma sessão', async () => {
    // `contextFiles.release` limpa TODOS os arquivos da sessão de uma vez —
    // se um retry o chamasse, apagaria também artefatos de envios anteriores
    // bem-sucedidos que ainda podem estar em uso. sendText nunca deve chamar
    // release; quem chama é só dispose/restart da sessão.
    harness = createHarness(CONTEXT, 'codex', true)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    let shouldFail = true
    ;(
      globalThis as unknown as {
        window: { felixo: { pty: { write: (params: { data: string }) => Promise<unknown> } } }
      }
    ).window.felixo.pty.write = async (params) => {
      harness!.writes.push(params.data)
      if (shouldFail) return { ok: false, message: 'sessão fechada' }
      return { ok: true, delivered: true }
    }

    // A entrega do texto inicial do boot já grava seu próprio arquivo; a
    // contagem daqui em diante é relativa, não absoluta.
    const filesBeforeAttempts = harness.contextFileNames.length

    const failedAttempt = await entregue(harness.store.sendText(SESSION_ID, 'catálogo\r', {
      kind: 'catalog-prompt',
    }))
    expect(failedAttempt).toEqual({ delivered: false, reason: 'rejected', message: 'sessão fechada' })
    expect(harness.contextFileNames.length).toBe(filesBeforeAttempts + 1)

    shouldFail = false
    const retryAttempt = await entregue(harness.store.sendText(SESSION_ID, 'catálogo\r', {
      kind: 'catalog-prompt',
    }))
    expect(retryAttempt).toEqual({ delivered: true })

    // O retry escreveu um SEGUNDO artefato, com nome distinto do primeiro —
    // não reaproveitou nem apagou o da tentativa que falhou.
    expect(harness.contextFileNames.length).toBe(filesBeforeAttempts + 2)
    const [failedName, retryName] = harness.contextFileNames.slice(filesBeforeAttempts)
    expect(failedName).not.toBe(retryName)
    expect(harness.releaseCalls).toEqual([])
  })

  it('preserva Unicode, Markdown e quebras de linha do catálogo ponta a ponta', async () => {
    harness = createHarness(CONTEXT, 'codex', true)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    const prompt = [
      '## Título com acentuação: café, ação, emoji 🚀',
      '',
      '- item com **negrito** e `código`',
      '- segunda linha\ncom quebra explícita',
      '',
      '> citação em bloco',
    ].join('\n')

    const result = await entregue(harness.store.sendText(SESSION_ID, `${prompt}\r`, {
      kind: 'catalog-prompt',
    }))

    expect(result).toEqual({ delivered: true })
    const body = harness.contextBodies.at(-1) ?? ''
    expect(body).toContain('café, ação, emoji 🚀')
    expect(body).toContain('**negrito**')
    expect(body).toContain('`código`')
    expect(body).toContain('segunda linha\ncom quebra explícita')
    expect(body).toContain('> citação em bloco')
  })

  it('aguarda o dreno da PTY antes de resolver — não confirma cedo demais', async () => {
    harness = createHarness(CONTEXT, 'codex', true)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    let releaseDrain: (() => void) | undefined
    const drainGate = new Promise<void>((resolve) => {
      releaseDrain = resolve
    })
    ;(
      globalThis as unknown as {
        window: { felixo: { pty: { write: (params: { data: string }) => Promise<unknown> } } }
      }
    ).window.felixo.pty.write = async (params) => {
      harness!.writes.push(params.data)
      await drainGate
      return { ok: true, delivered: true }
    }

    let settled = false
    const pending = harness.store.sendText(SESSION_ID, 'catálogo\r', { kind: 'catalog-prompt' })
    void pending.then(() => {
      settled = true
    })

    await vi.advanceTimersByTimeAsync(50)
    expect(settled).toBe(false) // ainda preso no dreno — não pode ter confirmado

    releaseDrain?.()
    const result = await entregue(pending)
    expect(settled).toBe(true)
    expect(result).toEqual({ delivered: true })
  })

  it('não escreve enquanto o Codex pergunta se a pasta é confiável', async () => {
    harness = createHarness(CONTEXT, 'codex')
    harness.feed(BOOT_ESCAPES)
    harness.feed(
      [
        'Do you trust the contents of this directory?',
        '› 1. Yes, continue',
        '  2. No, quit',
      ].join('\r\n'),
    )

    // A tela de confiança usa o mesmo marcador do compositor: escrever aqui
    // seria digitar dentro de um menu de decisão.
    await vi.advanceTimersByTimeAsync(400)

    expect(contextWrites(harness.writes)).toEqual([])
  })

  it('reescreve o contexto se ele não aparecer na linha de entrada', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(READY_PROMPT)

    // A tela continua mostrando a entrada vazia: o texto não chegou na CLI.
    await vi.advanceTimersByTimeAsync(3000)

    expect(contextWrites(harness.writes).length).toBeGreaterThan(1)
  })

  it('não reescreve quando o contexto está na linha de entrada', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(1600)
    expect(contextWrites(harness.writes)).toHaveLength(1)

    // A CLI redesenha a entrada com o texto: entrega confirmada.
    harness.feed('\x1b[2J\x1b[H')
    harness.feed(
      [
        '─'.repeat(60),
        `❯ ${CONTEXT.split('\n')[0]}`,
        '─'.repeat(60),
      ].join('\r\n'),
    )
    await vi.advanceTimersByTimeAsync(2500)

    expect(contextWrites(harness.writes)).toHaveLength(1)
  })
})

/**
 * Abertura do Codex 0.158+: o compositor provisório.
 *
 * Desde o 0.158 o Codex desenha o compositor ("› Ask Codex to do anything")
 * enquanto ainda inicializa, e só depois decide se mostra uma tela protegida
 * (confiança na pasta, login, migração de modelo). Antes de cada uma, ele
 * descarta o que foi digitado e espera a entrada ficar quieta por 1 s; texto
 * digitado no compositor provisório fazia essa espera estourar, e o Codex saía
 * com "Error: timed out discarding buffered terminal input" e o "Unsent draft"
 * com o começo do nosso contexto (relato de 2026-10-19, no Windows).
 *
 * A gravação é a saída real do Codex 0.163.0 num PTY: compositor provisório,
 * 5,9 s depois a tela de confiança, a pessoa confia e o chat abre (título da
 * janela e OSC 7501). O título e o OSC 7501 só saem do chat de verdade.
 */
describe('TerminalSessionStore: abertura do Codex com compositor provisório', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  const recording = JSON.parse(
    readFileSync(join(__dirname, '__fixtures__/terminal-output/codex-abertura-confianca.json'), 'utf8'),
  ) as TerminalFixture
  // eslint-disable-next-line no-control-regex
  const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[=>78])/g
  // eslint-disable-next-line no-control-regex
  const WINDOW_TITLE = /\x1b\][02];[^\x07\x1b]*(?:\x07|\x1b\\)/g
  // eslint-disable-next-line no-control-regex
  const PROGRAM_STATUS = /\x1b\]7501;[^\x07\x1b]*(?:\x07|\x1b\\)/g
  const visibleText = (data: string) => data.replace(ESCAPES, '')
  /** Primeiro pedaço da gravação cujo texto visível contém `text`. */
  const chunkShowing = (text: string): number => {
    const index = recording.chunks.findIndex((chunk) => visibleText(chunk.data).includes(text))
    if (index < 0) throw new Error(`a gravação não mostra: ${text}`)
    return index
  }
  const output = (from: number, to = recording.chunks.length): string =>
    recording.chunks.slice(from, to).map((chunk) => chunk.data).join('')
  const TRUST_INDEX = chunkShowing('Folder access')
  const TRUST_AT = recording.chunks[TRUST_INDEX].t
  const PROVISIONAL = output(0, TRUST_INDEX)
  const TRUST_SCREEN = output(TRUST_INDEX, TRUST_INDEX + 1)
  const AFTER_TRUST = output(TRUST_INDEX + 1)

  /** Bancada de Codex sem yolo, com o xterm do tamanho da gravação (o Codex posiciona o cursor por linha e coluna). */
  const codexHarness = (): Harness => {
    const created = createHarness(CONTEXT, 'codex', true, false, 1, { args: [] })
    const sessions = (created.store as unknown as {
      sessions: Map<string, { terminal: { resize: (cols: number, rows: number) => void } }>
    }).sessions
    sessions.get(SESSION_ID)?.terminal.resize(recording.cols, recording.rows)
    return created
  }

  it('a gravação tem o que o teste supõe', () => {
    expect(visibleText(PROVISIONAL)).toContain('OpenAI Codex (v0.163.0)')
    expect(visibleText(PROVISIONAL)).toContain('Ask Codex to do anything')
    expect(PROVISIONAL).not.toMatch(WINDOW_TITLE)
    expect(PROVISIONAL).not.toMatch(PROGRAM_STATUS)
    expect(visibleText(TRUST_SCREEN)).toContain('Trust and continue')
    expect(AFTER_TRUST).toMatch(WINDOW_TITLE)
    expect(AFTER_TRUST).toMatch(PROGRAM_STATUS)
  })

  it('Gemini: a tela de login com a conta pessoal recusada marca accountRefused; o Claude com a mesma saída, não', async () => {
    const login = JSON.parse(
      readFileSync(join(__dirname, '__fixtures__/terminal-output/gemini-erro.json'), 'utf8'),
    ) as TerminalFixture
    const loginScreen = login.chunks.map((chunk) => chunk.data).join('')
    const resizeToRecording = (created: Harness) =>
      (created.store as unknown as { sessions: Map<string, { terminal: { resize: (cols: number, rows: number) => void } }> })
        .sessions.get(SESSION_ID)?.terminal.resize(login.cols, login.rows)

    harness = createHarness('', 'gemini')
    resizeToRecording(harness)
    harness.feed(loginScreen)
    await vi.advanceTimersByTimeAsync(3000)
    expect(harness.store.getSnapshot(SESSION_ID)?.accountRefused).toBe(true)
    harness.store.clear()

    harness = createHarness('', 'claude')
    resizeToRecording(harness)
    harness.feed(loginScreen)
    await vi.advanceTimersByTimeAsync(3000)
    expect(harness.store.getSnapshot(SESSION_ID)?.accountRefused).toBeUndefined()
  })

  it('não digita o contexto no compositor provisório: o Codex ainda vai perguntar se confia na pasta', async () => {
    harness = codexHarness()
    harness.feed(PROVISIONAL)
    // O tempo que o compositor provisório ficou de pé na gravação.
    await vi.advanceTimersByTimeAsync(TRUST_AT)
    expect(contextWrites(harness.writes)).toEqual([])

    harness.feed(TRUST_SCREEN)
    await vi.advanceTimersByTimeAsync(1500)
    expect(contextWrites(harness.writes)).toEqual([])
  })

  it('digita o contexto quando o chat abre, depois da confiança na pasta', async () => {
    harness = codexHarness()
    harness.feed(PROVISIONAL)
    await vi.advanceTimersByTimeAsync(TRUST_AT)
    harness.feed(TRUST_SCREEN)
    await vi.advanceTimersByTimeAsync(1500)

    harness.feed(AFTER_TRUST)
    await vi.advanceTimersByTimeAsync(400)

    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT])
    expect(contextWrites(harness.writes)).toHaveLength(1)
  })

  it('o título sozinho abre, quando o OSC 7501 não chega (ConPTY antigo, Codex 0.158 a 0.162)', async () => {
    harness = codexHarness()
    harness.feed(PROVISIONAL)
    await vi.advanceTimersByTimeAsync(TRUST_AT)
    harness.feed(TRUST_SCREEN)
    await vi.advanceTimersByTimeAsync(1500)

    harness.feed(AFTER_TRUST.replace(PROGRAM_STATUS, ''))
    await vi.advanceTimersByTimeAsync(400)

    expect(contextWrites(harness.writes)).toHaveLength(1)
  })

  it('o OSC 7501 sozinho abre, quando o título está desligado na configuração do Codex', async () => {
    harness = codexHarness()
    harness.feed(PROVISIONAL)
    await vi.advanceTimersByTimeAsync(TRUST_AT)
    harness.feed(TRUST_SCREEN)
    await vi.advanceTimersByTimeAsync(1500)

    harness.feed(AFTER_TRUST.replace(WINDOW_TITLE, ''))
    await vi.advanceTimersByTimeAsync(400)

    expect(contextWrites(harness.writes)).toHaveLength(1)
  })

  it('o título que o cmd.exe põe antes de o Codex desenhar não conta como chat aberto', async () => {
    harness = codexHarness()
    // No Windows o ConPTY repassa o título do console logo no começo.
    harness.feed('\x1b]0;C:\\WINDOWS\\system32\\cmd.exe - codex\x07')
    harness.feed(PROVISIONAL)
    await vi.advanceTimersByTimeAsync(TRUST_AT)

    expect(contextWrites(harness.writes)).toEqual([])
  })

  it('o título que chega com a tela de confiança ainda desenhada conta, porque o compositor já apareceu', async () => {
    harness = codexHarness()
    harness.feed(PROVISIONAL)
    await vi.advanceTimersByTimeAsync(TRUST_AT)
    harness.feed(TRUST_SCREEN)
    await vi.advanceTimersByTimeAsync(1500)
    // O ConPTY pode mandar o título antes do quadro que apaga a tela de
    // confiança: nesse instante não há compositor na tela.
    harness.feed('\x1b]0;projeto\x07')
    await vi.advanceTimersByTimeAsync(400)
    expect(contextWrites(harness.writes)).toEqual([])

    harness.feed(AFTER_TRUST.replace(WINDOW_TITLE, '').replace(PROGRAM_STATUS, ''))
    await vi.advanceTimersByTimeAsync(400)

    expect(contextWrites(harness.writes)).toHaveLength(1)
  })

  describe('a tela de confiança nova (Codex 0.158+)', () => {
    /** Bancada de Codex com o Yolo marcado, do tamanho da gravação. */
    const yoloCodexHarness = (): Harness => {
      const created = createHarness(CONTEXT, 'codex', true, false, 1, {
        args: ['--dangerously-bypass-approvals-and-sandbox'],
      })
      const sessions = (created.store as unknown as {
        sessions: Map<string, { terminal: { resize: (cols: number, rows: number) => void } }>
      }).sessions
      sessions.get(SESSION_ID)?.terminal.resize(recording.cols, recording.rows)
      return created
    }
    const enters = (writes: string[]) => writes.filter((data) => data === '\r')

    it('com o Yolo, o app confia na pasta sozinho e o contexto entra quando o chat abre', async () => {
      harness = yoloCodexHarness()
      harness.feed(PROVISIONAL)
      await vi.advanceTimersByTimeAsync(1000)
      harness.feed(TRUST_SCREEN)
      await vi.advanceTimersByTimeAsync(400)

      expect(enters(harness.writes)).toHaveLength(1)
      expect(contextWrites(harness.writes)).toEqual([])

      harness.feed(AFTER_TRUST)
      await vi.advanceTimersByTimeAsync(400)

      expect(contextWrites(harness.writes)).toHaveLength(1)
      expect(enters(harness.writes)).toHaveLength(1)
    })

    it('sem o Yolo, a decisão fica com a pessoa', async () => {
      harness = codexHarness()
      harness.feed(PROVISIONAL)
      await vi.advanceTimersByTimeAsync(1000)
      harness.feed(TRUST_SCREEN)
      await vi.advanceTimersByTimeAsync(3000)

      expect(enters(harness.writes)).toEqual([])
    })

    it('o card mostra que a tela espera uma decisão', async () => {
      harness = codexHarness()
      harness.feed(PROVISIONAL)
      await vi.advanceTimersByTimeAsync(1000)
      harness.feed(TRUST_SCREEN)
      await vi.advanceTimersByTimeAsync(3000)

      expect(harness.store.getSnapshot(SESSION_ID)?.activity).toBe('waiting_approval')
    })
  })

  it('o prazo de emergência não digita na tela de confiança que a pessoa deixou aberta', async () => {
    harness = codexHarness()
    harness.feed(PROVISIONAL)
    await vi.advanceTimersByTimeAsync(TRUST_AT)
    harness.feed(TRUST_SCREEN)
    // Os dígitos do contexto escolheriam uma opção do menu ("1. Trust and
    // continue", "2. Back to Agent Command Center").
    await vi.advanceTimersByTimeAsync(70_000)

    expect(contextWrites(harness.writes)).toEqual([])
  })

  it('sem nenhum sinal do chat, o contexto ainda sai no prazo de emergência', async () => {
    harness = codexHarness()
    harness.feed(PROVISIONAL)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(contextWrites(harness.writes)).toEqual([])

    await vi.advanceTimersByTimeAsync(31_000)

    expect(contextWrites(harness.writes)).toHaveLength(1)
  })
})

/**
 * A corrida entre a primeira tela da CLI e a resposta do `pty:spawn`.
 *
 * O `onData` é assinado antes do `spawn`, então os dois chegam em qualquer
 * ordem. No Windows o ConPTY pinta a tela primeiro quase sempre, e o spawn
 * bem-sucedido era tratado como falha — o card mostrava "Falha ao iniciar o
 * terminal." com a CLI viva atrás, e o texto inicial nunca era enviado.
 */
describe('TerminalSessionStore: relançamento automático do Codex depois do auto-update', () => {
  let harness: Harness | undefined
  const HANDOFF = 'Continue o trabalho do agente anterior: refatore o módulo de pagamentos.'
  const UPDATE_BANNER = '🎉Update ran successfully! Please restart Codex.'

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  async function relaunchAfterUpdate(current: Harness): Promise<void> {
    current.feed(`\r\n${UPDATE_BANNER}\r\n`)
    current.emitExit({ exitCode: 0 })
    await vi.advanceTimersByTimeAsync(0)
    current.feed(BOOT_ESCAPES)
    current.feed(CODEX_READY_PROMPT)
    // Bem mais que o prazo de emergência da entrega: se o texto fosse sair,
    // já teria saído.
    await vi.advanceTimersByTimeAsync(15_000)
  }

  it('não reenvia o texto de passagem e diz no bloco o que fazer', async () => {
    harness = createHarness(HANDOFF, 'codex', true, false, 1, { initialTextIsHandoff: true })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    expect(harness.contextBodies).toEqual([HANDOFF])

    await relaunchAfterUpdate(harness)

    expect(harness.spawnRequests).toHaveLength(2)
    expect(harness.contextBodies, 'a passagem foi entregue de novo ao Codex relançado').toEqual([HANDOFF])
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toContain('não foi reenviado')
  })

  const PRESET_OPENING = `${CONTEXT}\n\n=== Primeiro pedido ===\nfaça isto\r`
  const PRESET_EXTRAS = { initialTextIsHandoff: true, contextWithoutRequest: CONTEXT }

  it('primeiro pedido de preset: relançar leva o contexto e nunca repete o pedido', async () => {
    harness = createHarness(PRESET_OPENING, 'codex', true, false, 1, PRESET_EXTRAS)
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    expect(harness.contextBodies.join('\n')).toContain('faça isto')
    let seen = harness.contextBodies.length
    const delivered = () => {
      const bodies = harness!.contextBodies.slice(seen).join('\n')
      seen = harness!.contextBodies.length
      return bodies
    }

    await relaunchAfterUpdate(harness)
    const automatic = delivered()
    expect(automatic).toContain(DELIVERED_QUALITY_CONTEXT)
    expect(automatic).not.toContain('faça isto')
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toContain('primeiro pedido não foi reenviado')

    // Reiniciar pela pessoa, duas vezes: o canvas continua mandando o bloco com o pedido.
    for (let turn = 0; turn < 2; turn += 1) {
      harness.store.restart(SESSION_ID, { command: 'codex', cwd: '/tmp', initialText: PRESET_OPENING, ...PRESET_EXTRAS })
      await vi.advanceTimersByTimeAsync(0)
      harness.feed(BOOT_ESCAPES)
      harness.feed(CODEX_READY_PROMPT)
      await vi.advanceTimersByTimeAsync(15_000)
      const manual = delivered()
      expect(manual).toContain(DELIVERED_QUALITY_CONTEXT)
      expect(manual).not.toContain('faça isto')
    }
  })

  it('primeiro pedido de preset ainda não digitado: o relançamento faz a primeira entrega', async () => {
    harness = createHarness(PRESET_OPENING, 'codex', true, false, 1, PRESET_EXTRAS)
    harness.feed(BOOT_ESCAPES)
    await vi.advanceTimersByTimeAsync(0)
    expect(contextWrites(harness.writes)).toHaveLength(0)
    const seen = harness.contextBodies.length

    await relaunchAfterUpdate(harness)

    expect(harness.contextBodies.slice(seen).join('\n')).toContain('faça isto')
    expect(contextWrites(harness.writes).length).toBeGreaterThan(0)
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toBeUndefined()
  })

  it('o ticket da cadeia vai só no primeiro spawn; o relançamento é spawn comum na mesma conta', async () => {
    harness = createHarness(HANDOFF, 'codex', true, false, 1, {
      initialTextIsHandoff: true,
      accountId: 'conta-b',
      providerId: 'codex',
      accountMode: 'chain',
      chainTicket: 'ticket-1',
    })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnRequests).toEqual([
      { accountId: 'conta-b', providerId: 'codex', accountMode: 'chain', chainTicket: 'ticket-1' },
      { accountId: 'conta-b', providerId: 'codex', accountMode: 'chain', chainTicket: undefined },
    ])
    expect(harness.spawnRequests[1]).not.toHaveProperty('chainTicket', 'ticket-1')
  })

  it('sem passagem, a instrução de largada volta a ser entregue, como antes', async () => {
    harness = createHarness(CONTEXT, 'codex')
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT])

    await relaunchAfterUpdate(harness)

    expect(harness.spawnRequests).toHaveLength(2)
    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT, DELIVERED_QUALITY_CONTEXT])
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toBeUndefined()
  })

  const CODEX_REFERENCE: AgentSessionReference = {
    version: 1,
    provider: 'codex',
    sessionId: 'codex-session-123',
    cwd: '/tmp',
    capturedAt: 123,
  }
  const PLAIN_CODEX_ARGS = ['--dangerously-bypass-approvals-and-sandbox']
  const RESUME_CODEX_ARGS = ['resume', '--dangerously-bypass-approvals-and-sandbox', 'codex-session-123']

  it('retoma a conversa que o processo reportou quando ela é exata', async () => {
    harness = createHarness('', 'codex')
    harness.feedSession({ ptySessionId: PTY_SESSION_ID, ...CODEX_REFERENCE })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnArgs).toEqual(RESUME_CODEX_ARGS)
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toBeUndefined()
  })

  it('num bloco sem pasta, retoma na pasta real que o processo reportou', async () => {
    // "Local (sem projeto)": o bloco não tem pasta e o PTY caiu na do usuário.
    harness = createHarness('', 'codex', true, false, 1, { cwd: '' })
    harness.feedSession({ ptySessionId: PTY_SESSION_ID, ...CODEX_REFERENCE, cwd: '/home/pessoa' })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnArgs).toEqual(RESUME_CODEX_ARGS)
    expect(harness.spawnCwds, 'o relançamento sobe na mesma pasta em que a CLI estava').toEqual(['', '/home/pessoa'])
  })

  it('não retoma uma referência só restaurada num bloco sem pasta, e diz por quê', async () => {
    harness = createHarness('', 'codex', true, false, 1, {
      cwd: '',
      agentSession: { ...CODEX_REFERENCE, cwd: '/home/pessoa' },
    })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnArgs).toEqual(PLAIN_CODEX_ARGS)
    const warning = harness.store.getSnapshot(SESSION_ID)?.contextWarning ?? ''
    expect(warning).toContain(CODEX_RELAUNCH_NEW_CONVERSATION_NOTICE())
    expect(warning).toContain('não tem pasta de trabalho')
    expect(warning).not.toContain('codex-session-123')
    // Conversa nova, mas nada é digitado nela: nem `/resume`, nem contexto.
    expect(harness.writes.some((data) => data.includes('/resume'))).toBe(false)
    expect(harness.contextBodies).toEqual([])
  })

  it('não retoma a conversa de outra conta no relançamento', async () => {
    // O bloco foi trocado para a conta B e ainda guarda a conversa da conta A;
    // antes, qualquer referência bastava e o Codex a retomava na conta B.
    harness = createHarness('', 'codex', true, false, 1, {
      accountId: 'conta-b',
      providerId: 'codex',
      agentSession: { ...CODEX_REFERENCE, accountId: 'conta-a' },
    })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnArgs).toEqual(PLAIN_CODEX_ARGS)
    const warning = harness.store.getSnapshot(SESSION_ID)?.contextWarning ?? ''
    expect(warning).toContain('outra conta')
    expect(warning).not.toContain('conta-a')
    expect(warning).not.toContain('codex-session-123')
  })

  it('não repete no relançamento a retomada que a CLI recusou neste spawn', async () => {
    const onResumeFailure = vi.fn()
    harness = createHarness('', 'codex', true, false, 1, {
      agentSession: CODEX_REFERENCE,
      resumeAgentSession: true,
      onResumeFailure,
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.spawnArgs).toEqual(RESUME_CODEX_ARGS)

    harness.feed(BOOT_ESCAPES)
    harness.feed(`${String.fromCharCode(0x25a0)} Your access token could not be refreshed. Please log out and sign in again.\r\n`)
    await vi.advanceTimersByTimeAsync(50)
    expect(onResumeFailure).toHaveBeenCalledWith('auth', CODEX_REFERENCE)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnArgs).toEqual(PLAIN_CODEX_ARGS)
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toContain('pediu login')
  })

  const EXPIRED = { sessionId: 'codex-session-123', reason: 'expired' as const, at: 1 }

  it('a escolha "Escolher na lista" sobrevive ao relançamento: digita /resume e não avisa conversa nova', async () => {
    harness = createHarness('/resume', 'codex', true, false, 1, {
      agentSession: CODEX_REFERENCE,
      resumeFailure: EXPIRED,
      resumeChoice: 'picker',
    })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)
    const resumeWrites = () => harness!.writes.filter((data) => data.includes('/resume')).length
    expect(resumeWrites()).toBe(1)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnArgs).toEqual(PLAIN_CODEX_ARGS)
    expect(resumeWrites(), 'o /resume não foi digitado de novo no relançamento').toBe(2)
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toBeUndefined()
  })

  it('a escolha "Abrir conversa nova" sobrevive ao relançamento: o agente recebe o aviso de não presumir o histórico', async () => {
    harness = createHarness('', 'codex', true, false, 1, {
      agentSession: CODEX_REFERENCE,
      resumeFailure: EXPIRED,
      resumeChoice: 'new',
    })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnArgs).toEqual(PLAIN_CODEX_ARGS)
    expect(harness.contextBodies).toHaveLength(1)
    expect(harness.contextBodies[0]).toContain('conversa')
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toBeUndefined()
  })

  it('também não retoma quando o nó já registrou a falha da conversa', async () => {
    harness = createHarness('', 'codex', true, false, 1, {
      agentSession: CODEX_REFERENCE,
      resumeFailure: { sessionId: 'codex-session-123', reason: 'expired', at: 1 },
    })
    harness.feed(BOOT_ESCAPES)
    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(400)

    await relaunchAfterUpdate(harness)

    expect(harness.spawnArgs).toEqual(PLAIN_CODEX_ARGS)
    expect(harness.store.getSnapshot(SESSION_ID)?.contextWarning).toContain('não existe mais')
  })
})

/**
 * A resposta da CLI a um spawn que subiu com argumentos de retomada.
 *
 * As frases são as das CLIs medidas (ver `resume-outcome-detector.ts`); aqui
 * o que se prova é QUANDO o store avisa: só num spawn de retomada que subiu
 * um processo novo, uma vez, dentro da janela do boot.
 */
describe('TerminalSessionStore: resposta da CLI a uma retomada', () => {
  let harness: Harness | undefined
  const ESC = String.fromCharCode(27)
  const CRLF = String.fromCharCode(13, 10)
  const CLAUDE_REFERENCE: AgentSessionReference = {
    version: 1,
    provider: 'claude',
    sessionId: 'claude-session-123',
    cwd: '/tmp',
    capturedAt: 123,
  }
  /** O que o Claude 2.1.x imprime antes de sair com 1, com a cor de erro. */
  const NOT_FOUND = `${ESC}[31mNo conversation found with session ID: claude-session-123${ESC}[39m${CRLF}`

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  function resumeHarness(
    onResumeFailure: (reason: AgentResumeFailure['reason'], reference: AgentSessionReference) => void,
    options: { deferSpawn?: boolean; cwd?: string; resumeAgentSession?: boolean } = {},
  ): Harness {
    return createHarness('', 'claude', true, options.deferSpawn ?? false, 1, {
      agentSession: CLAUDE_REFERENCE,
      resumeAgentSession: options.resumeAgentSession ?? true,
      onResumeFailure,
      ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
    })
  }

  it('avisa uma vez quando a CLI responde que a conversa não existe', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure)
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.spawnArgs).toEqual(['--resume', 'claude-session-123', '--dangerously-skip-permissions'])

    harness.feed(BOOT_ESCAPES)
    // Partida entre dois pedaços, e depois redesenhada: um aviso só.
    harness.feed('No conversation found with ses')
    harness.feed(`sion ID: claude-session-123${CRLF}`)
    harness.feed(NOT_FOUND)
    harness.emitExit({ exitCode: 1 })
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).toHaveBeenCalledTimes(1)
    expect(onResumeFailure).toHaveBeenCalledWith('expired', CLAUDE_REFERENCE)
  })

  describe('Gemini: retomada pelo ID conforme a versão, recusa só com a saída 42', () => {
    const GEMINI_REFERENCE: AgentSessionReference = {
      version: 1,
      provider: 'gemini',
      sessionId: '3f0c2a1e-8b7d-4c3e-9a1f-2b3c4d5e6f70',
      cwd: '/tmp',
      capturedAt: 123,
    }
    const INVALID_ID = `Error resuming session: Invalid session identifier "${GEMINI_REFERENCE.sessionId}".${CRLF}  Searched for sessions in /home/pessoa/.gemini/tmp/tmp/chats.${CRLF}`
    const NO_SESSIONS = `Error resuming session: No previous sessions found for this project.${CRLF}`

    function geminiHarness(
      onResumeFailure: (reason: AgentResumeFailure['reason'], reference: AgentSessionReference) => void,
      options: { cliVersion?: string | null; deferSpawn?: boolean } = {},
    ): Harness {
      return createHarness('', 'gemini', true, options.deferSpawn ?? false, 1, {
        agentSession: GEMINI_REFERENCE,
        resumeAgentSession: true,
        cliVersion: 'cliVersion' in options ? options.cliVersion : '0.57.0',
        onResumeFailure,
      })
    }

    it('na 0.57 sobe com --resume <id>; o ID de outra conversa não conta', async () => {
      const onResumeFailure = vi.fn()
      harness = geminiHarness(onResumeFailure)
      await vi.advanceTimersByTimeAsync(0)
      expect(harness.spawnArgs).toEqual(['--resume', GEMINI_REFERENCE.sessionId, '--dangerously-skip-permissions'])

      harness.feed(INVALID_ID.replaceAll(GEMINI_REFERENCE.sessionId, '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'))
      harness.emitExit({ exitCode: 42 })
      await vi.advanceTimersByTimeAsync(50)
      expect(onResumeFailure).not.toHaveBeenCalled()
    })

    it.each([
      ['ID inexistente', INVALID_ID],
      ['pasta sem conversa', NO_SESSIONS],
    ])('%s: avisa `expired` quando o Gemini sai com 42', async (_label, output) => {
      const onResumeFailure = vi.fn()
      harness = geminiHarness(onResumeFailure)
      await vi.advanceTimersByTimeAsync(0)

      harness.feed(output)
      await vi.advanceTimersByTimeAsync(50)
      expect(onResumeFailure, 'a frase sozinha não basta').not.toHaveBeenCalled()

      harness.emitExit({ exitCode: 42 })
      await vi.advanceTimersByTimeAsync(50)
      expect(onResumeFailure).toHaveBeenCalledTimes(1)
      expect(onResumeFailure).toHaveBeenCalledWith('expired', GEMINI_REFERENCE)
    })

    it('a frase seguida de uma saída comum não é recusa', async () => {
      const onResumeFailure = vi.fn()
      harness = geminiHarness(onResumeFailure)
      await vi.advanceTimersByTimeAsync(0)

      harness.feed(NO_SESSIONS)
      harness.emitExit({ exitCode: 0 })
      await vi.advanceTimersByTimeAsync(50)
      expect(onResumeFailure).not.toHaveBeenCalled()
    })

    it('a saída antes da resposta do spawn só avisa quando o spawn confirma o processo novo', async () => {
      const onResumeFailure = vi.fn()
      harness = geminiHarness(onResumeFailure, { deferSpawn: true })
      await vi.advanceTimersByTimeAsync(0)

      harness.feed(NO_SESSIONS)
      harness.emitExit({ exitCode: 42 })
      await vi.advanceTimersByTimeAsync(50)
      expect(onResumeFailure).not.toHaveBeenCalled()

      harness.resolveSpawn()
      await vi.advanceTimersByTimeAsync(50)
      expect(onResumeFailure).toHaveBeenCalledTimes(1)
      expect(onResumeFailure).toHaveBeenCalledWith('expired', GEMINI_REFERENCE)
    })

    it('sem versão o store não monta a retomada, mesmo com o pedido do canvas', async () => {
      const onResumeFailure = vi.fn()
      harness = geminiHarness(onResumeFailure, { cliVersion: null })
      await vi.advanceTimersByTimeAsync(0)
      expect(harness.spawnArgs).toEqual(['--dangerously-skip-permissions'])

      harness.feed(NO_SESSIONS)
      harness.emitExit({ exitCode: 42 })
      await vi.advanceTimersByTimeAsync(50)
      expect(onResumeFailure).not.toHaveBeenCalled()
    })
  })

  it('avisa `auth` quando a CLI pede login ao retomar', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure)
    await vi.advanceTimersByTimeAsync(0)

    harness.feed(`${BOOT_ESCAPES}${READY_PROMPT}${CRLF}  Not logged in ${String.fromCharCode(0xb7)} Please run /login${CRLF}`)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).toHaveBeenCalledTimes(1)
    expect(onResumeFailure).toHaveBeenCalledWith('auth', CLAUDE_REFERENCE)
  })

  it('só conta `expired` com o ID da conversa que este spawn tentou retomar', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure)
    await vi.advanceTimersByTimeAsync(0)

    harness.feed(BOOT_ESCAPES)
    harness.feed(`No conversation found with session ID: outra-conversa-456${CRLF}`)
    await vi.advanceTimersByTimeAsync(50)
    expect(onResumeFailure, 'a frase fala de outra conversa').not.toHaveBeenCalled()

    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)
    expect(onResumeFailure).toHaveBeenCalledTimes(1)
    expect(onResumeFailure).toHaveBeenCalledWith('expired', CLAUDE_REFERENCE)
  })

  it('não toma o histórico redesenhado de uma retomada que deu certo pela resposta da CLI', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure)
    await vi.advanceTimersByTimeAsync(0)

    // O boot do `claude --resume` redesenha a conversa anterior antes da
    // entrada, com as frases de falha que ela viu: de outra conversa, num
    // resultado de ferramenta (⎿) ou na continuação recuada dele.
    const ASSISTANT = String.fromCharCode(0x23fa)
    const RESULT = String.fromCharCode(0x23bf)
    const DOT = String.fromCharCode(0xb7)
    harness.feed(BOOT_ESCAPES)
    harness.feed(
      [
        `${ASSISTANT} Bash(claude --resume outra-conversa-456)`,
        `  ${RESULT}  No conversation found with session ID: outra-conversa-456`,
        `  ${RESULT}  Not logged in ${DOT} Please run /login`,
        `${ASSISTANT} Bash(claude -p "oi")`,
        `  ${RESULT}  Error: Exit code 1`,
        `     Not logged in ${DOT} Please run /login`,
        '',
      ].join(CRLF),
    )
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).not.toHaveBeenCalled()
  })

  it('nunca avisa num spawn sem retomada, mesmo com a mesma saída', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure, { resumeAgentSession: false })
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.spawnArgs).toEqual(['--dangerously-skip-permissions'])

    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).not.toHaveBeenCalled()
  })

  it('nunca avisa quando a retomada pedida não é exata e o spawn sobe sem argumentos', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure, { cwd: '/outra-pasta' })
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.spawnArgs).toEqual(['--dangerously-skip-permissions'])

    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).not.toHaveBeenCalled()
  })

  it('segura a falha vista antes de o spawn responder e avisa quando ele confirma', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure, { deferSpawn: true })

    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)
    expect(onResumeFailure, 'ainda pode ser o eco de um processo anterior').not.toHaveBeenCalled()

    harness.resolveSpawn()
    await vi.advanceTimersByTimeAsync(50)
    expect(onResumeFailure).toHaveBeenCalledTimes(1)
    expect(onResumeFailure).toHaveBeenCalledWith('expired', CLAUDE_REFERENCE)
  })

  it('nunca avisa no reanexo a um PTY vivo, nem pelo eco do buffer antigo', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure, { deferSpawn: true })

    harness.feed(NOT_FOUND)
    harness.setSpawnResult({ ok: true, reused: true })
    harness.resolveSpawn()
    await vi.advanceTimersByTimeAsync(50)
    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).not.toHaveBeenCalled()
  })

  it('para de ler quando alguém escreve na entrada', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure)
    await vi.advanceTimersByTimeAsync(0)

    await harness.store.typeText(SESSION_ID, 'explique o erro No conversation found')
    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).not.toHaveBeenCalled()
  })

  it('depois do onboarding do Claude, responder a ele não fecha a janela e a conversa ausente é reconhecida', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure)
    await vi.advanceTimersByTimeAsync(0)

    harness.feed(`${BOOT_ESCAPES}${ESC}[18;2HLet's${ESC}[1Cget${ESC}[1Cstarted.${ESC}[20;2HChoose${ESC}[1Cthe${ESC}[1Ctext${ESC}[1Cstyle${ESC}[1Cthat${ESC}[1Clooks${ESC}[1Cbest${ESC}[1Cwith${ESC}[1Cyour${ESC}[1Cterminal${CRLF}`)
    await vi.advanceTimersByTimeAsync(40_000)
    await harness.store.typeText(SESSION_ID, 'x')
    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).toHaveBeenCalledTimes(1)
    expect(onResumeFailure).toHaveBeenCalledWith('expired', CLAUDE_REFERENCE)
  })

  it('depois da confiança na pasta, responder a ela não fecha a janela e a conversa ausente é reconhecida', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure)
    await vi.advanceTimersByTimeAsync(0)

    // Claude Code 2.1.355: a confiança vem antes de o ID ser conferido.
    harness.feed(`${BOOT_ESCAPES}Trust this folder?${CRLF}${CRLF}❯ No, exit${CRLF}${ESC}[2CYes,${ESC}[1CI${ESC}[1Ctrust${ESC}[1Cthis${ESC}[1Cfolder${CRLF}`)
    await harness.store.typeText(SESSION_ID, 'x')
    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).toHaveBeenCalledWith('expired', CLAUDE_REFERENCE)
  })

  it('para de ler quando a janela do boot acaba', async () => {
    const onResumeFailure = vi.fn()
    harness = resumeHarness(onResumeFailure)
    await vi.advanceTimersByTimeAsync(0)

    await vi.advanceTimersByTimeAsync(31_000)
    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)

    expect(onResumeFailure).not.toHaveBeenCalled()
  })

  it('um erro de quem ouve não impede a saída de chegar ao terminal', async () => {
    harness = resumeHarness(() => {
      throw new Error('falha da interface')
    })
    await vi.advanceTimersByTimeAsync(0)

    harness.feed(NOT_FOUND)
    await vi.advanceTimersByTimeAsync(50)

    expect(harness.store.getTranscript(SESSION_ID).text).toContain('No conversation found with session ID')
  })
})

/**
 * A gaveta monta o xterm do bloco aberto num container só, reaproveitado entre
 * blocos. Um bloco segurado ("aguardando escolha") ainda não tem sessão.
 */
describe('TerminalSessionStore: gaveta aberta num bloco sem sessão', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  it('tira do container o terminal do bloco anterior, que receberia os cliques e as teclas', () => {
    harness = createHarness('')
    // O container ainda mostra o xterm de `terminal-1`, vivo, quando a gaveta
    // passa para o bloco segurado. Sem o nó do DOM aqui (o teste roda sem
    // DOM), basta um container com os dois métodos que `attach` usa.
    const previousTerminal = { dono: SESSION_ID }
    const children: object[] = [previousTerminal]
    const container = {
      children,
      removeChild: (child: object) => {
        children.splice(children.indexOf(child), 1)
        return child
      },
    } as unknown as HTMLElement

    harness.store.attach('bloco-segurado', container)

    expect(children, 'o xterm do bloco anterior continuaria na gaveta do bloco segurado').toEqual([])
    // O bloco anterior só sai da tela: a sessão dele segue viva.
    expect(harness.store.getSnapshot(SESSION_ID)).toBeDefined()
  })
})

describe('TerminalSessionStore: saída antes da resposta do spawn', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  it('não marca erro quando a CLI desenha antes de o spawn responder', async () => {
    harness = createHarness(CONTEXT, 'claude', true, true)

    // A CLI já está de pé e pintando: a sessão sai de 'starting'.
    harness.feed(BOOT_ESCAPES)
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(50)
    expect(harness.store.getSnapshot(SESSION_ID)?.activity).not.toBe('starting')

    // Só agora o IPC volta, com o sucesso que sempre foi verdade.
    harness.resolveSpawn()
    await vi.advanceTimersByTimeAsync(50)

    const snapshot = harness.store.getSnapshot(SESSION_ID)
    expect(snapshot?.activity).not.toBe('error')
    expect(snapshot?.message).toBeUndefined()
  })

  it('entrega o texto inicial mesmo com a saída chegando primeiro', async () => {
    harness = createHarness(CONTEXT, 'claude', true, true)

    harness.feed(BOOT_ESCAPES)
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(50)

    harness.resolveSpawn()
    await vi.advanceTimersByTimeAsync(1600)

    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT])
  })

  it('ainda marca erro quando o spawn falha antes de qualquer saída', async () => {
    harness = createHarness(CONTEXT, 'claude', true, true)
    ;(
      globalThis as unknown as {
        window: { felixo: { pty: { spawn: () => Promise<unknown> } } }
      }
    ).window.felixo.pty.spawn = async () => ({ ok: false, message: 'comando não encontrado' })

    harness.store.clear()
    harness.store.ensure(SESSION_ID, {
      command: 'claude',
      args: [],
      cwd: '/tmp',
      initialText: CONTEXT,
    })
    await vi.advanceTimersByTimeAsync(50)

    const snapshot = harness.store.getSnapshot(SESSION_ID)
    expect(snapshot?.activity).toBe('error')
    expect(snapshot?.message).toBe('comando não encontrado')
  })

  it('insere referências de arquivos arrastados sem enviar Enter', async () => {
    harness = createHarness('')
    ;(globalThis as unknown as { window: { felixo: { getFilePath: (file: File) => string } } }).window.felixo.getFilePath =
      (file) => `/tmp/${file.name}`

    harness.store.handleFileDrop(SESSION_ID, [
      { name: 'um arquivo.txt' } as File,
      { name: 'ação.png' } as File,
    ])
    await vi.advanceTimersByTimeAsync(0)

    const dropped = harness.writes.find((data) => data.includes('Arquivos arrastados'))
    expect(dropped).toContain('"/tmp/um arquivo.txt"')
    expect(dropped).toContain('"/tmp/ação.png"')
    expect(dropped).not.toContain('\r')
  })

  it('captura e expõe o ID do agente sem guardar conteúdo da conversa', async () => {
    harness = createHarness('')
    harness.feedSession({
      ptySessionId: PTY_SESSION_ID,
      version: 1,
      provider: 'codex',
      sessionId: 'codex-session-123',
      cwd: '/tmp',
      capturedAt: 123,
    })
    await vi.advanceTimersByTimeAsync(0)

    const metadata = harness.store.getSessionMetadata(SESSION_ID)
    expect(metadata?.agentSessionId).toBe('codex-session-123')
    expect(metadata?.agentSession?.cwd).toBe('/tmp')
  })

  it('usa o ID persistido na retomada e não injeta /resume genérico', async () => {
    harness = createHarness('')
    harness.store.restart(SESSION_ID, {
      command: 'codex',
      args: ['--dangerously-bypass-approvals-and-sandbox'],
      cwd: '/tmp',
      resumeAgentSession: true,
      agentSession: {
        version: 1,
        provider: 'codex',
        sessionId: 'codex-session-123',
        cwd: '/tmp',
        capturedAt: 123,
      },
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.spawnArgs).toEqual([
      'resume',
      '--dangerously-bypass-approvals-and-sandbox',
      'codex-session-123',
    ])
    expect(harness.writes.some((data) => data.includes('/resume'))).toBe(false)
  })

  it('Reiniciar numa retomada exata sobe a conversa e digita o contexto, sem Enter', async () => {
    harness = createHarness(CONTEXT, 'claude', true, false, 1, {
      cwd: '/tmp',
      resumeAgentSession: true,
      agentSession: { version: 1, provider: 'claude', sessionId: 'claude-session-123', cwd: '/tmp', capturedAt: 123 },
    })
    await vi.advanceTimersByTimeAsync(60_000)

    expect(harness.spawnArgs).toEqual(expect.arrayContaining(['--resume', 'claude-session-123']))
    expect(harness.contextBodies).toEqual([DELIVERED_QUALITY_CONTEXT])
    expect(contextWrites(harness.writes)).toHaveLength(1)
    expect(harness.writes.some((data) => data.includes('\r'))).toBe(false)
  })

  // Medido no Claude Code 2.1.358 (30/12/2026): numa conversa grande parada há dias, a CLI redesenha os pedidos
  // antigos com o marcador da entrada e, embaixo, pergunta como retomar. "2" começaria outra conversa.
  describe('com o Claude perguntando como retomar uma conversa grande', () => {
    const CONVERSA = ['❯ Pedido antigo', '● Resposta antiga.', '─'.repeat(60), '']
    const MENU = ['  Resume this conversation?', '  ❯ 1. Resume', '    2. Start a new conversation', '  enter to confirm · esc to resume']
    const ENTRADA = ['❯ ', '─'.repeat(60)]
    const tela = (...linhas: string[]) => `\x1b[2J\x1b[H${linhas.join('\r\n')}`
    const escritas = () => harness!.writes.filter((data) => data.trim() !== '')

    beforeEach(() => {
      harness = createHarness(CONTEXT, 'claude', true, false, 1, {
        cwd: '/tmp',
        resumeAgentSession: true,
        agentSession: { version: 1, provider: 'claude', sessionId: 'claude-session-123', cwd: '/tmp', capturedAt: 123 },
      })
    })

    it('o contexto espera a resposta da pessoa, mesmo depois do prazo de emergência', async () => {
      // No macOS os pedidos antigos chegam num pedaço e o menu em outro.
      harness!.feed(tela(...CONVERSA))
      await vi.advanceTimersByTimeAsync(300)
      harness!.feed(MENU.join('\r\n'))
      await vi.advanceTimersByTimeAsync(90_000)
      expect(escritas()).toEqual([])

      harness!.feed(tela(...CONVERSA, ...ENTRADA))
      await vi.advanceTimersByTimeAsync(1_000)
      expect(contextWrites(harness!.writes)).toHaveLength(1)
    })

    it('o menu que abre depois da escrita não leva o contexto embora', async () => {
      harness!.feed(tela(...CONVERSA, ...ENTRADA))
      await vi.advanceTimersByTimeAsync(1_000)
      expect(contextWrites(harness!.writes)).toHaveLength(1)

      harness!.feed(tela(...CONVERSA, ...MENU))
      await vi.advanceTimersByTimeAsync(90_000)
      expect(contextWrites(harness!.writes)).toHaveLength(1)

      ;(harness!.store as unknown as { sessions: Map<string, { terminal: { input: (data: string) => void } }> }).sessions
        .get(SESSION_ID)!
        .terminal.input('\r')
      harness!.feed(tela(...CONVERSA, ...ENTRADA))
      await vi.advanceTimersByTimeAsync(3_000)
      expect(contextWrites(harness!.writes)).toHaveLength(2)
    })
  })

  it('não passa o UUID persistido ao Gemini quando a retomada automática não é segura', async () => {
    harness = createHarness('')
    harness.store.restart(SESSION_ID, {
      command: 'gemini',
      args: ['--yolo'],
      cwd: '/tmp',
      resumeAgentSession: true,
      agentSession: {
        version: 1,
        provider: 'gemini',
        sessionId: 'gemini-session-123',
        cwd: '/tmp',
        capturedAt: 123,
      },
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.spawnArgs).toEqual(['--yolo'])
    expect(harness.spawnArgs).not.toContain('gemini-session-123')
  })

  it('restart acionado pelo drawer preserva a conta selecionada', async () => {
    harness = createHarness('')
    harness.store.restart(SESSION_ID, {
      command: 'claude',
      args: ['--dangerously-skip-permissions'],
      cwd: '/tmp',
      accountId: 'claude-pessoal',
      providerId: 'claude',
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.spawnRequests.at(-1)).toEqual({
      accountId: 'claude-pessoal',
      providerId: 'claude',
    })
  })

  it('restart acionado pelo drawer sem accountId mantém o login do sistema', async () => {
    harness = createHarness('')
    harness.store.restart(SESSION_ID, {
      command: 'claude',
      args: ['--dangerously-skip-permissions'],
      cwd: '/tmp',
      providerId: 'claude',
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.spawnRequests.at(-1)).toEqual({
      accountId: undefined,
      providerId: 'claude',
    })
  })

  it('ignora o drop quando a sessão já foi encerrada', async () => {
    harness = createHarness('')
    ;(globalThis as unknown as { window: { felixo: { getFilePath: (file: File) => string } } }).window.felixo.getFilePath =
      () => '/tmp/encerrado.txt'

    harness.store.remove(SESSION_ID)
    harness.store.handleFileDrop(SESSION_ID, [{ name: 'encerrado.txt' } as File])
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.writes).toEqual([])
  })
})

/**
 * Portão `hasTypedInputSelection`: decide se o Backspace pós-Ctrl+A pode
 * mandar a sequência de limpeza ou se deve deixar a tecla crua seguir para o
 * PTY.
 *
 * Testado com um `terminal` falso, não o xterm de verdade: `terminal.select()`
 * exige `SelectionService`, que só existe depois de `terminal.open(container)`
 * num DOM real — e a suíte roda em `environment: 'node'` (sem DOM), como o
 * resto deste arquivo. O gate em si só lê `hasSelection()`/`getSelection()`
 * e compara com o que foi guardado, então um dublê que responde essas duas
 * chamadas exercita exatamente a lógica sob teste sem precisar do xterm real.
 */
describe('TerminalSessionStore: portão hasTypedInputSelection', () => {
  function fakeSession(opts: {
    selectedInput?: { selection: string; text: string; visualLineCount: number }
    hasSelection: boolean
    selection: string
  }) {
    return {
      selectedInput: opts.selectedInput,
      terminal: {
        hasSelection: () => opts.hasSelection,
        getSelection: () => opts.selection,
      },
    }
  }

  function gate(store: TerminalSessionStore, session: unknown): boolean {
    return (store as unknown as { hasTypedInputSelection: (session: unknown) => boolean }).hasTypedInputSelection(
      session,
    )
  }

  it('abre quando a seleção lida ainda é a que o Ctrl+A guardou', () => {
    const store = new TerminalSessionStore()
    const session = fakeSession({
      selectedInput: { selection: 'abc', text: 'abc', visualLineCount: 1 },
      hasSelection: true,
      selection: 'abc',
    })

    expect(gate(store, session)).toBe(true)
  })

  it('fecha quando não houve Ctrl+A nenhum', () => {
    const store = new TerminalSessionStore()
    const session = fakeSession({ selectedInput: undefined, hasSelection: true, selection: 'abc' })

    expect(gate(store, session)).toBe(false)
  })

  it('fecha quando a seleção lida diverge da guardada — não apaga um caractere em silêncio', () => {
    const store = new TerminalSessionStore()
    // Simula o que a anotação original suspeitava: a seleção do xterm mudou
    // por fora do Ctrl+A (repintura, clique, seleção do mouse) e passou a
    // cobrir outra coisa — a guardada no Ctrl+A não bate mais.
    const session = fakeSession({
      selectedInput: { selection: 'abc', text: 'abc', visualLineCount: 1 },
      hasSelection: true,
      selection: 'ab',
    })

    expect(gate(store, session)).toBe(false)
  })

  it('fecha quando a seleção foi limpa depois do Ctrl+A', () => {
    const store = new TerminalSessionStore()
    const session = fakeSession({
      selectedInput: { selection: 'abc', text: 'abc', visualLineCount: 1 },
      hasSelection: false,
      selection: 'abc',
    })

    expect(gate(store, session)).toBe(false)
  })
})

/**
 * Os dois caminhos de link do xterm — texto que parece URL (WebLinksAddon) e
 * hyperlink OSC 8 (`linkHandler`) — precisam cair no mesmo gesto. Sem o
 * `linkHandler`, o xterm abre OSC 8 com clique simples, `confirm()` e um
 * `window.open()` sem URL que o processo principal recebe como about:blank.
 *
 * O gesto nunca abre o link: pede o menu de destino (`link-chooser-store`),
 * que mostra para onde ele vai e pergunta navegador, Página Web ou copiar.
 */
describe('TerminalSessionStore: links do terminal', () => {
  type LinkHandler = {
    activate: (event: MouseEvent, text: string, range: unknown) => void
    hover?: (event: MouseEvent, text: string, range: unknown) => void
    leave?: (event: MouseEvent, text: string, range: unknown) => void
    allowNonHttpProtocols?: boolean
  }
  type LinkSession = {
    hoveredLink?: string
    hoveredLinkPoint?: { x: number; y: number }
    linkGestureOrigin?: { clientX: number; clientY: number }
    terminal: { options: { linkHandler?: LinkHandler | null }; hasSelection: () => boolean }
  }

  const RANGE = { start: { x: 1, y: 1 }, end: { x: 10, y: 1 } }
  const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b)
  let harness: Harness | undefined
  let opened: string[]

  function mouse(init: Partial<MouseEvent> = {}) {
    return { ctrlKey: false, metaKey: false, button: 0, ...init } as MouseEvent
  }

  function linkSession(current: Harness): LinkSession {
    const session = (current.store as unknown as { sessions: Map<string, LinkSession> }).sessions.get(SESSION_ID)
    if (!session) throw new Error('sessão não criada')
    return session
  }

  /** O link pedido ao menu, ou `null` se nenhum gesto chegou a pedir. */
  function chooserUrl(): string | null {
    return getLinkChooserState().request?.url ?? null
  }

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
    closeLinkChooser()
    opened = []
  })

  /**
   * A bancada com um gravador de `window.open`. Nenhum gesto do terminal pode
   * abrir janela: quem abre é o menu, depois da escolha. O gravador vai
   * DEPOIS da bancada, porque ela troca o `window` global: posto antes, ele
   * ficava no objeto velho, não gravava nada e as asserções passavam vazias.
   */
  function linkHarness(): Harness {
    const created = createHarness('', 'claude', true, false, 1)
    ;(globalThis as unknown as { window: { open: (url: string) => null } }).window.open = (url) => {
      opened.push(url)
      return null
    }
    return created
  }

  afterEach(() => {
    harness?.store.clear()
    closeLinkChooser()
    vi.useRealTimers()
  })

  it('hyperlink OSC 8: Ctrl/Cmd+clique pede o menu com o destino, clique simples não pede nada', () => {
    harness = linkHarness()
    const session = linkSession(harness)
    const handler = session.terminal.options.linkHandler
    // `true` só faz o xterm entregar ao app o OSC 8 fora da web, em vez de
    // descartá-lo em silêncio; quem decide o que abre continua sendo a política.
    expect(handler?.allowNonHttpProtocols).toBe(true)

    handler?.activate(mouse(), 'https://example.com/a', RANGE)
    expect(chooserUrl()).toBeNull()

    handler?.activate(mouse({ ctrlKey: true, clientX: 30, clientY: 40 }), 'HTTPS://Example.com/a', RANGE)
    expect(getLinkChooserState().request).toEqual({
      url: 'HTTPS://Example.com/a',
      origin: 'terminal',
      anchor: { x: 30, y: 40 },
      sourceNodeId: SESSION_ID,
      returnFocus: null,
    })
    expect(opened).toEqual([])
  })

  it.each(['file:///C:/x', 'vscode://file/C:/x', `https://exa${ZERO_WIDTH_SPACE}mple.com/`])(
    'link recusado (%j) também pede o menu, que explica o motivo e só oferece copiar',
    (uri) => {
      harness = linkHarness()
      linkSession(harness).terminal.options.linkHandler?.activate(mouse({ ctrlKey: true }), uri, RANGE)
      expect(chooserUrl()).toBe(uri)
      expect(opened).toEqual([])
    },
  )

  it('um toque pede o menu sem Ctrl; Ctrl+clique do meio ou direito não pede', () => {
    harness = linkHarness()
    const handler = linkSession(harness).terminal.options.linkHandler

    handler?.activate(mouse({ ctrlKey: true, button: 1 }), 'https://example.com/', RANGE)
    handler?.activate(mouse({ ctrlKey: true, button: 2 }), 'https://example.com/', RANGE)
    expect(chooserUrl()).toBeNull()

    const tap = { ...mouse(), sourceCapabilities: { firesTouchEvents: true } } as unknown as MouseEvent
    handler?.activate(tap, 'https://example.com/toque', RANGE)
    expect(chooserUrl()).toBe('https://example.com/toque')
  })

  /*
   * O ponto do `mousedown` é gravado pelo listener de `bindMouseSelection`,
   * preso ao `terminal.element` — que só existe depois de `terminal.open()`
   * num DOM real, e esta suíte roda sem DOM. Aqui o ponto é posto na sessão
   * como o listener o poria; o teste logo abaixo exercita o listener em si
   * contra um elemento falso.
   */
  it('Ctrl+arrastar dentro de uma URL seleciona texto e não pede o menu', () => {
    harness = linkHarness()
    const session = linkSession(harness)
    session.terminal.hasSelection = () => true

    // Desceu num ponto da URL e subiu 60 px adiante, ainda sobre ela: arrasto.
    session.linkGestureOrigin = { clientX: 100, clientY: 40 }
    session.terminal.options.linkHandler?.activate(
      mouse({ ctrlKey: true, clientX: 160, clientY: 40 }),
      'https://example.com/docs',
      RANGE,
    )
    expect(chooserUrl()).toBeNull()

    // O gesto seguinte desceu e subiu no mesmo lugar: clique, pede o menu.
    session.linkGestureOrigin = { clientX: 120, clientY: 40 }
    session.terminal.options.linkHandler?.activate(
      mouse({ ctrlKey: true, clientX: 121, clientY: 41 }),
      'https://example.com/docs',
      RANGE,
    )
    expect(chooserUrl()).toBe('https://example.com/docs')
    expect(opened).toEqual([])
  })

  it('Ctrl+clique sem arrasto pede o menu mesmo com seleção existente (o 2º clique seleciona a URL)', () => {
    harness = linkHarness()
    const session = linkSession(harness)
    // Clique simples e logo depois Ctrl+clique: o 2º `mousedown` chega com
    // `detail=2`, o xterm seleciona a palavra — a própria URL — e no `mouseup`
    // já há seleção. O gesto não andou, então é pedido de escolher.
    session.terminal.hasSelection = () => true
    session.linkGestureOrigin = { clientX: 100, clientY: 40 }

    session.terminal.options.linkHandler?.activate(
      mouse({ ctrlKey: true, clientX: 100, clientY: 40 }),
      'https://example.com/docs',
      RANGE,
    )
    expect(chooserUrl()).toBe('https://example.com/docs')
  })

  it('o mousedown do botão principal grava a origem do gesto; o de outro botão não', () => {
    const previousWindow = (globalThis as { window?: unknown }).window
    // `bindMouseSelection` consulta a plataforma antes de ligar o listener.
    ;(globalThis as { window?: unknown }).window = { navigator: { platform: 'Win32' } }
    try {
      const listeners: Array<{ type: string; listener: (event: unknown) => void }> = []
      const session: {
        linkGestureOrigin?: { clientX: number; clientY: number }
        mouseSelectionBound: boolean
        terminal: object
      } = {
        mouseSelectionBound: false,
        terminal: {
          element: {
            addEventListener: (type: string, listener: (event: unknown) => void) => {
              listeners.push({ type, listener })
            },
          },
          // Sem mouse tracking o gesto não é retido — o listener sai cedo, mas
          // só depois de gravar a origem.
          modes: { mouseTrackingMode: 'none' },
        },
      }
      const store = new TerminalSessionStore()
      ;(store as unknown as { bindMouseSelection: (session: unknown) => void }).bindMouseSelection(session)
      const onMouseDown = listeners.find((entry) => entry.type === 'mousedown')?.listener
      if (!onMouseDown) throw new Error('listener de mousedown não ligado')

      const down = (init: { button: number; clientX: number; clientY: number }) => ({
        type: 'mousedown',
        isTrusted: true,
        shiftKey: false,
        altKey: false,
        ...init,
      })

      onMouseDown(down({ button: 0, clientX: 42, clientY: 17 }))
      expect(session.linkGestureOrigin).toEqual({ clientX: 42, clientY: 17 })

      // Clique direito abre o menu, não começa gesto de link: não mexe na origem.
      onMouseDown(down({ button: 2, clientX: 300, clientY: 200 }))
      expect(session.linkGestureOrigin).toEqual({ clientX: 42, clientY: 17 })
    } finally {
      ;(globalThis as { window?: unknown }).window = previousWindow
    }
  })

  /*
   * Um toque chega ao terminal como mousedown/mouseup de verdade, marcados em
   * `sourceCapabilities.firesTouchEvents` — um dedo não tem Ctrl. Com o mouse
   * tracking ligado (Claude Code e Codex ligam), `bindMouseSelection` retém o
   * par e o devolve como sintético, e o xterm ativa o link com o mouseup que
   * recebe: o sintético. Sem DOM, o elemento, o documento e o `MouseEvent` são
   * dublês; o do `MouseEvent` faz o que o do Chromium faz com o init (cada
   * campo vira propriedade do evento, `sourceCapabilities` inclusive, e
   * `isTrusted` é falso).
   */
  it('com o mouse tracking ligado, um toque no link ainda pede o menu', () => {
    harness = linkHarness()
    const handler = linkSession(harness).terminal.options.linkHandler
    const globals = globalThis as { document?: unknown; MouseEvent?: unknown }
    const previousDocument = globals.document
    const previousMouseEvent = globals.MouseEvent
    const documentListeners = new Map<string, (event: unknown) => void>()
    const dispatched: MouseEvent[] = []

    class ScreenElement extends EventTarget {
      dispatchEvent(event: Event): boolean {
        dispatched.push(event as MouseEvent)
        return true
      }
    }
    class ChromiumMouseEvent {
      readonly isTrusted = false
      readonly type: string
      constructor(type: string, init: object) {
        Object.assign(this, init)
        this.type = type
      }
    }

    Object.assign((globalThis as { window: object }).window, {
      navigator: { platform: 'Win32' },
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    globals.document = {
      addEventListener: (type: string, listener: (event: unknown) => void) => documentListeners.set(type, listener),
      removeEventListener: (type: string) => documentListeners.delete(type),
    }
    globals.MouseEvent = ChromiumMouseEvent
    try {
      const elementListeners = new Map<string, (event: unknown) => void>()
      const session = {
        mouseSelectionBound: false,
        terminal: {
          element: {
            addEventListener: (type: string, listener: (event: unknown) => void) => {
              elementListeners.set(type, listener)
            },
          },
          modes: { mouseTrackingMode: 'vt200' },
        },
      }
      ;(harness.store as unknown as { bindMouseSelection: (session: unknown) => void }).bindMouseSelection(session)

      const screen = new ScreenElement()
      const touch = (type: string) => ({
        type,
        target: screen,
        isTrusted: true,
        button: 0,
        buttons: type === 'mousedown' ? 1 : 0,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        clientX: 30,
        clientY: 40,
        sourceCapabilities: { firesTouchEvents: true },
        preventDefault: () => {},
        stopImmediatePropagation: () => {},
      })

      const onMouseDown = elementListeners.get('mousedown')
      if (!onMouseDown) throw new Error('listener de mousedown não ligado')
      onMouseDown(touch('mousedown'))
      // Retido: o xterm ainda não recebeu nada, e o gesto espera o mouseup.
      expect(dispatched).toEqual([])
      const onDocumentUp = documentListeners.get('mouseup')
      if (!onDocumentUp) throw new Error('o mousedown do toque não foi retido')
      onDocumentUp(touch('mouseup'))

      expect(dispatched.map((event) => event.type)).toEqual(['mousedown', 'mouseup'])
      const replayedUp = dispatched[1]
      expect(replayedUp.isTrusted).toBe(false)
      handler?.activate(replayedUp, 'https://example.com/toque', RANGE)
      expect(chooserUrl()).toBe('https://example.com/toque')
    } finally {
      globals.document = previousDocument
      globals.MouseEvent = previousMouseEvent
    }
  })

  /*
   * Visto no app publicado com o Claude Code e o Codex reais: com o mouse ligado,
   * o clique que chegava à CLI abria o navegador direto, sem o menu (no Codex,
   * até o clique simples).
   */
  it.each([
    ['Win32', { ctrlKey: true }],
    ['MacIntel', { metaKey: true }],
  ])('com o mouse tracking ligado, o clique num link da web não chega à CLI (%s)', (platform, modifier) => {
    harness = linkHarness()
    const globals = globalThis as { document?: unknown; MouseEvent?: unknown }
    const previousDocument = globals.document
    const previousMouseEvent = globals.MouseEvent
    const documentListeners = new Map<string, (event: unknown) => void>()
    const elementListeners = new Map<string, (event: unknown) => void>()
    const toCli: string[] = []

    Object.assign((globalThis as { window: object }).window, {
      navigator: { platform },
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    globals.document = {
      addEventListener: (type: string, listener: (event: unknown) => void) => documentListeners.set(type, listener),
      removeEventListener: (type: string) => documentListeners.delete(type),
    }
    globals.MouseEvent = class {
      readonly type: string
      constructor(type: string, init: object) {
        Object.assign(this, init)
        this.type = type
      }
    }
    try {
      const focus = vi.fn()
      const session = {
        mouseSelectionBound: false,
        hoveredLink: 'https://example.com/na-tui' as string | undefined,
        terminal: {
          element: {
            addEventListener: (type: string, listener: (event: unknown) => void) => elementListeners.set(type, listener),
          },
          modes: { mouseTrackingMode: 'vt200' },
          focus,
        },
      }
      ;(harness.store as unknown as { bindMouseSelection: (session: unknown) => void }).bindMouseSelection(session)
      const target = { dispatchEvent: (event: Event) => toCli.push(event.type) > 0 }
      /** Aperta e solta no mesmo lugar; devolve se o xterm (e a CLI) viram o mousedown real. */
      const click = (modifiers: object) => {
        let stopped = false
        const event = (type: string) => ({
          type, target, isTrusted: true, button: 0, ctrlKey: false, metaKey: false, clientX: 30, clientY: 40,
          ...modifiers,
          preventDefault: () => {},
          stopImmediatePropagation: () => { stopped = true },
        })
        elementListeners.get('mousedown')?.(event('mousedown'))
        const reached = !stopped
        documentListeners.get('mouseup')?.(event('mouseup'))
        return reached
      }

      expect(click({})).toBe(false)
      expect(chooserUrl()).toBeNull()
      expect(focus).toHaveBeenCalled()

      expect(click(modifier)).toBe(false)
      expect(chooserUrl()).toBe('https://example.com/na-tui')
      // No macOS o Ctrl+clique é o secundário: o menu vem do `contextmenu`, e a CLI também não o vê.
      if (platform === 'MacIntel') expect(click({ ctrlKey: true })).toBe(false)
      expect(toCli).toEqual([])

      // Fora de um link, ou num endereço que o app não abre, o clique segue sendo da CLI.
      for (const hoveredLink of [undefined, 'file:///tmp/nota.txt']) {
        session.hoveredLink = hoveredLink
        click({})
      }
      expect(toCli).toEqual(['mousedown', 'mouseup', 'mousedown', 'mouseup'])
    } finally {
      globals.document = previousDocument
      globals.MouseEvent = previousMouseEvent
    }
  })

  it('no macOS, com o mouse tracking ligado, Ctrl+clique segue direto para o xterm, como o clique direito', () => {
    // O `contextmenu` do Ctrl+clique sai já no mousedown e, sobre um link,
    // abre o menu de destino. Retido, o mousedown só chegaria ao xterm no
    // mouseup, e o xterm, que se foca a cada mousedown, tiraria o foco do menu.
    const globals = globalThis as { window?: unknown; document?: unknown }
    const previousWindow = globals.window
    const previousDocument = globals.document
    const documentListeners: string[] = []
    globals.window = { navigator: { platform: 'MacIntel' }, addEventListener: () => {}, removeEventListener: () => {} }
    globals.document = {
      addEventListener: (type: string) => documentListeners.push(type),
      removeEventListener: () => {},
    }
    try {
      const elementListeners = new Map<string, (event: unknown) => void>()
      const session = {
        mouseSelectionBound: false,
        terminal: {
          element: {
            addEventListener: (type: string, listener: (event: unknown) => void) => {
              elementListeners.set(type, listener)
            },
          },
          modes: { mouseTrackingMode: 'vt200' },
        },
      }
      const store = new TerminalSessionStore()
      ;(store as unknown as { bindMouseSelection: (session: unknown) => void }).bindMouseSelection(session)
      const onMouseDown = elementListeners.get('mousedown')
      if (!onMouseDown) throw new Error('listener de mousedown não ligado')

      /** Aperta o botão principal e diz se o store reteve o mousedown. */
      const press = (modifiers: { ctrlKey?: boolean; metaKey?: boolean }) => {
        const preventDefault = vi.fn()
        onMouseDown({
          type: 'mousedown',
          isTrusted: true,
          button: 0,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          altKey: false,
          clientX: 30,
          clientY: 40,
          ...modifiers,
          preventDefault,
          stopImmediatePropagation: () => {},
        })
        return preventDefault.mock.calls.length > 0
      }

      expect(press({ ctrlKey: true })).toBe(false)
      expect(documentListeners).toEqual([])
      // Cmd+clique, o gesto do link no macOS, continua retido até o mouseup.
      expect(press({ metaKey: true })).toBe(true)
    } finally {
      globals.window = previousWindow
      globals.document = previousDocument
    }
  })

  it('o WebLinksAddon usa o mesmo gesto, dica e limpeza do hyperlink OSC 8', () => {
    harness = linkHarness()
    const terminal = linkSession(harness).terminal as unknown as {
      options: { linkHandler?: LinkHandler | null }
      _addonManager: {
        _addons: Array<{ instance: { _handler?: unknown; _options?: { hover?: unknown; leave?: unknown; urlRegex?: unknown } } }>
      }
    }
    // Campos internos do xterm e do addon: é o único jeito de ver, sem DOM, qual
    // função o WebLinksAddon chama. Sem esta trava, dar ao addon um callback
    // próprio tiraria da URL em texto plano a regra de arrasto (ou o menu)
    // sem nenhum teste falhar.
    const webLinks = terminal._addonManager._addons
      .map((addon) => addon.instance)
      .find((instance) => typeof instance._handler === 'function' && instance._options)
    const handler = terminal.options.linkHandler

    expect(webLinks).toBeDefined()
    expect(webLinks?._handler).toBe(handler?.activate)
    expect(webLinks?._options?.hover).toBe(handler?.hover)
    expect(webLinks?._options?.leave).toBe(handler?.leave)
    // E a regex própria: a padrão cortava `Rust_(…)` e ignorava `Https://`.
    expect(webLinks?._options?.urlRegex).toBe(TERMINAL_URL_REGEX)
  })

  it('o hover guarda o link (e onde o ponteiro estava) para o menu, e o leave os esquece', () => {
    harness = linkHarness()
    const session = linkSession(harness)
    const handler = session.terminal.options.linkHandler

    handler?.hover?.(mouse({ clientX: 12, clientY: 34 }), 'https://example.com/', RANGE)
    expect(session.hoveredLink).toBe('https://example.com/')
    expect(session.hoveredLinkPoint).toEqual({ x: 12, y: 34 })

    // Sem limpar, um clique direito longe do link ainda abriria o menu dele.
    handler?.leave?.(mouse(), 'https://example.com/', RANGE)
    expect(session.hoveredLink).toBeUndefined()
    expect(session.hoveredLinkPoint).toBeUndefined()
  })

  describe('clique direito, toque longo e tecla de menu', () => {
    type ContextMenuInit = { clientX?: number; clientY?: number; pointerType?: string }

    /** Liga o listener de `contextmenu` a um elemento falso e devolve como dispará-lo. */
    function bindContextMenu(session: { hoveredLink?: string; hoveredLinkPoint?: { x: number; y: number } }) {
      let listener: ((event: unknown) => void) | undefined
      const fakeSession = {
        id: SESSION_ID,
        ...session,
        terminal: {
          element: {
            addEventListener: (type: string, handler: (event: unknown) => void) => {
              if (type === 'contextmenu') listener = handler
            },
            removeEventListener: () => {},
          },
          textarea: undefined,
        },
      }
      const store = new TerminalSessionStore()
      ;(store as unknown as { bindLinkContextMenu: (session: unknown) => void }).bindLinkContextMenu(fakeSession)
      return (init: ContextMenuInit) => {
        const event = {
          clientX: 0,
          clientY: 0,
          ...init,
          defaultPrevented: false,
          preventDefault() {
            this.defaultPrevented = true
          },
          stopPropagation() {},
        }
        listener?.(event)
        return event
      }
    }

    it('sobre um link: pede o menu no ponto do clique e não deixa o menu do sistema abrir', () => {
      const fire = bindContextMenu({ hoveredLink: 'https://example.com/', hoveredLinkPoint: { x: 5, y: 6 } })
      const event = fire({ clientX: 50, clientY: 60, pointerType: 'mouse' })
      expect(event.defaultPrevented).toBe(true)
      expect(getLinkChooserState().request).toMatchObject({
        url: 'https://example.com/',
        anchor: { x: 50, y: 60 },
        sourceNodeId: SESSION_ID,
      })
    })

    it('pela tecla de menu (sem ponteiro): o menu nasce onde o ponteiro estava sobre o link', () => {
      const fire = bindContextMenu({ hoveredLink: 'https://example.com/', hoveredLinkPoint: { x: 5, y: 6 } })
      fire({ clientX: 0, clientY: 0, pointerType: '' })
      expect(getLinkChooserState().request?.anchor).toEqual({ x: 5, y: 6 })
    })

    it('longe de um link: nada muda, o terminal segue sem menu', () => {
      const fire = bindContextMenu({})
      const event = fire({ clientX: 50, clientY: 60, pointerType: 'mouse' })
      expect(event.defaultPrevented).toBe(false)
      expect(getLinkChooserState().request).toBeNull()
    })

    it('desligar a sessão tira o ouvinte de contextmenu do elemento, e ligar de novo não duplica', () => {
      const added: unknown[] = []
      const removed: unknown[] = []
      const fakeSession: { id: string; offLinkContextMenu?: () => void; terminal: object } = {
        id: SESSION_ID,
        terminal: {
          element: {
            addEventListener: (type: string, handler: unknown) => {
              if (type === 'contextmenu') added.push(handler)
            },
            removeEventListener: (type: string, handler: unknown) => {
              if (type === 'contextmenu') removed.push(handler)
            },
          },
        },
      }
      const store = new TerminalSessionStore()
      const bind = (store as unknown as { bindLinkContextMenu: (session: unknown) => void }).bindLinkContextMenu.bind(store)

      bind(fakeSession)
      bind(fakeSession)
      expect(added).toHaveLength(1)

      fakeSession.offLinkContextMenu?.()
      expect(removed).toEqual(added)
    })

    it('no macOS, Ctrl+clique é este clique secundário: pede o menu uma vez, não de novo no mouseup', () => {
      harness = linkHarness()
      ;(globalThis as { window: { navigator: unknown } }).window.navigator = { platform: 'MacIntel' }
      const handler = linkSession(harness).terminal.options.linkHandler

      // O Chromium no macOS entrega Ctrl+clique como `contextmenu` já no
      // mousedown, e o menu abre por aqui...
      const fire = bindContextMenu({ hoveredLink: 'https://example.com/', hoveredLinkPoint: { x: 5, y: 6 } })
      fire({ clientX: 50, clientY: 60, pointerType: 'mouse' })
      const pedido = getLinkChooserState()
      expect(pedido.request?.url).toBe('https://example.com/')

      // ...e o mouseup que vem depois chega ao xterm com o botão principal e
      // Ctrl. Pedir de novo remontaria o menu (pisca, o foco cai no body por
      // um quadro, o leitor de tela anuncia duas vezes).
      handler?.activate(mouse({ ctrlKey: true, clientX: 50, clientY: 60 }), 'https://example.com/', RANGE)
      expect(getLinkChooserState()).toBe(pedido)

      // Cmd+clique continua sendo o gesto do link no macOS.
      handler?.activate(mouse({ metaKey: true, clientX: 50, clientY: 60 }), 'https://example.com/', RANGE)
      expect(getLinkChooserState().version).toBe(pedido.version + 1)
    })
  })
})


describe('TerminalSessionStore: lançamento do Codex', () => {
  const YOLO = '--dangerously-bypass-approvals-and-sandbox'
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  const launchLogs = (h: Harness) => h.qaLogs.filter((entry) => entry.scope === 'terminal-launch')

  // Relato real (Windows, conta free, yolo): o bloco nasceu "encerrado" com
  // "the argument '--dangerously-bypass-approvals-and-sandbox' cannot be used
  // multiple times". O Codex recusa duas flags de yolo antes de olhar conta ou
  // modelo, então o app descarta a repetição e registra o que fez.
  it('descarta a flag de yolo repetida antes do spawn e registra o que mudou', async () => {
    harness = createHarness('', 'codex', true, false, 1, {
      args: [YOLO, '--model', 'gpt-5', YOLO],
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.spawnArgs).toEqual([YOLO, '--model', 'gpt-5'])
    expect(launchLogs(harness)).toEqual([
      expect.objectContaining({
        level: 'warn',
        message: 'terminal-launch:args-normalized',
        details: expect.objectContaining({
          command: 'codex',
          requestedArgs: [YOLO, '--model', 'gpt-5', YOLO],
          launchArgs: [YOLO, '--model', 'gpt-5'],
          removed: [YOLO],
        }),
      }),
    ])
  })

  it('sem repetição, sobe com os argumentos de sempre e não registra nada', async () => {
    harness = createHarness('', 'codex', true)
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.spawnArgs).toEqual([YOLO])
    expect(launchLogs(harness)).toEqual([])
  })

  it('saída logo ao abrir: mostra os argumentos enviados e grava o diagnóstico completo', async () => {
    // Falha de outra natureza (a repetição de yolo tem fallback próprio, abaixo):
    // sem os argumentos de fato enviados não dá para separar "o bloco guarda algo
    // errado" de "algo de fora mexe no comando".
    harness = createHarness('', 'codex', true)
    await vi.advanceTimersByTimeAsync(0)

    harness.feed("error: unexpected argument '--opcao-que-nao-existe' found\r\n")
    harness.emitExit({ exitCode: 2 })
    await vi.advanceTimersByTimeAsync(50)

    const message = harness.store.getSnapshot(SESSION_ID)?.message ?? ''
    expect(message).toContain('encerrou logo ao abrir')
    expect(message).toContain('código 2')
    expect(message).toContain(`Argumentos enviados: ${YOLO}`)

    expect(launchLogs(harness)).toEqual([
      expect.objectContaining({
        level: 'error',
        message: 'terminal-launch:early-exit',
        details: expect.objectContaining({
          command: 'codex',
          args: [YOLO],
          exitCode: 2,
          // O xterm quebra a linha nas colunas do terminal: tolera a quebra no meio da frase.
          outputTail: expect.stringMatching(/unexpected argument\s+'--opcao-que-nao-existe'/),
        }),
      }),
    ])
  })

  it('quando o app descartou uma repetição e mesmo assim falhou, a mensagem diz isso', async () => {
    harness = createHarness('', 'codex', true, false, 1, { args: [YOLO, YOLO] })
    await vi.advanceTimersByTimeAsync(0)

    harness.feed('error: qualquer coisa\r\n')
    harness.emitExit({ exitCode: 2 })
    await vi.advanceTimersByTimeAsync(50)

    const message = harness.store.getSnapshot(SESSION_ID)?.message ?? ''
    expect(message).toContain(`Argumentos enviados: ${YOLO}`)
    expect(message).toContain(`O Felixo descartou flag repetida: ${YOLO}`)
    const early = launchLogs(harness).find((entry) => entry.message === 'terminal-launch:early-exit')
    expect(early?.details).toMatchObject({ removed: [YOLO], requestedArgs: [YOLO, YOLO] })
  })

  it('saída normal (código 0) ou muito depois de abrir não vira diagnóstico', async () => {
    harness = createHarness('', 'codex', true)
    await vi.advanceTimersByTimeAsync(0)
    harness.feed('tchau\r\n')
    harness.emitExit({ exitCode: 0 })
    await vi.advanceTimersByTimeAsync(50)
    expect(harness.store.getSnapshot(SESSION_ID)?.message).toBeUndefined()
    expect(launchLogs(harness)).toEqual([])
    harness.store.clear()

    harness = createHarness('', 'codex', true)
    await vi.advanceTimersByTimeAsync(60_000)
    harness.feed('erro tardio\r\n')
    harness.emitExit({ exitCode: 2 })
    await vi.advanceTimersByTimeAsync(50)
    expect(harness.store.getSnapshot(SESSION_ID)?.message).toBeUndefined()
    expect(launchLogs(harness)).toEqual([])
  })

  describe('fallback: o Codex recusa a flag de yolo que outra fonte já deu', () => {
    // Reproduzido no app real com um `codex` na frente do PATH que sempre soma a
    // flag: com o checkbox, o app manda UMA e o Codex recusa ("cannot be used
    // multiple times"); sem o checkbox, abre em YOLO mode só pela flag de fora.
    // A recusa prova que a outra existe, então reabrir sem a do app mantém o yolo.
    const DUPLICADA = `error: the argument '${YOLO}' cannot be used multiple times\r\n\r\nUsage: codex [OPTIONS] [PROMPT]\r\n`
    const REFERENCIA: AgentSessionReference = {
      version: 1,
      provider: 'codex',
      sessionId: 'codex-session-123',
      cwd: '/tmp',
      capturedAt: 123,
    }

    it('reabre uma vez sem a flag do app e avisa por que', async () => {
      harness = createHarness('', 'codex', true)
      await vi.advanceTimersByTimeAsync(0)
      expect(harness.spawnRequests).toHaveLength(1)
      expect(harness.spawnArgs).toEqual([YOLO])

      harness.feed(DUPLICADA)
      harness.emitExit({ exitCode: 2 })
      await vi.advanceTimersByTimeAsync(50)

      expect(harness.spawnRequests).toHaveLength(2)
      expect(harness.spawnArgs).toEqual([])
      const snapshot = harness.store.getSnapshot(SESSION_ID)
      expect(snapshot?.contextWarning).toContain('já existe outra')
      expect(snapshot?.contextWarning).toContain('reabriu sem a dele')
      expect(snapshot?.message, 'o bloco novo não nasce com a mensagem de falha').toBeUndefined()
      expect(launchLogs(harness)).toContainEqual(
        expect.objectContaining({
          level: 'warn',
          message: 'terminal-launch:yolo-duplicate-retry',
          details: expect.objectContaining({ args: [YOLO], retryArgs: [], exitCode: 2 }),
        }),
      )
    })

    it('reabre uma vez só: se a segunda tentativa também falhar, mostra o diagnóstico e para', async () => {
      harness = createHarness('', 'codex', true)
      await vi.advanceTimersByTimeAsync(0)
      harness.feed(DUPLICADA)
      harness.emitExit({ exitCode: 2 })
      await vi.advanceTimersByTimeAsync(50)
      expect(harness.spawnRequests).toHaveLength(2)

      harness.feed(DUPLICADA)
      harness.emitExit({ exitCode: 2 })
      await vi.advanceTimersByTimeAsync(50)

      expect(harness.spawnRequests, 'sem a flag do app não há o que tirar de novo').toHaveLength(2)
      expect(harness.store.getSnapshot(SESSION_ID)?.message).toContain('encerrou logo ao abrir')
    })

    it('mantém a retomada: reabre com `resume <id>` sem a flag do app', async () => {
      harness = createHarness('', 'codex', true, false, 1, {
        agentSession: REFERENCIA,
        resumeAgentSession: true,
      })
      await vi.advanceTimersByTimeAsync(0)
      expect(harness.spawnArgs).toEqual(['resume', YOLO, 'codex-session-123'])

      harness.feed(DUPLICADA)
      harness.emitExit({ exitCode: 2 })
      await vi.advanceTimersByTimeAsync(50)

      expect(harness.spawnRequests).toHaveLength(2)
      expect(harness.spawnArgs).toEqual(['resume', 'codex-session-123'])
    })

    it('não reabre por erro de outra natureza, nem quando o app não mandou a flag', async () => {
      harness = createHarness('', 'codex', true)
      await vi.advanceTimersByTimeAsync(0)
      harness.feed('Not logged in\r\n')
      harness.emitExit({ exitCode: 1 })
      await vi.advanceTimersByTimeAsync(50)
      expect(harness.spawnRequests).toHaveLength(1)
      expect(harness.store.getSnapshot(SESSION_ID)?.message).toContain('encerrou logo ao abrir')
      harness.store.clear()

      harness = createHarness('', 'codex', true, false, 1, { args: [] })
      await vi.advanceTimersByTimeAsync(0)
      harness.feed(DUPLICADA)
      harness.emitExit({ exitCode: 2 })
      await vi.advanceTimersByTimeAsync(50)
      expect(harness.spawnRequests, 'o app não mandou yolo: a repetição não é dele').toHaveLength(1)
    })

    it('não reabre uma saída que veio muito depois de abrir', async () => {
      harness = createHarness('', 'codex', true)
      await vi.advanceTimersByTimeAsync(60_000)
      harness.feed(DUPLICADA)
      harness.emitExit({ exitCode: 2 })
      await vi.advanceTimersByTimeAsync(50)

      expect(harness.spawnRequests).toHaveLength(1)
    })
  })

  it('só o Codex ganha o diagnóstico: o Claude sai cedo com erro como sempre', async () => {
    harness = createHarness('', 'claude', true)
    await vi.advanceTimersByTimeAsync(0)
    harness.feed('erro\r\n')
    harness.emitExit({ exitCode: 1 })
    await vi.advanceTimersByTimeAsync(50)

    expect(launchLogs(harness)).toEqual([])
  })
})

describe('saída grande: write recusado pelo xterm e controle de fluxo', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    harness?.store.clear()
    vi.useRealTimers()
  })

  it('o pedaço que o xterm recusa vira aviso no bloco e o fim do processo ainda aparece', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    // O xterm 6 lança assim acima de 50 MB pendentes (WriteBuffer.ts).
    vi.spyOn(Terminal.prototype, 'write').mockImplementationOnce(() => {
      throw new Error('write data discarded, use flow control to avoid losing data')
    })

    harness.feed('perdido')
    harness.emitExit({ exitCode: 0 })
    await vi.advanceTimersByTimeAsync(50)

    const snapshot = harness.store.getSnapshot(SESSION_ID)
    expect(snapshot?.scrollback?.droppedOutputChars).toBe('perdido'.length)
    expect(snapshot?.activity, 'antes, o pendingWrites preso escondia o fim').toBe('exited')
  })

  it('acima da marca alta pede a pausa do PTY e, escoado, pede a retomada', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    const flow = vi.fn(async () => ({ ok: true }))
    ;(window as unknown as { felixo: { pty: { flow: typeof flow } } }).felixo.pty.flow = flow
    // Callbacks do xterm seguram até o teste soltar: o pendente só cresce.
    const callbacks: Array<() => void> = []
    vi.spyOn(Terminal.prototype, 'write').mockImplementation((_data, callback) => {
      if (callback) callbacks.push(callback)
    })

    const chunk = 'x'.repeat(500_000)
    for (let index = 0; index < 5; index += 1) harness.feed(chunk)
    expect(flow).toHaveBeenCalledTimes(1)
    expect(flow).toHaveBeenLastCalledWith({ sessionId: PTY_SESSION_ID, paused: true })

    callbacks.splice(0).forEach((callback) => callback())
    expect(flow).toHaveBeenCalledTimes(2)
    expect(flow).toHaveBeenLastCalledWith({ sessionId: PTY_SESSION_ID, paused: false })
  })
})

describe('varreduras das telas de aceite: param quando o REPL é reconhecido', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    harness?.store.clear()
    vi.useRealTimers()
  })

  it('rodam a cada pedaço antes do REPL e nenhum reconhecedor roda depois dele', async () => {
    const trust = vi.spyOn(screenState, 'isClaudeTrustPrompt')
    const bypass = vi.spyOn(screenState, 'isClaudeBypassPermissionsWarning')
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    expect(trust, 'antes do REPL a varredura roda').toHaveBeenCalled()
    expect(bypass).toHaveBeenCalled()

    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(50)
    trust.mockClear()
    bypass.mockClear()

    // Spinner, resposta do agente... e até uma tela de confiança: nada é varrido.
    for (let frame = 0; frame < 20; frame += 1) harness.feed(`\r⠋ Thinking ${frame}`)
    harness.feed(TRUST_PROMPT)
    await vi.advanceTimersByTimeAsync(600)

    expect(trust).not.toHaveBeenCalled()
    expect(bypass).not.toHaveBeenCalled()
    expect(harness.writes, 'nenhuma tecla de aceite depois do REPL').not.toContain('\x1b[B')
  })

  it('no Codex a varredura de confiança também para quando o compositor de verdade aparece', async () => {
    const codexTrust = vi.spyOn(screenState, 'isCodexTrustPrompt')
    harness = createHarness(CONTEXT, 'codex')
    harness.feed(BOOT_ESCAPES)
    expect(codexTrust, 'antes do compositor a varredura roda').toHaveBeenCalled()

    harness.feed(CODEX_READY_PROMPT)
    await vi.advanceTimersByTimeAsync(50)
    codexTrust.mockClear()
    harness.feed('\r\n> Do you trust the contents of this directory?\r\n')
    await vi.advanceTimersByTimeAsync(600)

    expect(codexTrust).not.toHaveBeenCalled()
  })

  it('uma tela de confiança tardia, sem REPL reconhecido, ainda é aceita depois do prazo de emergência do contexto', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    // Nem REPL nem tela de decisão: o prazo de emergência digita o contexto pelo relógio.
    harness.feed('Carregando...')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(contextWrites(harness.writes), 'o contexto saiu pelo prazo, sem REPL').toHaveLength(1)

    harness.feed('\x1b[2J\x1b[H')
    harness.feed(TRUST_PROMPT)
    await vi.advanceTimersByTimeAsync(600)

    // Seta e Enter, nessa ordem (a tela não sai no teste, então o aceite ainda reenvia).
    const down = harness.writes.indexOf('\x1b[B')
    expect(down).toBeGreaterThan(-1)
    expect(harness.writes.indexOf('\r', down)).toBeGreaterThan(down)
  })
})

describe('detachAll: o canvas desmonta (ir ao Chat) e os PTYs seguem vivos', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    harness?.store.clear()
    vi.useRealTimers()
  })

  it('solta o xterm e as rotas da ponte sem matar o processo nem liberar o contexto, e um store novo reanexa pelo replay', async () => {
    harness = createHarness()
    harness.feed(BOOT_ESCAPES)
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(50)
    const bridge = (window as unknown as {
      felixo: { pty: { kill: unknown; flow?: unknown }; contextFiles: { release: unknown } }
    }).felixo
    const kill = vi.fn(async () => ({ ok: true }))
    const release = vi.fn(async () => ({ ok: true }))
    bridge.pty.kill = kill
    bridge.contextFiles.release = release
    const dispose = vi.spyOn(Terminal.prototype, 'dispose')
    expect(harness.activeListeners()).toEqual({ data: 1, exit: 1, session: 1 })

    harness.store.detachAll()

    expect(dispose).toHaveBeenCalledTimes(1)
    expect(harness.activeListeners(), 'rotas da ponte desfeitas').toEqual({ data: 0, exit: 0, session: 0 })
    expect(kill, 'o PTY sobrevive à troca de tela').not.toHaveBeenCalled()
    expect(release, 'o contexto é do processo, que segue vivo').not.toHaveBeenCalled()
    expect(harness.store.getSnapshot(SESSION_ID)).toBeUndefined()
    // Nenhum timer do store antigo escreve no PTY depois de solto.
    const writesBefore = harness.writes.length
    await vi.advanceTimersByTimeAsync(15_000)
    expect(harness.writes).toHaveLength(writesBefore)

    // Volta ao canvas: o provider cria outro store, que reanexa o mesmo PTY.
    harness.setSpawnResult({ ok: true, reused: true })
    const back = new TerminalSessionStore()
    back.ensure(SESSION_ID, { command: 'claude', args: ['--dangerously-skip-permissions'], cwd: '/tmp', initialText: CONTEXT })
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.spawnRequests).toHaveLength(2)
    harness.feed('saída reenviada pelo replay\r\n')
    await vi.advanceTimersByTimeAsync(50)
    expect(back.getTranscript(SESSION_ID).text).toContain('saída reenviada pelo replay')
    // Reanexo não é processo novo: o contexto não é digitado de novo.
    await vi.advanceTimersByTimeAsync(15_000)
    expect(contextWrites(harness.writes.slice(writesBefore))).toEqual([])
    back.clear()
  })

  it('retoma o PTY que este xterm tinha pausado, para a CLI não ficar presa no Chat', async () => {
    harness = createHarness()
    await vi.advanceTimersByTimeAsync(0)
    const flow = vi.fn(async () => ({ ok: true }))
    ;(window as unknown as { felixo: { pty: { flow: typeof flow } } }).felixo.pty.flow = flow
    vi.spyOn(Terminal.prototype, 'write').mockImplementation(() => {})
    harness.feed('x'.repeat(2_500_000))
    expect(flow).toHaveBeenLastCalledWith({ sessionId: PTY_SESSION_ID, paused: true })

    harness.store.detachAll()

    expect(flow).toHaveBeenLastCalledWith({ sessionId: PTY_SESSION_ID, paused: false })
  })
})

describe('TerminalSessionStore: cancelar a continuação automática do Claude', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  // Claude Code 2.1.323 no limite, medido contra o backend do gravador do banner (13/11/2026).
  const HISTORICO = [
    '❯ diga oi',
    "  ⎿  You've hit your 5-hour limit · resets 7:20pm (America/Sao_Paulo)",
    '● Usage limit reached · continuing automatically at 7:20pm · esc to cancel',
  ]
  const ESPERANDO = [...HISTORICO, '❯', '  ⚠ Usage limit reached · limit resets 7:20pm', '    Continuing automatically at 7:20pm · Esc to cancel'].join('\r\n')
  const CANCELADA = `\x1b[2J\x1b[H${[...HISTORICO, '● Automatic continue cancelled · /rate-limit-options to re-arm', '❯'].join('\r\n')}`
  const TRABALHANDO = `\x1b[2J\x1b[H${[...HISTORICO, '● Vou continuar de onde parei.', '✻ Thinking… (3s · esc to interrupt)'].join('\r\n')}`

  async function noLimite(): Promise<Harness> {
    const aberto = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    aberto.feed(ESPERANDO)
    await vi.advanceTimersByTimeAsync(50)
    aberto.writes.length = 0
    return aberto
  }

  it('manda um Esc só e confirma pela tela que o Claude cancelou', async () => {
    harness = await noLimite()
    const resultado = harness.store.cancelClaudeAutoContinue(SESSION_ID)
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.writes).toEqual(['\x1b'])

    harness.feed(CANCELADA)
    await vi.advanceTimersByTimeAsync(300)
    await expect(resultado).resolves.toBe('cancelled')
    expect(harness.writes).toEqual(['\x1b'])
  })

  it('com texto digitado na caixa o Esc não cancela: o resultado diz isso, sem um segundo Esc', async () => {
    harness = await noLimite()
    const resultado = harness.store.cancelClaudeAutoContinue(SESSION_ID)
    await vi.advanceTimersByTimeAsync(3_500)

    await expect(resultado).resolves.toBe('not-cancelled')
    expect(harness.writes).toEqual(['\x1b'])
  })

  it('com o Claude trabalhando depois de continuar não escreve nada: o Esc interromperia o trabalho', async () => {
    harness = await noLimite()
    harness.feed(TRABALHANDO)
    await vi.advanceTimersByTimeAsync(50)

    await expect(harness.store.cancelClaudeAutoContinue(SESSION_ID)).resolves.toBe('not-armed')
    expect(harness.writes).toEqual([])
  })

  it('sem sessão, ou com o processo encerrado, não escreve nada', async () => {
    harness = await noLimite()
    await expect(harness.store.cancelClaudeAutoContinue('outra-sessao')).resolves.toBe('no-session')
    harness.emitExit({ exitCode: 0 })
    await vi.advanceTimersByTimeAsync(50)

    await expect(harness.store.cancelClaudeAutoContinue(SESSION_ID)).resolves.toBe('no-session')
    expect(harness.writes).toEqual([])
  })
})

/**
 * O Claude Code 2.1.295+ anuncia o estado (OSC 7501) e o assunto (título) em
 * vez de a tela ser adivinhada, mas só depois de o terminal responder à
 * sondagem `OSC 7501 ; ?` (seguida de `CSI c`).
 */
describe('TerminalSessionStore: estado que a CLI anuncia (OSC 7501 e título)', () => {
  let harness: Harness | undefined
  const PROBE = '\x1b]7501;?\x07\x1b[c'
  const report = (pairs: string) => `\x1b]7501;${pairs}\x07`
  const probeReplies = (h: Harness) => h.writes.filter((w) => w.startsWith('\x1b]7501;?'))

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })
  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  it('responde à sondagem uma vez, pelo xterm (antes da resposta ao CSI c)', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed(PROBE)
    await vi.advanceTimersByTimeAsync(50)

    expect(probeReplies(harness)).toHaveLength(1)
    const replyAt = harness.writes.findIndex((w) => w.startsWith('\x1b]7501;?'))
    const daAt = harness.writes.findIndex((w) => w.startsWith('\x1b[?'))
    expect(replyAt).toBeGreaterThanOrEqual(0)
    if (daAt >= 0) expect(replyAt).toBeLessThan(daAt)
  })

  it('não responde à sondagem que vem no replay de um PTY vivo (reanexo)', async () => {
    harness = createHarness('', 'claude', true, true)
    harness.setSpawnResult({ ok: true, reused: true })
    harness.feed(PROBE)
    harness.resolveSpawn()
    await vi.advanceTimersByTimeAsync(50)

    expect(probeReplies(harness)).toEqual([])
  })

  it('a sondagem que chega antes do spawn responder é respondida se o PTY for novo', async () => {
    harness = createHarness('', 'claude', true, true)
    harness.feed(PROBE)
    expect(probeReplies(harness)).toEqual([])
    harness.resolveSpawn()
    await vi.advanceTimersByTimeAsync(50)

    expect(probeReplies(harness)).toHaveLength(1)
  })

  it('o estado anunciado vence a tela: working, blocked com kind, done e idle', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    const snap = () => harness!.store.getSnapshot(SESSION_ID)

    harness.feed(report('state=working:progress=30'))
    await vi.advanceTimersByTimeAsync(5_000) // bem além do IDLE_AFTER_MS: a tela parada não muda nada
    expect(snap()).toMatchObject({ activity: 'working', statusSource: 'osc7501', progress: 30 })

    harness.feed(report('state=blocked:kind=permission'))
    await vi.advanceTimersByTimeAsync(10)
    expect(snap()).toMatchObject({ activity: 'waiting_approval', blockKind: 'permission', silentIdle: false })

    harness.feed(report('state=blocked:kind=question'))
    await vi.advanceTimersByTimeAsync(10)
    expect(snap()).toMatchObject({ blockKind: 'question' })

    harness.feed(report('state=done'))
    await vi.advanceTimersByTimeAsync(10)
    expect(snap()).toMatchObject({ activity: 'idle', silentIdle: false, blockKind: undefined })

    harness.feed(report('state=idle'))
    await vi.advanceTimersByTimeAsync(10)
    expect(snap()).toMatchObject({ activity: 'idle', silentIdle: true })
  })

  it('o bloqueio guarda o que foi pedido e desde quando, sem reiniciar no relato repetido', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    const snap = () => harness!.store.getSnapshot(SESSION_ID)

    harness.feed(report(`state=blocked:kind=permission:msg=${btoa('Rodar git push?')}`))
    await vi.advanceTimersByTimeAsync(10)
    const since = snap()?.blockedAt
    expect(since).toBeTypeOf('number')
    expect(snap()?.blockMessage).toBe('Rodar git push?')

    await vi.advanceTimersByTimeAsync(5_000)
    harness.feed(report('state=blocked:kind=permission'))
    await vi.advanceTimersByTimeAsync(10)
    expect(snap()?.blockedAt).toBe(since)

    harness.feed(report('state=working'))
    await vi.advanceTimersByTimeAsync(10)
    expect(snap()).toMatchObject({ blockedAt: undefined, blockMessage: undefined })
  })

  it('guarda o começo do trabalho: a aprovação no meio não recomeça, o turno seguinte sim', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    const since = () => harness!.store.getSnapshot(SESSION_ID)?.workingSince
    const relata = async (state: string) => {
      harness!.feed(report(`state=${state}`))
      await vi.advanceTimersByTimeAsync(10_000)
    }

    await relata('done')
    await relata('working')
    const primeiro = since()!
    for (const state of ['blocked:kind=permission', 'working', 'done']) await relata(state)
    expect(since()).toBe(primeiro)

    await relata('working')
    expect(since()).toBeGreaterThan(primeiro)
  })

  it('o idle anunciado não pede aviso; o done pede', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed(report('state=idle'))
    await vi.advanceTimersByTimeAsync(10)
    expect(isActionRequired(harness.store.getSnapshot(SESSION_ID))).toBe(false)
    harness.feed(report('state=done'))
    await vi.advanceTimersByTimeAsync(10)
    expect(isActionRequired(harness.store.getSnapshot(SESSION_ID))).toBe(true)
  })

  it('clear devolve o controle à heurística da tela', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed(report('state=working'))
    await vi.advanceTimersByTimeAsync(10)
    harness.feed(report('state=clear'))
    await vi.advanceTimersByTimeAsync(5_000)

    expect(harness.store.getSnapshot(SESSION_ID)).toMatchObject({ activity: 'idle', statusSource: 'tela' })
  })

  it('relato inválido e registro filho não mexem no selo', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed(report('state=working'))
    await vi.advanceTimersByTimeAsync(10)
    harness.feed(report('state=idle:id=build/test'))
    harness.feed(report('state=dancing'))
    await vi.advanceTimersByTimeAsync(10)

    expect(harness.store.getSnapshot(SESSION_ID)?.activity).toBe('working')
  })

  it('o Claude Code gravado (2.1.355): cada estado anunciado vira o selo certo', async () => {
    const { chunks } = JSON.parse(
      readFileSync(join(__dirname, '__fixtures__/terminal-output/claude-estado.json'), 'utf8'),
    ) as TerminalFixture
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)

    const selos: string[] = []
    const pedidos: Array<string | undefined> = []
    for (const chunk of chunks) {
      harness.feed(chunk.data)
      await vi.advanceTimersByTimeAsync(10)
      const snapshot = harness.store.getSnapshot(SESSION_ID)!
      if (snapshot.statusSource !== 'osc7501') continue
      const selo = [snapshot.activity, snapshot.blockKind].filter(Boolean).join(':')
      if (selos.at(-1) === selo) continue
      selos.push(selo)
      if (snapshot.blockKind) pedidos.push(snapshot.blockMessage)
    }

    expect(selos).toEqual([
      'idle', // abriu
      'working', 'idle', // respondeu
      'working', 'waiting_approval:permission', 'working', 'idle',
      'working', 'waiting_approval:question', 'working', 'idle',
      'working', 'idle', // o erro da API deixa em repouso, sem marcar o processo como morto
    ])
    expect(pedidos).toEqual([
      expect.stringContaining('approve Write:'),
      'answer: Qual cor você prefere? (Azul · Verde)',
    ])
    expect(harness.store.getSnapshot(SESSION_ID)?.subject).toBe('Gravação do estado')
  })

  // As três primeiras mensagens saíram do Claude Code 2.1.355, depois do fim do turno.
  // Com agente em segundo plano ele não manda "still running"; o último caso é só a guarda.
  it.each([
    ['2 shells still running', 'idle'],
    ['1 monitor still running', 'idle'],
    ['2 shells, 1 monitor still running', 'idle'],
    ['1 shell, 1 agent still running', 'working'],
  ])('working com "%s": selo %s', async (msg, activity) => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed(report('state=working:app=claude-code'))
    harness.feed(report(`state=working:app=claude-code:msg=${btoa(msg)}`))
    await vi.advanceTimersByTimeAsync(5_000)

    // `silentIdle: false`: o turno acabou de verdade, e o aviso "Terminou" sai.
    expect(harness.store.getSnapshot(SESSION_ID)).toMatchObject({
      activity,
      statusSource: 'osc7501',
      silentIdle: false,
    })
  })

  it('o Codex segue pela tela: o 7501 dele não decide o estado', async () => {
    harness = createHarness('', 'codex')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed('Codex')
    harness.feed(report('state=idle:app=codex'))
    await vi.advanceTimersByTimeAsync(10)

    expect(harness.store.getSnapshot(SESSION_ID)?.statusSource).not.toBe('osc7501')
  })

  describe('conversa do Codex presa em outro processo dele', () => {
    const LOCKED = '\x1b[2J\x1b[H› conserte o teste\r\n🔒 This conversation is open in another app\r\nClose it there and press R to continue here.\r\nr retry  f fork  ctrl+c/q exit'
    const activity = () => harness?.store.getSnapshot(SESSION_ID)?.activity

    beforeEach(async () => {
      harness = createHarness('', 'codex')
      await vi.advanceTimersByTimeAsync(0)
      harness.feed(LOCKED)
    })

    it('não fica pronto para receber texto e tenta de novo até ela abrir', async () => {
      await vi.advanceTimersByTimeAsync(4_000)
      expect(activity()).toBe('working')
      expect(harness?.writes).not.toContain('r')

      await vi.advanceTimersByTimeAsync(3_000)
      expect(harness?.writes.filter((w) => w === 'r')).toHaveLength(1)
      harness?.feed('\x1b[2J\x1b[H› conserte o teste\r\n• Pronto.\r\n› Ask Codex to do anything\r\n? for shortcuts')
      await vi.advanceTimersByTimeAsync(10_000)
      expect(activity()).toBe('idle')
      expect(harness?.writes.filter((w) => w === 'r')).toHaveLength(1)
    })

    it('aberta de verdade em outro lugar, vira uma decisão da pessoa depois de 90 s', async () => {
      await vi.advanceTimersByTimeAsync(100_000)
      expect(activity()).toBe('waiting_approval')
    })
  })

  it('o assunto vem do título, sem glifo nem controle', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed('\x1b]0;✳ Resumo com blocos Markdown\x07')
    await vi.advanceTimersByTimeAsync(10)

    expect(harness.store.getSnapshot(SESSION_ID)?.subject).toBe('Resumo com blocos Markdown')
  })

  it('sem OSC 7501, o spinner no título mantém "trabalhando" com a tela parada', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed('olá')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(harness.store.getSnapshot(SESSION_ID)?.activity).toBe('idle')

    for (let i = 0; i < 4; i += 1) {
      harness.feed(`\x1b]0;${i % 2 ? '◐' : '◑'} Pensando\x07`)
      await vi.advanceTimersByTimeAsync(1_000)
    }
    expect(harness.store.getSnapshot(SESSION_ID)).toMatchObject({ activity: 'working', statusSource: 'titulo' })
  })
})

describe('TerminalSessionStore: o spawn que rejeita', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  it('um invoke rejeitado vira erro no bloco, e não "iniciando" para sempre', async () => {
    harness = createHarness('', 'claude', true, true)
    expect(harness.store.getSnapshot(SESSION_ID)?.activity).toBe('starting')

    harness.setSpawnResult(new Error('IPC indisponível'))
    harness.resolveSpawn()
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.store.getSnapshot(SESSION_ID)).toMatchObject({ activity: 'error', message: 'IPC indisponível' })
  })

  it('a rejeição não sobrescreve um estado mais recente (a CLI já pintou a tela)', async () => {
    harness = createHarness('', 'claude', true, true)
    harness.feed('saída da CLI\r\n')
    await vi.advanceTimersByTimeAsync(0)
    const antes = harness.store.getSnapshot(SESSION_ID)?.activity
    expect(antes).not.toBe('starting')

    harness.setSpawnResult(new Error('tarde demais'))
    harness.resolveSpawn()
    await vi.advanceTimersByTimeAsync(0)

    expect(harness.store.getSnapshot(SESSION_ID)?.activity).toBe(antes)
  })
})

describe('TerminalSessionStore: saída silenciosa, ponte ausente e copiar', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('a CLI que encerra logo ao abrir sem escrever nada vira erro, com o comando e o que verificar', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)

    harness.emitExit({ exitCode: 1 })
    await vi.advanceTimersByTimeAsync(50)

    const snapshot = harness.store.getSnapshot(SESSION_ID)
    expect(snapshot?.activity).toBe('error')
    expect(snapshot?.exitCode).toBe(1)
    expect(snapshot?.message).toBe('O comando "claude" encerrou sem produzir saída. Verifique a instalação e a autenticação da CLI.')
  })

  it('se a CLI escreveu algo antes de sair, é uma saída comum e não um erro de instalação', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(0)

    harness.feed('tchau\r\n')
    harness.emitExit({ exitCode: 0 })
    await vi.advanceTimersByTimeAsync(50)

    const snapshot = harness.store.getSnapshot(SESSION_ID)
    expect(snapshot?.activity).toBe('exited')
    expect(snapshot?.message).toBeUndefined()
  })

  it('depois dos primeiros segundos a saída sem texto também é só encerramento', async () => {
    harness = createHarness('', 'claude')
    await vi.advanceTimersByTimeAsync(6_000)

    harness.emitExit({ exitCode: 0 })
    await vi.advanceTimersByTimeAsync(50)

    expect(harness.store.getSnapshot(SESSION_ID)?.activity).toBe('exited')
  })

  it('sem a ponte do PTY a sessão nasce em erro e diz por quê, sem lançar', () => {
    ;(globalThis as { window?: unknown }).window = { navigator: { platform: 'Linux x86_64' }, felixo: {} }
    const store = new TerminalSessionStore()
    try {
      store.ensure(SESSION_ID, { command: 'claude', args: [], cwd: '/tmp', initialText: '', terminalCount: 1 })
      expect(store.getSnapshot(SESSION_ID)).toMatchObject({ activity: 'error', message: 'Bridge PTY indisponível.' })
    } finally {
      store.clear()
    }
  })

  describe('copy', () => {
    const terminalDe = (h: Harness) =>
      (h.store as unknown as { sessions: Map<string, { terminal: Terminal }> }).sessions.get(SESSION_ID)!.terminal

    it('copia a seleção quando há uma e devolve o texto copiado', async () => {
      const writeText = vi.fn(async () => {})
      vi.stubGlobal('navigator', { clipboard: { writeText } })
      harness = createHarness('', 'claude')
      await vi.advanceTimersByTimeAsync(0)
      harness.feed('primeira linha\r\nsegunda linha\r\n')
      await vi.advanceTimersByTimeAsync(50)
      // Sem terminal aberto no DOM o xterm não seleciona: a seleção do mouse é simulada.
      vi.spyOn(terminalDe(harness), 'getSelection').mockReturnValue('primeira')

      const copiado = await harness.store.copy(SESSION_ID)

      expect(copiado).toBe('primeira')
      expect(writeText).toHaveBeenCalledWith('primeira')
    })

    it('sem seleção copia o que está visível, para o botão nunca ser um clique vazio', async () => {
      const writeText = vi.fn(async () => {})
      vi.stubGlobal('navigator', { clipboard: { writeText } })
      harness = createHarness('', 'claude')
      await vi.advanceTimersByTimeAsync(0)
      harness.feed('texto visivel na tela\r\n')
      await vi.advanceTimersByTimeAsync(50)

      const copiado = await harness.store.copy(SESSION_ID)

      expect(copiado).toContain('texto visivel na tela')
      expect(writeText).toHaveBeenCalledWith(copiado)
    })

    it('rejeita quando a área de transferência recusa, para o botão não mostrar um ✓ que não aconteceu', async () => {
      vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => { throw new Error('Document is not focused') }) } })
      harness = createHarness('', 'claude')
      await vi.advanceTimersByTimeAsync(0)
      harness.feed('alguma coisa\r\n')
      await vi.advanceTimersByTimeAsync(50)

      await expect(harness.store.copy(SESSION_ID)).rejects.toThrow('Não foi possível copiar para a área de transferência.')
    })

    it('rejeita sem área de transferência no ambiente e devolve vazio para uma sessão que não existe', async () => {
      vi.stubGlobal('navigator', {})
      harness = createHarness('', 'claude')
      await vi.advanceTimersByTimeAsync(0)
      harness.feed('alguma coisa\r\n')
      await vi.advanceTimersByTimeAsync(50)

      await expect(harness.store.copy(SESSION_ID)).rejects.toThrow('Este ambiente não permite copiar')
      await expect(harness.store.copy('sessao-que-nao-existe')).resolves.toBe('')
    })
  })
})

describe('TerminalSessionStore: gaveta recolhida não apara a linha em edição', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
    delete (globalThis as { window?: unknown }).window
  })

  it('não redimensiona recolhida nem com a largura animando, e mantém o texto digitado', async () => {
    harness = createHarness('', 'bash')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed('$ abcdef')
    await vi.advanceTimersByTimeAsync(50)

    type Sessao = { terminal: Terminal; fitAddon: { fit: () => void } }
    const session = (harness.store as unknown as { sessions: Map<string, Sessao> }).sessions.get(SESSION_ID)!
    let animando = false
    const gaveta = {
      dataset: { felixoTerminalDrawerCollapsed: 'false' },
      getAnimations: () => (animando ? [{ transitionProperty: 'width' }] : []),
    }
    Object.defineProperty(session.terminal, 'element', {
      configurable: true,
      value: { closest: () => gaveta, remove: () => {} },
    })
    // O FitAddon numa caixa sem largura propõe o mínimo de colunas; é o que apaga a linha.
    const estreita = () => animando || gaveta.dataset.felixoTerminalDrawerCollapsed === 'true'
    session.fitAddon.fit = () => session.terminal.resize(estreita() ? 2 : 80, 24)
    const resize = vi.fn(async () => {})
    ;(window as unknown as { felixo: { pty: { resize: unknown } } }).felixo.pty.resize = resize
    const linha = () => session.terminal.buffer.active.getLine(0)?.translateToString(true)

    gaveta.dataset.felixoTerminalDrawerCollapsed = 'true'
    harness.store.fit(SESSION_ID) // recolheu
    gaveta.dataset.felixoTerminalDrawerCollapsed = 'false'
    animando = true
    harness.store.fit(SESSION_ID) // começou a expandir
    expect(resize).not.toHaveBeenCalled()

    animando = false
    harness.store.fit(SESSION_ID) // terminou
    expect(linha()).toBe('$ abcdef')
    expect(resize).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cols: 80, rows: 24 }))
  })

  // Smoke no Ubuntu, 22/12/2026: a tela saiu com "❯n" numa linha e "a-gaveta" na outra. Só um terminal de
  // 2 colunas na hora do eco desenha isso, e o xterm não junta de volta a linha onde está o cursor.
  it('caixa sem largura fora da gaveta recolhida: não encaixa em 2 colunas nem avisa o PTY', async () => {
    harness = createHarness('', 'bash')
    await vi.advanceTimersByTimeAsync(0)
    harness.feed('❯ ')
    await vi.advanceTimersByTimeAsync(50)

    type Sessao = { terminal: Terminal; fitAddon: { proposeDimensions: () => unknown; fit: () => void } }
    const session = (harness.store as unknown as { sessions: Map<string, Sessao> }).sessions.get(SESSION_ID)!
    Object.defineProperty(session.terminal, 'element', {
      configurable: true,
      value: { closest: () => null, remove: () => {} },
    })
    // O que o FitAddon de verdade faz numa caixa de largura zero: não falha, propõe o mínimo dele.
    session.fitAddon.proposeDimensions = () => ({ cols: 2, rows: 1 })
    session.fitAddon.fit = () => session.terminal.resize(2, 1)
    const resize = vi.fn(async () => {})
    ;(window as unknown as { felixo: { pty: { resize: unknown } } }).felixo.pty.resize = resize

    harness.store.fit(SESSION_ID)
    harness.feed('na')
    await vi.advanceTimersByTimeAsync(50)

    expect(session.terminal.cols).toBe(80)
    expect(session.terminal.buffer.active.getLine(0)?.translateToString(true)).toBe('❯ na')
    expect(resize).not.toHaveBeenCalled()
  })
})

describe('TerminalSessionStore: Remote Control lido na tela', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('guarda o link que o Claude anuncia e o apaga quando a conexão cai', async () => {
    const harness = createHarness('', 'claude')
    const url = 'https://claude.ai/code/session_012aaaBBBcccDDDeeeFFF000'
    const link = () => harness.store.getSnapshot(SESSION_ID)?.remoteControlUrl
    harness.feed('pronto\r\n')
    await vi.advanceTimersByTimeAsync(50)
    expect(link()).toBeUndefined()

    harness.feed(`/remote-control is active · Continue here, on your phone, or at\r\n  ${url}\r\n`)
    await vi.advanceTimersByTimeAsync(50)
    expect(link()).toBe(url)

    harness.feed('Remote Control disconnected — run /remote-control to reconnect\r\n')
    await vi.advanceTimersByTimeAsync(50)
    expect(link()).toBeNull()
    harness.store.clear()
  })
})

describe('TerminalSessionStore: o que vai numa passagem', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    harness?.store.clear()
    harness = undefined
    vi.useRealTimers()
  })

  const comPonte = (ler: (params: { sessionId: string }) => Promise<unknown>) => {
    ;(globalThis as unknown as { window: { felixo: { pty: Record<string, unknown> } } }).window.felixo.pty.readConversation =
      ler
  }

  it('em tela cheia leva a conversa do arquivo da sessão; fora dela nem pergunta', async () => {
    harness = createHarness('', 'claude')
    const ler = vi.fn(async () => ({ ok: true, text: 'a conversa inteira', truncated: false }))
    comPonte(ler)
    harness.feed('antes da tela cheia\r\n')
    await vi.advanceTimersByTimeAsync(50)
    expect((await harness.store.getHandoffTranscript(SESSION_ID)).text).toContain('antes da tela cheia')
    expect(ler).not.toHaveBeenCalled()

    harness.feed('\x1b[?1049h\x1b[Hsó a tela')
    await vi.advanceTimersByTimeAsync(50)

    expect(await harness.store.getHandoffTranscript(SESSION_ID)).toEqual({
      text: 'a conversa inteira',
      fromSessionFile: true,
      truncated: false,
    })
    expect(ler).toHaveBeenCalledWith({ sessionId: PTY_SESSION_ID })
  })

  it('sem arquivo legível, ou com a ponte falhando, vai a tela marcada como só a tela', async () => {
    harness = createHarness('', 'claude')
    harness.feed('\x1b[?1049h\x1b[Hsó a tela')
    await vi.advanceTimersByTimeAsync(50)

    for (const ler of [
      async () => ({ ok: false }),
      async () => {
        throw new Error('IPC caiu')
      },
    ]) {
      comPonte(ler)
      const transcript = await harness.store.getHandoffTranscript(SESSION_ID)
      expect(transcript.screenOnly).toBe(true)
      expect(transcript.text).toContain('só a tela')
    }
  })
})

describe('TerminalSessionStore: pedido enviado (submitted)', () => {
  let harness: Harness | undefined

  beforeEach(() => {
    harness = undefined
    vi.useFakeTimers()
  })

  afterEach(() => {
    harness?.store.clear()
    vi.useRealTimers()
  })

  const enterDaPessoa = (store: TerminalSessionStore) =>
    (store as unknown as { sessions: Map<string, { terminal: { input: (data: string) => void } }> }).sessions
      .get(SESSION_ID)!
      .terminal.input('\r')
  const submitted = () => harness!.store.getSnapshot(SESSION_ID)?.submitted === true

  it('o Enter só conta depois que o contexto inicial chegou à entrada da CLI', async () => {
    harness = createHarness()
    enterDaPessoa(harness.store)
    expect(submitted()).toBe(false)

    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(contextWrites(harness.writes)).toHaveLength(1)
    expect(submitted()).toBe(false)

    enterDaPessoa(harness.store)
    expect(submitted()).toBe(true)
  })

  it('o contexto que sai com Enter próprio conta como enviado', async () => {
    harness = createHarness(`${CONTEXT}\r`)
    harness.feed(READY_PROMPT)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(submitted()).toBe(true)
  })
})
