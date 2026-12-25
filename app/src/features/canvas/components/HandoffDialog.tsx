import { useEffect, useId, useRef, useState } from 'react'
import { useClosing } from '../../shared/components/closing-context'
import { reportActionFailure } from '../services/canvas-persistence-status'
import { ArrowRightLeft, X } from 'lucide-react'
import { useAgentConfig, type AgentConfigProject } from '../hooks/useAgentConfig'
import type { NewTerminalOptions } from '../services/new-terminal-options'
import { AgentConfigFields } from './AgentConfigFields'
import { getFocusableElements, tabTrapTarget } from '../services/keyboard-focus'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'
import { SCREEN_ONLY_NOTICE, SESSION_FILE_CUT_NOTICE, SESSION_FILE_NOTICE } from '../services/terminal-handoff'
import type { ContinuationReason } from '../services/account-switch-dialog'
import { failureClassLabel, formatClockTime } from '../services/account-chain-view'
import { getAccountChainBridge } from '../services/account-chain-client'
import type { AccountChainProviderId } from '../../shared/types/account-chain'
import { useI18n } from '../../i18n/useI18n'

type Props = {
  /** Nome do agente que está passando o trabalho, só para o texto do diálogo. */
  sourceLabel: string
  projects: readonly AgentConfigProject[]
  onAddFolder: () => Promise<string[]>
  /** Cria o agente escolhido já com o histórico do anterior como contexto. */
  onConfirm: (options: NewTerminalOptions) => Promise<{ ok: boolean; message?: string }>
  onClose: () => void
  /** Sessão PTY do bloco de origem, para o registro da passagem. */
  sourceSessionId?: string
  /**
   * Motivo pré-preenchido quando a passagem nasce de uma detecção (bloco fixo,
   * Login do sistema ou cadeia desligada): vai ao prompt e ao registro.
   */
  reason?: ContinuationReason
  /** O terminal de origem está na tela alternativa: só a tela vai como contexto. */
  screenOnly?: boolean
  /** A conversa do arquivo da sessão ainda está sendo lida: não confirma antes. */
  reading?: boolean
  /** A conversa veio do arquivo da sessão; `truncated`, sem o trecho do meio. */
  fromSessionFile?: boolean
  truncated?: boolean
}

/**
 * Escolha do agente que vai assumir o trabalho.
 *
 * Usa os mesmos campos do menu de criação da toolbar (`AgentConfigFields`), e é
 * essa a diferença em relação à versão anterior da feature: antes o destino era
 * decidido por um rodízio fixo entre as CLIs conhecidas, o que na prática só
 * fazia Claude → Codex e não deixava escolher modelo, esforço nem projeto.
 */
export function HandoffDialog({
  sourceLabel,
  projects,
  onAddFolder,
  onConfirm,
  onClose,
  sourceSessionId,
  reason,
  screenOnly = false,
  reading = false,
  fromSessionFile = false,
  truncated = false,
}: Props) {
  const { t } = useI18n()
  const dialogSize = useResizableDialog<HTMLDivElement>('handoff')
  // A passagem de responsabilidade tem uma configuração própria e temporária;
  // só vira a última configuração do botão Agente quando for confirmada.
  const config = useAgentConfig(projects, { persistPreferences: false })
  const [busy, setBusy] = useState(false)
  const [erro, setErro] = useState<string | undefined>()
  const painelRef = useRef<HTMLDivElement>(null)
  const tituloId = useId()
  const closing = useClosing()

  useEffect(() => {
    const dialog = painelRef.current
    if (!dialog || closing) return

    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !dialog.contains(active)) {
      const first = getFocusableElements(dialog)[0]
      ;(first ?? dialog).focus()
    }

    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        evento.preventDefault()
        evento.stopPropagation()
        onClose()
        return
      }
      if (evento.key !== 'Tab') return

      // As alças de redimensionar são irmãs do painel, na moldura: entram no ciclo do Tab.
      const moldura = dialog.parentElement ?? dialog
      const elementos = getFocusableElements(moldura)
      if (elementos.length === 0) {
        evento.preventDefault()
        dialog.focus()
        return
      }
      const atual = document.activeElement
      const destino = tabTrapTarget(
        elementos,
        atual instanceof HTMLElement ? atual : null,
        evento.shiftKey,
        atual instanceof Node && moldura.contains(atual),
      )
      if (destino) {
        evento.preventDefault()
        destino.focus()
      }
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [onClose, closing])

  const confirmar = async () => {
    if (busy || reading) return
    setBusy(true)
    setErro(undefined)
    try {
      if (!(await config.prepareForLaunch())) {
        setErro(
          config.accountSelectionIssue?.message ??
            config.openiaError ??
            t('agentes.passagem.configure'),
        )
        return
      }
      const opcoes = config.buildOptions()
      // Sem nome próprio, o bloco herda o rótulo automático da configuração
      // ("Claude · projeto"), que não diz nada sobre ser uma continuação. O
      // sufixo só entra quando o usuário não escolheu um nome.
      const resultado = await onConfirm(
        config.name.trim()
          ? opcoes
          : { ...opcoes, label: t('agentes.passagem.continuacao', { nome: opcoes.label ?? '' }) },
      )
      if (!resultado.ok) {
        setErro(resultado.message ?? t('agentes.passagem.falha'))
        return
      }
      // A passagem por causa de uma detecção entra no registro de trocas com
      // motivo e horário. Sem ticket: a escolha foi da pessoa, pelo fluxo de
      // sempre. Falhar ao registrar não desfaz o bloco já criado.
      if (reason && sourceSessionId && opcoes.providerId) {
        void getAccountChainBridge()
          ?.recordManual({
            sourceSessionId,
            toAccountId: opcoes.accountId ?? null,
            toProviderId: opcoes.providerId as AccountChainProviderId,
            reasonClass: reason.failureClass,
          })
          .catch(() =>
            // O bloco já foi criado: o aviso diz só que o registro de trocas ficou sem esta passagem.
            reportActionFailure('registrar-passagem', t('agentes.passagem.semRegistro')),
          )
      }
      config.savePreferences()
      onClose()
    } catch (error) {
      setErro(
        error instanceof Error ? error.message : t('agentes.passagem.falha'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      // `nokey`: Delete/Backspace no diálogo não apagam o bloco selecionado atrás.
      className="nokey felixo-anim-backdrop-in fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4"
      // Aberto pela gaveta do terminal: clicar aqui não é "clicar fora" dela.
      data-felixo-floating-layer
      onMouseDown={(evento) => {
        if (!painelRef.current?.contains(evento.target as Node)) onClose()
      }}
    >
      <div
        {...dialogSize.frameProps}
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-md"
      >
      <div
        ref={painelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className="felixo-anim-sequential-panel min-h-0 w-full flex-1 overflow-y-auto overscroll-contain felixo-flyout rounded-lg bg-zinc-800 p-5 classico:p-4 shadow-2xl ring-1 ring-white/10 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 id={tituloId} className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <ArrowRightLeft size={15} />
              {t('agentes.gaveta.passar')}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              {t(screenOnly ? 'agentes.passagem.recebeTela' : fromSessionFile ? 'agentes.passagem.recebeConversa' : 'agentes.passagem.recebeHistorico')}{' '}
              <strong>{sourceLabel}</strong> {t('agentes.passagem.comoContexto')}
              {screenOnly && ` ${t('agentes.passagem.parcial')}`}
            </p>
            {reason && (
              <p className="mt-1 text-xs text-(--color-warning)">
                {t('agentes.passagem.motivo', {
                  motivo: failureClassLabel(reason.failureClass),
                  detectado: reason.detectedAt ? t('agentes.passagem.detectado', { hora: formatClockTime(reason.detectedAt) }) : '',
                })}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            aria-label={t('agentes.troca.fechar')}
          >
            <X size={15} />
          </button>
        </div>

        <AgentConfigFields
          config={config}
          projects={projects}
          onAddFolder={onAddFolder}
          autoFocus
        />

        <p className="mb-3 rounded-sm border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2.5 py-2 text-[11px] leading-relaxed text-(--color-warning)">
          {t(screenOnly ? 'agentes.passagem.avisoTela' : fromSessionFile ? 'agentes.passagem.avisoConversa' : 'agentes.passagem.avisoHistorico')}
        </p>
        {(screenOnly || fromSessionFile) && (
          <p role="note" className="mb-3 text-[11px] leading-relaxed text-zinc-400">
            {screenOnly ? SCREEN_ONLY_NOTICE() : truncated ? SESSION_FILE_CUT_NOTICE() : SESSION_FILE_NOTICE()}
          </p>
        )}
        {reading && (
          <p role="status" aria-busy="true" className="mb-3 text-[11px] text-zinc-400">
            {t('agentes.passagem.lendo')}
          </p>
        )}

        {erro && <p className="mb-3 text-xs text-theme-error">{erro}</p>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="felixo-btn rounded-sm px-3 py-1.5 text-sm text-zinc-300 hover:bg-white/5 disabled:opacity-50"
          >
            {t('agentes.cancelar')}
          </button>
          <button
            type="button"
            onClick={() => void confirmar()}
            disabled={busy || reading || Boolean(config.accountSelectionIssue)}
            title={config.accountSelectionIssue?.message}
            className="felixo-btn rounded-sm felixo-primary-action px-3 py-1.5 text-sm disabled:opacity-50"
          >
            {busy ? t('agentes.passagem.passando') : t('agentes.gaveta.passar')}
          </button>
        </div>
      </div>
        <DialogResizeHandles dialog={dialogSize} />
      </div>
    </div>
  )
}
