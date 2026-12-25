// "Perguntar", na barra de cima do canvas: pergunta rápida a uma CLI sem abrir
// terminal. A resposta chega por streaming; a conversa pode virar nota, ser
// copiada ou continuar como agente de terminal. Atalho: Ctrl+Shift+Espaço.
import { useI18n } from '../../i18n/useI18n'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ClipboardCopy, LoaderCircle, MessageCircleQuestion, Plus, Square, StickyNote, Terminal } from 'lucide-react'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import { useChatAccount } from '../../chat/hooks/useChatAccount'
import {
  CHAT_CHAIN_VALUE,
  CHAT_SYSTEM_VALUE,
  chatAccountFromValue,
  chatAccountToValue,
} from '../../chat/services/chat-account'
import { useQuickQuestion } from '../hooks/useQuickQuestion'
import { useQuickQuestionSettings } from '../hooks/useQuickQuestionSettings'
import type { AgentPreset } from '../services/agent-preset'
import {
  QUICK_QUESTION_ACCOUNT_KEY,
  continueAsAgentPreset,
  conversationAsMarkdown,
  quickQuestionModules,
  resolveQuickQuestionRun,
} from '../services/quick-question'
import { restoreFocusIfLost } from '../services/restore-focus'
import { ExitPresence } from '../../shared/components/ExitPresence'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  presets: readonly AgentPreset[]
  shortcutLabel: string
  onSaveNote: (text: string) => void
  onContinueAsAgent: (preset: AgentPreset) => void
}

const ACTION = 'felixo-btn inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-zinc-200 ring-1 ring-white/15 hover:bg-white/6 aria-disabled:cursor-not-allowed aria-disabled:opacity-40'

export function QuickQuestionButton({ open, onOpenChange, presets, shortcutLabel, onSaveNote, onContinueAsAgent }: Props) {
  const { t } = useI18n()
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // A barra de cima recorta o que desce dela (overflow hidden): o painel vai para o body, ancorado no botão.
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const { settings } = useQuickQuestionSettings()
  const modules = useMemo(() => quickQuestionModules(presets), [presets])
  const [moduleId, setModuleId] = useState('')
  const module = modules.find((item) => item.id === moduleId) ?? modules[0] ?? null
  const run = module ? resolveQuickQuestionRun(module, settings) : null
  const account = useChatAccount(run?.cli, QUICK_QUESTION_ACCOUNT_KEY, open)
  const chat = useQuickQuestion({ module, settings, account: account.selection })
  const [question, setQuestion] = useState('')
  const [feedback, setFeedback] = useState<string | null>(null)
  const running = chat.status === 'running'

  const close = useCallback(() => {
    onOpenChange(false)
    window.requestAnimationFrame(() => triggerRef.current?.focus())
  }, [onOpenChange])

  // Aberto pelo atalho ou pelo `--pergunta`: o foco vai direto para a pergunta.
  useEffect(() => {
    if (!open) return
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect) setAnchor({ top: rect.bottom + 8, right: Math.max(8, window.innerWidth - rect.right) })
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  useEffect(() => {
    if (!open) return
    const inside = (target: EventTarget | null) =>
      Boolean(target && (containerRef.current?.contains(target as Node) || panelRef.current?.contains(target as Node)))
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !inside(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    const onOutsideClick = (event: MouseEvent) => {
      if (inside(event.target)) return
      onOpenChange(false)
      restoreFocusIfLost(triggerRef)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onOutsideClick)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onOutsideClick)
    }
  }, [open, close, onOpenChange])

  const submit = async () => {
    if (running || !question.trim()) return
    setFeedback(null)
    if (await chat.ask(question)) setQuestion('')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter pergunta; Shift+Enter quebra linha (pergunta é curta, ao contrário do prompt de imagem).
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  const hasTurns = chat.turns.length > 0
  const text = module ? conversationAsMarkdown(module.name, chat.turns) : ''
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setFeedback(t('blocos.pergunta.copiada'))
    } catch {
      setFeedback(t('blocos.pergunta.falhaCopiar'))
    }
  }

  return (
    <div ref={containerRef} className="relative flex items-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? close() : onOpenChange(true))}
        aria-expanded={open}
        aria-controls={panelId}
        title={t('blocos.pergunta.dica', { atalho: shortcutLabel })}
        className="felixo-btn-icon flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs text-(--f-core-white-soft) hover:bg-white/10"
        data-quick-question-trigger
        data-felixo-tour-anchor="topo-perguntar"
      >
        {running ? <LoaderCircle size={14} className="motion-safe:animate-spin" aria-hidden /> : <MessageCircleQuestion size={14} aria-hidden />}
        {t('blocos.pergunta.perguntar')}
      </button>

      {anchor && createPortal(
        <ExitPresence>
          {open && (
            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              data-felixo-tour-avoid
              aria-label={t('blocos.pergunta.rapida')}
              style={{ top: anchor.top, right: anchor.right }}
              className="felixo-anim-sequential-panel fixed z-50 flex max-h-[70vh] w-[28rem] max-w-[90vw] flex-col gap-2 felixo-flyout rounded-lg bg-zinc-800 p-3 classico:p-2 shadow-xl ring-1 ring-white/10"
            >
              {!module ? (
                <p className="text-xs text-zinc-400">{t('blocos.pergunta.semModulo')}</p>
              ) : (
                <>
                  <div className="flex gap-1.5">
                    <FelixoSelect
                      value={module.id}
                      onChange={(value) => {
                        setModuleId(value)
                        chat.reset()
                      }}
                      aria-label={t('blocos.pergunta.modulo')}
                      menuLabel={t('blocos.pergunta.modulos')}
                      className="min-w-0 flex-1"
                      options={modules.map((item) => ({
                        value: item.id,
                        label: `${item.icon ? `${item.icon} ` : ''}${item.name}`,
                        description: item.description || undefined,
                      }))}
                    />
                    {account.providerId && (
                      <FelixoSelect
                        value={chatAccountToValue(account.selection)}
                        onChange={(value) => account.setSelection(chatAccountFromValue(value))}
                        aria-label={t('blocos.pergunta.conta')}
                        menuLabel={t('blocos.pergunta.contaRoda')}
                        className="min-w-0 flex-1"
                        options={[
                          { value: CHAT_SYSTEM_VALUE, label: t('blocos.pergunta.loginSistema'), description: t('blocos.pergunta.sessaoAtual') },
                          ...(account.chainAvailable ? [{ value: CHAT_CHAIN_VALUE, label: t('blocos.pergunta.cadeia') }] : []),
                          ...account.accounts.map((item) => ({ value: item.id, label: item.label, description: t('blocos.pergunta.contaFixa') })),
                        ]}
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    {run?.cli}{run?.model ? ` · ${run.model}` : ''}{run?.effort ? ` · ${run.effort}` : ''} · {t('blocos.pergunta.acesso')}
                  </p>

                  {(hasTurns || chat.streaming) && (
                    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto rounded-md bg-black/20 p-2 text-sm" aria-live="polite">
                      {chat.turns.map((turn, index) => (
                        <div key={index}>
                          <p className="text-xs font-medium text-zinc-400">{turn.question}</p>
                          <p className="whitespace-pre-wrap text-zinc-100">{turn.answer}</p>
                        </div>
                      ))}
                      {chat.streaming && (
                        <div>
                          <p className="text-xs font-medium text-zinc-400">{chat.streaming.question}</p>
                          <p className="whitespace-pre-wrap text-zinc-100">{chat.streaming.text || t('blocos.pergunta.pensando')}</p>
                        </div>
                      )}
                    </div>
                  )}

                  {chat.error && <p role="alert" className="text-xs text-theme-error">{chat.error}</p>}
                  {account.notice && <p className="text-[11px] text-zinc-400">{account.notice}</p>}

                  <textarea
                    ref={inputRef}
                    rows={2}
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    onKeyDown={onKeyDown}
                    placeholder={hasTurns ? t('blocos.pergunta.continue') : t('blocos.pergunta.qualquer')}
                    aria-label={t('blocos.pergunta.pergunta')}
                    className="felixo-field w-full resize-y px-2 py-1.5 text-sm outline-hidden"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {running ? (
                      <button type="button" onClick={chat.stop} className={ACTION}>
                        <Square size={11} aria-hidden /> {t('blocos.pergunta.parar')}
                      </button>
                    ) : (
                      <button type="button" onClick={() => void submit()} className="felixo-btn felixo-primary-action px-3 py-1 text-xs">
                        {t('blocos.pergunta.perguntar')}
                      </button>
                    )}
                    <button type="button" onClick={hasTurns ? () => void copy() : undefined} aria-disabled={!hasTurns || undefined} className={ACTION}>
                      <ClipboardCopy size={11} aria-hidden /> {t('blocos.pergunta.copiar')}
                    </button>
                    <button
                      type="button"
                      onClick={hasTurns ? () => { onSaveNote(text); setFeedback(t('blocos.pergunta.notaCriada')) } : undefined}
                      aria-disabled={!hasTurns || undefined}
                      className={ACTION}
                    >
                      <StickyNote size={11} aria-hidden /> {t('blocos.pergunta.salvarNota')}
                    </button>
                    <button
                      type="button"
                      onClick={hasTurns && !running ? () => { onContinueAsAgent(continueAsAgentPreset(module, settings, chat.turns)); close() } : undefined}
                      aria-disabled={!hasTurns || running || undefined}
                      className={ACTION}
                    >
                      <Terminal size={11} aria-hidden /> {t('blocos.pergunta.continuarAgente')}
                    </button>
                    <button type="button" onClick={running ? undefined : chat.reset} aria-disabled={running || undefined} title={t('blocos.pergunta.novaDica')} className={`${ACTION} ml-auto`}>
                      <Plus size={11} aria-hidden /> {t('blocos.pergunta.nova')}
                    </button>
                  </div>
                  {feedback && <p role="status" className="text-[11px] text-zinc-400">{feedback}</p>}

                  {chat.recent.length > 0 && !hasTurns && !chat.streaming && (
                    <div>
                      <p className="felixo-field-label">{t('blocos.pergunta.recentes')}</p>
                      <ul className="max-h-32 space-y-0.5 overflow-y-auto">
                        {chat.recent.map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                const target = modules.find((m) => m.id === item.moduleId)
                                if (target) setModuleId(target.id)
                                chat.reopen(item)
                              }}
                              className="w-full truncate rounded-sm px-1.5 py-0.5 text-left text-xs text-zinc-300 hover:bg-white/6"
                              title={item.turns[0]?.question}
                            >
                              {item.turns[0]?.question ?? t('blocos.pergunta.vazia')} <span className="text-zinc-500">· {item.moduleName}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </ExitPresence>,
        document.body,
      )}
    </div>
  )
}
