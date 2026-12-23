import { translate } from '../../i18n/i18n-store'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AgentPreset } from '../services/agent-preset'
import type { ChatAccountSelection } from '../../chat/services/chat-account'
import {
  QUICK_QUESTION_RECENT_KEY,
  appendStreamText,
  buildQuickQuestionPrompt,
  quickQuestionModel,
  readRecentConversations,
  rememberConversation,
  resolveQuickQuestionRun,
  type QuickQuestionSettings,
  type QuickQuestionTurn,
  type RecentConversation,
} from '../services/quick-question'

type Status = 'idle' | 'running' | 'error'
type Streaming = { question: string; text: string; itemId?: string }

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

function readRecent(): RecentConversation[] {
  try {
    return readRecentConversations(window.localStorage.getItem(QUICK_QUESTION_RECENT_KEY))
  } catch {
    return []
  }
}

function writeRecent(list: RecentConversation[]) {
  try {
    window.localStorage.setItem(QUICK_QUESTION_RECENT_KEY, JSON.stringify(list))
  } catch {
    // Sem armazenamento as recentes só valem até fechar o app.
  }
}

/**
 * Uma conversa da caixa Perguntar. A sessão do motor é própria
 * (`quick-question-<id>`), para nunca reaproveitar nem travar o processo do chat.
 */
export function useQuickQuestion({
  module,
  settings,
  account,
}: {
  module: AgentPreset | null
  settings: QuickQuestionSettings
  account: ChatAccountSelection
}) {
  const [conversationId, setConversationId] = useState(newId)
  const [turns, setTurns] = useState<QuickQuestionTurn[]>([])
  const [streaming, setStreaming] = useState<Streaming | null>(null)
  // O texto que já chegou, sem esperar o React redesenhar: o último pedaço e o fim podem vir juntos.
  const streamingRef = useRef<Streaming | null>(null)
  const showStreaming = useCallback((next: Streaming | null) => {
    streamingRef.current = next
    setStreaming(next)
  }, [])
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const [recent, setRecent] = useState<RecentConversation[]>(readRecent)
  const sessionId = `quick-question-${conversationId}`
  // Processo novo (conversa nova ou reaberta): o próximo pedido leva o papel e o que já foi dito.
  const freshProcess = useRef(true)
  // Outro modelo, esforço ou conta faz o motor abrir outro processo, sem a conversa do anterior.
  const processKey = useRef('')

  // O evento de fim fecha a rodada com o texto acumulado, sem depender de estado velho.
  const live = useRef({ turns, module })
  useLayoutEffect(() => {
    live.current = { turns, module }
  })

  const save = useCallback(
    (nextTurns: QuickQuestionTurn[]) => {
      const current = live.current.module
      if (!current) return
      setRecent((list) => {
        const next = rememberConversation(list, {
          id: conversationId,
          moduleId: current.id,
          moduleName: current.name,
          at: Date.now(),
          turns: nextTurns,
        })
        writeRecent(next)
        return next
      })
    },
    [conversationId],
  )

  useEffect(() => {
    const cli = window.felixo?.cli
    if (!cli) return undefined
    return cli.onStream((event) => {
      if (!('sessionId' in event) || event.sessionId !== sessionId) return
      if (event.type === 'text') {
        const current = streamingRef.current
        if (current) showStreaming({ question: current.question, ...appendStreamText(current, event.text, event.streamItemId) })
        return
      }
      if (event.type === 'error') {
        // O processo pode ter caído, ou a cadeia vai mudar de conta: o próximo pedido leva a conversa.
        freshProcess.current = true
        setStatus('error')
        setError(event.message || translate('blocos.pergunta.cliFalhou'))
        return
      }
      if (event.type === 'done') {
        const atual = streamingRef.current
        if (!atual) return
        const nextTurns = [...live.current.turns, { question: atual.question, answer: atual.text.trim() || translate('blocos.pergunta.semResposta') }]
        setTurns(nextTurns)
        showStreaming(null)
        setStatus((current) => (current === 'error' ? 'error' : 'idle'))
        save(nextTurns)
      }
    })
  }, [sessionId, save, showStreaming])

  const ask = useCallback(
    async (question: string) => {
      const cli = window.felixo?.cli
      const pergunta = question.trim()
      if (!module || !pergunta || status === 'running') return false
      if (!cli) {
        setStatus('error')
        setError(translate('blocos.pergunta.soNoApp'))
        return false
      }
      // A pergunta rápida roda sem terminal, com acesso total: não há onde pedir o sim.
      if (module.execution?.confirmRisky) {
        setStatus('error')
        setError(translate('blocos.pergunta.presetRisco'))
        return false
      }
      setError(null)
      setStatus('running')
      showStreaming({ question: pergunta, text: '' })
      try {
        const cwd = await window.felixo?.quickQuestion?.folder()
        const model = quickQuestionModel(resolveQuickQuestionRun(module, settings))
        const key = JSON.stringify([model, account])
        const fresh = freshProcess.current || key !== processKey.current
        // Antes do envio: um erro que chegue durante a espera volta a marcar o processo como novo.
        freshProcess.current = false
        processKey.current = key
        const result = await cli.send({
          sessionId,
          threadId: sessionId,
          prompt: buildQuickQuestionPrompt(module, pergunta, fresh ? turns : null),
          promptHint: pergunta,
          model,
          direct: true,
          ...(cwd ? { cwd } : {}),
          account,
        })
        if (!result.ok) throw new Error(result.message || translate('blocos.pergunta.falhaCli'))
        return true
      } catch (failure) {
        freshProcess.current = true
        setStatus('error')
        showStreaming(null)
        setError(failure instanceof Error ? failure.message : translate('blocos.pergunta.falhaCli'))
        return false
      }
    },
    [account, module, sessionId, settings, showStreaming, status, turns],
  )

  const stop = useCallback(() => {
    void window.felixo?.cli?.stop({ sessionId, threadId: sessionId })
  }, [sessionId])

  /** Conversa nova: encerra o processo desta e começa do zero (o papel do módulo vai de novo). */
  const reset = useCallback(() => {
    void window.felixo?.cli?.resetThread({ threadId: sessionId })
    freshProcess.current = true
    setConversationId(newId())
    setTurns([])
    showStreaming(null)
    setStatus('idle')
    setError(null)
  }, [sessionId, showStreaming])

  /** Reabre uma recente, com a mesma id (não duplica na lista); a próxima pergunta começa um processo novo com o papel do módulo. */
  const reopen = useCallback(
    (conversation: RecentConversation) => {
      void window.felixo?.cli?.resetThread({ threadId: sessionId })
      freshProcess.current = true
      setConversationId(conversation.id)
      setTurns(conversation.turns)
      showStreaming(null)
      setStatus('idle')
      setError(null)
    },
    [sessionId, showStreaming],
  )

  // Fechar o app ou desmontar a caixa encerra o processo desta conversa.
  useEffect(() => () => void window.felixo?.cli?.resetThread({ threadId: sessionId }), [sessionId])

  return { turns, streaming, status, error, recent, ask, stop, reset, reopen }
}
