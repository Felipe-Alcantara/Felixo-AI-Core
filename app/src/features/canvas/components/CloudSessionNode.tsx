import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { NodeResizer, useReactFlow, type NodeProps } from '@xyflow/react'
import { Cloud, Copy, ExternalLink, FolderOpen, Loader2, Send, TerminalSquare } from 'lucide-react'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import { runFollowUp, runLaunch } from '../services/cloud-session-actions'
import {
  CLOUD_FOLLOW_UP_MAX,
  CLOUD_TASK_MAX,
  canLaunch,
  canRetryWithoutConfirmation,
  isCloudSessionUrl,
  startNewSession,
  taskProblem,
} from '../services/cloud-session-state'
import type { NewTerminalOptions } from '../services/new-terminal-options'
import type { CliAccount } from '../../shared/types/cli-accounts'
import type { CloudSessionNodeData } from '../types'
import { NodeHeader } from './NodeHeader'
import { areaDeTransferencia } from '../../shared/janelas/multijanela'
import { useI18n } from '../../i18n/useI18n'
import { ExitPresence } from '../../shared/components/ExitPresence'

type CloudSessionProject = { id: string; name: string; path: string }

/**
 * `onDataChange`, `cloudProjects` e `onOpenTerminal` são injetados pelo
 * CanvasView. `cloudProjects` é dado transitório (nunca persistido) e as
 * funções são descartadas ao salvar.
 */
type CloudSessionNodeDataWithHandlers = CloudSessionNodeData & {
  onDataChange?: (nodeId: string, patch: Partial<CloudSessionNodeData>) => void
  cloudProjects?: CloudSessionProject[]
  onOpenTerminal?: (options: NewTerminalOptions) => void
}

type Confirming = 'launch' | 'retry' | 'new-session' | null

const FIELD = 'felixo-control w-full text-xs'
const LABEL = 'felixo-field-label'
const PRIMARY = 'felixo-btn felixo-primary-action rounded-sm px-3 py-1.5 text-xs disabled:opacity-50'
const SECONDARY =
  'felixo-btn felixo-secondary-action inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] disabled:opacity-50'

function formatLocal(iso: string, locale: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(locale)
}

/**
 * Bloco "Agente na nuvem": cria uma sessão do Claude Code na nuvem
 * (`claude --cloud`) e a acompanha. Não é um terminal: a sessão só nasce de um
 * clique confirmado, e abrir ou restaurar o canvas nunca cria nada.
 */
function CloudSessionNodeComponent({ id, data, selected }: NodeProps) {
  const { t, locale } = useI18n()
  const { deleteElements } = useReactFlow()
  // O React Flow sempre entrega `data`; um `?? {}` aqui recriaria o objeto a cada render.
  const nodeData = data as CloudSessionNodeDataWithHandlers
  const status = nodeData.cloudStatus ?? 'draft'
  const session = nodeData.cloudSession
  const bridge = window.felixo?.cloudSession

  const dataRef = useRef(nodeData)
  useEffect(() => {
    dataRef.current = nodeData
  })
  const inFlightRef = useRef(false)

  // Foco (DESIGN_SYSTEM_FRONTEND §9.1): a confirmação, o resultado e o rascunho
  // aparecem e somem trocando o conteúdo do cartão, e o botão que tinha o foco
  // some junto. Cada refs abaixo aponta o lugar para onde o foco precisa ir.
  const taskRef = useRef<HTMLTextAreaElement>(null)
  // O foco entra no contêiner da confirmação, e não no botão que gasta crédito:
  // um Enter mantido pressionado ao abrir não pode confirmar sem querer.
  const confirmationRef = useRef<HTMLDivElement>(null)
  const launchTriggerRef = useRef<HTMLButtonElement>(null)
  const newSessionTriggerRef = useRef<HTMLButtonElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<'launch' | 'new-session' | null>(null)
  const previousStatusRef = useRef(status)
  const autoFocusedRef = useRef(false)

  const [confirming, setConfirming] = useState<Confirming>(null)
  const [followUpText, setFollowUpText] = useState('')
  const [followUpBusy, setFollowUpBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [accounts, setAccounts] = useState<CliAccount[]>([])

  const change = useCallback(
    (patch: CloudSessionNodeData) => nodeData.onDataChange?.(id, patch),
    [id, nodeData],
  )

  useEffect(() => {
    let cancelled = false
    void window.felixo?.cliAccounts
      ?.list('claude')
      .then((result) => {
        if (!cancelled && result?.ok) setAccounts(result.accounts ?? [])
      })
      .catch(() => {
        // Sem a lista, só o Login do sistema fica disponível.
      })
    return () => {
      cancelled = true
    }
  }, [])

  /** Fecha a confirmação sem fazer nada e devolve o foco ao botão que a abriu. */
  const closeConfirmation = useCallback(() => {
    restoreFocusRef.current = confirming === 'new-session' ? 'new-session' : 'launch'
    setConfirming(null)
  }, [confirming])

  useEffect(() => {
    if (confirming) {
      confirmationRef.current?.focus()
      return
    }
    const target = restoreFocusRef.current
    restoreFocusRef.current = null
    if (target === 'launch') launchTriggerRef.current?.focus()
    else if (target === 'new-session') newSessionTriggerRef.current?.focus()
  }, [confirming])

  useEffect(() => {
    const previous = previousStatusRef.current
    previousStatusRef.current = status
    // Terminou o disparo: o botão que tinha o foco sumiu, então o foco vai para o resultado.
    if (previous === 'launching' && (status === 'created' || status === 'failed')) {
      resultRef.current?.focus()
    }
    // Nova sessão: volta ao rascunho, pronto para escrever a próxima tarefa.
    if (previous === 'created' && status === 'draft') taskRef.current?.focus()
  }, [status])

  // Cartão novo e vazio, recém-selecionado: o foco vai para a tarefa. Um cartão
  // restaurado ao abrir o app não está selecionado e não rouba o foco.
  useEffect(() => {
    if (autoFocusedRef.current || !selected || status !== 'draft' || nodeData.cloudTask) return
    autoFocusedRef.current = true
    taskRef.current?.focus()
  }, [selected, status, nodeData.cloudTask])

  // A regra de disparar e de enviar mensagem mora em `cloud-session-actions.ts`
  // (testada sem DOM); aqui só se liga o botão a ela e se guarda o que é da tela.
  const actionParams = useCallback(
    () => ({
      nodeId: id,
      current: dataRef.current,
      latest: () => dataRef.current,
      bridge,
      now: () => new Date().toISOString(),
      change,
    }),
    [bridge, change, id],
  )

  const launch = useCallback(async () => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    setConfirming(null)
    setActionError(null)
    try {
      const outcome = await runLaunch(actionParams())
      if (outcome.message) setActionError(outcome.message)
    } finally {
      inFlightRef.current = false
    }
  }, [actionParams])

  const sendFollowUp = useCallback(async () => {
    if (followUpBusy) return
    setFollowUpBusy(true)
    setActionError(null)
    try {
      const outcome = await runFollowUp({ ...actionParams(), text: followUpText })
      if (outcome.sent) setFollowUpText('')
      else if (outcome.message) setActionError(outcome.message)
    } finally {
      setFollowUpBusy(false)
    }
  }, [actionParams, followUpBusy, followUpText])

  const openSession = useCallback(async () => {
    if (!session || !isCloudSessionUrl(session.url)) return
    const result = await bridge?.open({ url: session.url }).catch(() => null)
    if (!result?.ok) setActionError(result?.message ?? t('agentes.nuvem.falhaNavegador'))
  }, [bridge, session, t])

  const copySessionId = useCallback(async () => {
    if (!session) return
    try {
      await areaDeTransferencia()!.writeText(session.id)
    } catch {
      setActionError(t('agentes.nuvem.falhaCopiarId'))
    }
  }, [session, t])

  const openTerminal = useCallback(
    (options: Omit<NewTerminalOptions, 'cwd' | 'accountId' | 'providerId'>) =>
      nodeData.onOpenTerminal?.({
        ...options,
        cwd: nodeData.cloudCwd,
        accountId: nodeData.cloudAccountId,
        providerId: 'claude',
      }),
    [nodeData],
  )

  const pickFolder = useCallback(async () => {
    const result = await window.felixo?.files?.pickContext?.({ mode: 'directory' }).catch(() => null)
    const picked = result?.ok && !result.canceled ? result.attachments?.[0]?.path : undefined
    if (picked) change({ cloudCwd: picked })
  }, [change])

  const accountLabel =
    accounts.find((account) => account.id === nodeData.cloudAccountId)?.label ?? t('agentes.conta.loginSistema')
  const projects = nodeData.cloudProjects ?? []
  const selectedProject = projects.find((project) => project.path === nodeData.cloudCwd)
  const error = nodeData.cloudError
  const retryNeedsConfirmation = error ? !canRetryWithoutConfirmation(error.code) : false
  const taskIssue = taskProblem(nodeData.cloudTask ?? '')
  const editable = status === 'draft' || status === 'failed'

  return (
    <div className="felixo-canvas-card flex h-full w-full flex-col overflow-hidden rounded-lg border shadow-xl">
      <NodeResizer
        isVisible={selected}
        minWidth={NODE_MIN_SIZE['cloud-session'].width}
        minHeight={NODE_MIN_SIZE['cloud-session'].height}
      />
      <NodeHeader
        icon={<Cloud size={13} aria-hidden />}
        editableValue={nodeData.label ?? ''}
        placeholder={t('agentes.nuvem.nome')}
        onTitleChange={(label) => change({ label })}
        onRemove={() => void deleteElements({ nodes: [{ id }] })}
      />

      <div className="nodrag nowheel nopan flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 text-xs">
        {status === 'launching' && (
          <div role="status" aria-live="polite" className="flex items-center gap-2 py-6">
            <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden />
            <span>{t('agentes.nuvem.criando')}</span>
          </div>
        )}

        {/* Com a confirmação aberta o resumo dela já mostra conta, pasta e tarefa:
            esconder os campos mantém os botões de confirmar à vista. */}
        {editable && !confirming && (
          <>
            {status === 'draft' && (
              <p className="text-[11px] text-(--f-core-secondary)">
                {t('agentes.nuvem.credito')}
              </p>
            )}

            <div>
              <label htmlFor={`${id}-task`} className={LABEL}>
                {t('agentes.nuvem.tarefa')}
              </label>
              <textarea
                id={`${id}-task`}
                ref={taskRef}
                value={nodeData.cloudTask ?? ''}
                maxLength={CLOUD_TASK_MAX}
                rows={4}
                onChange={(event) => change({ cloudTask: event.target.value })}
                placeholder={t('agentes.nuvem.tarefaPlaceholder')}
                aria-invalid={taskIssue ? true : undefined}
                aria-describedby={taskIssue ? `${id}-task-problem` : undefined}
                className={`${FIELD} resize-none`}
              />
              {taskIssue && (
                <p id={`${id}-task-problem`} role="alert" className="mt-1 text-[11px] text-theme-error">
                  {taskIssue}
                </p>
              )}
            </div>

            <div>
              <label htmlFor={`${id}-project`} className={LABEL}>
                {t('agentes.projeto.rotulo')}
              </label>
              <select
                id={`${id}-project`}
                value={selectedProject?.path ?? ''}
                onChange={(event) => event.target.value && change({ cloudCwd: event.target.value })}
                className={FIELD}
              >
                <option value="">{selectedProject ? '' : t('agentes.nuvem.outraPasta')}</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.path}>
                    {project.name}
                  </option>
                ))}
              </select>
              <div className="mt-1 flex gap-1">
                <input
                  aria-label={t('agentes.nuvem.pasta')}
                  value={nodeData.cloudCwd ?? ''}
                  onChange={(event) => change({ cloudCwd: event.target.value })}
                  placeholder={t('agentes.nuvem.pastaPlaceholder')}
                  className={`${FIELD} min-w-0 flex-1`}
                />
                <button type="button" onClick={() => void pickFolder()} className={SECONDARY} title={t('agentes.nuvem.escolherPasta')}>
                  <FolderOpen size={13} aria-hidden />
                  <span className="sr-only">{t('agentes.nuvem.escolherPasta')}</span>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor={`${id}-account`} className={LABEL}>
                {t('agentes.conta.rotulo')}
              </label>
              <select
                id={`${id}-account`}
                value={nodeData.cloudAccountId ?? ''}
                onChange={(event) => change({ cloudAccountId: event.target.value || undefined })}
                className={FIELD}
              >
                <option value="">{t('agentes.conta.loginSistema')}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        {status === 'failed' && error && (
          <div
            role="alert"
            ref={resultRef}
            tabIndex={-1}
            className="rounded-sm bg-theme-error/10 p-2 text-theme-error outline-none"
          >
            <p className="whitespace-pre-wrap break-words">{error.message}</p>
            {error.code === 'trust-required' && (
              <button
                type="button"
                className={`${SECONDARY} mt-2`}
                onClick={() => openTerminal({ command: 'claude', label: t('agentes.nuvem.confiar') })}
              >
                {t('agentes.nuvem.abrirNaPasta')}
              </button>
            )}
          </div>
        )}

        <ExitPresence>
          {confirming && (
            <div
              role="group"
              aria-label={t('agentes.nuvem.confirmacao')}
              ref={confirmationRef}
              tabIndex={-1}
              className="felixo-anim-menu-in rounded-sm border border-(--color-border) p-2 outline-none"
              onKeyDown={(event) => {
                // Esc cancela, como em qualquer diálogo; o React Flow não deve ver a tecla.
                if (event.key !== 'Escape') return
                event.stopPropagation()
                closeConfirmation()
              }}
            >
              {confirming === 'new-session' ? (
                <p>
                  {t('agentes.nuvem.novoRascunhoAviso')}
                </p>
              ) : (
                <>
                  <p className="font-medium">{t('agentes.nuvem.criarPergunta')}</p>
                  <ul className="mt-1 list-disc pl-4 text-[11px] text-(--f-core-secondary)">
                    <li>{t('agentes.nuvem.confirmaConta', { conta: accountLabel })}</li>
                    <li>{t('agentes.nuvem.confirmaPasta', { pasta: nodeData.cloudCwd ?? '' })}</li>
                  </ul>
                  {/* A tarefa inteira, não um trecho: o que se confirma é o que roda. */}
                  <p className="mt-1 text-[11px] text-(--f-core-secondary)">{t('agentes.nuvem.tarefaDoisPontos')}</p>
                  <div
                    tabIndex={0}
                    aria-label={t('agentes.nuvem.textoCompleto')}
                    className="mt-0.5 max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-black/20 p-1.5 text-[11px]"
                  >
                    {nodeData.cloudTask}
                  </div>
                  <p className="mt-1 text-[11px] text-(--f-core-secondary)">
                    {t('agentes.nuvem.semRemote')}
                  </p>
                  {confirming === 'retry' && (
                    <p className="mt-1 text-[11px] text-(--color-warning)">
                      {t('agentes.nuvem.tentativaAnterior')}
                    </p>
                  )}
                </>
              )}
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className={PRIMARY}
                  onClick={() => {
                    if (confirming === 'new-session') {
                      change(startNewSession(dataRef.current))
                      setConfirming(null)
                      return
                    }
                    void launch()
                  }}
                >
                  {confirming === 'new-session' ? t('agentes.nuvem.novoRascunho') : t('agentes.nuvem.confirmar')}
                </button>
                <button type="button" className={SECONDARY} onClick={closeConfirmation}>
                  {t('agentes.cancelar')}
                </button>
              </div>
            </div>
          )}
        </ExitPresence>

        {editable && !confirming && (
          <button
            type="button"
            ref={launchTriggerRef}
            className={`${PRIMARY} self-start`}
            disabled={!canLaunch(nodeData)}
            onClick={() => {
              if (status === 'failed' && !retryNeedsConfirmation) void launch()
              else setConfirming(status === 'failed' ? 'retry' : 'launch')
            }}
          >
            {status === 'failed' ? t('agentes.tentarDeNovo') : t('agentes.nuvem.disparar')}
          </button>
        )}

        {status === 'created' && session && (
          <>
            <div role="status" aria-live="polite" ref={resultRef} tabIndex={-1} className="outline-none">
              <p className="text-sm font-medium">{session.title}</p>
              <p className="mt-1 flex items-center gap-1 text-[11px] text-(--f-core-secondary)">
                <span className="truncate" title={session.id}>
                  {session.id}
                </span>
                <button type="button" className="felixo-btn-icon" onClick={() => void copySessionId()} title={t('agentes.nuvem.copiarId')}>
                  <Copy size={12} aria-hidden />
                  <span className="sr-only">{t('agentes.nuvem.copiarIdSessao')}</span>
                </button>
              </p>
              <p className="text-[11px] text-(--f-core-secondary)">
                {t('agentes.nuvem.criadaEm', { data: formatLocal(session.createdAt, locale) })} · {accountLabel}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" className={SECONDARY} onClick={() => void openSession()}>
                <ExternalLink size={12} aria-hidden /> {t('agentes.nuvem.abrir')}
              </button>
              <button
                type="button"
                className={SECONDARY}
                title={t('agentes.nuvem.continuaLocal')}
                onClick={() =>
                  openTerminal({
                    command: 'claude',
                    args: ['--teleport', session.id],
                    label: `Claude · ${session.title}`.slice(0, 80),
                    launchMode: 'launcher',
                  })
                }
              >
                <TerminalSquare size={12} aria-hidden /> {t('agentes.nuvem.trazer')}
              </button>
              <button
                type="button"
                ref={newSessionTriggerRef}
                className={SECONDARY}
                onClick={() => setConfirming('new-session')}
              >
                {t('agentes.nuvem.novaSessao')}
              </button>
            </div>

            <div>
              <label htmlFor={`${id}-follow-up`} className={LABEL}>
                {t('agentes.nuvem.enviarMensagem')}
              </label>
              <div className="flex gap-1">
                <textarea
                  id={`${id}-follow-up`}
                  value={followUpText}
                  maxLength={CLOUD_FOLLOW_UP_MAX}
                  rows={2}
                  onChange={(event) => setFollowUpText(event.target.value)}
                  className={`${FIELD} min-w-0 flex-1 resize-none`}
                />
                <button
                  type="button"
                  className={SECONDARY}
                  disabled={followUpBusy || !followUpText.trim()}
                  onClick={() => void sendFollowUp()}
                >
                  {followUpBusy ? (
                    <Loader2 size={12} className="motion-safe:animate-spin" aria-hidden />
                  ) : (
                    <Send size={12} aria-hidden />
                  )}
                  <span className="sr-only">{t('agentes.enviar')}</span>
                </button>
              </div>
            </div>

            {(nodeData.cloudFollowUps ?? []).length > 0 && (
              <ul aria-label={t('agentes.nuvem.mensagensEnviadas')} className="space-y-1 text-[11px]">
                {(nodeData.cloudFollowUps ?? [])
                  .slice(-5)
                  .reverse()
                  .map((entry, index) => (
                    <li key={`${entry.at}-${index}`} className={entry.ok ? '' : 'text-theme-error'}>
                      {entry.ok ? '✓' : '✗'} {formatLocal(entry.at, locale)} — {entry.text.slice(0, 120)}
                    </li>
                  ))}
              </ul>
            )}
          </>
        )}

        {actionError && (
          <p role="alert" className="text-theme-error">
            {actionError}
          </p>
        )}
      </div>
    </div>
  )
}

export const CloudSessionNode = memo(CloudSessionNodeComponent)
