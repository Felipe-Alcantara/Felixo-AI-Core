/**
 * Formatação pura da cadeia de contas para a interface.
 *
 * O renderer só consome o que o processo principal decidiu (elegibilidade,
 * ordem, espera); aqui mora apenas a tradução desses fatos para texto em
 * pt-BR, sem regra de negócio. Tudo recebe o relógio e o fuso por parâmetro,
 * para os testes não dependerem da máquina.
 *
 * Glossário fixo (§12.8): apta, em espera, fora, fixa, cadeia, Automática,
 * cobrança por uso, assinatura, continuação. "Limite" nunca nomeia erro de
 * rede ou de servidor.
 */
import type {
  AccountBillingClass,
  AccountCapacity,
  AccountChainConfirmErrorCode,
  AccountChainDetection,
  AccountChainExclusion,
  AccountChainMember,
  AccountChainMemberUpdate,
  AccountChainProviderId,
  AccountChainState,
  AccountChainStrategy,
  AccountCooldown,
  AccountCooldownUntilSource,
  AccountFailureClass,
  AccountIneligibilityReason,
  AccountLoginCheck,
  AccountMode,
  AccountMultiplierSource,
  AccountSwitchCandidate,
  AccountSwitchHistoryEntry,
  AccountSwitchKind,
  AccountSwitchProposal,
  AccountSwitchState,
} from '../../shared/types/account-chain'
import { formatRelativeTime } from '../components/notification-time'
import { getLocale, translate } from '../../i18n/i18n-store'

export type TimeOptions = {
  /** Fuso IANA; ausente = o da máquina. */
  timeZone?: string
}

/** Prefixo das sessões PTY dos blocos do canvas (`terminal-session-store.ts`). */
const CANVAS_SESSION_PREFIX = 'canvas:'

export function ptySessionIdForNode(nodeId: string): string {
  return `${CANVAS_SESSION_PREFIX}${nodeId}`
}

/** Id do bloco a partir da sessão PTY; `null` quando a sessão não é de um bloco. */
export function nodeIdFromPtySessionId(sessionId: string | null | undefined): string | null {
  if (!sessionId || !sessionId.startsWith(CANVAS_SESSION_PREFIX)) return null
  const nodeId = sessionId.slice(CANVAS_SESSION_PREFIX.length)
  return nodeId || null
}

const PROVIDER_LABELS: Record<AccountChainProviderId, string> = {
  codex: 'Codex',
  claude: 'Claude',
  gemini: 'Gemini',
  openia: 'Openia',
}

export function providerLabel(providerId: string | null | undefined): string {
  if (!providerId) return translate('conta.provedor.desconhecido')
  return PROVIDER_LABELS[providerId as AccountChainProviderId] ?? providerId
}

export type StrategyOption = {
  value: AccountChainStrategy
  label: string
  description: string
}

export const STRATEGY_OPTIONS: readonly StrategyOption[] = [
  {
    value: 'manual',
    get label() { return translate('conta.estrategia.manual') },
    get description() { return translate('conta.estrategia.manualDescricao') },
  },
  {
    value: 'round_robin',
    get label() { return translate('conta.estrategia.rodizio') },
    get description() { return translate('conta.estrategia.rodizioDescricao') },
  },
  {
    value: 'most_capacity',
    get label() { return translate('conta.estrategia.quota') },
    get description() { return translate('conta.estrategia.quotaDescricao') },
  },
  {
    value: 'subscription_first',
    get label() { return translate('conta.estrategia.assinatura') },
    get description() { return translate('conta.estrategia.assinaturaDescricao') },
  },
]

export function strategyLabel(strategy: AccountChainStrategy): string {
  return STRATEGY_OPTIONS.find((option) => option.value === strategy)?.label ?? strategy
}

const FAILURE_CLASS_LABELS: Record<AccountFailureClass, string> = {
  get limit() { return translate('conta.falha.limite') },
  get billing() { return translate('conta.falha.credito') },
  get auth() { return translate('conta.falha.login') },
  get network() { return translate('conta.falha.rede') },
  get provider() { return translate('conta.falha.provedor') },
  get timeout() { return translate('conta.falha.tempo') },
  get cancelled() { return translate('conta.falha.cancelamento') },
  get unknown() { return translate('conta.falha.desconhecida') },
  get threshold() { return translate('conta.falha.limiar') },
}

/** Motivo em linguagem simples. Rede e servidor nunca viram "limite". */
export function failureClassLabel(failureClass: AccountFailureClass | null | undefined): string {
  if (!failureClass) return translate('conta.falha.escolha')
  return FAILURE_CLASS_LABELS[failureClass] ?? FAILURE_CLASS_LABELS.unknown
}

function toDate(iso: string | null | undefined): Date | null {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isFinite(date.getTime()) ? date : null
}

/** "14:32" no horário local (ou no fuso pedido). */
export function formatClockTime(iso: string | null | undefined, options: TimeOptions = {}): string {
  const date = toDate(iso)
  if (!date) return translate('conta.hora.desconhecida')
  return new Intl.DateTimeFormat(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: options.timeZone,
  }).format(date)
}

/** "28/09/2026 14:32", para a aba Trocas, onde a data importa. */
export function formatDateTime(iso: string | null | undefined, options: TimeOptions = {}): string {
  const date = toDate(iso)
  if (!date) return translate('conta.data.desconhecida')
  return new Intl.DateTimeFormat(getLocale(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: options.timeZone,
  }).format(date)
}

/** "há 2 min" / "agora". */
export function formatAgo(iso: string | null | undefined, nowMs: number): string {
  const date = toDate(iso)
  if (!date) return ''
  const relative = formatRelativeTime(date.getTime(), nowMs)
  return relative === formatRelativeTime(nowMs, nowMs) ? translate('conta.agora') : translate('conta.ha', { tempo: relative })
}

const UNTIL_SOURCE_LABELS: Record<AccountCooldownUntilSource, string> = {
  get medicao() { return translate('conta.fonte.medido') },
  get texto() { return translate('conta.fonte.texto') },
  get texto_fuso_local() { return translate('conta.fonte.textoLocal') },
  get padrao() { return translate('conta.fonte.padrao') },
  get checagem() { return translate('conta.fonte.checagem') },
}

export function untilSourceLabel(source: AccountCooldownUntilSource): string {
  return UNTIL_SOURCE_LABELS[source] ?? source
}

/**
 * Espera da conta em uma linha: "em espera até 16:40 · fonte: horário impresso
 * pela CLI". Auth e billing não têm horário: esperam uma ação.
 */
/**
 * O botão ao lado da espera. Vencida pelo prazo, a espera de limite só sai com
 * uma checagem de login posterior (regra 5 da política); ali "Não era limite"
 * não tinha efeito, e no lugar dele vai "Conferir login" (decisão do Felipe,
 * 11/11/2026).
 */
export function cooldownAction(
  cooldown: AccountCooldown | null,
): 'allow-extra-usage' | 'check-login' | 'not-a-limit' | 'recharged' | null {
  if (!cooldown) return null
  if (awaitsExtraUsageAnswer(cooldown)) return 'allow-extra-usage'
  if (cooldown.needsCheck) return 'check-login'
  if (cooldown.failureClass === 'limit') return 'not-a-limit'
  if (cooldown.failureClass === 'billing') return 'recharged'
  return null
}

/** Espera de uso extra vencida: é cota paga, então só a resposta da pessoa a encerra. */
function awaitsExtraUsageAnswer(cooldown: AccountCooldown | null): boolean {
  return Boolean(cooldown?.needsCheck && /out of extra usage/i.test(cooldown.evidence ?? ''))
}

export function formatCooldown(cooldown: AccountCooldown | null, options: TimeOptions = {}): string {
  if (!cooldown) return ''
  if (awaitsExtraUsageAnswer(cooldown)) return translate('conta.espera.usoExtra')
  if (cooldown.needsCheck) return translate('conta.espera.conferir')
  if (!cooldown.untilAt) {
    return cooldown.failureClass === 'billing'
      ? translate('conta.espera.recarregar')
      : translate('conta.espera.novaChecagem')
  }
  const main = translate('conta.espera.ate', { hora: formatClockTime(cooldown.untilAt, options), fonte: untilSourceLabel(cooldown.untilSource) })
  if (cooldown.alternativeUntilAt && cooldown.alternativeUntilSource) {
    return `${main} (${untilSourceLabel(cooldown.alternativeUntilSource)}: ${formatClockTime(cooldown.alternativeUntilAt, options)})`
  }
  return main
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1, useGrouping: false }).format(value)
}

/**
 * Capacidade absoluta com a conta aberta: "1000 = 50% × 20x · medido às
 * 14:02". Sem medição atual, diz isso — nunca inventa 0 ou 100.
 */
export function formatCapacity(
  capacity: AccountCapacity,
  multiplier: number,
  options: TimeOptions = {},
): string {
  if (!capacity.comparable) {
    return translate('conta.capacidade.naoComparavel')
  }
  if (capacity.value === null || capacity.remainingPercent === null) {
    return capacity.lastMeasuredAt
      ? translate('conta.capacidade.ultima', { hora: formatClockTime(capacity.lastMeasuredAt, options) })
      : translate('conta.capacidade.semMedicao')
  }
  const measured = capacity.measuredAt
    ? translate('conta.capacidade.medido', { hora: formatClockTime(capacity.measuredAt, options) })
    : ''
  return `${formatNumber(capacity.value)} = ${formatNumber(capacity.remainingPercent)}% × ${formatNumber(multiplier)}x${measured}`
}

/** Multiplicador com a fonte e a divergência entre CLI e declaração. */
export function formatMultiplier(params: {
  multiplier: number
  source: AccountMultiplierSource
  declared: number | null
  detected: number | null
}): string {
  if (params.source === 'nao_declarado') return translate('conta.multiplicador.naoDeclarado')
  if (params.source === 'declarado') return translate('conta.multiplicador.declarado', { valor: formatNumber(params.multiplier) })
  const base = translate('conta.multiplicador.cli', { valor: formatNumber(params.multiplier) })
  if (params.declared !== null && params.detected !== null && params.declared !== params.detected) {
    return translate('conta.multiplicador.divergente', { base, declarado: formatNumber(params.declared), detectado: formatNumber(params.detected) })
  }
  return base
}

const BILLING_LABELS: Record<AccountBillingClass, string> = {
  get assinatura() { return translate('conta.cobranca.assinatura') },
  get uso() { return translate('conta.cobranca.uso') },
}

/**
 * Cobrança efetiva: vale a declarada; sem ela, a detectada. Se as duas
 * divergem, é desconhecida (nunca presumida assinatura) e o texto mostra as
 * duas.
 */
export function formatBilling(
  declared: AccountBillingClass | null,
  detected: AccountBillingClass | null,
): string {
  if (declared && detected && declared !== detected) {
    return translate('conta.cobranca.divergente', { declarada: BILLING_LABELS[declared], detectada: BILLING_LABELS[detected] })
  }
  if (declared) return translate('conta.cobranca.declarada', { tipo: BILLING_LABELS[declared] })
  if (detected) return translate('conta.cobranca.detectada', { tipo: BILLING_LABELS[detected] })
  return translate('conta.cobranca.naoDeclarada')
}

/** A cobrança efetiva é por uso? Só aí o diálogo destaca o custo. */
export function isUsageBilling(
  declared: AccountBillingClass | null,
  detected: AccountBillingClass | null,
): boolean {
  if (declared && detected && declared !== detected) return false
  return (declared ?? detected) === 'uso'
}

/**
 * Login em uma linha: "conferido pela CLI há 3 min (checagem local)". O
 * Gemini não tem comando de login e é conferido por uma chamada ao modelo;
 * quando a checagem dele falha por um motivo conhecido (conta individual), o
 * main manda o motivo em `method`, num texto fixo.
 */
export function formatLogin(
  login: AccountLoginCheck | null,
  nowMs: number,
  providerId?: string,
): string {
  if (!login) return translate('conta.login.naoConferido')
  const when = formatAgo(login.checkedAt, nowMs)
  const gemini = providerId === 'gemini'
  switch (login.status) {
    case 'logged_in':
      return login.source === 'amostra_do_painel'
        ? translate('conta.login.painel', { quando: when })
        : translate(gemini ? 'conta.login.cliModelo' : 'conta.login.cliLocal', { quando: when })
    case 'logged_out':
      return translate('conta.login.sem', { quando: when })
    case 'cli_ausente':
      return translate('conta.cliAusente')
    case 'tempo_esgotado':
      return translate('conta.login.demorou', { quando: when })
    case 'erro':
      return gemini && login.method
        ? translate('conta.login.falhouMotivo', { quando: when, motivo: login.method })
        : translate('conta.login.falhou', { quando: when })
    case 'sem_checagem':
      return translate('conta.login.semComando')
    default:
      return translate('conta.login.incerto', { quando: when })
  }
}

const INELIGIBILITY_TEXT: Record<AccountIneligibilityReason, string> = {
  get 'cadeia-desligada'() { return translate('conta.inapta.cadeiaDesligada') },
  get 'membro-desabilitado'() { return translate('conta.inapta.membroDesabilitado') },
  get 'conta-removida'() { return translate('conta.inapta.contaRemovida') },
  get 'sem-checagem-de-login'() { return translate('conta.inapta.semChecagemDeLogin') },
  get 'sem-chave'() { return translate('conta.inapta.semChave') },
  get 'em-espera'() { return translate('conta.inapta.emEspera') },
  get 'esgotada-pela-medicao'() { return translate('conta.inapta.esgotadaPelaMedicao') },
  get 'sem-credito-pela-medicao'() { return translate('conta.inapta.semCreditoPelaMedicao') },
  get 'login-nao-conferido'() { return translate('conta.inapta.loginNaoConferido') },
  get deslogada() { return translate('conta.inapta.deslogada') },
  get 'cli-ausente'() { return translate('conta.inapta.cliAusente') },
  get 'tempo-esgotado'() { return translate('conta.inapta.tempoEsgotado') },
  get 'identidade-diferente'() { return translate('conta.inapta.identidadeDiferente') },
  get 'identidade-duplicada'() { return translate('conta.inapta.identidadeDuplicada') },
  get origem() { return translate('conta.inapta.origem') },
  get 'ja-visitada-na-linhagem'() { return translate('conta.inapta.jaVisitadaNaLinhagem') },
}

/** Texto da razão; prefere o que o main mandou e cai no glossário local. */
export function ineligibilityText(
  reason: AccountIneligibilityReason | null,
  reasonText?: string | null,
): string {
  if (reasonText?.trim()) return reasonText.trim()
  if (!reason) return ''
  return INELIGIBILITY_TEXT[reason] ?? reason
}

const SWITCH_STATE_LABELS: Record<AccountSwitchState, string> = {
  get noticed() { return translate('conta.troca.noticed') },
  get proposed() { return translate('conta.troca.proposed') },
  get confirmed() { return translate('conta.troca.confirmed') },
  get spawning() { return translate('conta.troca.spawning') },
  get spawned() { return translate('conta.troca.spawned') },
  get declined() { return translate('conta.troca.declined') },
  get dismissed() { return translate('conta.troca.dismissed') },
  get expired() { return translate('conta.troca.expired') },
  get superseded() { return translate('conta.troca.superseded') },
  get spawn_failed() { return translate('conta.troca.falhouAbrir') },
  get no_candidate() { return translate('conta.troca.semCandidata') },
  get accepted() { return translate('conta.troca.accepted') },
  get refused() { return translate('conta.troca.refused') },
}

export function switchStateLabel(state: AccountSwitchState): string {
  return SWITCH_STATE_LABELS[state] ?? state
}

const SWITCH_KIND_LABELS: Record<AccountSwitchKind, string> = {
  get continuation() { return translate('conta.tipoTroca.continuation') },
  get launch() { return translate('conta.tipoTroca.launch') },
  get manual() { return translate('conta.tipoTroca.manual') },
  get notice() { return translate('conta.tipoTroca.notice') },
  get provider_switch() { return translate('conta.tipoTroca.provider_switch') },
}

export function switchKindLabel(kind: AccountSwitchKind): string {
  return SWITCH_KIND_LABELS[kind] ?? kind
}

function endpointLabel(label: string | null, accountId: string | null, providerId: string | null): string {
  const provider = providerLabel(providerId)
  if (!accountId) return translate('conta.loginSistemaDe', { provedor: provider })
  return `${label?.trim() || translate('conta.semNomeMinusculo')} (${provider})`
}

export type AccountSwitchHistoryRow = {
  id: string
  /** ISO do momento mais relevante (spawn > decisão > proposta). */
  at: string
  when: string
  whenRelative: string
  route: string
  reason: string
  kindLabel: string
  stateLabel: string
  /** Bloco de destino (ou de origem) para "Ir para o bloco". */
  nodeId: string | null
  /** Nome acessível do "Ir para o bloco": o texto visível mais a rota e a hora, único por linha. */
  focusLabel: string
}

export function toHistoryRow(
  entry: AccountSwitchHistoryEntry,
  nowMs: number,
  options: TimeOptions = {},
): AccountSwitchHistoryRow {
  const at = entry.spawnedAt ?? entry.decidedAt ?? entry.proposedAt
  const from = endpointLabel(entry.from.label, entry.from.accountId, entry.from.providerId)
  const to = entry.to
    ? endpointLabel(entry.to.label, entry.to.accountId, entry.to.providerId)
    : null
  const when = formatDateTime(at, options)
  return {
    id: entry.id,
    at,
    when,
    whenRelative: formatAgo(at, nowMs),
    route: to ? `${from} → ${to}` : from,
    reason: entry.reason.trim() || failureClassLabel(entry.failureClass),
    // Sem destino, a "troca de provedor" é uma recusa de permissão ou de teto de custo.
    kindLabel: entry.kind === 'provider_switch' && !entry.to ? translate('conta.pedidoChat') : switchKindLabel(entry.kind),
    stateLabel: switchStateLabel(entry.state),
    nodeId:
      nodeIdFromPtySessionId(entry.targetSessionId) ?? nodeIdFromPtySessionId(entry.sourceSessionId),
    focusLabel: translate('conta.irParaBloco', { rota: to ? translate('conta.dePara', { de: from, para: to }) : from, quando: when }),
  }
}

/** Linha de resumo do topo da aba Cadeia. */
export function summarizeChain(state: AccountChainState): string {
  if (!state.settings.enabled) {
    return translate('conta.resumo.desligada')
  }
  const enabled = state.members.filter((member) => member.enabled && !member.locked)
  if (enabled.length === 0) {
    return translate('conta.resumo.semContas')
  }
  const eligible = enabled.filter((member) => member.eligible).length
  const contas = translate(enabled.length === 1 ? 'conta.resumo.habilitada.um' : 'conta.resumo.habilitada.varios', { total: enabled.length })
  const aptas = translate(eligible === 1 ? 'conta.resumo.apta.um' : 'conta.resumo.apta.varios', { total: eligible })
  return translate('conta.resumo.ligada', { contas, aptas, estrategia: strategyLabel(state.settings.strategy) })
}

/** Membros como o canal `update-members` recebe: a lista inteira, na ordem. */
export function toMemberUpdates(members: readonly AccountChainMember[]): AccountChainMemberUpdate[] {
  return members.map((member) => ({
    accountId: member.accountId,
    enabled: member.enabled,
    billingDeclared: member.billingDeclared,
    multiplierDeclared: member.multiplierDeclared,
  }))
}

/**
 * Move um membro `delta` posições (−1 sobe, +1 desce). Fora dos limites
 * devolve `null`: a UI não manda nada ao main.
 */
export function moveMember<T extends { accountId: string }>(
  members: readonly T[],
  accountId: string,
  delta: -1 | 1,
): T[] | null {
  const index = members.findIndex((member) => member.accountId === accountId)
  const target = index + delta
  if (index < 0 || target < 0 || target >= members.length) return null
  const next = [...members]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

/** "Pessoal agora é a 2ª", anunciado pelo `aria-live` depois de mover. */
export function positionAnnouncement(label: string, index: number): string {
  return translate('conta.posicao', { nome: label.trim() || translate('conta.conta'), posicao: index + 1 })
}

/**
 * Alt+↑/↓ reordena só com o foco na própria linha. Nos controles dela o gesto
 * é deles: Alt+↓ abre o seletor de cobrança, e no multiplicador ou no
 * checkbox não pode mover a conta sem querer. `null` = a tecla segue o
 * caminho normal.
 */
export function rowMoveDelta(event: { key: string; altKey: boolean; onRow: boolean }): -1 | 1 | null {
  if (!event.altKey || !event.onRow) return null
  if (event.key === 'ArrowUp') return -1
  if (event.key === 'ArrowDown') return 1
  return null
}

export type ChainMoveOutcome = { moved: true; accountId: string; announcement: string } | { moved: false }

/**
 * Move uma conta na ordem da cadeia e diz o que anunciar. Só um `ok` do main
 * move de fato: recusa, conflito de revisão ou tela ocupada (`busy`, por
 * exemplo durante "Conferir agora") não anunciam posição nova nem fazem o
 * foco seguir a linha — senão o leitor de tela ouviria uma ordem que não
 * mudou e um push qualquer tiraria o foco de onde a pessoa está.
 */
export async function moveChainMember<T extends { accountId: string; label: string }>(params: {
  members: readonly T[]
  accountId: string
  delta: -1 | 1
  busy: boolean
  save: (next: T[]) => Promise<{ ok: boolean } | null>
}): Promise<ChainMoveOutcome> {
  if (params.busy) return { moved: false }
  const next = moveMember(params.members, params.accountId, params.delta)
  if (!next) return { moved: false }
  const result = await params.save(next)
  if (!result?.ok) return { moved: false }
  const index = next.findIndex((item) => item.accountId === params.accountId)
  return {
    moved: true,
    accountId: params.accountId,
    announcement: positionAnnouncement(next[index].label, index),
  }
}

/**
 * Lê o multiplicador digitado. Vazio = não declarado (`null`); fora de 1 a
 * 100 ou não numérico = inválido (a UI não manda).
 */
export function parseMultiplierInput(text: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = text.trim().replace(/x$/i, '').trim().replace(',', '.')
  if (!trimmed) return { ok: true, value: null }
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 1 || value > 100) return { ok: false }
  return { ok: true, value: Math.round(value * 10) / 10 }
}

/**
 * Selo do bloco: "Pessoal · fixa", "Pessoal · cadeia" ou "Login do sistema".
 * Sem modo gravado o bloco é fixo (decisão 5).
 */
export function accountChipLabel(params: {
  accountId?: string | null
  accountLabel?: string | null
  accountMode?: AccountMode | null
}): { text: string; title: string } {
  if (!params.accountId) {
    return {
      text: translate('conta.loginSistema'),
      title: translate('conta.selo.loginSistemaDica'),
    }
  }
  const label = params.accountLabel?.trim() || translate('conta.semNomeMinusculo')
  if (params.accountMode === 'chain') {
    return {
      text: translate('conta.selo.cadeia', { nome: label }),
      title: translate('conta.selo.cadeiaDica', { nome: label }),
    }
  }
  return {
    text: translate('conta.selo.fixa', { nome: label }),
    title: translate('conta.selo.fixaDica', { nome: label }),
  }
}

/**
 * Por que a conta está nesta posição (§7.1), para o "Recomendada" e para a
 * prévia de "Automática (cadeia)".
 */
export function explainCandidateRank(
  strategy: AccountChainStrategy,
  candidate: Pick<
    AccountSwitchCandidate,
    'capacity' | 'multiplier' | 'billingDeclared' | 'billingDetected'
  >,
  index: number,
  options: TimeOptions = {},
): string {
  const ordinal = index + 1
  switch (strategy) {
    case 'round_robin':
      return index === 0 ? translate('conta.motivo.proximaRodizio') : translate('conta.motivo.rodizio', { posicao: ordinal })
    case 'most_capacity':
      return candidate.capacity.value === null
        ? translate('conta.motivo.semMedicao')
        : translate(index === 0 ? 'conta.motivo.maiorCapacidade' : 'conta.motivo.capacidade', { capacidade: formatCapacity(candidate.capacity, candidate.multiplier, options) })
    case 'subscription_first': {
      const billing = candidate.billingDeclared ?? candidate.billingDetected
      const conflicting =
        candidate.billingDeclared !== null &&
        candidate.billingDetected !== null &&
        candidate.billingDeclared !== candidate.billingDetected
      if (!conflicting && billing === 'assinatura') return translate('conta.motivo.assinaturaPrimeiro')
      if (!conflicting && billing === 'uso') return translate('conta.motivo.usoPorUltimo')
      return translate('conta.motivo.desconhecida')
    }
    default:
      return translate('conta.motivo.ordemManual', { posicao: ordinal })
  }
}

function candidateName(candidate: { label: string; providerId: string }): string {
  return `${candidate.label.trim() || translate('conta.semNomeMinusculo')} (${providerLabel(candidate.providerId)})`
}

/** "A cadeia vai usar: Trabalho (Codex) · 1ª apta na ordem manual." */
export function chainLaunchSummary(proposal: AccountSwitchProposal): string | null {
  const index = proposal.candidates.findIndex(
    (candidate) => candidate.accountId === proposal.recommendedAccountId,
  )
  if (index < 0) return null
  const candidate = proposal.candidates[index]
  return translate('conta.vaiUsar', { conta: candidateName(candidate), motivo: explainCandidateRank(proposal.strategy, candidate, index) })
}

/** Motivos de "nenhuma conta apta", um por conta. */
export function exclusionsText(reasons: readonly AccountChainExclusion[]): string {
  if (reasons.length === 0) return translate('conta.semHabilitadas')
  return reasons
    .map((reason) => `${candidateName(reason)}: ${ineligibilityText(reason.reason, reason.reasonText)}`)
    .join('; ')
}

const CONFIRM_ERROR_TEXT: Record<AccountChainConfirmErrorCode, string> = {
  get SUPERSEDED() { return translate('conta.confirmar.mudou') },
  get EXPIRED() { return translate('conta.confirmar.expirou') },
  get SOURCE_ACTIVE() { return translate('conta.confirmar.ativo') },
  get NOT_ELIGIBLE() { return translate('conta.confirmar.inapta') },
  get NOT_PENDING() { return translate('conta.confirmar.decidida') },
}

/** Texto de uma recusa do `confirm`; código desconhecido cai numa frase genérica. */
export function confirmErrorText(code: string | undefined, message?: string): string {
  if (code && code in CONFIRM_ERROR_TEXT) {
    return CONFIRM_ERROR_TEXT[code as AccountChainConfirmErrorCode]
  }
  return message?.trim() || translate('conta.confirmar.generico')
}

// ---------------------------------------------------------------------------
// Faixas do bloco e item fixo das notificações
// ---------------------------------------------------------------------------

export type TerminalChainBannerAction =
  | 'view-options'
  | 'not-a-limit'
  | 'pass-responsibility'
  | 'treat-as-limit'
  | 'ignore'
  | 'dismiss'
  | 'relogin'
  | 'go-to-successor'
  | 'switch-account'
  | 'allow-extra-usage'
  | 'keep-waiting'

export type TerminalChainBanner = {
  key: string
  tone: 'warning' | 'info'
  text: string
  actions: TerminalChainBannerAction[]
  proposalId: string | null
  detectionId: string | null
  accountId: string | null
  reasonClass: AccountFailureClass | null
  detectedAt: string | null
  successorNodeId: string | null
}

function capitalizeFirst(text: string): string {
  return text ? `${text[0].toUpperCase()}${text.slice(1)}` : text
}

function whereText(accountId: string | null, label: string | null): string {
  return accountId ? translate('conta.onde.daConta', { nome: label?.trim() || translate('conta.semNomeCurto') }) : translate('conta.onde.loginSistema')
}

/**
 * Faixas de um bloco (§8.1, §9.2), fora do botão da prévia: a proposta aberta,
 * a pergunta do uso extra, a última detecção e o "continuado em". Nenhuma delas
 * abre diálogo sozinha.
 */
export function buildTerminalChainBanners(params: {
  detection: AccountChainDetection | null
  proposal: AccountSwitchProposal | null
  successor: {
    nodeId: string
    label: string
    at: string | null
    reasonClass: AccountFailureClass | null
  } | null
  /** A conta do bloco, como a cadeia a vê agora. */
  member?: Pick<AccountChainMember, 'accountId' | 'label' | 'cooldown'> | null
  timeOptions?: TimeOptions
}): TerminalChainBanner[] {
  const time = params.timeOptions ?? {}
  const banners: TerminalChainBanner[] = []
  const { detection, proposal, member } = params

  if (member?.cooldown && awaitsExtraUsageAnswer(member.cooldown)) {
    banners.push({
      key: `uso-extra:${member.accountId}|${member.cooldown.detectedAt}`,
      tone: 'warning',
      text: translate('conta.faixa.usoExtra', { onde: whereText(member.accountId, member.label) }),
      actions: ['allow-extra-usage', 'keep-waiting'],
      proposalId: null,
      detectionId: null,
      accountId: member.accountId,
      reasonClass: 'limit',
      detectedAt: member.cooldown.detectedAt,
      successorNodeId: null,
    })
  }

  if (proposal) {
    const cooldown = formatCooldown(proposal.cooldown, time)
    banners.push({
      key: `proposta:${proposal.id}`,
      tone: 'warning',
      text: [
        translate('conta.faixa.falhaAs', { falha: capitalizeFirst(failureClassLabel(proposal.failureClass)), onde: whereText(proposal.from.accountId, proposal.from.label), hora: formatClockTime(proposal.detectedAt, time) }),
        cooldown,
        translate('conta.faixa.temProposta'),
      ]
        .filter(Boolean)
        .join(' · '),
      actions: proposal.failureClass === 'limit' ? ['view-options', 'not-a-limit'] : ['view-options'],
      proposalId: proposal.id,
      detectionId: null,
      accountId: proposal.from.accountId,
      reasonClass: proposal.failureClass,
      detectedAt: proposal.detectedAt,
      successorNodeId: null,
    })
  } else if (detection) {
    banners.push(detectionBanner(detection, time))
  }

  if (params.successor) {
    const at = params.successor.at ? translate('conta.faixa.as', { hora: formatClockTime(params.successor.at, time) }) : ''
    const why = params.successor.reasonClass
      ? translate('conta.faixa.por', { falha: failureClassLabel(params.successor.reasonClass) })
      : ''
    // Na troca antecipada o terminal antigo não parou: dizer "Parado" seria falso.
    const before =
      params.successor.reasonClass === 'threshold' ? translate('conta.faixa.limiar') : translate('conta.faixa.parado', { motivo: why })
    banners.push({
      key: `sucessor:${params.successor.nodeId}`,
      tone: 'info',
      text: translate('conta.faixa.continuado', { antes: before, bloco: params.successor.label.trim() || translate('conta.outroBloco'), quando: at }),
      actions: ['go-to-successor'],
      proposalId: null,
      detectionId: null,
      accountId: null,
      reasonClass: null,
      detectedAt: null,
      successorNodeId: params.successor.nodeId,
    })
  }

  return banners
}

function detectionBanner(detection: AccountChainDetection, time: TimeOptions): TerminalChainBanner {
  const at = formatClockTime(detection.detectedAt, time)
  const where = whereText(detection.accountId, detection.accountLabel)
  const base = {
    key: `deteccao:${detection.id}`,
    proposalId: detection.proposalId,
    detectionId: detection.id,
    accountId: detection.accountId,
    reasonClass: detection.failureClass,
    detectedAt: detection.detectedAt,
    successorNodeId: null,
  }

  if (detection.outcome === 'ambiguous') {
    return {
      ...base,
      tone: 'warning',
      text: translate('conta.faixa.possivel', { onde: where, hora: at }),
      actions: ['treat-as-limit', 'ignore'],
    }
  }
  if (detection.outcome === 'source_resumed') {
    return {
      ...base,
      tone: 'info',
      text: translate('conta.faixa.voltou'),
      actions: ['dismiss'],
    }
  }
  if (detection.outcome === 'declined_again') {
    // Limite já recusado com "Agora não": avisa sem proposta; a troca sai só a pedido.
    const cooldown = formatCooldown(detection.cooldown, time)
    const declined = detection.declinedAt
      ? translate('conta.faixa.recusouAs', { hora: formatClockTime(detection.declinedAt, time) })
      : translate('conta.faixa.recusou')
    return {
      ...base,
      tone: 'info',
      text: `${translate('conta.faixa.deNovo', { falha: capitalizeFirst(failureClassLabel(detection.failureClass)), onde: where, hora: at })}${cooldown ? ` · ${cooldown}` : ''} · ${declined}`,
      actions: ['switch-account', 'dismiss'],
    }
  }
  if (detection.outcome === 'informational') {
    return {
      ...base,
      tone: 'info',
      text:
        detection.failureClass === 'limit' && detection.scope === 'model'
          ? translate('conta.faixa.limiteModelo', { hora: at })
          : translate('conta.faixa.naoResolve', { falha: capitalizeFirst(failureClassLabel(detection.failureClass)), hora: at }),
      actions: ['dismiss'],
    }
  }

  const cooldown = formatCooldown(detection.cooldown, time)
  const context =
    detection.outcome === 'no_candidate'
      ? translate('conta.faixa.semApta', { motivos: exclusionsText(detection.exclusions) })
      : !detection.accountId
        ? translate('conta.faixa.soAviso')
        : detection.accountMode === 'chain'
          ? translate('conta.faixa.semProposta')
          : translate('conta.faixa.blocoFixo')
  const prefix = detection.postSwitchFailure ? translate('conta.faixa.destinoFalhou') : ''
  const text = `${prefix}${translate('conta.faixa.falhaAs', { falha: capitalizeFirst(failureClassLabel(detection.failureClass)), onde: where, hora: at })}${cooldown ? ` · ${cooldown}` : ''} · ${context}`
  const actions: TerminalChainBannerAction[] = []
  if (detection.failureClass === 'auth') actions.push('relogin')
  actions.push('pass-responsibility')
  if (detection.failureClass === 'limit' && detection.accountId && detection.cooldown) {
    actions.push('not-a-limit')
  }
  actions.push('dismiss')
  return { ...base, tone: 'warning', text, actions }
}

export type PendingProposalGroup = {
  key: string
  proposalIds: string[]
  /** Proposta aberta ao clicar em "Ver opções" (a mais antiga do grupo). */
  firstProposalId: string
  text: string
}

/**
 * Item fixo das notificações (§8.1): propostas pendentes agrupadas pela
 * mesma detecção da mesma conta — "Conta Pessoal (Codex) bateu o limite em 3
 * blocos". Propostas `launch` são da abertura em curso e não entram.
 */
export function groupPendingProposals(
  proposals: readonly AccountSwitchProposal[],
): PendingProposalGroup[] {
  const groups = new Map<string, AccountSwitchProposal[]>()
  for (const proposal of proposals) {
    if (proposal.kind !== 'continuation' || proposal.state !== 'proposed') continue
    const key = proposal.incidentKey ?? proposal.id
    groups.set(key, [...(groups.get(key) ?? []), proposal])
  }
  return [...groups.entries()].map(([key, items]) => {
    const sorted = [...items].sort((a, b) => a.proposedAt.localeCompare(b.proposedAt))
    const first = sorted[0]
    const who = first.from.accountId
      ? translate('conta.grupo.conta', { nome: first.from.label?.trim() || translate('conta.semNomeCurto'), provedor: providerLabel(first.from.providerId) })
      : translate('conta.loginSistemaDe', { provedor: providerLabel(first.from.providerId) })
    const what =
      first.failureClass === 'billing'
        ? translate('conta.grupo.semCredito')
        : first.failureClass === 'auth'
          ? translate('conta.grupo.perdeuLogin')
          : translate('conta.grupo.limite')
    const where = translate(sorted.length === 1 ? 'conta.grupo.bloco.um' : 'conta.grupo.bloco.varios', { total: sorted.length })
    return {
      key,
      proposalIds: sorted.map((item) => item.id),
      firstProposalId: first.id,
      text: `${who} ${what} ${where}`,
    }
  })
}

export const BANNER_ACTION_LABELS: Record<TerminalChainBannerAction, string> = {
  get 'view-options'() { return translate('conta.acao.viewOptions') },
  get 'not-a-limit'() { return translate('conta.acao.notALimit') },
  get 'pass-responsibility'() { return translate('conta.acao.passResponsibility') },
  get 'treat-as-limit'() { return translate('conta.acao.treatAsLimit') },
  get ignore() { return translate('conta.acao.ignore') },
  get dismiss() { return translate('conta.acao.dismiss') },
  get relogin() { return translate('conta.acao.relogin') },
  get 'go-to-successor'() { return translate('conta.acao.goToSuccessor') },
  get 'switch-account'() { return translate('conta.acao.switchAccount') },
  get 'allow-extra-usage'() { return translate('conta.acao.allowExtraUsage') },
  get 'keep-waiting'() { return translate('conta.acao.keepWaiting') },
}
