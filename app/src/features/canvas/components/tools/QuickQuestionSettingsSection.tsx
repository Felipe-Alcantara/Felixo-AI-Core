import { MessageCircleQuestion, SlidersHorizontal } from 'lucide-react'
import { SettingsHeader, ShortcutKeys } from '../../../settings/SettingsSection'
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
import { useI18n } from '../../../i18n/useI18n'

const ROTULO = 'felixo-field-label'
const PADRAO = ''

/** CLI, conta e atalho da caixa Perguntar: a pessoa define antes, aqui (modelo e esforço são opções avançadas). */
export function QuickQuestionSettingsSection() {
  const { t } = useI18n()
  const platform = window.felixo?.platform ?? 'linux'
  const { settings, update } = useQuickQuestionSettings()
  // A mesma escolha de conta que a caixa Perguntar mostra; as duas telas se mantêm em dia pelo evento do hook.
  const account = useChatAccount(settings.cli, QUICK_QUESTION_ACCOUNT_KEY)

  return (
    <section>
      <SettingsHeader icon={MessageCircleQuestion} title={t('perguntaRapida.titulo')}>
        {t('perguntaRapida.oBotao')}<strong>{t('perguntaRapida.perguntar')}</strong>{t('perguntaRapida.responde')}{' '}
        <strong>{t('perguntaRapida.acessoTotal')}</strong>{t('perguntaRapida.rascunho')}
      </SettingsHeader>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <p className={ROTULO}>CLI</p>
          <FelixoSelect
            value={settings.cli}
            onChange={(value) => update({ cli: value as QuickQuestionCli, model: '', effort: '' })}
            aria-label={t('perguntaRapida.cli')}
            options={QUICK_QUESTION_CLIS.map((cli) => ({ value: cli, label: getAgent(cli)?.label ?? cli }))}
          />
        </div>
        {account.providerId && (
          <div>
            <p className={ROTULO}>{t('perguntaRapida.conta')}</p>
            <FelixoSelect
              value={chatAccountToValue(account.selection)}
              onChange={(value) => account.setSelection(chatAccountFromValue(value))}
              aria-label={t('perguntaRapida.contaDe')}
              options={[
                { value: CHAT_SYSTEM_VALUE, label: t('perguntaRapida.loginSistema'), description: t('perguntaRapida.sessaoComputador') },
                ...(account.chainAvailable ? [{ value: CHAT_CHAIN_VALUE, label: t('perguntaRapida.automatica') }] : []),
                ...account.accounts.map((item) => ({ value: item.id, label: item.label, description: t('perguntaRapida.contaFixa') })),
              ]}
            />
          </div>
        )}
      </div>

      <div className="felixo-settings-item mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1 text-xs text-zinc-200">{t('perguntaRapida.atalho')}</span>
        <ShortcutKeys shortcut={formatShortcut(settings.shortcut, platform)} />
        <button
          type="button"
          onClick={() => openSettings('atalhos', 'atalhos-configuraveis')}
          className="felixo-btn felixo-settings-btn"
        >
          {t('perguntaRapida.mudarAtalhos')}
        </button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-zinc-500">{QUICK_QUESTION_WAYLAND_HINT}</p>
    </section>
  )
}

/** Modelo e esforço da pergunta rápida (opções avançadas do tópico Agentes). */
export function QuickQuestionModelFields() {
  const { t } = useI18n()
  const { settings, update } = useQuickQuestionSettings()
  // A lista da conta que a pergunta rápida usa (a cadeia fica com a do login do sistema).
  const { selection } = useChatAccount(settings.cli, QUICK_QUESTION_ACCOUNT_KEY)
  const { agents } = useAgentModelCatalog(
    selection.mode === 'chain' ? null : { providerId: settings.cli, accountId: selection.mode === 'pinned' ? selection.accountId : '' },
  )
  const agent = agents.find((item) => item.id === settings.cli) ?? getAgent(settings.cli)
  const efforts = agent ? (getEffortLevels(agent, settings.model) ?? []) : []

  return (
    <section>
      <SettingsHeader icon={SlidersHorizontal} title={t('perguntaRapida.modeloEsforco')}>
        {t('perguntaRapida.modeloEsforcoAjuda')}
      </SettingsHeader>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <p className={ROTULO}>{t('perguntaRapida.modelo')}</p>
          <FelixoSelect
            value={settings.model}
            onChange={(value) => update({ model: value, effort: '' })}
            aria-label={t('perguntaRapida.modeloDe')}
            options={
              agent
                ? [
                    ...[PADRAO, ...agent.models].map((model) => modelOption(agent, model)),
                    ...(settings.model && !agent.models.includes(settings.model) ? [{ value: settings.model, label: settings.model, description: t('perguntaRapida.foraDaLista') }] : []),
                  ]
                : [{ value: PADRAO, label: t('perguntaRapida.padraoCli') }]
            }
          />
        </div>
        {efforts.length > 0 && (
          <div>
            <p className={ROTULO}>{t('perguntaRapida.esforco')}</p>
            <FelixoSelect
              value={settings.effort}
              onChange={(value) => update({ effort: value })}
              aria-label={t('perguntaRapida.esforcoDe')}
              options={[{ value: PADRAO, label: t('perguntaRapida.padraoCli') }, ...efforts.map((effort) => ({ value: effort, label: effort }))]}
            />
          </div>
        )}
      </div>
    </section>
  )
}
