import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Node } from '@xyflow/react'
import { ClipboardCheck } from 'lucide-react'

import { useApprovalQueue } from '../hooks/useApprovalQueue'
import { useCanvasSurfaces } from '../hooks/canvas-surfaces-context'
import type { ApprovalItem } from '../services/approval-queue'
import { pendingStackInsets } from '../services/canvas-surfaces'
import { focusWasLost } from '../services/keyboard-focus'
import type { CanvasAgentLaunchTask, CanvasNodeData } from '../types'
import { useI18n } from '../../i18n/useI18n'
import { ExitPresence } from '../../shared/components/ExitPresence'

const TONE_CLASS = {
  accept: 'border-emerald-400/40 bg-emerald-400/10 hover:bg-emerald-400/20',
  refuse: 'border-red-400/30 bg-red-400/5 hover:bg-red-400/15',
  neutral: 'border-white/10 bg-white/4 hover:border-white/30 hover:bg-white/10',
} as const

export type ApprovalPanelViewProps = {
  items: ApprovalItem[]
  open: boolean
  busyKey: string | null
  error: { key: string; message: string } | null
  onToggle: () => void
  onAct: (item: ApprovalItem, actionId: string, reason?: string) => void
  /** Quanto as superfícies de cada lado do canvas ocupam: a pilha fica entre elas. */
  insets?: { left: number; right: number }
  /** O que mais espera a pessoa, empilhado acima na mesma camada (ex.: revisões dos agentes). */
  children?: ReactNode
}

/** Parte visual do painel (sem IPC): a lista do que espera a pessoa e os botões de cada pedido. */
export function ApprovalPanelView({ items, open, busyKey, error, onToggle, onAct, insets, children }: ApprovalPanelViewProps) {
  const { t } = useI18n()
  // Por pedido: recolher a lista ou outro pedido chegar não apaga o que foi escrito.
  const [reasons, setReasons] = useState<Record<string, string>>({})
  // O pedido respondido sai da lista junto com o botão focado: o foco volta ao cabeçalho,
  // senão cai no `body` e o Delete apaga o bloco selecionado.
  const toggleRef = useRef<HTMLButtonElement>(null)
  const answeredRef = useRef<string | null>(null)
  useEffect(() => {
    if (answeredRef.current === null || items.some((item) => item.key === answeredRef.current)) return
    answeredRef.current = null
    if (focusWasLost(document.activeElement, document.body)) toggleRef.current?.focus()
  }, [items])
  if (items.length === 0 && !children) return null

  return (
    // Camada flutuante: clicar aqui não é "clicar fora" da gaveta do terminal.
    <div
      data-felixo-floating-layer
      data-felixo-pending-stack
      // No alto: embaixo ficam o zoom, o Mini Map e a linha de entrada do terminal.
      className="pointer-events-none fixed top-14 z-40 flex flex-col items-center gap-2 px-2"
      style={insets ?? { left: 0, right: 0 }}
    >
      {children}
      {items.length > 0 && (
        <section
          aria-label={t('agentes.aprovacao.pendentes')}
          className="pointer-events-auto w-full max-w-md felixo-flyout rounded-xl border border-white/10 bg-(--f-surface-panel) text-(--f-core-white-soft) shadow-2xl"
        >
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="felixo-btn flex w-full flex-wrap items-center gap-x-2 px-3 py-2 text-left text-sm"
          >
            <ClipboardCheck size={15} aria-hidden />
            <span className="font-medium">
              {t(items.length === 1 ? 'agentes.aprovacao.total.um' : 'agentes.aprovacao.total.varios', { total: items.length })}
            </span>
            <span className="ml-auto text-[11px] text-zinc-400">{t('agentes.aprovacao.lembrete')}</span>
          </button>
          <ExitPresence>
            {open && (
              <ul className="felixo-anim-menu-in flex max-h-[50vh] flex-col gap-3 overflow-y-auto border-t border-white/10 p-3">
                {items.map((item) => (
                  <li key={item.key} className="flex flex-col gap-2">
                    <p className="text-[11px] opacity-70">{item.origin}</p>
                    <p className="whitespace-pre-wrap text-sm font-medium">{item.title}</p>
                    {item.code && (
                      <code className="block max-h-32 select-all overflow-y-auto whitespace-pre-wrap break-all rounded-sm bg-black/30 p-2 font-mono text-xs">
                        {item.code}
                      </code>
                    )}
                    {item.details.map((line, index) => (
                      <p key={`${index}-${line}`} className="whitespace-pre-wrap break-words text-xs opacity-70">
                        {line}
                      </p>
                    ))}
                    {item.source === 'decision' && (
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span className="opacity-70">{t('agentes.aprovacao.motivo')}</span>
                        <input
                          type="text"
                          // Mesmo teto de `REFUSAL_REASON_MAX_CHARS` no processo principal.
                          maxLength={300}
                          value={reasons[item.key] ?? ''}
                          onChange={(event) => {
                            const { value } = event.target
                            setReasons((current) => ({ ...current, [item.key]: value }))
                          }}
                          className="felixo-field w-full px-2 py-1 text-xs outline-hidden"
                        />
                      </label>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {item.actions.map((action) => (
                        // `aria-disabled`, não `disabled`: o botão focado que some do foco manda o Delete ao canvas.
                        <button
                          key={action.id}
                          type="button"
                          title={action.hint}
                          aria-disabled={busyKey !== null}
                          onClick={() => {
                            answeredRef.current = item.key
                            onAct(item, action.id, reasons[item.key])
                          }}
                          className={`felixo-btn rounded-sm border px-3 py-1.5 text-left text-xs aria-disabled:opacity-50 ${TONE_CLASS[action.tone]}`}
                        >
                          {action.label}
                        </button>
                      ))}
                    </div>
                    {busyKey === item.key && (
                      <p role="status" className="text-xs opacity-70">
                        {t('agentes.aprovacao.aguarde')}
                      </p>
                    )}
                    {error?.key === item.key && (
                      <p role="alert" className="rounded-sm bg-red-500/10 p-2 text-xs text-red-400">
                        {error.message}
                      </p>
                    )}
                    <p className="text-[11px] text-zinc-400">{t('agentes.aprovacao.semResposta', { nota: item.timeoutNote })}</p>
                  </li>
                ))}
              </ul>
            )}
          </ExitPresence>
        </section>
      )}
    </div>
  )
}

/**
 * Painel das aprovações pendentes de todos os agentes (decisões do
 * orquestrador e das CLIs, perguntas e pedidos de agente, permissões pedidas no
 * terminal e avisos do agendador), numa fila só. Aparece só
 * quando há algo pendente; nas janelas fixas de 12h e 18h abre sozinho para
 * lembrar. Aprovar e recusar usam os mesmos IPCs do chat e do diálogo de
 * pergunta: o main continua sendo quem decide. A permissão do terminal é
 * respondida na própria CLI; daqui só se vai até ele.
 */
export function ApprovalPanel({
  onOpenAgents,
  nodes,
  onOpenTerminal,
  children,
}: {
  children?: ReactNode
  /** Abre um terminal por task quando a pessoa aceita um pedido de agentes de um coordenador. */
  onOpenAgents?: (tasks: CanvasAgentLaunchTask[], cwd: string) => Promise<void>
  /** Blocos do canvas: dão nome aos terminais da fila. */
  nodes?: Node<CanvasNodeData>[]
  /** Leva a pessoa ao terminal que pede permissão. */
  onOpenTerminal?: (nodeId: string) => void
} = {}) {
  const { t } = useI18n()
  const { items, act } = useApprovalQueue({ onOpenAgents, nodes, onOpenTerminal })
  const [open, setOpen] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const { occupancy, viewport } = useCanvasSurfaces()
  const countRef = useRef(items.length)
  useEffect(() => {
    countRef.current = items.length
  }, [items.length])

  // Janela de aprovação aberta (12h/18h): se há pedido esperando, mostra a lista.
  useEffect(() => window.felixo?.approvalWindows?.onWindow?.(() => {
    if (countRef.current > 0) setOpen(true)
  }), [])

  const onAct = useCallback(
    async (item: ApprovalItem, actionId: string, reason?: string) => {
      if (busyKey !== null) return
      setBusyKey(item.key)
      setError(null)
      try {
        const result = await act(item, actionId, reason)
        if (!result.ok) setError({ key: item.key, message: result.message ?? t('agentes.pergunta.falhaResponder') })
        // Quem vai responder no terminal não precisa da lista por cima dele.
        else if (item.source === 'terminal') setOpen(false)
      } finally {
        setBusyKey(null)
      }
    },
    [act, busyKey, t],
  )

  return (
    <ApprovalPanelView
      items={items}
      open={open}
      busyKey={busyKey}
      error={error}
      onToggle={() => setOpen((current) => !current)}
      onAct={(item, actionId, reason) => void onAct(item, actionId, reason)}
      insets={pendingStackInsets(viewport.width, occupancy)}
    >
      {children}
    </ApprovalPanelView>
  )
}
