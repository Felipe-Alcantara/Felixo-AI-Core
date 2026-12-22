import { containsControlChars } from '../services/dictation'
import type { AgentSessionReference } from '../services/agent-session'
import {
  promptInsertionSourceForContextKind,
} from '../services/context-file-delivery'
import {
  createPromptInsertion,
  isPromptInsertion,
  promptRequestsSubmission,
  toPromptInsertionMetadata,
  type PromptInsertion,
} from '../../shared/types/prompt-insertion'
import type { SessionMetadata } from './session-metadata'
import type {
  ClaudeAutoContinueCancelResult,
  SendTextResult,
  SessionListener,
  SessionOptions,
  SessionSnapshot,
  SendTextInput,
  TerminalReadingSource,
  TerminalSessionStoreApi,
  TerminalTranscript,
} from './terminal-session-api'

type MockSession = {
  snapshot: SessionSnapshot
  metadata: SessionMetadata
  transcript: string
  shellHistory: string
  subscribers: Set<SessionListener>
  terminalElement?: HTMLTextAreaElement
}

/**
 * PTY fake used only by the isolated DevTools smoke (`FELIXO_DEVTOOLS_MOCK_PTY`).
 * It keeps the same public contract as the real store so drawer focus, copy,
 * keyboard and close flows run through the UI without starting a shell or a
 * vendor CLI in CI.
 */
export class MockTerminalSessionStore implements TerminalSessionStoreApi {
  private readonly sessions = new Map<string, MockSession>()
  private readonly pendingListeners = new Map<string, Set<SessionListener>>()
  private readonly allSubscribers = new Set<() => void>()
  // useSyncExternalStore requires the snapshot object to stay referentially
  // stable until the store actually changes. Rebuilding it on every read
  // would make React detect a change forever during the smoke boot.
  private snapshotsCache: Record<string, SessionSnapshot> = {}

  restart(id: string, options: SessionOptions = {}): void {
    this.sessions.delete(id)
    this.ensure(id, options)
  }

  ensure(id: string, options: SessionOptions = {}): void {
    if (this.sessions.has(id)) {
      return
    }

    const startedAt = options.startedAt ?? Date.now()
    const label = options.sourceLabel ?? options.command ?? 'Terminal mock'
    const session: MockSession = {
      snapshot: {
        activity: 'idle',
        previewLines: ['[mock] terminal pronto', 'Nenhum processo externo foi iniciado.'],
        generation: 1,
      },
      metadata: {
        elementId: id,
        ptySessionId: `mock-${id}`,
        activity: 'idle',
        startedAt,
        cwd: options.cwd,
        command: options.command,
        args: options.args ?? [],
        label,
        agentSession: options.agentSession as AgentSessionReference | undefined,
      },
      transcript: options.initialText ? String(options.initialText) : '[mock] terminal pronto\n',
      shellHistory: '',
      subscribers: new Set(),
    }
    this.sessions.set(id, session)
    const pending = this.pendingListeners.get(id)
    pending?.forEach((listener) => session.subscribers.add(listener))
    this.pendingListeners.delete(id)
    this.notify(session)
  }

  moveTo(id: string, container: HTMLElement): boolean {
    if (!this.sessions.has(id)) return false
    this.attach(id, container)
    return true
  }

  hostOf(): HTMLElement | null {
    return null
  }

  release(): void {}

  attach(id: string, container: HTMLElement): void {
    const session = this.sessions.get(id)
    if (!session) {
      // Igual ao store real: bloco sem sessão (segurado, "aguardando escolha") não cria PTY ao abrir a gaveta.
      container.replaceChildren()
      return
    }

    const textarea = document.createElement('textarea')
    textarea.className = 'xterm nodrag nowheel nopan h-full w-full resize-none bg-transparent p-2 font-mono text-xs text-zinc-300 outline-hidden'
    textarea.setAttribute('aria-label', `Terminal ${session.metadata.label ?? 'mock'}`)
    textarea.setAttribute('data-felixo-mock-terminal', id)
    textarea.value = session.transcript
    textarea.spellcheck = false
    textarea.readOnly = false
    container.replaceChildren(textarea)
    session.terminalElement = textarea
  }

  handleFileDrop(id: string, files: Iterable<File>): void {
    // A smoke fixture does not grant file permissions to a mock process.
    void id
    void files
  }

  fit(id: string): void {
    // Textarea layout needs no xterm fit addon.
    void id
  }

  focus(id: string): void {
    this.sessions.get(id)?.terminalElement?.focus()
  }

  async sendText(
    id: string,
    text: string,
    options: SendTextInput = {},
  ): Promise<SendTextResult> {
    const session = this.sessions.get(id)
    if (!session) {
      return { delivered: false, reason: 'no-session' }
    }

    const value = String(text)
    const explicit = isPromptInsertion(options)
      ? options
      : options.insertion ?? options.promptInsertion ?? options.metadata
    const kind = isPromptInsertion(options) ? undefined : options.kind
    const insertion: PromptInsertion = createPromptInsertion({
      ...(explicit ?? {}),
      source: explicit?.source ?? promptInsertionSourceForContextKind(kind ?? 'manual-prompt'),
      content: value,
      autoSubmit: promptRequestsSubmission(value),
      ...(explicit?.combinedNames ? { combinedNames: explicit.combinedNames } : {}),
    })
    session.transcript += value
    session.shellHistory += value
    session.snapshot = {
      ...session.snapshot,
      activity: 'idle',
      lastPrompt: value.trim(),
      lastPromptInsertion: insertion,
      previewLines: [`[mock] ${value.trim()}`],
    }
    session.metadata.lastPromptInsertion = insertion
    session.metadata.lastPromptInsertionMetadata = toPromptInsertionMetadata(insertion)
    if (session.terminalElement) {
      session.terminalElement.value = session.transcript
    }
    this.notify(session)
    return { delivered: true }
  }

  async typeText(id: string, text: string): Promise<SendTextResult> {
    const session = this.sessions.get(id)
    if (!session || !text) return { delivered: false, reason: 'no-session' }
    // Mesma recusa do store real: controle nunca é digitado.
    if (containsControlChars(text)) {
      return { delivered: false, reason: 'rejected', message: 'O texto tem caracteres de controle e não foi digitado.' }
    }
    session.transcript += text
    session.shellHistory += text
    if (session.terminalElement) session.terminalElement.value = session.transcript
    this.notify(session)
    return { delivered: true }
  }

  async pasteText(id: string, text: string, options: { submit: boolean }): Promise<SendTextResult> {
    const session = this.sessions.get(id)
    if (!session || !text) return { delivered: false, reason: 'no-session' }
    session.transcript += options.submit ? `${text}\r` : text
    session.shellHistory += text
    if (session.terminalElement) session.terminalElement.value = session.transcript
    this.notify(session)
    return { delivered: true }
  }

  async copy(id: string): Promise<string> {
    return this.sessions.get(id)?.transcript ?? ''
  }

  getTranscript(id: string): TerminalTranscript {
    return { text: this.sessions.get(id)?.transcript ?? '' }
  }

  getHandoffTranscript(id: string): Promise<TerminalTranscript> {
    return Promise.resolve(this.getTranscript(id))
  }

  getShellHistory(id: string): TerminalTranscript {
    return { text: this.sessions.get(id)?.shellHistory ?? '' }
  }

  getSearch(id: string): undefined {
    // Sem xterm não há onde procurar (ver `getReadingSource`).
    void id
    return undefined
  }

  getReadingSource(id: string): TerminalReadingSource | undefined {
    // O PTY falso escreve num textarea, sem xterm: não há tela para ler.
    void id
    return undefined
  }

  subscribeOutput(id: string, listener: () => void): () => void {
    void id
    void listener
    return () => {}
  }

  async cancelClaudeAutoContinue(id: string): Promise<ClaudeAutoContinueCancelResult> {
    return this.sessions.has(id) ? 'not-armed' : 'no-session'
  }

  getSnapshot(id: string): SessionSnapshot | undefined {
    return this.sessions.get(id)?.snapshot
  }

  getSessionMetadata(id: string): SessionMetadata | undefined {
    return this.sessions.get(id)?.metadata
  }

  getSnapshots(): Record<string, SessionSnapshot> {
    return this.snapshotsCache
  }

  private refreshSnapshotsCache(): void {
    this.snapshotsCache = Object.fromEntries(
      [...this.sessions].map(([id, session]) => [id, session.snapshot]),
    )
  }

  subscribeAll(listener: () => void): () => void {
    this.allSubscribers.add(listener)
    listener()
    return () => this.allSubscribers.delete(listener)
  }

  subscribe(id: string, listener: SessionListener): () => void {
    const session = this.sessions.get(id)
    if (!session) {
      // Igual ao store real: sem sessão não há snapshot, e o bloco mostra a faixa de retomada em vez de "iniciando…".
      const pending = this.pendingListeners.get(id) ?? new Set<SessionListener>()
      pending.add(listener)
      this.pendingListeners.set(id, pending)
      return () => {
        pending.delete(listener)
        if (pending.size === 0) this.pendingListeners.delete(id)
      }
    }
    session.subscribers.add(listener)
    listener(session.snapshot)
    return () => session.subscribers.delete(listener)
  }

  remove(id: string): void {
    this.pendingListeners.delete(id)
    if (!this.sessions.delete(id)) return
    this.refreshSnapshotsCache()
    this.allSubscribers.forEach((listener) => listener())
  }

  /**
   * O PTY falso do devtools vive dentro da própria sessão: soltá-la seria
   * perder o "processo". Ao trocar de tela o provider cria outro mock de
   * qualquer jeito, então aqui não há o que soltar.
   */
  detachAll(): void {}

  clear(): void {
    this.sessions.clear()
    this.pendingListeners.clear()
    this.refreshSnapshotsCache()
    this.allSubscribers.forEach((listener) => listener())
  }

  private notify(session: MockSession): void {
    this.refreshSnapshotsCache()
    session.subscribers.forEach((listener) => listener(session.snapshot))
    this.allSubscribers.forEach((listener) => listener())
  }
}
