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
  const [streaming, setStreaming] = useState<{ question: string; text: string; itemId?: string } | null>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const [recent, setRecent] = useState<RecentConversation[]>(readRecent)
  const sessionId = `quick-question-${conversationId}`
  // Processo novo (conversa nova ou reaberta): o próximo pedido leva o papel e o que já foi dito.
  const freshProcess = useRef(true)

  // O evento de fim fecha a rodada com o texto acumulado, sem depender de estado velho.
  const live = useRef({ streaming, turns, module })
  useLayoutEffect(() => {
    live.current = { streaming, turns, module }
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
        setStreaming((current) => (current ? { question: current.question, ...appendStreamText(current, event.text, event.streamItemId) } : current))
        return
      }
      if (event.type === 'error') {
        setStatus('error')
        setError(event.message || 'A CLI falhou ao responder.')
        return
      }
      if (event.type === 'done') {
        const atual = live.current.streaming
        if (!atual) return
        const nextTurns = [...live.current.turns, { question: atual.question, answer: atual.text.trim() || '(sem resposta)' }]
        setTurns(nextTurns)
        setStreaming(null)
        setStatus((current) => (current === 'error' ? 'error' : 'idle'))
        save(nextTurns)
      }
    })
  }, [sessionId, save])

  const ask = useCallback(
    async (question: string) => {
      const cli = window.felixo?.cli
      const pergunta = question.trim()
      if (!module || !pergunta || status === 'running') return false
      if (!cli) {
        setStatus('error')
        setError('A pergunta rápida só funciona no app instalado.')
        return false
      }
      // A pergunta rápida roda sem terminal, com acesso total: não há onde pedir o sim.
      if (module.execution?.confirmRisky) {
        setStatus('error')
        setError('Este preset para nas ações de risco, e a pergunta rápida não consegue perguntar. Desmarque a opção no preset para usá-lo aqui.')
        return false
      }
      setError(null)
      setStatus('running')
      setStreaming({ question: pergunta, text: '' })
      try {
        const cwd = await window.felixo?.quickQuestion?.folder()
        const result = await cli.send({
          sessionId,
          threadId: sessionId,
          prompt: buildQuickQuestionPrompt(module, pergunta, freshProcess.current ? turns : null),
          promptHint: pergunta,
          model: quickQuestionModel(resolveQuickQuestionRun(module, settings)),
          ...(cwd ? { cwd } : {}),
          account,
        })
        if (!result.ok) throw new Error(result.message || 'Falha ao iniciar a CLI.')
        freshProcess.current = false
        return true
      } catch (failure) {
        setStatus('error')
        setStreaming(null)
        setError(failure instanceof Error ? failure.message : 'Falha ao iniciar a CLI.')
        return false
      }
    },
    [account, module, sessionId, settings, status, turns],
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
    setStreaming(null)
    setStatus('idle')
    setError(null)
  }, [sessionId])

  /** Reabre uma recente: as perguntas voltam à tela; a próxima pergunta começa um processo novo com o papel do módulo. */
  const reopen = useCallback(
    (conversation: RecentConversation) => {
      void window.felixo?.cli?.resetThread({ threadId: sessionId })
      freshProcess.current = true
      setConversationId(newId())
      setTurns(conversation.turns)
      setStreaming(null)
      setStatus('idle')
      setError(null)
    },
    [sessionId],
  )

  // Fechar o app ou desmontar a caixa encerra o processo desta conversa.
  useEffect(() => () => void window.felixo?.cli?.resetThread({ threadId: sessionId }), [sessionId])

  return { turns, streaming, status, error, recent, ask, stop, reset, reopen }
}
