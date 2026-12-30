import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import {
  ARCHIVE_VIEW_SCROLLBACK,
  archiveViewHasMore,
  archiveViewText,
  describeArchiveView,
  prependArchivePage,
  readArchivePage,
  type ArchiveView,
} from '../terminal/terminal-output-archive'
import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { aoMudarTemaAtivo, coresDoXterm } from '../../shared/theme/temas-importados'

type TerminalArchivePanelProps = {
  ptySessionId: string
  onClose: () => void
}

/**
 * Histórico arquivado da gaveta: a saída inteira do terminal, lida do arquivo
 * em disco, num xterm só de leitura por cima do terminal vivo (que segue
 * rodando e recebendo tudo por baixo). Um xterm, e não texto puro, porque a
 * saída é crua: só ele aplica os retornos de carro, as cores e os redesenhos
 * das CLIs do jeito que a pessoa viu.
 *
 * No Claude em tela cheia isso não basta: ele redesenha no lugar, numa tela sem
 * histórico, e o xterm de leitura fica só com a última (medido em 22/12/2026:
 * 1% da conversa à vista). Por isso o painel abre na conversa lida do arquivo
 * da sessão dele, e a saída do terminal fica a um botão.
 */
export function TerminalArchivePanel({ ptySessionId, onClose }: TerminalArchivePanelProps) {
  const { t } = useI18n()
  const mountRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const [view, setView] = useState<ArchiveView | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Depois de "Carregar mais" a pessoa quer ver o trecho que chegou, no topo.
  const scrollToTopRef = useRef(false)
  const [conversation, setConversation] = useState<{ text: string; truncated: boolean } | null>(null)
  const [showOutput, setShowOutput] = useState(false)
  const showConversation = conversation !== null && !showOutput
  // A conversa abre no fim, como o terminal.
  const scrollToEnd = useCallback((element: HTMLPreElement | null) => {
    if (element) element.scrollTop = element.scrollHeight
  }, [])

  // Só o Claude tem a conversa em arquivo; nos outros o main responde `ok: false`.
  useEffect(() => {
    let cancelled = false
    window.felixo?.pty?.readConversation?.({ sessionId: ptySessionId }).then(
      (read) => {
        if (!cancelled && read.ok && read.text) {
          setConversation({ text: read.text, truncated: Boolean(read.truncated) })
        }
      },
      // Sem a conversa, o painel fica na saída do terminal.
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [ptySessionId])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const terminal = new Terminal({
      disableStdin: true,
      cursorBlink: false,
      scrollback: ARCHIVE_VIEW_SCROLLBACK,
      // Limpar a tela (ESC[2J: o ConPTY ao abrir, as TUIs ao redesenhar) manda
      // o que estava nela para o histórico em vez de apagar: aqui é histórico.
      scrollOnEraseInDisplay: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 13,
      ...coresDoXterm(),
      // A saída pode ter vindo de um .fxcanvas importado: link OSC 8 não abre daqui.
      linkHandler: { activate: () => {} },
    })
    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(mount)
    const fit = () => {
      try {
        fitAddon.fit()
      } catch {
        // Painel sem tamanho (gaveta recolhendo): o próximo resize ajusta.
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(mount)
    terminalRef.current = terminal
    const pararDeSeguirOTema = aoMudarTemaAtivo(() => Object.assign(terminal.options, coresDoXterm()))
    return () => {
      pararDeSeguirOTema()
      observer.disconnect()
      terminalRef.current = null
      terminal.dispose()
    }
  }, [])

  // A cauda, ao abrir. O estado só muda na resposta, e a resposta de um
  // painel já fechado (ou de outro bloco) é descartada.
  useEffect(() => {
    let cancelled = false
    readArchivePage(ptySessionId).then(
      (read) => {
        if (cancelled) return
        scrollToTopRef.current = false
        setView(prependArchivePage(null, read))
      },
      (loadError: unknown) => {
        if (!cancelled) setError(readErrorMessage(loadError))
      },
    )
    return () => {
      cancelled = true
    }
  }, [ptySessionId])

  const loadMore = useCallback(async () => {
    const before = view?.pages[0]?.start
    if (before === undefined) return
    setLoading(true)
    setError(null)
    try {
      const read = await readArchivePage(ptySessionId, before)
      scrollToTopRef.current = true
      setView((current) => prependArchivePage(current, read))
    } catch (loadError) {
      setError(readErrorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [ptySessionId, view])

  useEffect(() => {
    const terminal = terminalRef.current
    if (!terminal || !view) return
    // O xterm não insere linhas acima das que já tem: a janela é reescrita
    // inteira, do trecho mais antigo ao mais novo.
    terminal.reset()
    const scrollToTop = scrollToTopRef.current
    terminal.write(archiveViewText(view), () => {
      if (scrollToTop) terminal.scrollToTop()
    })
  }, [view])

  const hasMore = archiveViewHasMore(view)

  return (
    <div
      role="region"
      aria-label={t('agentes.arquivo.rotulo')}
      data-felixo-terminal-archive
      className="absolute inset-0 z-10 flex flex-col bg-(--f-core-black-surface)"
    >
      <div className="flex items-center gap-2 border-b border-white/10 px-3 py-1.5 text-[11px] text-zinc-400">
        <p className="mr-auto leading-relaxed" role="status">
          {showConversation
            ? t(conversation.truncated ? 'agentes.arquivo.atualCortada' : 'agentes.arquivo.atual')
            : describeArchiveView(view)}
        </p>
        {conversation && (
          <button
            type="button"
            onClick={() => setShowOutput(showConversation)}
            className="felixo-btn rounded-sm px-2 py-0.5 text-xs text-zinc-200 hover:bg-white/10"
          >
            {showConversation ? t('agentes.arquivo.verSaida') : t('agentes.arquivo.verConversa')}
          </button>
        )}
        {!showConversation && (
          <button
            type="button"
            disabled={!hasMore || loading}
            onClick={() => void loadMore()}
            className="felixo-btn rounded-sm px-2 py-0.5 text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-50"
          >
            {loading ? t('agentes.arquivo.carregando') : t('agentes.arquivo.mais')}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="felixo-btn rounded-sm px-2 py-0.5 text-xs text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
        >
          {t('agentes.arquivo.voltar')}
        </button>
      </div>
      {error && !showConversation && (
        <p role="alert" className="border-b border-white/10 px-3 py-1.5 text-xs text-theme-error">
          {error}
        </p>
      )}
      {showConversation && (
        <pre
          ref={scrollToEnd}
          role="region"
          aria-label={t('agentes.arquivo.conversa')}
          tabIndex={0}
          className="m-0 min-h-0 flex-1 overflow-auto whitespace-pre-wrap wrap-break-word px-3 py-2 font-mono text-xs leading-relaxed text-zinc-200"
        >
          {conversation.text}
        </pre>
      )}
      {/* `box-content`: a mesma conta do terminal da gaveta, para o encaixe não somar a margem. */}
      <div ref={mountRef} className={showConversation ? 'hidden' : 'box-content min-h-0 flex-1 overflow-hidden px-1 pb-2 pt-1'} />
    </div>
  )
}

function readErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : translate('agentes.arquivo.falha')
}
