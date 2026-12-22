import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Info, Terminal as TerminalIcon, TriangleAlert } from 'lucide-react'
import { copiarTexto } from '../../shared/ipc/copy-text'
import { CanvasPanel } from './tools/CanvasPanel'
import { AccountSwitchHistory } from './tools/AccountSwitchHistory'
import { useSessionMetadata } from '../terminal/terminal-session-context'
import { SessionUsageDetails } from './AgentUsageBadge'
import { activityLabel, formatSessionAge, formatSessionStart } from '../terminal/session-metadata'
import type { TerminalNodeData } from '../types'
import { useAccountChain, useCliAccountLabel } from '../hooks/useAccountChain'
import { changeSessionAccountMode } from '../services/account-chain-client'
import { accountChipLabel, ptySessionIdForNode } from '../services/account-chain-view'
import {
  describeAgentResumeCapability,
  describeAgentResumeForPerson,
  describeAgentResumeTarget,
  explainAgentResume,
  isAgentSessionReference,
} from '../services/agent-session'
import { supportsResume } from '../services/agent-launch-options'
import { isSchedulableAgent } from '../services/agent-schedule'
import { AgentScheduleDetails } from './AgentScheduleDetails'
import { useGithubSessions } from '../hooks/useGithubSessions'
import { buildGithubChoiceOptions, describeGithubChoice, normalizeGithubChoice } from '../services/github-session-choice'
import { useI18n } from '../../i18n/useI18n'

/** Dia/mês e hora, sem ano: o bastante para situar a troca de conversa. */
function formatShortDateTime(timestamp: number, locale: string): string {
  return new Date(timestamp).toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function TerminalDetailsPanel({
  nodeId,
  data,
  cliVersion,
  onClose,
  toolsMenuOpen,
  onClearAgentSession,
  onAccountModeChange,
  onResponsibleChange,
  onGithubSessionChange,
  onFocusNode,
}: {
  nodeId: string
  data: TerminalNodeData
  /** Versão instalada da CLI do bloco; ausente = não se sabe (ou ainda não chegou). */
  cliVersion?: string | null
  onClose: () => void
  toolsMenuOpen: boolean
  onClearAgentSession: () => void
  /** Grava o modo da conta no bloco (persistido). */
  onAccountModeChange: (mode: 'pinned' | 'chain') => void
  /** Grava o responsável no bloco; vale a partir do próximo reinício do bloco. */
  onResponsibleChange: (responsible: string) => void
  /** Grava a sessão do GitHub no bloco; vale a partir do próximo reinício do bloco. */
  onGithubSessionChange: (choice: string) => void
  onFocusNode: (nodeId: string) => void
}) {
  const { t, locale } = useI18n()
  const metadata = useSessionMetadata(nodeId)
  const { snapshot: githubSessions } = useGithubSessions()
  const githubIssue = githubSessions ? describeGithubChoice(data.githubSessionChoice, githubSessions).issue : null
  const value = (text: string | undefined, fallback = t('agentes.detalhes.naoInformado')) => text?.trim() || fallback
  const hasPersistedAssociation = Object.prototype.hasOwnProperty.call(data, 'agentSession')
  const agentSession = hasPersistedAssociation ? data.agentSession : metadata?.agentSession
  // O que acontece ao reabrir este bloco, pelo mesmo plano que decide o spawn
  // (`explainAgentResume`): a linha nunca promete uma retomada exata que o
  // resolver não faria, e usa os mesmos títulos da tabela do guia. Só para
  // agentes que o app retoma — um shell não tem conversa.
  const resumePlan = supportsResume(data.command)
    ? explainAgentResume({
        command: data.command,
        cwd: data.cwd,
        reference: agentSession,
        accountId: data.accountId,
        failure: data.resumeFailure,
        choice: data.resumeChoice,
        cliVersion,
        worktreeRemoved: data.worktreeRemoved,
      })
    : undefined
  const resumeDescription = resumePlan
    ? describeAgentResumeForPerson(resumePlan, {
        reference: agentSession,
        cwd: data.cwd,
        command: data.command,
      })
    : undefined
  const previous = data.previousAgentSession
  const previousLabel = previous
    ? [
        isAgentSessionReference(previous.reference)
          ? describeAgentResumeTarget(previous.reference)
          : t('agentes.detalhes.falhaRegistro'),
        t('agentes.detalhes.substituida', { data: formatShortDateTime(previous.replacedAt, locale) }),
      ].join(' · ')
    : undefined
  const insertion = metadata?.lastPromptInsertion ?? data.lastPromptInsertion
  const insertionLabel = insertion
    ? [
        insertion.name ?? (insertion.source === 'manual' ? t('agentes.detalhes.promptManual') : undefined),
        insertion.combinedNames.length > 1
          ? insertion.combinedNames.join(' + ')
          : undefined,
        t('agentes.detalhes.origem', { origem: insertion.source }),
        insertion.autoSubmit ? t('agentes.detalhes.autoenvio') : t('agentes.detalhes.rascunho'),
      ]
        .filter(Boolean)
        .join(' · ')
    : undefined

  return (
    <CanvasPanel
      title={t('agentes.detalhes.titulo')}
      icon={<Info size={15} />}
      onClose={onClose}
      panelId="terminal-details"
      size="md"
      toolsMenuOpen={toolsMenuOpen}
    >
      <div className="space-y-3 text-xs text-zinc-300">
        <div className="flex items-center gap-2 text-sm font-medium text-(--f-core-white-soft)">
          <TerminalIcon size={14} />
          <span className="truncate">{value(data.label, 'Terminal')}</span>
        </div>
        <Detail label={t('agentes.detalhes.pasta')} value={value(data.cwd)} copy={data.cwd} />
        <Detail label={t('agentes.detalhes.estado')} value={metadata ? activityLabel(metadata.activity) : t('agentes.detalhes.naoIniciada')} />
        <Detail label={t('agentes.detalhes.abertoHa')} value={formatSessionAge(metadata?.startedAt)} />
        <Detail label={t('agentes.detalhes.inicioPty')} value={formatSessionStart(metadata?.startedAt)} />
        <Detail label={t('agentes.detalhes.idElemento')} value={nodeId} copy={nodeId} mono />
        <Detail label={t('agentes.detalhes.idPty')} value={value(metadata?.ptySessionId)} copy={metadata?.ptySessionId} mono />
        <Detail label={t('agentes.agente')} value={value(data.command, t('agentes.detalhes.shellPadrao'))} />
        <div className="space-y-1">
          <label htmlFor={`${nodeId}-responsible`} className="text-[10px] uppercase tracking-wide text-zinc-500">
            {t('agentes.detalhes.responsavel')}
          </label>
          <input
            id={`${nodeId}-responsible`}
            value={data.responsible ?? ''}
            maxLength={60}
            onChange={(event) => onResponsibleChange(event.target.value)}
            placeholder={t('agentes.detalhes.semResponsavel')}
            className="w-full rounded-sm border border-white/5 bg-black/20 px-2 py-1.5 text-xs text-zinc-200"
          />
        </div>
        {githubSessions && (
          <div className="space-y-1">
            <label htmlFor={`${nodeId}-github`} className="text-[10px] uppercase tracking-wide text-zinc-500">
              {t('agentes.github.conta')}
            </label>
            <select
              id={`${nodeId}-github`}
              aria-describedby={`${nodeId}-github-dica`}
              value={normalizeGithubChoice(data.githubSessionChoice)}
              onChange={(event) => onGithubSessionChange(event.target.value)}
              className="w-full rounded-sm border border-white/5 bg-black/20 px-2 py-1.5 text-xs text-zinc-200"
            >
              {buildGithubChoiceOptions(githubSessions, data.githubSessionChoice).map((option) => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </option>
              ))}
            </select>
            <p id={`${nodeId}-github-dica`} className="text-[11px] text-zinc-500">
              {t('agentes.detalhes.proximaVez')}
            </p>
            {githubIssue && (
              <p role="alert" className="text-[11px] leading-snug text-theme-error">
                {githubIssue}
              </p>
            )}
          </div>
        )}
        <Detail
          label={t('agentes.detalhes.sessaoAgente')}
          value={
            agentSession
              ? `${agentSession.provider}: ${agentSession.sessionId}`
              : t('agentes.detalhes.semConversa')
          }
          copy={agentSession?.sessionId}
          mono
        />
        {resumeDescription && (
          <Detail label={t('agentes.detalhes.retomada')} value={`${resumeDescription.title}. ${resumeDescription.detail}`} />
        )}
        {resumePlan && <Detail label={t('agentes.detalhes.capacidade')} value={describeAgentResumeCapability(resumePlan)} />}
        {previousLabel && <Detail label={t('agentes.detalhes.anterior')} value={previousLabel} />}
        {insertionLabel && <Detail label={t('agentes.detalhes.ultimaInsercao')} value={insertionLabel} mono />}
        {agentSession && (
          <button
            type="button"
            className="rounded-sm border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] px-2 py-1 text-left text-[11px] text-(--color-warning) hover:bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)]"
            onClick={() => {
              if (window.confirm(t('agentes.detalhes.confirmaEsquecer'))) {
                onClearAgentSession()
              }
            }}
          >
            {t('agentes.detalhes.esquecer')}
          </button>
        )}
        {data.args && data.args.length > 0 && <Detail label={t('agentes.detalhes.argumentos')} value={data.args.join(' ')} mono />}
        <SessionUsageDetails nodeId={nodeId} command={data.command} args={data.args} />
        {data.command && (
          <AccountModeDetails
            nodeId={nodeId}
            data={data}
            onAccountModeChange={onAccountModeChange}
            onFocusNode={onFocusNode}
          />
        )}
        {window.felixo?.agentSchedule && isSchedulableAgent(data.command, data.args) && (
          <AgentScheduleDetails key={nodeId} nodeId={nodeId} />
        )}
        <p className="border-t border-white/10 pt-2 text-[11px] leading-relaxed text-zinc-500">
          {t('agentes.detalhes.rodape')}
        </p>
      </div>
    </CanvasPanel>
  )
}

/** Copiar um detalhe: o ✓ só depois de copiar; a falha aparece (ícone de alerta com o motivo), em vez de silêncio. */
function CopyDetailButton({ label, text }: { label: string; text: string }) {
  const { t } = useI18n()
  const [estado, setEstado] = useState<'ocioso' | 'copiado' | 'falhou'>('ocioso')
  const [motivo, setMotivo] = useState('')
  return (
    <button
      type="button"
      className="shrink-0 text-zinc-500 hover:text-zinc-100"
      aria-label={estado === 'falhou' ? t('agentes.detalhes.copiarFalhou', { rotulo: label, motivo }) : t('agentes.detalhes.copiar', { rotulo: label })}
      title={estado === 'falhou' ? motivo : undefined}
      onClick={async () => {
        const copia = await copiarTexto(text)
        if (copia.ok) {
          setEstado('copiado')
        } else {
          setMotivo(copia.message)
          setEstado('falhou')
        }
        window.setTimeout(() => setEstado('ocioso'), copia.ok ? 1500 : 4000)
      }}
    >
      {estado === 'copiado' ? <Check size={12} /> : estado === 'falhou' ? <TriangleAlert size={12} className="text-theme-error" /> : <Copy size={12} />}
    </button>
  )
}

function Detail({ label, value, copy, mono = false }: { label: string; value: string; copy?: string; mono?: boolean }) {
  return (
    <div className="space-y-1">
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="flex items-start gap-1 rounded-sm border border-white/5 bg-black/20 px-2 py-1.5">
        <span className={`min-w-0 flex-1 wrap-break-word ${mono ? 'font-mono text-[11px]' : ''}`}>{value}</span>
        {copy && <CopyDetailButton label={label} text={copy} />}
      </div>
    </div>
  )
}

/**
 * Conta e modo do bloco, com [Fixar nesta conta] / [Voltar para a cadeia] e
 * as trocas deste bloco. Mudar o modo nunca toca o processo vivo: vale para
 * as próximas detecções e o próximo spawn.
 */
function AccountModeDetails({
  nodeId,
  data,
  onAccountModeChange,
  onFocusNode,
}: {
  nodeId: string
  data: TerminalNodeData
  onAccountModeChange: (mode: 'pinned' | 'chain') => void
  onFocusNode: (nodeId: string) => void
}) {
  const { t } = useI18n()
  const { snapshot, store } = useAccountChain()
  const accountLabel = useCliAccountLabel(data.accountId)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const chip = accountChipLabel({ accountId: data.accountId, accountLabel, accountMode: data.accountMode })
  const mode = data.accountMode === 'chain' ? 'chain' : 'pinned'
  const chainEnabled = snapshot.state?.settings.enabled === true
  const sessionId = ptySessionIdForNode(nodeId)
  // Um botão só, que troca de texto: o React mantém o mesmo elemento e o foco
  // fica nele. Eram dois, e o focado sumia na troca (o foco caía no body).
  const action: { next: 'pinned' | 'chain'; label: string } | null = !data.accountId
    ? null
    : mode === 'chain'
      ? { next: 'pinned', label: t('agentes.detalhes.fixar') }
      : chainEnabled
        ? { next: 'chain', label: t('agentes.detalhes.voltarCadeia') }
        : null
  const actionRef = useRef<HTMLButtonElement>(null)
  const modeTextRef = useRef<HTMLSpanElement>(null)
  const keepFocus = useRef(false)

  // Com a cadeia desligada, "Fixar" não tem volta: o botão some e o foco vai para o texto do modo.
  useEffect(() => {
    if (busy || !keepFocus.current) return
    keepFocus.current = false
    ;(actionRef.current ?? modeTextRef.current)?.focus()
  }, [busy, mode])

  const change = async (next: 'pinned' | 'chain') => {
    if (busy) return
    keepFocus.current = document.activeElement === actionRef.current
    setBusy(true)
    setMessage(null)
    try {
      const result = await changeSessionAccountMode(store.bridge, sessionId, next)
      if (result.persist) onAccountModeChange(next)
      setMessage(result.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Detail label={t('agentes.conta.rotulo')} value={data.accountId ? (accountLabel ?? t('agentes.detalhes.contaSemNome')) : t('agentes.conta.loginSistema')} />
      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-zinc-500">{t('agentes.detalhes.modo')}</div>
        <div className="flex flex-wrap items-center gap-2 rounded-sm border border-white/5 bg-black/20 px-2 py-1.5">
          <span ref={modeTextRef} tabIndex={-1} className="min-w-0 flex-1 outline-none" title={chip.title}>
            {!data.accountId
              ? t('agentes.detalhes.modoSistema')
              : mode === 'chain'
                ? t('agentes.detalhes.modoCadeia')
                : t('agentes.detalhes.modoFixo')}
          </span>
          {action && (
            // aria-disabled, não disabled: desabilitar o botão focado também tirava o foco dele.
            <button
              ref={actionRef}
              type="button"
              aria-disabled={busy || undefined}
              onClick={() => void change(action.next)}
              className="felixo-btn rounded-sm bg-white/6 px-2 py-1 text-[11px] text-zinc-200 hover:bg-white/12 aria-disabled:opacity-50"
            >
              {action.label}
            </button>
          )}
        </div>
        {message && (
          <p role="alert" className="text-[11px] text-theme-error">
            {message}
          </p>
        )}
      </div>
      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-zinc-500">{t('agentes.detalhes.trocas')}</div>
        <AccountSwitchHistory sessionFilter={sessionId} onFocusNode={onFocusNode} compact />
      </div>
    </>
  )
}
