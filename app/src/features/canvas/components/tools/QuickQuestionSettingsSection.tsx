import { useEffect, useState } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { useChatAccount } from '../../../chat/hooks/useChatAccount'
import {
  CHAT_CHAIN_VALUE,
  CHAT_SYSTEM_VALUE,
  chatAccountFromValue,
  chatAccountToValue,
} from '../../../chat/services/chat-account'
import { useQuickQuestionSettings } from '../../hooks/useQuickQuestionSettings'
import { formatShortcut, shortcutFromEvent } from '../../services/dictation'
import { getAgent, getEffortLevels } from '../../services/agent-launch-options'
import {
  DEFAULT_QUICK_QUESTION_SHORTCUT,
  QUICK_QUESTION_ACCOUNT_KEY,
  QUICK_QUESTION_CLIS,
  QUICK_QUESTION_WAYLAND_HINT,
  type QuickQuestionCli,
} from '../../services/quick-question'

const ROTULO = 'felixo-field-label'
const PADRAO = ''

/** CLI, conta e atalho da caixa Perguntar: a pessoa define antes, aqui (modelo e esforço são opções avançadas). */
export function QuickQuestionSettingsSection() {
  const platform = window.felixo?.platform ?? 'linux'
  const { settings, update } = useQuickQuestionSettings()
  // A mesma escolha de conta que a caixa Perguntar mostra; as duas telas se mantêm em dia pelo evento do hook.
  const account = useChatAccount(settings.cli, QUICK_QUESTION_ACCOUNT_KEY)
  const [capturing, setCapturing] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!capturing) return undefined
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') return setCapturing(false)
      const next = shortcutFromEvent(event, platform)
      if (!next) return setMessage('Use Ctrl/Cmd ou Alt junto de uma tecla (ex.: Ctrl+Shift+Espaço).')
      update({ shortcut: next })
      setCapturing(false)
      setMessage(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [capturing, platform, update])

  return (
    <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
      <header className="mb-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-100">
          <MessageCircleQuestion size={14} aria-hidden="true" />
          Pergunta rápida
        </h3>
      </header>
      <p className="mb-3 text-[11px] leading-relaxed text-zinc-400">
        O botão <strong>Perguntar</strong> da barra de cima responde sem abrir terminal. A CLI roda com
        <strong> acesso total</strong>, numa pasta de rascunho do app, e fica aberta entre as perguntas da
        mesma conversa (a segunda resposta vem mais rápido). Presets com o modo pergunta rápida usam a CLI e o
        modelo deles; o módulo nativo usa os daqui.
      </p>

      <p className={ROTULO}>CLI</p>
      <FelixoSelect
        value={settings.cli}
        onChange={(value) => update({ cli: value as QuickQuestionCli, model: '', effort: '' })}
        aria-label="CLI da pergunta rápida"
        className="mb-2"
        options={QUICK_QUESTION_CLIS.map((cli) => ({ value: cli, label: getAgent(cli)?.label ?? cli }))}
      />
      {account.providerId && (
        <>
          <p className={ROTULO}>Conta</p>
          <FelixoSelect
            value={chatAccountToValue(account.selection)}
            onChange={(value) => account.setSelection(chatAccountFromValue(value))}
            aria-label="Conta da pergunta rápida"
            className="mb-2"
            options={[
              { value: CHAT_SYSTEM_VALUE, label: 'Login do sistema', description: 'Sessão atual do computador' },
              ...(account.chainAvailable ? [{ value: CHAT_CHAIN_VALUE, label: 'Automática (cadeia)' }] : []),
              ...account.accounts.map((item) => ({ value: item.id, label: item.label, description: 'Conta fixa' })),
            ]}
          />
        </>
      )}

      <p className={ROTULO}>Atalho (com o app em foco)</p>
      <div className="mb-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCapturing((value) => !value)}
          onBlur={() => setCapturing(false)}
          className="felixo-btn felixo-secondary-action rounded-sm px-2 py-1 text-[11px]"
          aria-pressed={capturing}
        >
          {capturing ? 'Pressione as teclas… (Esc cancela)' : formatShortcut(settings.shortcut, platform)}
        </button>
        {settings.shortcut !== DEFAULT_QUICK_QUESTION_SHORTCUT && (
          <button type="button" onClick={() => update({ shortcut: DEFAULT_QUICK_QUESTION_SHORTCUT })} className="text-[11px] text-zinc-400 hover:text-zinc-200">
            Restaurar padrão
          </button>
        )}
      </div>
      {message && <p role="alert" className="mb-2 text-[11px] text-theme-error">{message}</p>}
      <p className="text-[11px] leading-relaxed text-zinc-500">{QUICK_QUESTION_WAYLAND_HINT}</p>
    </section>
  )
}

/** Modelo e esforço da pergunta rápida (opções avançadas do tópico Agentes). */
export function QuickQuestionModelFields() {
  const { settings, update } = useQuickQuestionSettings()
  const agent = getAgent(settings.cli)
  const efforts = agent ? (getEffortLevels(agent, settings.model) ?? []) : []

  return (
    <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
      <header className="mb-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-100">
          Pergunta rápida: modelo e esforço
        </h3>
      </header>
      <p className="mb-3 text-[11px] leading-relaxed text-zinc-400">
        Vale para o módulo nativo; presets com o modo pergunta rápida usam o modelo e o esforço deles. Sem escolha, a CLI
        usa o padrão dela.
      </p>
      <p className={ROTULO}>Modelo</p>
      <FelixoSelect
        value={settings.model}
        onChange={(value) => update({ model: value, effort: '' })}
        aria-label="Modelo da pergunta rápida"
        className="mb-2"
        options={[{ value: PADRAO, label: 'Padrão da CLI' }, ...(agent?.models ?? []).map((model) => ({ value: model, label: model }))]}
      />
      {efforts.length > 0 && (
        <>
          <p className={ROTULO}>Esforço</p>
          <FelixoSelect
            value={settings.effort}
            onChange={(value) => update({ effort: value })}
            aria-label="Esforço da pergunta rápida"
            className="mb-2"
            options={[{ value: PADRAO, label: 'Padrão da CLI' }, ...efforts.map((effort) => ({ value: effort, label: effort }))]}
          />
        </>
      )}
    </section>
  )
}
