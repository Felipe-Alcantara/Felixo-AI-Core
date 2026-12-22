import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { reportActionFailure } from '../services/canvas-persistence-status'
import type { AccountSwitchProposal } from '../../shared/types/account-chain'
import type { CanvasFlowNode } from './useCanvasPersistence'
import type { TerminalNodeData } from '../types'
import type { ClaudeAutoContinueCancelResult, TerminalSessionStoreApi } from '../terminal/terminal-session-api'
import { useAccountChain } from './useAccountChain'
import { readAccountModelEntry } from './useAgentModelCatalog'
import type { AccountChainCanvasActions } from './account-chain-actions-context'
import { changeSessionAccountMode } from '../services/account-chain-client'
import {
  groupPendingProposals,
  nodeIdFromPtySessionId,
  ptySessionIdForNode,
} from '../services/account-chain-view'
import {
  performContinuation,
  prepareRedactedTranscript,
  type ContinuationNodeOptions,
  type TranscriptPreparation,
} from '../services/account-continuation'
import {
  hasYoloFlag,
  openiaModelArg,
  SOURCE_ACTIVE_WINDOW_MS,
  type ContinuationReason,
} from '../services/account-switch-dialog'
import { canvasNodeSelector, focusReturnTarget, focusWasLost } from '../services/keyboard-focus'
import { translate } from '../../i18n/i18n-store'

type DialogState = {
  proposalId: string
  sourceNodeId: string
  /** Fotografia de quando abriu, para o diálogo não sumir se a proposta fechar. */
  openedProposal: AccountSwitchProposal
  /** Proposta recalculada que o main devolveu numa recusa (SUPERSEDED/NOT_ELIGIBLE). */
  override: AccountSwitchProposal | null
  transcript: TranscriptPreparation | null
  /** De onde veio o transcript (só a tela, ou o arquivo da sessão). */
  screenOnly: boolean
  fromSessionFile?: boolean
  truncated?: boolean
  busy: boolean
  error: string | null
  sourceActiveRequired: boolean
  /** O bloco antigo abriu com Yolo (lido ao abrir o diálogo). */
  sourceYolo: boolean
  /** Preço do modelo do bloco antigo do Openia, buscado no catálogo depois de abrir. */
  openiaModelPrice: { model: string; completionPrice: number } | null
}

export type AccountSwitchDialogBinding = {
  proposal: AccountSwitchProposal
  /** A proposta fechou em outro lugar (expirou, foi decidida, bloco fixado). */
  closedElsewhere: boolean
  transcript: TranscriptPreparation | null
  /** O terminal de origem estava na tela alternativa: só a tela vai como contexto. */
  screenOnly: boolean
  /** A conversa inteira veio do arquivo da sessão; `truncated`, sem o meio. */
  fromSessionFile?: boolean
  truncated?: boolean
  busy: boolean
  error: string | null
  sourceActiveRequired: boolean
  /** O bloco antigo abriu com Yolo: o diálogo diz isso no mesmo provedor. */
  sourceYolo: boolean
  /** Preço do modelo do Openia de origem (só de Openia para Openia). */
  openiaModelPrice: { model: string; completionPrice: number } | null
  canPin: boolean
  onConfirm: (params: {
    destinationAccountId: string
    autoSubmit: boolean
    acknowledgeSourceActive: boolean
    /** "Yolo no bloco novo"; só vale quando o destino é outro provedor. */
    yolo: boolean
  }) => void
  onLater: () => void
  onNotALimit: () => void
  onPin: () => void
  onMeasureNow: () => void
  onCheckLogin: (accountIds: string[]) => void
  onOpenChainSettings: () => void
  onGoToSource: () => void
  /** Um Esc no terminal antigo, só por este clique: cancela a continuação automática do Claude. */
  onCancelAutoContinue: () => Promise<ClaudeAutoContinueCancelResult>
  onClose: () => void
}

type Params = {
  nodesRef: RefObject<CanvasFlowNode[]>
  sessions: TerminalSessionStoreApi
  createContinuationNode: (sourceId: string, options: ContinuationNodeOptions) => string | null
  updateNodeData: (nodeId: string, patch: Partial<TerminalNodeData>) => void
  focusNode: (nodeId: string) => void
  openTerminal: (nodeId: string) => void
  /** "Passar responsabilidade…" com o motivo já preenchido (bloco fixo/sistema). */
  openHandoff: (sourceId: string, reason: ContinuationReason) => void
  openChainSettings: () => void
}

/**
 * Cadeia de contas dentro do canvas: as faixas dos blocos, o item fixo das
 * notificações e o diálogo "Trocar de conta?".
 *
 * Fica fora do `CanvasView` de propósito (o arquivo já passa de 2900 linhas):
 * ele só monta o hook, o provider das ações e o diálogo. Nenhum modal abre
 * sozinho — só um clique em "Ver opções" abre o diálogo, para um Enter
 * digitado noutro terminal nunca confirmar uma troca.
 */
export function useAccountContinuation({
  nodesRef,
  sessions,
  createContinuationNode,
  updateNodeData,
  focusNode,
  openTerminal,
  openHandoff,
  openChainSettings,
}: Params) {
  const { snapshot, store } = useAccountChain()
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [bannerErrors, setBannerErrors] = useState<Readonly<Record<string, string>>>({})
  const busyRef = useRef(false)
  // Os callbacks do canvas mudam de identidade a cada render (o `focusNode`
  // depende da lista de blocos). Lidos por ref, eles não recriam as ações do
  // contexto: senão todo bloco memoizado re-renderizaria a cada arrasto.
  const canvasRef = useRef({ focusNode, openTerminal, openHandoff })
  useEffect(() => {
    canvasRef.current = { focusNode, openTerminal, openHandoff }
  })
  // Quem abriu o diálogo recebe o foco de volta ao fechar (§8.2).
  const triggerRef = useRef<HTMLElement | null>(null)
  const pending = snapshot.state?.pendingProposals

  const setBannerError = useCallback((nodeId: string, message: string | null) => {
    setBannerErrors((current) => {
      if (!message) {
        if (!(nodeId in current)) return current
        const next = { ...current }
        delete next[nodeId]
        return next
      }
      return { ...current, [nodeId]: message }
    })
  }, [])

  /**
   * Fecha o diálogo e devolve o foco a quem o abriu. Recusar ou fixar faz o
   * main tirar a proposta, e a faixa (com o botão "Ver opções") some: aí o
   * foco vai ao próprio bloco, que é focável, e não cai no `body`. `settled`
   * é a resposta do main; depois dela, se o foco se perdeu, volta ao bloco.
   */
  const closeDialog = useCallback(
    (
      restoreFocus: 'trigger' | 'source' | false,
      sourceNodeId: string | null = null,
      settled?: Promise<unknown>,
    ) => {
      const trigger = triggerRef.current
      triggerRef.current = null
      setDialog(null)
      if (!restoreFocus) return
      // O alvo estável é o botão de expandir do bloco de origem; sem ele, o
      // próprio nó (focável). Nunca o `body`.
      const source = () => {
        if (!sourceNodeId) return null
        const expand = Array.from(
          document.querySelectorAll<HTMLElement>('[data-terminal-expand-trigger]'),
        ).find((element) => element.dataset.terminalExpandTrigger === sourceNodeId)
        return expand ?? document.querySelector<HTMLElement>(canvasNodeSelector(sourceNodeId))
      }
      // Responder (recusar, fixar, "não era limite") encerra a proposta, e a
      // faixa que abriu o diálogo sai junto — em algum momento depois da
      // resposta do main, que pode chegar antes da faixa sumir. Por isso a
      // resposta vai direto ao bloco de origem; fechar sem responder volta a
      // quem abriu. Depois da resposta, se o foco se perdeu, volta ao bloco.
      const restore = () =>
        (restoreFocus === 'source'
          ? source() ?? (trigger?.isConnected ? trigger : null)
          : focusReturnTarget(trigger, source)
        )?.focus()
      window.requestAnimationFrame(restore)
      const afterMain = () =>
        window.requestAnimationFrame(() => {
          if (focusWasLost(document.activeElement, document.body)) restore()
        })
      void settled?.then(afterMain, afterMain)
    },
    [],
  )

  /** Abre o diálogo de uma proposta; o histórico é redigido no main já aqui. */
  const openProposal = useCallback(
    (proposalId: string, trigger: HTMLElement | null) => {
      const proposal = store.getSnapshot().state?.pendingProposals.find((item) => item.id === proposalId)
      const sourceNodeId = nodeIdFromPtySessionId(proposal?.sourceSessionId)
      if (!proposal || !sourceNodeId) return
      triggerRef.current = trigger
      const sourceArgs = nodesRef.current?.find((node) => node.id === sourceNodeId && node.type === 'terminal')?.data.args
      setDialog({
        proposalId,
        sourceNodeId,
        openedProposal: proposal,
        override: null,
        transcript: null,
        screenOnly: false,
        busy: false,
        error: null,
        sourceActiveRequired: false,
        sourceYolo: hasYoloFlag(sourceArgs),
        openiaModelPrice: null,
      })
      // §8.2: no Openia o custo diz também o preço do modelo, que o bloco novo repete.
      const openiaModel = proposal.from.providerId === 'openia' ? openiaModelArg(sourceArgs) : null
      if (openiaModel) {
        void Promise.resolve(window.felixo?.openia?.listModels())
          .then((result) => {
            const found = result?.ok ? result.models?.find((item) => item.id === openiaModel) : undefined
            if (!found) return
            const price = { model: found.id, completionPrice: found.completionPrice }
            setDialog((current) => (current?.proposalId === proposalId ? { ...current, openiaModelPrice: price } : current))
          })
          .catch(() => undefined)
      }
      // Em tela cheia a conversa vem do arquivo da sessão: ler pode demorar, e o
      // diálogo já está aberto, com a confirmação travada até o texto chegar.
      void sessions.getHandoffTranscript(sourceNodeId).then(async (source) => {
        const transcript = await prepareRedactedTranscript(store.bridge, source.text)
        setDialog((current) =>
          current?.proposalId === proposalId
            ? {
                ...current,
                transcript,
                screenOnly: source.screenOnly === true,
                fromSessionFile: source.fromSessionFile,
                truncated: source.truncated,
              }
            : current,
        )
      })
    },
    [nodesRef, sessions, store],
  )

  // "Parado há N s" e o aviso de terminal trabalhando saem de `sourceLastOutputAt`, que o main só calcula
  // ao mandar o estado, e saída de terminal não manda nada: com o diálogo aberto, relê o estado.
  const openProposalId = dialog?.proposalId
  useEffect(() => {
    if (!openProposalId) return
    void store.refresh()
    // Metade da janela: um terminal imprimindo sem parar não pisca entre ativo e parado.
    const timer = setInterval(() => void store.refresh(), SOURCE_ACTIVE_WINDOW_MS / 2)
    return () => clearInterval(timer)
  }, [openProposalId, store])

  const decline = useCallback(
    async (proposalId: string, reason: 'later' | 'not-a-limit'): Promise<string | null> => {
      if (!store.bridge) return null
      try {
        const result = await store.bridge.decline({ proposalId, reason })
        // NOT_PENDING: já decidida em outro lugar; nada a desfazer aqui.
        if (!result.ok && result.code !== 'NOT_PENDING') {
          return result.message ?? translate('conta.continuacao.erroRecusa')
        }
        return null
      } catch {
        return translate('conta.semProcesso')
      }
    },
    [store],
  )

  const onBannerAction = useCallback<AccountChainCanvasActions['onBannerAction']>(
    ({ nodeId, banner, action, trigger }) => {
      const sessionId = ptySessionIdForNode(nodeId)
      const run = (task: () => Promise<string | null>) => {
        setBannerError(nodeId, null)
        void task().then((message) => setBannerError(nodeId, message))
      }
      switch (action) {
        case 'view-options':
          if (banner.proposalId) openProposal(banner.proposalId, trigger)
          return
        case 'not-a-limit':
          run(async () => {
            const message = banner.proposalId
              ? await decline(banner.proposalId, 'not-a-limit')
              : banner.accountId
                ? await store.releaseCooldown(banner.accountId, 'not-a-limit').then((result) =>
                    result.ok ? null : result.message,
                  )
                : null
            if (!message) store.clearDetection(sessionId)
            return message
          })
          return
        case 'allow-extra-usage':
          run(async () => {
            if (!banner.accountId) return null
            const result = await store.releaseCooldown(banner.accountId, 'manual')
            return result.ok ? null : result.message
          })
          return
        case 'keep-waiting':
          store.keepWaiting(banner.key)
          return
        case 'pass-responsibility':
          if (banner.reasonClass) {
            canvasRef.current.openHandoff(nodeId, {
              failureClass: banner.reasonClass,
              detectedAt: banner.detectedAt,
            })
          }
          return
        case 'treat-as-limit':
        case 'ignore':
          run(async () => {
            if (!banner.detectionId || !store.bridge) return null
            try {
              const result = await store.bridge.resolveAmbiguous({
                detectionId: banner.detectionId,
                treatAs: action === 'treat-as-limit' ? 'limit' : 'ignore',
              })
              if (!result.ok) return result.message ?? translate('conta.continuacao.erroEscolha')
              // "Sim, tratar como limite" já pôs o aviso do limite no lugar da pergunta.
              store.clearDetection(sessionId, banner.detectionId)
              return null
            } catch {
              return translate('conta.semProcesso')
            }
          })
          return
        case 'switch-account':
          // O main abre a proposta (e troca a faixa); aqui só abre o diálogo dela.
          run(async () => {
            if (!banner.detectionId || !store.bridge) return null
            try {
              const result = await store.bridge.requestSwitch({ detectionId: banner.detectionId })
              if (!result.ok) return result.message ?? translate('conta.continuacao.erroPedir')
              if (!result.proposalId) return null
              // A resposta pode chegar antes de o estado do renderer ter a proposta: relê e só então abre.
              if (!store.getSnapshot().state?.pendingProposals.some((item) => item.id === result.proposalId)) {
                await store.refresh()
              }
              openProposal(result.proposalId, trigger)
              return null
            } catch {
              return translate('conta.semProcesso')
            }
          })
          return
        case 'dismiss':
          store.clearDetection(sessionId)
          setBannerError(nodeId, null)
          return
        case 'relogin':
          // Só abre o terminal: o login é feito pela pessoa, na própria CLI.
          canvasRef.current.openTerminal(nodeId)
          return
        case 'go-to-successor':
          if (banner.successorNodeId) canvasRef.current.focusNode(banner.successorNodeId)
          return
      }
    },
    [decline, openProposal, setBannerError, store],
  )

  const actions = useMemo<AccountChainCanvasActions>(
    () => ({
      onBannerAction,
      nodeSummary: (nodeId) => {
        const node = nodesRef.current?.find((item) => item.id === nodeId)
        if (!node) return null
        return {
          label: String(node.data.label || node.data.command || 'Terminal'),
          decidedAt: node.data.chainOrigin?.decidedAt ?? null,
          reasonClass: node.data.chainOrigin?.reasonClass ?? null,
        }
      },
      errorFor: (nodeId) => bannerErrors[nodeId] ?? null,
    }),
    [bannerErrors, nodesRef, onBannerAction],
  )

  const liveProposal = dialog ? (pending?.find((item) => item.id === dialog.proposalId) ?? null) : null
  const dialogProposal = dialog ? (dialog.override ?? liveProposal ?? dialog.openedProposal) : null

  const confirm = useCallback(
    async (params: { destinationAccountId: string; autoSubmit: boolean; acknowledgeSourceActive: boolean; yolo: boolean }) => {
      if (!dialog || !dialogProposal || busyRef.current) return
      if (!dialog.transcript?.ok) return
      busyRef.current = true
      setDialog((current) => (current ? { ...current, busy: true, error: null } : current))
      try {
        const outcome = await performContinuation(
          {
            proposal: dialogProposal,
            sourceNodeId: dialog.sourceNodeId,
            destinationAccountId: params.destinationAccountId,
            autoSubmit: params.autoSubmit,
            acknowledgeSourceActive: params.acknowledgeSourceActive,
            yolo: params.yolo,
            transcript: dialog.transcript,
            screenOnly: dialog.screenOnly,
            fromSessionFile: dialog.fromSessionFile,
            truncated: dialog.truncated,
          },
          {
            bridge: store.bridge,
            findNodeByOrigin: (switchEventId) =>
              nodesRef.current?.find(
                (node) => node.type === 'terminal' && node.data.chainOrigin?.switchEventId === switchEventId,
              )?.id ?? null,
            getSource: (nodeId) => {
              const node = nodesRef.current?.find((item) => item.id === nodeId && item.type === 'terminal')
              return node
                ? {
                    command: node.data.command,
                    args: node.data.args,
                    launchMode: node.data.launchMode,
                    label: node.data.label,
                    cwd: node.data.cwd,
                  }
                : null
            },
            createNode: createContinuationNode,
            markSource: (sourceId, successorId) =>
              updateNodeData(sourceId, { chainSuccessorNodeId: successorId }),
            now: () => new Date(),
            readDestinationModels: readAccountModelEntry,
          },
        )
        if (outcome.ok) {
          store.clearDetection(ptySessionIdForNode(dialog.sourceNodeId))
          if (outcome.reused) focusNode(outcome.nodeId)
          // O foco vai para o bloco novo (a gaveta dele abre), não ao gatilho.
          triggerRef.current = null
          setDialog(null)
          return
        }
        setDialog((current) =>
          current
            ? {
                ...current,
                busy: false,
                error: outcome.message,
                sourceActiveRequired: current.sourceActiveRequired || outcome.code === 'SOURCE_ACTIVE',
                override: outcome.proposal ?? current.override,
              }
            : current,
        )
      } finally {
        busyRef.current = false
      }
    },
    [createContinuationNode, dialog, dialogProposal, focusNode, nodesRef, store, updateNodeData],
  )

  const binding: AccountSwitchDialogBinding | null =
    dialog && dialogProposal
      ? {
          proposal: dialogProposal,
          closedElsewhere: !liveProposal && !dialog.override,
          transcript: dialog.transcript,
          screenOnly: dialog.screenOnly,
          fromSessionFile: dialog.fromSessionFile,
          truncated: dialog.truncated,
          busy: dialog.busy,
          error: dialog.error,
          sourceActiveRequired: dialog.sourceActiveRequired,
          sourceYolo: dialog.sourceYolo,
          openiaModelPrice: dialog.openiaModelPrice,
          canPin: Boolean(dialogProposal.from.accountId),
          onConfirm: (params) => void confirm(params),
          onLater: () => {
            const sourceNodeId = dialog.sourceNodeId
            // A recusa que o main não registrou aparece na faixa do bloco: o diálogo já fechou e a mensagem se perdia.
            const settled = decline(dialog.proposalId, 'later').then((message) => {
              if (message) setBannerError(sourceNodeId, message)
            })
            store.clearDetection(ptySessionIdForNode(dialog.sourceNodeId))
            closeDialog('source', dialog.sourceNodeId, settled)
          },
          onNotALimit: () => {
            const sourceNodeId = dialog.sourceNodeId
            const settled = decline(dialog.proposalId, 'not-a-limit').then((message) => {
              if (message) setBannerError(sourceNodeId, message)
            })
            store.clearDetection(ptySessionIdForNode(dialog.sourceNodeId))
            closeDialog('source', dialog.sourceNodeId, settled)
          },
          onPin: () => {
            const sourceNodeId = dialog.sourceNodeId
            const settled = changeSessionAccountMode(store.bridge, ptySessionIdForNode(sourceNodeId), 'pinned').then(
              (result) => {
                if (result.persist) updateNodeData(sourceNodeId, { accountMode: 'pinned' })
                setBannerError(sourceNodeId, result.message)
              },
            )
            closeDialog('source', sourceNodeId, settled)
          },
          onMeasureNow: () => {
            void Promise.resolve(window.felixo?.agentUsage?.refresh())
              .catch(() => undefined)
              .then(() => store.refresh())
          },
          onCheckLogin: (accountIds) =>
            void store.checkLogin(accountIds).then((result) => {
              if (!result.ok) reportActionFailure('conferir-login', result.message)
            }),
          onOpenChainSettings: () => {
            closeDialog(false)
            openChainSettings()
          },
          onGoToSource: () => focusNode(dialog.sourceNodeId),
          onCancelAutoContinue: () => sessions.cancelClaudeAutoContinue(dialog.sourceNodeId),
          onClose: () => closeDialog('trigger', dialog.sourceNodeId),
        }
      : null

  const pendingGroups = useMemo(() => groupPendingProposals(pending ?? []), [pending])

  return {
    actions,
    dialog: binding,
    pendingGroups,
    openProposal,
  }
}
