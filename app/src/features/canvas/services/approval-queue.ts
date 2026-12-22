// Fila única de aprovações pendentes dos agentes. Funções puras: junta o que
// já existe (pedidos de decisão do orquestrador/CLIs, perguntas de agente,
// permissões anunciadas pelo terminal e avisos do agendador) num só modelo de
// visão. Quem decide continua sendo o processo principal (ou o próprio
// terminal); aqui só se ordena, se descreve e se encaminha a resposta.
import {
  describeProviderSwitchError,
  formatProviderLabel,
  formatProviderSwitchActions,
  formatProviderSwitchDetails,
  formatProviderSwitchTimeoutNote,
  formatProviderSwitchTitle,
  ORCHESTRATOR_AGENT_ID,
  SESSION_APPROVAL_LABEL,
  SESSION_APPROVAL_NOTICE,
} from '../../chat/services/provider-switch'
import type { ProviderSwitchRequest, ProviderSwitchRespondResult } from '../../chat/types'
import type { SessionActivity, SessionSnapshot } from '../terminal/terminal-session-api'
import type { AgentScheduleNotice } from './agent-schedule'
import { formatUsd } from './claude-api-conversation'
import type {
  CanvasAgentLaunchRequest,
  CanvasAgentLaunchTask,
  CanvasAgentQuestion,
  CanvasAgentScriptRequest,
  CanvasGithubRequest,
  CanvasRoutineRequest,
  CanvasSystemRequest,
} from '../types'

export type ApprovalAction = {
  /** `accept`/`refuse`/`session` (decisão), `option:<índice>`/`dismiss` (pergunta) ou `open` (terminal). */
  id: string
  label: string
  tone: 'accept' | 'refuse' | 'neutral'
  /** Explicação curta da opção, quando o agente mandou uma. */
  hint?: string
}

export type ApprovalItem = {
  key: string
  source: 'decision' | 'question' | 'launch' | 'script' | 'routine' | 'system' | 'github' | 'terminal' | 'schedule'
  /** Id do pedido no processo principal (decisionId ou id do arquivo de pedido); em `terminal`, o bloco. */
  requestId: string
  /** Só em `schedule`: o bloco que recebe o prompt. */
  nodeId?: string
  /** Só em `launch`: as tasks do pedido e a pasta do coordenador (onde os agentes abrem). */
  launch?: { tasks: CanvasAgentLaunchTask[]; cwd: string; acimaDoTeto?: true }
  title: string
  details: string[]
  /** Texto literal (um comando) mostrado à parte, em fonte monoespaçada. */
  code?: string
  origin: string
  requestedAt: number
  /** O que acontece se ninguém responder. */
  timeoutNote: string
  actions: ApprovalAction[]
}

function toMs(iso: string | undefined) {
  const ms = Date.parse(iso ?? '')
  return Number.isNaN(ms) ? 0 : ms
}

function describeDecisionOrigin(request: ProviderSwitchRequest) {
  const names: Record<string, string> = { conversa: 'Conversa', [ORCHESTRATOR_AGENT_ID]: 'Orquestrador' }
  const who = names[request.agentId] ?? `Sub-agente ${request.agentId}`
  return `${who} (${formatProviderLabel(request.toCliType)})`
}

function fromDecision(request: ProviderSwitchRequest): ApprovalItem {
  const labels = formatProviderSwitchActions(request)
  return {
    key: `decision:${request.decisionId}`,
    source: 'decision',
    requestId: request.decisionId,
    title: formatProviderSwitchTitle(request),
    details: formatProviderSwitchDetails(request),
    origin: describeDecisionOrigin(request),
    requestedAt: toMs(request.requestedAt),
    timeoutNote: formatProviderSwitchTimeoutNote(request),
    actions: [
      { id: 'accept', label: labels.accept, tone: 'accept' },
      { id: 'refuse', label: labels.refuse, tone: 'refuse' },
      ...(request.allowsSession
        ? [{ id: 'session', label: SESSION_APPROVAL_LABEL, tone: 'neutral' as const, hint: SESSION_APPROVAL_NOTICE }]
        : []),
    ],
  }
}

function fromQuestion(question: CanvasAgentQuestion): ApprovalItem {
  return {
    key: `question:${question.id}`,
    source: 'question',
    requestId: question.id,
    title: question.pergunta,
    details: [],
    origin: question.origem ? `Pergunta de um agente em ${question.origem}` : 'Pergunta de um agente',
    requestedAt: toMs(question.pedidoEm),
    timeoutNote: 'sem resposta, o agente continua esperando.',
    actions: [
      ...question.opcoes.map((opcao, indice): ApprovalAction => ({
        id: `option:${indice}`,
        label: opcao.label,
        tone: 'neutral',
        hint: opcao.descricao,
      })),
      { id: 'dismiss', label: 'Dispensar', tone: 'refuse' },
    ],
  }
}

const SCRIPT_LINHAS_VISIVEIS = 24

/** O alcance dito com todas as letras: quem aceita precisa saber onde o script vai rodar. */
function describeScriptScope(match: string[]): string {
  return match.some((padrao) => /^(\*|https?):\/\/\*\/\*$/.test(padrao)) ? 'TODAS as páginas web' : match.join(', ')
}

/** Rotina ou ajuste do sistema: o main já escreveu o texto e o rótulo do botão. */
function fromAppRequest(source: 'routine' | 'system', request: CanvasRoutineRequest): ApprovalItem {
  return {
    key: `${source}:${request.id}`,
    source,
    requestId: request.id,
    title: request.titulo,
    details: request.detalhes,
    origin: request.origem ? `Agente em ${request.origem}` : 'Agente',
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: 'nada muda no computador.',
    actions: [
      { id: 'accept', label: request.aceitar, tone: 'accept' },
      { id: 'refuse', label: 'Recusar', tone: 'refuse' },
    ],
  }
}

function fromScript(request: CanvasAgentScriptRequest): ApprovalItem {
  const linhas = request.codigo.split(/\r?\n/)
  return {
    key: `script:${request.id}`,
    source: 'script',
    requestId: request.id,
    title: `Um agente quer instalar o script "${request.nome}" nas páginas web`,
    details: [
      `Roda em: ${describeScriptScope(request.match)}`,
      request.mundo === 'pagina'
        ? 'Roda DENTRO da página (pode ler e mudar tudo o que ela faz, inclusive o que estiver logado).'
        : 'Roda isolado da página (mexe no que se vê, não nas variáveis dela).',
      ...(request.noInicio ? ['Roda no início da carga, antes do código da própria página.'] : []),
      `Código (${linhas.length} linha(s)):`,
      ...linhas.slice(0, SCRIPT_LINHAS_VISIVEIS),
      ...(linhas.length > SCRIPT_LINHAS_VISIVEIS ? [`… mais ${linhas.length - SCRIPT_LINHAS_VISIVEIS} linha(s)`] : []),
    ],
    origin: request.origem ? `Agente em ${request.origem}` : 'Agente',
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: 'sem resposta, nada é instalado e o agente continua esperando.',
    actions: [
      { id: 'accept', label: 'Instalar o script', tone: 'accept', hint: 'Fica instalado até você removê-lo e roda em toda página que casar com o alcance acima.' },
      { id: 'refuse', label: 'Recusar', tone: 'refuse' },
    ],
  }
}

const GITHUB_COMANDO_MAX = 600

/** O comando como a pessoa o leria, sem deixar um argumento enorme tomar a tela. */
function describeGithubCommand(request: CanvasGithubRequest): string {
  const texto = [request.executavel, ...request.args].join(' ')
  return texto.length > GITHUB_COMANDO_MAX ? `${texto.slice(0, GITHUB_COMANDO_MAX)}…` : texto
}

function fromGithub(request: CanvasGithubRequest): ApprovalItem {
  const conta = request.contaLogin ?? request.conta
  return {
    key: `github:${request.id}`,
    source: 'github',
    requestId: request.id,
    title: `Pedido para usar a conta do GitHub «${conta}»`,
    details: [
      ...(request.contaLogin ? [] : ['Essa conta não existe nas Configurações → GitHub: o pedido vai falhar se for aprovado.']),
      `Pasta: ${request.cwd}`,
      `Motivo: ${request.motivo || '(sem motivo)'}`,
      ...(request.terminalId ? ['Liberar vale só para esta conta e só até o terminal do agente fechar.'] : []),
    ],
    code: describeGithubCommand(request),
    origin: request.origem ? `Agente em ${request.origem}` : 'Agente',
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: 'sem resposta, nada roda e o agente continua esperando.',
    actions: [
      { id: 'accept', label: 'Aprovar esta ação', tone: 'accept', hint: 'Roda só este comando com a conta pedida; o terminal do agente não recebe a conta, só o resultado.' },
      ...(request.terminalId
        ? [{ id: 'grant', label: 'Liberar o agente para usar a conta', tone: 'neutral' as const, hint: 'Este e os próximos pedidos deste agente para esta conta rodam sem perguntar, até o terminal dele fechar.' }]
        : []),
      { id: 'refuse', label: 'Recusar', tone: 'refuse' },
    ],
  }
}

function fromLaunch(request: CanvasAgentLaunchRequest, reportsCost: boolean): ApprovalItem {
  const count = request.tarefas.length
  const plural = count === 1 ? 'agente' : 'agentes'
  const { gastoUsd = 0, tetoUsd = 0 } = request.custo ?? {}
  const acimaDoTeto = tetoUsd > 0 && gastoUsd >= tetoUsd
  const custo: string[] = []
  if (tetoUsd > 0) {
    const gasto = `os agentes abertos informaram ${formatUsd(gastoUsd)} de ${formatUsd(tetoUsd)}.`
    if (acimaDoTeto) custo.push(`Teto de custo atingido: ${gasto}`)
    else if (reportsCost) custo.push(`Teto de custo: ${gasto}`)
    if (!reportsCost) custo.push('Sem teto de custo para estes agentes: só o Claude Code informa o custo.')
  }
  return {
    key: `launch:${request.id}`,
    source: 'launch',
    requestId: request.id,
    launch: { tasks: request.tarefas, cwd: request.origem, ...(acimaDoTeto ? { acimaDoTeto } : {}) },
    title: `Um coordenador pede ${count} ${plural}, um por task`,
    details: [...custo, ...request.tarefas.map((tarefa, indice) => `${indice + 1}. ${tarefa.titulo}`)],
    origin: request.origem ? `Coordenador em ${request.origem}` : 'Coordenador',
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: 'sem resposta, nada abre e o coordenador continua esperando.',
    actions: [
      {
        id: 'accept',
        label: `Abrir ${count} ${plural}${acimaDoTeto ? ' acima do teto' : ''}`,
        tone: 'accept',
        hint: 'Respeita "Agentes por rodada" e "Agentes no total" do orquestrador.',
      },
      { id: 'refuse', label: 'Recusar', tone: 'refuse' },
    ],
  }
}

/** Terminal parado num pedido de permissão que a própria CLI anunciou (OSC 7501). */
export type ApprovalBlockedTerminal = { nodeId: string; since: number; message?: string }

/**
 * Só o que a CLI anuncia como permissão (`blockKind` só vem do OSC 7501): a
 * leitura da tela não sabe separar permissão de outra pergunta.
 */
export function selectPermissionBlocked(snapshots: Record<string, SessionSnapshot>): ApprovalBlockedTerminal[] {
  return Object.entries(snapshots).flatMap(([nodeId, snapshot]) =>
    snapshot.activity === 'waiting_approval' && snapshot.blockKind === 'permission'
      ? [{ nodeId, since: snapshot.blockedAt ?? 0, message: snapshot.blockMessage }]
      : [],
  )
}

export function sameBlockedTerminals(previous: ApprovalBlockedTerminal[], next: ApprovalBlockedTerminal[]) {
  return (
    previous.length === next.length &&
    previous.every((item, index) => {
      const other = next[index]
      return item.nodeId === other.nodeId && item.since === other.since && item.message === other.message
    })
  )
}

function fromTerminal(terminal: ApprovalBlockedTerminal & { label: string }): ApprovalItem {
  return {
    key: `terminal:${terminal.nodeId}`,
    source: 'terminal',
    requestId: terminal.nodeId,
    title: 'Permissão pedida no terminal',
    details: [...(terminal.message ? [terminal.message] : []), 'A resposta é dada na tela do próprio terminal.'],
    origin: `Agente ${terminal.label}`,
    requestedAt: terminal.since,
    timeoutNote: 'o agente continua parado no terminal.',
    actions: [{ id: 'open', label: 'Ir ao terminal', tone: 'neutral' }],
  }
}

function fromSchedule(notice: AgentScheduleNotice & { label?: string }): ApprovalItem {
  const slot = new Date(notice.slotAt).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  return {
    key: `schedule:${notice.id}`,
    source: 'schedule',
    requestId: notice.id,
    nodeId: notice.nodeId,
    title: 'Rodar o pedido agendado?',
    details: [notice.missed ? `Horário: ${slot} (passou com o app fechado).` : `Horário: ${slot}.`],
    code: notice.prompt,
    origin: notice.label ? `Agendamento do agente ${notice.label}` : 'Agendamento de um agente que saiu do canvas',
    requestedAt: notice.slotAt,
    timeoutNote: 'nada roda.',
    actions: [
      { id: 'accept', label: 'Rodar', tone: 'accept', hint: 'Envia este texto, com Enter, ao terminal do agente.' },
      { id: 'refuse', label: 'Dispensar', tone: 'neutral' },
    ],
  }
}

/** Por que o prompt agendado não pode ir agora; `null` quando pode. */
export function scheduleBlocker(activity: SessionActivity | undefined): string | null {
  if (!activity || activity === 'exited' || activity === 'error') {
    return 'O terminal deste agente não está rodando. Abra o terminal e clique em Rodar de novo.'
  }
  if (activity === 'starting') return 'O agente ainda está subindo. Clique em Rodar de novo em instantes.'
  if (activity === 'waiting_approval') {
    return 'O agente espera uma resposta no terminal. Responda lá antes de rodar, senão o texto vira a resposta.'
  }
  return null
}

/** Tudo o que espera a pessoa, do pedido mais antigo ao mais novo. */
export function buildApprovalQueue(input: {
  decisions?: ProviderSwitchRequest[] | null
  questions?: CanvasAgentQuestion[] | null
  launches?: CanvasAgentLaunchRequest[] | null
  /** Se a CLI que os pedidos vão abrir informa custo (ver `orchestratedAgentReportsCost`). */
  agentReportsCost?: boolean
  scripts?: CanvasAgentScriptRequest[] | null
  routines?: CanvasRoutineRequest[] | null
  systemChanges?: CanvasSystemRequest[] | null
  github?: CanvasGithubRequest[] | null
  terminals?: Array<ApprovalBlockedTerminal & { label: string }> | null
  schedules?: Array<AgentScheduleNotice & { label?: string }> | null
}): ApprovalItem[] {
  const items = [
    ...(input.decisions ?? []).map(fromDecision),
    ...(input.questions ?? []).filter((question) => question.estado === 'pendente').map(fromQuestion),
    ...(input.launches ?? [])
      .filter((launch) => launch.estado === 'pendente')
      .map((launch) => fromLaunch(launch, input.agentReportsCost !== false)),
    ...(input.scripts ?? []).filter((script) => script.estado === 'pendente').map(fromScript),
    ...(input.routines ?? []).map((request) => fromAppRequest('routine', request)),
    ...(input.systemChanges ?? []).map((request) => fromAppRequest('system', request)),
    ...(input.github ?? []).filter((pedido) => pedido.estado === 'pendente').map(fromGithub),
    ...(input.terminals ?? []).map(fromTerminal),
    ...(input.schedules ?? []).map(fromSchedule),
  ]
  return items.sort((left, right) => left.requestedAt - right.requestedAt)
}

export type ApprovalTransport = {
  respondDecision: (params: {
    decisionId: string
    accept: boolean
    reason?: string
    forSession?: boolean
  }) => Promise<ProviderSwitchRespondResult>
  answerQuestion: (params: { id: string; indice: number | null }) => Promise<{ ok: boolean; message?: string }>
  decideScript: (params: { id: string; aceitar: boolean }) => Promise<{ ok: boolean; message?: string }>
  decideRoutine: (params: { id: string; aceitar: boolean }) => Promise<{ ok: boolean; message?: string }>
  decideSystem: (params: { id: string; aceitar: boolean }) => Promise<{ ok: boolean; message?: string }>
  decideGithub: (params: { id: string; decisao: 'aprovar' | 'liberar' | 'recusar' }) => Promise<{ ok: boolean; message?: string }>
  decideLaunch: (params: { id: string; aceitar: boolean; acimaDoTeto?: boolean }) => Promise<{
    ok: boolean
    message?: string
    abrir?: CanvasAgentLaunchTask[]
  }>
  showTerminal: (nodeId: string) => void
  terminalActivity: (nodeId: string) => SessionActivity | undefined
  confirmSchedule: (noticeId: string) => Promise<{
    ok: boolean
    message?: string
    run?: { nodeId: string; prompt: string } | null
  }>
  dismissSchedule: (noticeId: string) => Promise<{ ok: boolean; message?: string }>
  /** `false` quando o texto não chegou ao terminal. */
  sendPrompt: (nodeId: string, prompt: string) => Promise<boolean>
}

export type ApprovalActionResult = {
  ok: boolean
  message?: string
  stale?: boolean
  /** `launch` aceito: as tasks que o main autorizou abrir (já cortadas pelos tetos). */
  opened?: { tasks: CanvasAgentLaunchTask[]; cwd: string }
}

/** Encaminha o clique ao mesmo IPC que o chat e o diálogo de pergunta já usam. */
export async function runApprovalAction(
  item: ApprovalItem,
  actionId: string,
  transport: ApprovalTransport,
  /** Motivo escrito pela pessoa; só vai numa recusa de `decision`. */
  reason = '',
): Promise<ApprovalActionResult> {
  if (!item.actions.some((action) => action.id === actionId)) {
    return { ok: false, message: 'Essa ação não existe para este pedido.' }
  }

  if (item.source === 'decision') {
    const forSession = actionId === 'session'
    const accept = actionId === 'accept' || forSession
    const refusalReason = accept ? '' : reason.trim()
    const result = await transport.respondDecision({
      decisionId: item.requestId,
      accept,
      ...(forSession ? { forSession } : {}),
      ...(refusalReason ? { reason: refusalReason } : {}),
    })
    if (result.ok) return { ok: true }
    // O main já não tem o pedido: só resta tirá-lo da fila.
    const stale = result.code === 'DECISION_NOT_PENDING' || result.code === 'RUN_FINISHED'
    return { ok: false, message: describeProviderSwitchError(result), stale }
  }

  if (item.source === 'terminal') {
    transport.showTerminal(item.requestId)
    return { ok: true }
  }

  if (item.source === 'schedule') {
    if (actionId === 'refuse') {
      const result = await transport.dismissSchedule(item.requestId)
      return result.ok ? { ok: true } : { ok: false, message: result.message ?? 'Não foi possível dispensar o aviso.' }
    }
    // Confirmar consome o aviso no main: só depois de saber que o terminal pode receber.
    const blocker = scheduleBlocker(transport.terminalActivity(item.nodeId ?? ''))
    if (blocker) return { ok: false, message: blocker }
    const result = await transport.confirmSchedule(item.requestId)
    if (!result.ok || !result.run) return { ok: false, message: result.message ?? 'Este aviso não vale mais.' }
    const sent = await transport.sendPrompt(result.run.nodeId, result.run.prompt)
    return sent ? { ok: true } : { ok: false, message: 'O texto agendado não chegou ao terminal.' }
  }

  if (item.source === 'script') {
    const result = await transport.decideScript({ id: item.requestId, aceitar: actionId === 'accept' })
    return result.ok ? { ok: true } : { ok: false, message: result.message ?? 'Não foi possível decidir o pedido.' }
  }

  if (item.source === 'routine' || item.source === 'system') {
    const decide = item.source === 'routine' ? transport.decideRoutine : transport.decideSystem
    const result = await decide({ id: item.requestId, aceitar: actionId === 'accept' })
    return result.ok ? { ok: true } : { ok: false, message: result.message ?? 'Não foi possível decidir o pedido.' }
  }

  if (item.source === 'github') {
    const decisao = actionId === 'accept' ? 'aprovar' : actionId === 'grant' ? 'liberar' : 'recusar'
    const result = await transport.decideGithub({ id: item.requestId, decisao })
    return result.ok ? { ok: true } : { ok: false, message: result.message ?? 'Não foi possível decidir o pedido.' }
  }

  if (item.source === 'launch') {
    const result = await transport.decideLaunch({
      id: item.requestId,
      aceitar: actionId === 'accept',
      // O botão dizia "acima do teto": é a resposta da pessoa à pergunta do teto de custo.
      ...(actionId === 'accept' && item.launch?.acimaDoTeto ? { acimaDoTeto: true } : {}),
    })
    if (!result.ok) return { ok: false, message: result.message ?? 'Não foi possível decidir o pedido.' }
    const tasks = result.abrir ?? []
    if (actionId === 'accept' && tasks.length === 0) {
      // Teto, modo ou pedido vencido: o main recusou e o motivo explica.
      return { ok: false, message: result.message ?? 'Nenhum agente pôde ser aberto.' }
    }
    return { ok: true, ...(tasks.length > 0 ? { opened: { tasks, cwd: item.launch?.cwd ?? '' } } : {}) }
  }

  const indice = actionId === 'dismiss' ? null : Number(actionId.slice('option:'.length))
  const result = await transport.answerQuestion({ id: item.requestId, indice })
  return result.ok ? { ok: true } : { ok: false, message: result.message ?? 'Não foi possível responder.' }
}
