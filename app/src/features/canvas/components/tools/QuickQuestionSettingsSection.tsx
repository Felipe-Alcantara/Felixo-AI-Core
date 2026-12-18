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
import { formatShortcut } from '../../services/dictation'
import { openSettings } from '../../../settings/settings-events'
import { getAgent, getEffortLevels } from '../../services/agent-launch-options'
import { modelOption } from '../../services/agent-model-overlay'
import { useAgentModelCatalog } from '../../hooks/useAgentModelCatalog'
import {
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
      <div className="mb-2 flex items-center gap-2 text-[11px]">
        <span className="text-zinc-300">{formatShortcut(settings.shortcut, platform)}</span>
        <button
          type="button"
          onClick={() => openSettings('atalhos', 'atalhos-configuraveis')}
          className="felixo-btn text-zinc-400 underline hover:text-zinc-200"
        >
          Mudar em Atalhos
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-zinc-500">{QUICK_QUESTION_WAYLAND_HINT}</p>
    </section>
  )
}

/** Modelo e esforço da pergunta rápida (opções avançadas do tópico Agentes). */
export function QuickQuestionModelFields() {
  const { settings, update } = useQuickQuestionSettings()
  // A lista da conta que a pergunta rápida usa (a cadeia fica com a do login do sistema).
  const { selection } = useChatAccount(settings.cli, QUICK_QUESTION_ACCOUNT_KEY)
  const { agents } = useAgentModelCatalog(
    selection.mode === 'chain' ? null : { providerId: settings.cli, accountId: selection.mode === 'pinned' ? selection.accountId : '' },
  )
  const agent = agents.find((item) => item.id === settings.cli) ?? getAgent(settings.cli)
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
        options={
          agent
            ? [
                ...[PADRAO, ...agent.models].map((model) => modelOption(agent, model)),
                ...(settings.model && !agent.models.includes(settings.model) ? [{ value: settings.model, label: settings.model, description: 'Fora da lista desta conta' }] : []),
              ]
            : [{ value: PADRAO, label: 'Padrão da CLI' }]
        }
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
