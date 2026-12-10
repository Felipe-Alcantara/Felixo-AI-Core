import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp, RefreshCw } from 'lucide-react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { FelixoSelect, type FelixoSelectOption } from '../../../shared/components/FelixoSelect'
import type { AccountChainMember, AccountBillingClass } from '../../../shared/types/account-chain'
import { useAccountChain, useClockTick } from '../../hooks/useAccountChain'
import {
  STRATEGY_OPTIONS,
  formatBilling,
  formatCapacity,
  cooldownAction,
  formatCooldown,
  formatLogin,
  formatMultiplier,
  ineligibilityText,
  moveChainMember,
  parseMultiplierInput,
  rowMoveDelta,
  providerLabel,
  summarizeChain,
} from '../../services/account-chain-view'
import { focusWasLost } from '../../services/keyboard-focus'

const STRATEGY_SELECT_OPTIONS: FelixoSelectOption[] = STRATEGY_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
  description: option.description,
}))

const BILLING_OPTIONS: FelixoSelectOption[] = [
  { value: '', label: 'Não declarada', description: 'Vale a cobrança que a CLI informar' },
  { value: 'assinatura', label: 'Assinatura', description: 'Plano mensal da conta' },
  { value: 'uso', label: 'Cobrança por uso', description: 'Cada uso gasta crédito' },
]

const AVISO = 'rounded-md border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2 py-1.5 text-[11px] text-(--color-warning)'
const BOTAO_PEQUENO = 'felixo-btn rounded-sm bg-white/6 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-white/12 disabled:opacity-40'

/**
 * A cadeia de contas, no tópico "Contas e limites" das Configurações.
 *
 * Liga e desliga a cadeia, escolhe a estratégia e ordena as contas. A ordem é
 * mudada por botões e por Alt+↑/↓ na linha focada — nada depende de arrastar —
 * e um `aria-live` anuncia a posição nova. Quem decide elegibilidade, espera e
 * capacidade é o processo principal; esta tela só mostra e repassa.
 */
export function AccountChainSection() {
  const { snapshot, store } = useAccountChain()
  const [announcement, setAnnouncement] = useState('')
  const [busy, setBusy] = useState(false)
  // Limiar digitado e ainda não salvo; null mostra o valor gravado no main.
  const [thresholdEditing, setThresholdDraft] = useState<string | null>(null)
  const [hopsEditing, setHopsDraft] = useState<string | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const helpId = useId()
  const state = snapshot.state
  const nowMs = useClockTick()

  if (snapshot.status === 'unavailable' || snapshot.status === 'error' || !state) {
    return (
      <p
        role={snapshot.status === 'error' ? 'alert' : 'status'}
        className="rounded-md border border-white/10 bg-white/2 px-3 py-4 text-center text-[12px] text-zinc-500"
      >
        {snapshot.status === 'loading' ? 'Carregando a cadeia de contas…' : snapshot.message}
      </p>
    )
  }

  /** Uma ação por vez; `null` = não rodou porque outra estava em curso. */
  const run = async <T,>(action: () => Promise<T>): Promise<T | null> => {
    if (busy) return null
    setBusy(true)
    try {
      return await action()
    } finally {
      setBusy(false)
    }
  }

  const thresholdDraft = thresholdEditing ?? String(state.settings.proactiveThresholdPercent)
  /** Salva ao sair do campo (ou Enter); fora de 50 a 99, volta ao valor gravado. */
  const commitThreshold = () => {
    const percent = Number(thresholdEditing)
    setThresholdDraft(null)
    if (thresholdEditing === null || !Number.isInteger(percent) || percent < 50 || percent > 99) return
    if (percent !== state.settings.proactiveThresholdPercent) {
      void run(() => store.updateSettings({ proactiveThresholdPercent: percent }))
    }
  }

  /** Salva ao sair do campo (ou Enter); fora de 1 a 10, volta ao valor gravado. */
  const commitHops = () => {
    const maxHops = Number(hopsEditing)
    setHopsDraft(null)
    if (hopsEditing === null || !Number.isInteger(maxHops) || maxHops < 1 || maxHops > 10) return
    if (maxHops !== state.settings.maxHopsPerLineage) {
      void run(() => store.updateSettings({ maxHops }))
    }
  }

  const saveMembers = (members: AccountChainMember[]) => run(() => store.updateMembers(members))

  const patchMember = (accountId: string, patch: Partial<AccountChainMember>) =>
    saveMembers(
      state.members.map((member) =>
        member.accountId === accountId ? { ...member, ...patch } : member,
      ),
    )

  // Depois de mover, o foco segue a linha movida (a lista é re-renderizada
  // com o estado novo do main e a linha focada sai do lugar). Só quando o
  // main aceitou, e sem tirar o foco de quem já foi para outro controle.
  const focusMovedRow = (accountId: string) => {
    window.requestAnimationFrame(() => {
      const list = listRef.current
      const active = document.activeElement
      if (!list || !(focusWasLost(active, document.body) || (active && list.contains(active)))) return
      list.querySelector<HTMLElement>(`[data-chain-member="${CSS.escape(accountId)}"]`)?.focus()
    })
  }

  const move = (member: AccountChainMember, delta: -1 | 1) => {
    void moveChainMember({
      members: state.members,
      accountId: member.accountId,
      delta,
      busy,
      save: (next) => run(() => store.updateMembers(next)),
    }).then((outcome) => {
      if (!outcome.moved) return
      setAnnouncement(outcome.announcement)
      focusMovedRow(outcome.accountId)
    })
  }

  return (
    <div className="space-y-3 text-[12px] text-zinc-300">
      <div className="flex items-start gap-3 rounded-lg border border-white/10 bg-white/2 p-2.5">
        <FelixoToggle
          checked={state.settings.enabled}
          onChange={(enabled) => void run(() => store.updateSettings({ enabled }))}
          label="Cadeia de contas"
          disabled={busy}
        />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-zinc-100">Cadeia de contas</p>
          <p id={helpId} className="mt-0.5 text-[11px] leading-snug text-zinc-500">
            Desligada: nenhum bloco troca de conta. Ligada: a cadeia só propõe; toda troca pede a
            sua confirmação.
          </p>
          <p role="status" className="mt-1 text-[11px] text-zinc-300">
            {summarizeChain(state)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="account-chain-strategy" className="text-[11px] text-zinc-500">
          Estratégia
        </label>
        <FelixoSelect
          id="account-chain-strategy"
          value={state.settings.strategy}
          options={STRATEGY_SELECT_OPTIONS}
          onChange={(value) =>
            void run(() =>
              store.updateSettings({
                strategy: value as (typeof STRATEGY_OPTIONS)[number]['value'],
              }),
            )
          }
          disabled={busy || !state.settings.enabled}
          aria-label="Estratégia da cadeia"
          className="min-w-52 flex-1"
        />
      </div>
      <p className="-mt-2 text-[11px] leading-snug text-zinc-500">
        {STRATEGY_OPTIONS.find((option) => option.value === state.settings.strategy)?.description}
      </p>

      <div className="flex items-start gap-3 rounded-lg border border-white/10 bg-white/2 p-2.5">
        <FelixoToggle
          checked={state.settings.proactiveEnabled}
          onChange={(proactiveEnabled) => void run(() => store.updateSettings({ proactiveEnabled }))}
          label="Trocar antes do limite"
          disabled={busy || !state.settings.enabled}
        />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-zinc-100">Trocar antes do limite</p>
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">
            Com a medição atual da conta acima do limiar, a cadeia propõe a troca antes de a CLI parar.
            Uma vez por janela; a conta acima do limiar fica por último como destino.
          </p>
          <label className="mt-1.5 flex items-center gap-2 text-[11px] text-zinc-400">
            Limiar de uso
            <input
              type="number"
              min={50}
              max={99}
              step={1}
              value={thresholdDraft}
              onChange={(event) => setThresholdDraft(event.target.value)}
              onBlur={commitThreshold}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitThreshold()
              }}
              disabled={busy || !state.settings.enabled || !state.settings.proactiveEnabled}
              aria-label="Limiar de uso em porcentagem"
              className="felixo-field w-16 px-1.5 py-0.5 text-[12px] disabled:opacity-50"
            />
            %
          </label>
        </div>
      </div>

      <label className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
        Um mesmo trabalho troca de conta no máximo
        <input
          type="number"
          min={1}
          max={10}
          step={1}
          value={hopsEditing ?? String(state.settings.maxHopsPerLineage)}
          onChange={(event) => setHopsDraft(event.target.value)}
          onBlur={commitHops}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitHops()
          }}
          disabled={busy || !state.settings.enabled}
          aria-label="Teto de trocas por linhagem"
          className="felixo-field w-14 px-1.5 py-0.5 text-[12px] disabled:opacity-50"
        />
        vezes
      </label>

      {snapshot.message && (
        <p role="status" className={AVISO}>
          {snapshot.message}
        </p>
      )}

      {state.envCredentialNames.length > 0 && (
        <p className={AVISO}>
          O ambiente do app tem credencial de API ({state.envCredentialNames.join(', ')}). Terminais
          com conta própria não a herdam; o Login do sistema herda.
        </p>
      )}

      {state.members.length === 0 ? (
        <p className="rounded-md border border-white/10 bg-white/2 px-3 py-4 text-center text-[12px] text-zinc-500">
          Nenhuma conta com login próprio. Crie contas no campo Conta ao abrir um agente.
        </p>
      ) : (
        <ol
          ref={listRef}
          aria-label="Ordem da cadeia de contas"
          aria-describedby={helpId}
          className="space-y-2"
        >
          {state.members.map((member, index) => (
            <ChainMemberRow
              key={member.accountId}
              member={member}
              index={index}
              total={state.members.length}
              busy={busy}
              nowMs={nowMs}
              onMove={(delta) => move(member, delta)}
              onPatch={(patch) => void patchMember(member.accountId, patch)}
              onCheckLogin={() => void run(() => store.checkLogin([member.accountId]))}
              onRelease={(reason) =>
                void run(() => store.releaseCooldown(member.accountId, reason))
              }
            />
          ))}
        </ol>
      )}

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}

function ChainMemberRow({
  member,
  index,
  total,
  busy,
  nowMs,
  onMove,
  onPatch,
  onCheckLogin,
  onRelease,
}: {
  member: AccountChainMember
  index: number
  total: number
  busy: boolean
  nowMs: number
  onMove: (delta: -1 | 1) => void
  onPatch: (patch: Partial<AccountChainMember>) => void
  onCheckLogin: () => void
  onRelease: (reason: 'not-a-limit' | 'recharged') => void
}) {
  const [multiplierDraft, setMultiplierDraft] = useState<string | null>(null)
  const [multiplierError, setMultiplierError] = useState(false)
  const baseId = useId()
  const label = member.label.trim() || 'Conta sem nome'
  const provider = providerLabel(member.providerId)

  const onRowKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    const delta = rowMoveDelta({
      key: event.key,
      altKey: event.altKey,
      onRow: event.target === event.currentTarget,
    })
    if (delta === null) return
    event.preventDefault()
    onMove(delta)
  }

  const commitMultiplier = () => {
    if (multiplierDraft === null) return
    const parsed = parseMultiplierInput(multiplierDraft)
    if (!parsed.ok) {
      setMultiplierError(true)
      return
    }
    setMultiplierError(false)
    setMultiplierDraft(null)
    if (parsed.value !== member.multiplierDeclared) onPatch({ multiplierDeclared: parsed.value })
  }

  const cooldownText = formatCooldown(member.cooldown)

  return (
    <li
      data-chain-member={member.accountId}
      tabIndex={0}
      onKeyDown={onRowKeyDown}
      aria-label={`${index + 1}ª: ${label}, ${provider}. Alt e setas mudam a posição.`}
      className="rounded-lg border border-white/10 bg-white/2 p-2.5 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400"
    >
      <div className="flex items-center gap-2">
        <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-zinc-500">
          {index + 1}.
        </span>
        <span className="rounded-sm bg-white/6 px-1.5 py-0.5 text-[10px] text-zinc-400">
          {provider}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-zinc-100">{label}</span>
        <span
          className={`shrink-0 text-[10px] ${member.eligible ? 'text-theme-success' : 'text-zinc-500'}`}
        >
          {member.eligible ? 'apta' : 'fora agora'}
        </span>
        <button
          type="button"
          onClick={() => onMove(-1)}
          disabled={busy || index === 0}
          aria-label={`Mover ${label} para cima`}
          title={`Mover ${label} para cima`}
          className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:opacity-30"
        >
          <ArrowUp size={12} />
        </button>
        <button
          type="button"
          onClick={() => onMove(1)}
          disabled={busy || index === total - 1}
          aria-label={`Mover ${label} para baixo`}
          title={`Mover ${label} para baixo`}
          className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:opacity-30"
        >
          <ArrowDown size={12} />
        </button>
      </div>

      {!member.eligible && member.reason && (
        <p className="mt-1 pl-7 text-[11px] text-zinc-500">
          Motivo: {ineligibilityText(member.reason, member.reasonText)}
        </p>
      )}

      <dl className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 pl-7 text-[11px]">
        <dt className="text-zinc-500">Na cadeia</dt>
        <dd>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={member.enabled && !member.locked}
              disabled={busy || member.locked}
              onChange={(event) => onPatch({ enabled: event.target.checked })}
              className="accent-sky-400"
            />
            <span>{member.locked ? 'Travada: o app não confere o login deste provedor' : 'Habilitada na cadeia'}</span>
          </label>
        </dd>

        <dt className="text-zinc-500">Cobrança</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <FelixoSelect
            value={member.billingDeclared ?? ''}
            options={BILLING_OPTIONS}
            onChange={(value) =>
              onPatch({ billingDeclared: (value || null) as AccountBillingClass | null })
            }
            disabled={busy}
            aria-label={`Cobrança declarada de ${label}`}
            className="min-w-40"
          />
          <span className="text-zinc-500">
            {formatBilling(member.billingDeclared, member.billingDetected)}
          </span>
        </dd>

        <dt className="text-zinc-500">
          <label htmlFor={`${baseId}-mult`}>Multiplicador</label>
        </dt>
        <dd className="flex flex-wrap items-center gap-2">
          {member.multiplierSource === 'cli' ? (
            <span>{formatMultiplier({
              multiplier: member.multiplier,
              source: member.multiplierSource,
              declared: member.multiplierDeclared,
              detected: member.multiplierDetected,
            })}</span>
          ) : (
            <>
              <input
                id={`${baseId}-mult`}
                inputMode="decimal"
                value={multiplierDraft ?? (member.multiplierDeclared?.toString() ?? '')}
                placeholder="1 a 100"
                disabled={busy}
                aria-invalid={multiplierError}
                aria-describedby={`${baseId}-mult-help`}
                onChange={(event) => {
                  setMultiplierDraft(event.target.value)
                  setMultiplierError(false)
                }}
                onBlur={commitMultiplier}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    commitMultiplier()
                  }
                }}
                className="w-16 rounded-sm border border-white/10 bg-black/30 px-1.5 py-0.5 text-[11px] text-zinc-100"
              />
              <span id={`${baseId}-mult-help`} className={multiplierError ? 'text-theme-error' : 'text-zinc-500'}>
                {multiplierError
                  ? 'Use um número de 1 a 100, ou deixe vazio.'
                  : formatMultiplier({
                      multiplier: member.multiplier,
                      source: member.multiplierSource,
                      declared: member.multiplierDeclared,
                      detected: member.multiplierDetected,
                    })}
              </span>
            </>
          )}
          {member.providerId === 'claude' && member.login?.plan?.toLowerCase().includes('max') && member.multiplierSource !== 'cli' && (
            <span className="basis-full text-zinc-500">
              Plano Claude Max: a CLI não informa se é 5x ou 20x. Declare aqui.
            </span>
          )}
        </dd>

        <dt className="text-zinc-500">Login</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <span>{formatLogin(member.login, nowMs, member.providerId)}</span>
          {!member.locked && (
            <button
              type="button"
              onClick={onCheckLogin}
              disabled={busy}
              aria-label={`Conferir agora o login de ${label}`}
              className={`${BOTAO_PEQUENO} flex items-center gap-1`}
            >
              <RefreshCw size={10} aria-hidden="true" />
              Conferir agora
            </button>
          )}
          {member.apiKeySourcePresent && (
            <span className="basis-full text-(--color-warning)">
              Há chave de API no ambiente do perfil desta conta.
            </span>
          )}
        </dd>

        {cooldownText && (
          <>
            <dt className="text-zinc-500">Espera</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <span>{cooldownText}</span>
              {cooldownAction(member.cooldown) === 'check-login' && !member.locked && (
                <button
                  type="button"
                  onClick={onCheckLogin}
                  disabled={busy}
                  aria-label={`Conferir o login de ${label} para sair da espera`}
                  className={`${BOTAO_PEQUENO} flex items-center gap-1`}
                >
                  <RefreshCw size={10} aria-hidden="true" />
                  Conferir login
                </button>
              )}
              {cooldownAction(member.cooldown) === 'not-a-limit' && (
                <button
                  type="button"
                  onClick={() => onRelease('not-a-limit')}
                  disabled={busy}
                  className={BOTAO_PEQUENO}
                >
                  Não era limite
                </button>
              )}
              {cooldownAction(member.cooldown) === 'recharged' && (
                <button
                  type="button"
                  onClick={() => onRelease('recharged')}
                  disabled={busy}
                  className={BOTAO_PEQUENO}
                >
                  Já recarreguei
                </button>
              )}
            </dd>
          </>
        )}

        <dt className="text-zinc-500">Capacidade</dt>
        <dd>{formatCapacity(member.capacity, member.multiplier)}</dd>
      </dl>
    </li>
  )
}
