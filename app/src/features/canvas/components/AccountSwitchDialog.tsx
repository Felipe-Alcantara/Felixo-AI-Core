import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useClosing } from '../../shared/components/closing-context'
import { ArrowRightLeft, X } from 'lucide-react'
import { getFocusableElements, tabTrapTarget } from '../services/keyboard-focus'
import {
  autoContinueCancelMessage,
  buildAccountSwitchDialogModel,
  escapeDeclines,
  initialDialogSelection,
} from '../services/account-switch-dialog'
import type { AccountSwitchDialogBinding } from '../hooks/useAccountContinuation'
import type { ClaudeAutoContinueCancelResult } from '../terminal/terminal-session-api'
import { useClockTick } from '../hooks/useAccountChain'
import { SCREEN_ONLY_NOTICE, SESSION_FILE_CUT_NOTICE, SESSION_FILE_NOTICE } from '../services/terminal-handoff'
import { loadAgentsFullAccess } from '../services/agents-full-access-preference'
import { useI18n } from '../../i18n/useI18n'

const AVISO =
  'rounded-sm border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2.5 py-2 text-[11px] leading-relaxed text-(--color-warning)'
const BOTAO_SECUNDARIO =
  'felixo-btn rounded-sm px-3 py-1.5 text-sm text-zinc-300 hover:bg-white/5 disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400'

/**
 * "Trocar de conta?" (§8.2). Só abre por clique em "Ver opções" — nunca
 * sozinho. O foco inicial fica no rádio recomendado, nunca no botão
 * primário; Enter sobre um rádio não confirma; Esc vale "Agora não"; ao
 * fechar, o foco volta a quem abriu. O destino marcado ao abrir já conta
 * como a escolha da pessoa: se a conta escolhida sai da proposta ao vivo, o
 * diálogo avisa e fica sem destino até ela escolher outra (decisão 1).
 */
export function AccountSwitchDialog({ binding }: { binding: AccountSwitchDialogBinding }) {
  const { t } = useI18n()
  const { proposal } = binding
  const nowMs = useClockTick(5_000)
  const [selectedId, setSelectedId] = useState<string | null>(() => initialDialogSelection(proposal))
  const [autoSubmit, setAutoSubmit] = useState(true)
  // Outro provedor: começa pela preferência "Agentes nascem com acesso total" (D4); a pessoa pode mudar aqui.
  const [yolo, setYolo] = useState(() => loadAgentsFullAccess())
  const [acknowledged, setAcknowledged] = useState(false)
  // "Cancelar a continuação automática": o resultado vem da tela do terminal antigo.
  const [autoContinue, setAutoContinue] = useState<{ busy: boolean; result: ClaudeAutoContinueCancelResult | null }>({
    busy: false,
    result: null,
  })
  const autoContinueDone = autoContinue.result !== null && autoContinue.result !== 'not-cancelled'
  const cancelAutoContinue = () => {
    if (autoContinue.busy || autoContinueDone) return
    setAutoContinue({ busy: true, result: null })
    void binding.onCancelAutoContinue().then(
      (result) => setAutoContinue({ busy: false, result }),
      () => setAutoContinue({ busy: false, result: 'no-session' }),
    )
  }
  const panelRef = useRef<HTMLDivElement>(null)
  const closing = useClosing()
  const radiogroupRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const summaryId = useId()
  const radioName = useId()
  const transcript = binding.transcript
  const model = buildAccountSwitchDialogModel({
    proposal,
    selectedAccountId: selectedId,
    sourceYolo: binding.sourceYolo,
    openiaModelPrice: binding.openiaModelPrice,
    transcriptChars: transcript?.ok ? transcript.chars : 0,
    transcriptLines: transcript?.ok ? transcript.lines : 0,
    nowMs,
  })
  const chosenId = model.initialFocusAccountId
  const onLater = binding.onLater
  const busy = binding.busy
  const selectionLost = model.selectionLost

  // Foco inicial no rádio recomendado (ou no primeiro); sem opções, no painel.
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const radio = panel.querySelector<HTMLInputElement>('input[type="radio"]:checked')
    ;(radio ?? panel).focus()
    // Só na abertura: re-renderizar não pode roubar o foco de quem já navegou.
  }, [])

  // A escolha saiu da proposta: o botão que estava focado perdeu o destino.
  // O foco vai para a lista, onde a pessoa escolhe de novo (o aviso é alert).
  useEffect(() => {
    if (!selectionLost) return
    ;(radiogroupRef.current ?? panelRef.current)?.focus()
  }, [selectionLost])

  useEffect(() => {
    const panel = panelRef.current
    if (!panel || closing) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (escapeDeclines(busy)) onLater()
        return
      }
      if (event.key !== 'Tab') return
      const elements = getFocusableElements(panel)
      if (elements.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }
      const active = document.activeElement
      const target = tabTrapTarget(
        elements,
        active instanceof HTMLElement ? active : null,
        event.shiftKey,
        active instanceof Node && panel.contains(active),
      )
      if (target) {
        event.preventDefault()
        target.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [busy, onLater, closing])

  // Enter sobre o rádio não confirma nada: só as setas escolhem e só o botão
  // confirma. Sem isto um Enter apressado abriria o bloco na conta errada.
  const blockEnter = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter') event.preventDefault()
  }

  const needsAck = binding.sourceActiveRequired || model.oldTerminal.sourceActive
  const transcriptReady = transcript?.ok === true
  const canConfirm =
    !binding.busy &&
    !binding.closedElsewhere &&
    chosenId !== null &&
    transcriptReady &&
    (!needsAck || acknowledged)

  const confirm = () => {
    if (!canConfirm || !chosenId) return
    binding.onConfirm({
      destinationAccountId: chosenId,
      autoSubmit,
      acknowledgeSourceActive: needsAck && acknowledged,
      yolo,
    })
  }

  return (
    // `nokey`: Delete/Backspace com o foco no diálogo não chegam ao React Flow,
    // que apagaria o bloco selecionado atrás do modal (o terminal antigo).
    // `data-felixo-floating-layer`: clicar aqui não é "clicar fora" da gaveta aberta atrás.
    <div className="nokey felixo-anim-backdrop-in fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4" data-felixo-floating-layer>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={summaryId}
        tabIndex={-1}
        className="felixo-anim-sequential-panel max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto overscroll-contain felixo-flyout rounded-lg bg-zinc-800 p-5 classico:p-4 text-zinc-200 shadow-2xl ring-1 ring-white/10 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id={titleId} className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <ArrowRightLeft size={15} aria-hidden="true" />
              {model.title}
            </h2>
            <p id={summaryId} className="mt-1 text-xs text-zinc-400">
              {model.summary}
            </p>
          </div>
          <button
            type="button"
            onClick={binding.onLater}
            disabled={binding.busy}
            className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:opacity-50"
            aria-label={t('agentes.troca.agoraNao')}
          >
            <X size={15} />
          </button>
        </div>

        <section aria-label={t('agentes.troca.contaOrigem')} className="mb-3 rounded-sm border border-white/10 bg-black/20 p-2.5 text-[12px]">
          <p className="text-[10px] uppercase tracking-wide text-zinc-400">{t('agentes.troca.de')}</p>
          <p className="mt-0.5 text-zinc-100">{model.from.name}</p>
          <p className="text-[11px] text-zinc-400">
            {model.from.billing}
            {model.from.multiplier ? ` · ${model.from.multiplier}` : ''}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400">
            <time dateTime={proposal.detectedAt ?? undefined}>{model.from.detected}</time>
          </p>
          {model.from.evidence && (
            <p className="mt-1 rounded-sm bg-black/30 px-1.5 py-1 font-mono text-[10px] text-zinc-300">
              {model.from.evidence}
            </p>
          )}
          {model.from.cooldown && <p className="mt-1 text-[11px] text-zinc-400">{model.from.cooldown}</p>}
        </section>

        {model.empty ? (
          <div className="mb-3 space-y-2 text-[12px]">
            <p role="status" className="text-zinc-200">{model.emptyText}</p>
            {model.excluded.length > 0 && (
              <ul className="space-y-0.5 text-[11px] text-zinc-400">
                {model.excluded.map((item) => (
                  <li key={item.name}>
                    {item.name}: {item.reason}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => binding.onCheckLogin(proposal.excluded.map((item) => item.accountId))}
                className={BOTAO_SECUNDARIO}
              >
                {t('agentes.troca.conferirLogin')}
              </button>
              <button type="button" onClick={binding.onOpenChainSettings} className={BOTAO_SECUNDARIO}>
                {t('agentes.troca.configurarCadeia')}
              </button>
              <button type="button" onClick={binding.onClose} className={BOTAO_SECUNDARIO}>
                {t('agentes.troca.fechar')}
              </button>
            </div>
          </div>
        ) : (
          <fieldset className="mb-3">
            <legend className="mb-1 flex w-full items-center justify-between text-[10px] uppercase tracking-wide text-zinc-400">
              <span>{t('agentes.troca.para')}</span>
              {proposal.strategy === 'most_capacity' && (
                <button
                  type="button"
                  onClick={binding.onMeasureNow}
                  className="felixo-btn rounded-sm px-1.5 py-0.5 text-[10px] normal-case tracking-normal text-sky-300 hover:bg-white/6"
                >
                  {t('agentes.troca.medirAgora')}
                </button>
              )}
            </legend>
            <div
              ref={radiogroupRef}
              role="radiogroup"
              aria-label={t('agentes.troca.contaDestino')}
              tabIndex={-1}
              className="space-y-1.5 rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              {model.options.map((option) => (
                <label
                  key={option.accountId}
                  className={`flex cursor-pointer items-start gap-2 rounded-sm border px-2.5 py-2 text-[12px] ${
                    option.accountId === chosenId
                      ? 'border-sky-400/60 bg-sky-400/10'
                      : 'border-white/10 bg-black/20 hover:bg-white/4'
                  }`}
                >
                  <input
                    type="radio"
                    name={radioName}
                    value={option.accountId}
                    checked={option.accountId === chosenId}
                    onChange={() => setSelectedId(option.accountId)}
                    onKeyDown={blockEnter}
                    className="mt-0.5 accent-sky-400"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-zinc-100">{option.name}</span>
                      {option.recommended && (
                        <span className="rounded-sm bg-sky-400/15 px-1 text-[10px] text-sky-200">{t('agentes.troca.recomendada')}</span>
                      )}
                    </span>
                    <span className="block text-[11px] text-zinc-400">
                      {option.billing}
                      {option.plan ? ` · ${t('agentes.troca.plano', { plano: option.plan })}` : ''} · {option.explanation}
                    </span>
                    <span className="block text-[11px] text-zinc-400">{t('agentes.troca.capacidade', { capacidade: option.capacity })}</span>
                    <span className="block text-[11px] text-zinc-400" aria-busy={option.checkingLogin}>
                      {t('agentes.troca.login', { login: option.login, identidade: option.identity })}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {model.excluded.length > 0 && (
              <details className="mt-2 text-[11px] text-zinc-400">
                <summary className="cursor-pointer text-zinc-300">{t('agentes.troca.foraAgora', { total: model.excluded.length })}</summary>
                <ul className="mt-1 space-y-0.5 pl-3">
                  {model.excluded.map((item) => (
                    <li key={item.name}>
                      {item.name}: {item.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </fieldset>
        )}

        {selectionLost && (
          <p role="alert" className="mb-3 text-xs text-theme-error">
            {selectionLost}
          </p>
        )}

        {transcript === null && (
          <p role="status" aria-busy="true" className="mb-3 text-[11px] text-zinc-400">
            {t('agentes.troca.lendo')}
          </p>
        )}
        {transcript && !transcript.ok && (
          <p role="alert" className="mb-3 text-[11px] text-theme-error">
            {transcript.message}
          </p>
        )}

        {!model.empty && transcriptReady && model.costNotice && <p className={`mb-2 ${AVISO}`}>{model.costNotice}</p>}
        {!model.empty && model.providerSwitchNotice && <p className={`mb-2 ${AVISO}`}>{model.providerSwitchNotice}</p>}
        {!model.empty && (binding.screenOnly || binding.fromSessionFile) && (
          <p role="note" className="mb-2 text-[11px] text-zinc-400">
            {binding.screenOnly ? SCREEN_ONLY_NOTICE() : binding.truncated ? SESSION_FILE_CUT_NOTICE() : SESSION_FILE_NOTICE()}
          </p>
        )}
        {model.multipleSessionsNotice && <p className="mb-2 text-[11px] text-zinc-400">{model.multipleSessionsNotice}</p>}

        <section aria-label={t('agentes.troca.terminalAntigo')} className="mb-3 rounded-sm border border-white/10 bg-black/20 p-2.5 text-[11px] text-zinc-400">
          <p>{model.oldTerminal.untouched}</p>
          <p className={model.oldTerminal.sourceActive ? 'text-(--color-warning)' : undefined}>
            {model.oldTerminal.activity}
          </p>
          {model.oldTerminal.autoResume && (
            <>
              <p className="mt-1 text-(--color-warning)">{model.oldTerminal.autoResume}</p>
              {/* Um Esc no terminal antigo, só por este clique (o app nunca escreve lá sozinho). */}
              <button
                type="button"
                data-felixo-cancel-auto-continue
                aria-disabled={autoContinue.busy || autoContinueDone}
                onClick={cancelAutoContinue}
                className="felixo-btn mt-1 mr-2 rounded-sm px-1.5 py-0.5 text-[11px] text-sky-300 hover:bg-white/6 aria-disabled:opacity-50"
              >
                {autoContinue.busy ? t('agentes.troca.cancelando') : t('agentes.troca.cancelarAuto')}
              </button>
              <p role="status" className="mt-1">
                {autoContinue.result ? autoContinueCancelMessage(autoContinue.result) : ''}
              </p>
            </>
          )}
          <button
            type="button"
            onClick={binding.onGoToSource}
            className="felixo-btn mt-1 rounded-sm px-1.5 py-0.5 text-[11px] text-sky-300 hover:bg-white/6"
          >
            {t('agentes.troca.irAntigo')}
          </button>
        </section>

        {!model.empty && needsAck && (
          <label className="mb-2 flex items-start gap-2 text-[12px] text-(--color-warning)">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
              onKeyDown={blockEnter}
              className="mt-0.5 accent-sky-400"
            />
            {t('agentes.troca.aindaProduzindo')}
          </label>
        )}

        {!model.empty && model.offersYoloChoice && (
          <label className="mb-2 flex items-start gap-2 text-[12px] text-zinc-300">
            <input
              type="checkbox"
              checked={yolo}
              onChange={(event) => setYolo(event.target.checked)}
              onKeyDown={blockEnter}
              className="mt-0.5 accent-sky-400"
            />
            <span>
              {t('agentes.troca.yolo')}
              <span className="block text-[11px] text-zinc-400">
                {t('agentes.troca.yoloDesc')}
              </span>
            </span>
          </label>
        )}
        {!model.empty && model.permissionNotice && (
          <p className="mb-2 text-[11px] text-zinc-400">{model.permissionNotice}</p>
        )}

        {!model.empty && (
          <label className="mb-3 flex items-start gap-2 text-[12px] text-zinc-300">
            <input
              type="checkbox"
              checked={autoSubmit}
              onChange={(event) => setAutoSubmit(event.target.checked)}
              onKeyDown={blockEnter}
              className="mt-0.5 accent-sky-400"
            />
            {t('agentes.troca.pedirContinuar')}
          </label>
        )}

        {binding.closedElsewhere && (
          <p role="alert" className="mb-3 text-xs text-theme-error">
            {t('agentes.troca.decidida')}
          </p>
        )}
        {binding.error && (
          <p role="alert" className="mb-3 text-xs text-theme-error">
            {binding.error}
          </p>
        )}

        {!model.empty && (
          <div className="flex flex-wrap justify-end gap-2">
            {binding.canPin && (
              <button type="button" onClick={binding.onPin} disabled={binding.busy} className={BOTAO_SECUNDARIO}>
                {t('agentes.troca.fixarAtual')}
              </button>
            )}
            {proposal.failureClass === 'limit' && (
              <button type="button" onClick={binding.onNotALimit} disabled={binding.busy} className={BOTAO_SECUNDARIO}>
                {t('agentes.troca.naoEraLimite')}
              </button>
            )}
            <button type="button" onClick={binding.onLater} disabled={binding.busy} className={BOTAO_SECUNDARIO}>
              {t('agentes.troca.agoraNao')}
            </button>
            <button
              type="button"
              onClick={confirm}
              disabled={!canConfirm}
              className="felixo-btn felixo-primary-action rounded-sm px-3 py-1.5 text-sm disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              {binding.busy ? t('agentes.troca.abrindo') : model.confirmLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
