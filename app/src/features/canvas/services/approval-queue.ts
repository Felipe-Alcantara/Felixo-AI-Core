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
  sessionApprovalLabel,
  sessionApprovalNotice,
} from '../../chat/services/provider-switch'
import type { ProviderSwitchRequest, ProviderSwitchRespondResult } from '../../chat/types'
import type { SessionActivity, SessionSnapshot } from '../terminal/terminal-session-api'
import { agentKindName } from './agent-permissions'
import type { AgentScheduleNotice } from './agent-schedule'
import { formatUsd } from './claude-api-conversation'
import type {
  AgentGrantNote,
  AgentKind,
  CanvasAgentInputRequest,
  CanvasAgentLaunchRequest,
  CanvasAgentLaunchTask,
  CanvasAgentQuestion,
  CanvasAgentScriptRequest,
  CanvasGithubRequest,
  CanvasRoutineRequest,
  CanvasSystemRequest,
} from '../types'
import { describeSendRequest, describeWriteRequest } from '../components/tools/canvas-write-agent-requests'
import { getLocale, translate } from '../../i18n/i18n-store'

export type ApprovalAction = {
  /** `accept`/`refuse`/`session` (decisão), `grant` (sempre permitir), `option:<índice>`/`dismiss` (pergunta) ou `open` (terminal). */
  id: string
  label: string
  tone: 'accept' | 'refuse' | 'neutral'
  /** Explicação curta da opção, quando o agente mandou uma. */
  hint?: string
}

export type ApprovalItem = {
  key: string
  source: 'decision' | 'question' | 'launch' | 'write' | 'script' | 'routine' | 'system' | 'github' | 'terminal' | 'schedule'
  /** Id do pedido no processo principal (decisionId ou id do arquivo de pedido); em `terminal`, o bloco. */
  requestId: string
  /** Só em `schedule`: o bloco que recebe o prompt. */
  nodeId?: string
  /** Só em `launch`: as tasks do pedido e a pasta do coordenador (onde os agentes abrem). */
  launch?: { tasks: CanvasAgentLaunchTask[]; cwd: string; acimaDoTeto?: true }
  /** Só em `write`: o pedido inteiro, que quem aceita um envio digita no terminal. */
  write?: CanvasAgentInputRequest
  /** O que "Sempre permitir" libera, quando dá para provar qual agente pediu. */
  grant?: { agente: AgentKind; acao: string }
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
  const names: Record<string, string> = { conversa: translate('agentes.aprov.conversa'), [ORCHESTRATOR_AGENT_ID]: translate('agentes.aprov.orquestrador') }
  const who = names[request.agentId] ?? translate('agentes.aprov.subAgente', { agentId: request.agentId })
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
        ? [{ id: 'session', label: sessionApprovalLabel(), tone: 'neutral' as const, hint: sessionApprovalNotice() }]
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
    origin: question.origem ? translate('agentes.aprov.perguntaEm', { origem: question.origem }) : translate('agentes.aprov.pergunta'),
    requestedAt: toMs(question.pedidoEm),
    timeoutNote: translate('agentes.aprov.esperaResposta'),
    actions: [
      ...question.opcoes.map((opcao, indice): ApprovalAction => ({
        id: `option:${indice}`,
        label: opcao.label,
        tone: 'neutral',
        hint: opcao.descricao,
      })),
      { id: 'dismiss', label: translate('agentes.aviso.dispensar'), tone: 'refuse' },
    ],
  }
}

const SCRIPT_LINHAS_VISIVEIS = 24

/** O alcance dito com todas as letras: quem aceita precisa saber onde o script vai rodar. */
function describeScriptScope(match: string[]): string {
  return match.some((padrao) => /^(\*|https?):\/\/\*\/\*$/.test(padrao)) ? translate('agentes.aprov.todasPaginas') : match.join(', ')
}

/** Rotina ou ajuste do sistema: o main já escreveu o texto e o rótulo do botão. */
function fromAppRequest(source: 'routine' | 'system', request: CanvasRoutineRequest): ApprovalItem {
  return {
    key: `${source}:${request.id}`,
    source,
    requestId: request.id,
    title: request.titulo,
    details: request.detalhes,
    origin: request.origem ? translate('agentes.aprov.agenteEm', { origem: request.origem }) : translate('agentes.acao.agente'),
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: translate('agentes.aprov.nadaMuda'),
    actions: [
      { id: 'accept', label: request.aceitar, tone: 'accept' },
      { id: 'refuse', label: translate('agentes.cartoes.recusar'), tone: 'refuse' },
    ],
  }
}

function fromScript(request: CanvasAgentScriptRequest): ApprovalItem {
  const linhas = request.codigo.split(/\r?\n/)
  return {
    key: `script:${request.id}`,
    source: 'script',
    requestId: request.id,
    title: translate('agentes.aprov.instalarScript', { nome: request.nome }),
    details: [
      translate('agentes.aprov.rodaEm', { describeScriptScope: describeScriptScope(request.match) }),
      request.mundo === 'pagina'
        ? translate('agentes.aprov.rodaDentro')
        : translate('agentes.aprov.rodaIsolado'),
      ...(request.noInicio ? [translate('agentes.aprov.rodaInicio')] : []),
      translate('agentes.aprov.codigo', { length: linhas.length }),
      ...linhas.slice(0, SCRIPT_LINHAS_VISIVEIS),
      ...(linhas.length > SCRIPT_LINHAS_VISIVEIS ? [translate('agentes.aprov.maisLinhas', { SCRIPT_LINHAS_VISIVEIS: linhas.length - SCRIPT_LINHAS_VISIVEIS })] : []),
    ],
    origin: request.origem ? translate('agentes.aprov.agenteEm', { origem: request.origem }) : translate('agentes.acao.agente'),
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: translate('agentes.aprov.nadaInstala'),
    actions: [
      { id: 'accept', label: translate('agentes.aprov.instalar'), tone: 'accept', hint: translate('agentes.aprov.ficaInstalado') },
      { id: 'refuse', label: translate('agentes.cartoes.recusar'), tone: 'refuse' },
    ],
  }
}

/** O botão "Sempre permitir" e o que ele libera; nada quando o app não pode provar qual agente pediu. */
function grantOf({ agente, liberado }: AgentGrantNote, acao: string): { grant?: ApprovalItem['grant']; actions: ApprovalAction[] } {
  if (!agente || liberado) return { actions: [] }
  const nome = agentKindName(agente)
  return {
    grant: { agente, acao },
    actions: [
      {
        id: 'grant',
        label: translate('semPerguntar.sempre', { agente: nome }),
        tone: 'neutral',
        hint: translate('semPerguntar.sempreDica', { agente: nome }),
      },
    ],
  }
}

/** Escrever numa nota ou digitar em outro terminal: o texto aparece inteiro, ninguém confirma o que não leu. */
function fromWrite(request: CanvasAgentInputRequest, nodes: Array<{ id: string; data?: { label?: unknown; text?: unknown } }>): ApprovalItem {
  const envio = request.acao === 'canvas-enviar'
  const { grant, actions } = grantOf(request, request.acao)
  return {
    key: `write:${request.id}`,
    source: 'write',
    requestId: request.id,
    write: request,
    grant,
    title: envio ? describeSendRequest(request, nodes) : describeWriteRequest(request, nodes),
    details: [],
    code: envio ? request.texto : request.conteudo || translate('escrita.vazio'),
    origin: request.origem ? translate('agentes.aprov.agenteEm', { origem: request.origem }) : translate('agentes.acao.agente'),
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: translate('agentes.aprov.nadaEscreve'),
    actions: [
      { id: 'accept', label: translate(envio ? 'escrita.aceitarEnviar' : 'escrita.aceitarEscrever'), tone: 'accept' },
      ...actions,
      { id: 'refuse', label: translate('agentes.cartoes.recusar'), tone: 'refuse' },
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
    title: translate('agentes.aprov.contaGithub', { conta }),
    details: [
      ...(request.contaLogin ? [] : [translate('agentes.aprov.contaInexistente')]),
      translate('agentes.aprov.pasta', { cwd: request.cwd }),
      translate('agentes.aprov.motivoLinha', { motivo: request.motivo || translate('agentes.aprov.semMotivo') }),
      ...(request.agente ? [translate('agentes.aprov.liberarVale')] : []),
    ],
    code: describeGithubCommand(request),
    origin: request.origem ? translate('agentes.aprov.agenteEm', { origem: request.origem }) : translate('agentes.acao.agente'),
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: translate('agentes.aprov.nadaRoda'),
    actions: [
      { id: 'accept', label: translate('agentes.aprov.aprovarAcao'), tone: 'accept', hint: translate('agentes.aprov.soEsteComando') },
      ...(request.agente
        ? [{ id: 'grant', label: translate('agentes.aprov.liberarAgente', { agente: agentKindName(request.agente) }), tone: 'neutral' as const, hint: translate('agentes.aprov.liberarDica') }]
        : []),
      { id: 'refuse', label: translate('agentes.cartoes.recusar'), tone: 'refuse' },
    ],
  }
}

function fromLaunch(request: CanvasAgentLaunchRequest, reportsCost: boolean): ApprovalItem {
  const count = request.tarefas.length
  const plural = count === 1 ? translate('agentes.aprov.agenteSingular') : translate('agentes.aprov.umAgente')
  const { gastoUsd = 0, tetoUsd = 0 } = request.custo ?? {}
  const acimaDoTeto = tetoUsd > 0 && gastoUsd >= tetoUsd
  const custo: string[] = []
  // No teto de custo a pergunta volta sempre, liberado ou não: "Sempre permitir" não a responderia.
  const { grant, actions } = acimaDoTeto ? { grant: undefined, actions: [] } : grantOf(request, request.acao)
  if (tetoUsd > 0) {
    const gasto = translate('agentes.aprov.informaram', { gastoUsd: formatUsd(gastoUsd), tetoUsd: formatUsd(tetoUsd) })
    if (acimaDoTeto) custo.push(translate('agentes.aprov.tetoAtingido', { gasto }))
    else if (reportsCost) custo.push(translate('agentes.aprov.teto', { gasto }))
    if (!reportsCost) custo.push(translate('agentes.aprov.semTeto'))
  }
  return {
    key: `launch:${request.id}`,
    source: 'launch',
    requestId: request.id,
    launch: { tasks: request.tarefas, cwd: request.origem, ...(acimaDoTeto ? { acimaDoTeto } : {}) },
    grant,
    title: translate('agentes.aprov.coordPede', { count, plural }),
    details: [...custo, ...request.tarefas.map((tarefa, indice) => `${indice + 1}. ${tarefa.titulo}`)],
    origin: request.origem ? translate('agentes.aprov.coordEm', { origem: request.origem }) : translate('agentes.aprov.coord'),
    requestedAt: toMs(request.pedidoEm),
    timeoutNote: translate('agentes.aprov.nadaAbre'),
    actions: [
      {
        id: 'accept',
        label: translate('agentes.aprov.abrirN', { count, plural, acimaDoTeto: acimaDoTeto ? translate('agentes.aprov.acimaTeto') : '' }),
        tone: 'accept',
        hint: translate('agentes.aprov.respeita'),
      },
      ...actions,
      { id: 'refuse', label: translate('agentes.cartoes.recusar'), tone: 'refuse' },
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
    title: translate('agentes.aprov.permissao'),
    details: [...(terminal.message ? [terminal.message] : []), translate('agentes.aprov.respostaNoTerminal')],
    origin: translate('agentes.aprov.agenteNome', { label: terminal.label }),
    requestedAt: terminal.since,
    timeoutNote: translate('agentes.aprov.continuaParado'),
    actions: [{ id: 'open', label: translate('agentes.aprov.irTerminal'), tone: 'neutral' }],
  }
}

function fromSchedule(notice: AgentScheduleNotice & { label?: string }): ApprovalItem {
  const slot = new Date(notice.slotAt).toLocaleString(getLocale(), {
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
    title: translate('agentes.aprov.rodarAgendado'),
    details: [notice.missed ? translate('agentes.aprov.horarioPerdido', { slot }) : translate('agentes.aprov.horario', { slot })],
    code: notice.prompt,
    origin: notice.label ? translate('agentes.aprov.agendamentoDe', { label: notice.label }) : translate('agentes.aprov.agendamentoSaiu'),
    requestedAt: notice.slotAt,
    timeoutNote: translate('agentes.aprov.nadaRodaCurto'),
    actions: [
      { id: 'accept', label: translate('agentes.aviso.rodar'), tone: 'accept', hint: translate('agentes.aprov.enviaTexto') },
      { id: 'refuse', label: translate('agentes.aviso.dispensar'), tone: 'neutral' },
    ],
  }
}

/** Por que o prompt agendado não pode ir agora; `null` quando pode. */
export function scheduleBlocker(activity: SessionActivity | undefined): string | null {
  if (!activity || activity === 'exited' || activity === 'error') {
    return translate('agentes.aprov.naoRodando')
  }
  if (activity === 'starting') return translate('agentes.aprov.subindo')
  if (activity === 'waiting_approval') {
    return translate('agentes.aprov.esperaNoTerminal')
  }
  return null
}

/** Tudo o que espera a pessoa, do pedido mais antigo ao mais novo. */
export function buildApprovalQueue(input: {
  decisions?: ProviderSwitchRequest[] | null
  questions?: CanvasAgentQuestion[] | null
  launches?: CanvasAgentLaunchRequest[] | null
  /** Escritas em nota e envios a terminal. */
  writes?: CanvasAgentInputRequest[] | null
  /** Blocos do canvas: dizem o nome da nota e do terminal de um pedido de escrita. */
  nodes?: Array<{ id: string; data?: { label?: unknown; text?: unknown } }>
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
    ...(input.writes ?? []).filter((pedido) => pedido.estado === 'pendente').map((pedido) => fromWrite(pedido, input.nodes ?? [])),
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
  /** Responde a escrita ou o envio; no envio aceito, também digita. */
  decideWrite: (request: CanvasAgentInputRequest, aceito: boolean) => Promise<{ error: string | null }>
  /** "Sempre permitir": o pedido segue sozinho em seguida (`useAutoAcceptGranted`). */
  grant: (grant: NonNullable<ApprovalItem['grant']>) => Promise<{ ok: boolean; message?: string }>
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
    return { ok: false, message: translate('agentes.aprov.acaoInexistente') }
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

  if (actionId === 'grant' && item.grant) {
    const result = await transport.grant(item.grant)
    return result.ok ? { ok: true } : { ok: false, message: result.message }
  }

  if (item.source === 'write' && item.write) {
    const { error } = await transport.decideWrite(item.write, actionId === 'accept')
    return error ? { ok: false, message: error } : { ok: true }
  }

  if (item.source === 'terminal') {
    transport.showTerminal(item.requestId)
    return { ok: true }
  }

  if (item.source === 'schedule') {
    if (actionId === 'refuse') {
      const result = await transport.dismissSchedule(item.requestId)
      return result.ok ? { ok: true } : { ok: false, message: result.message ?? translate('agentes.aprov.falhaDispensar') }
    }
    // Confirmar consome o aviso no main: só depois de saber que o terminal pode receber.
    const blocker = scheduleBlocker(transport.terminalActivity(item.nodeId ?? ''))
    if (blocker) return { ok: false, message: blocker }
    const result = await transport.confirmSchedule(item.requestId)
    if (!result.ok || !result.run) return { ok: false, message: result.message ?? translate('agentes.aprov.avisoNaoVale') }
    const sent = await transport.sendPrompt(result.run.nodeId, result.run.prompt)
    return sent ? { ok: true } : { ok: false, message: translate('agentes.aprov.textoNaoChegou') }
  }

  if (item.source === 'script') {
    const result = await transport.decideScript({ id: item.requestId, aceitar: actionId === 'accept' })
    return result.ok ? { ok: true } : { ok: false, message: result.message ?? translate('agentes.navegador.falhaDecidir') }
  }

  if (item.source === 'routine' || item.source === 'system') {
    const decide = item.source === 'routine' ? transport.decideRoutine : transport.decideSystem
    const result = await decide({ id: item.requestId, aceitar: actionId === 'accept' })
    return result.ok ? { ok: true } : { ok: false, message: result.message ?? translate('agentes.navegador.falhaDecidir') }
  }

  if (item.source === 'github') {
    const decisao = actionId === 'accept' ? 'aprovar' : actionId === 'grant' ? 'liberar' : 'recusar'
    const result = await transport.decideGithub({ id: item.requestId, decisao })
    return result.ok ? { ok: true } : { ok: false, message: result.message ?? translate('agentes.navegador.falhaDecidir') }
  }

  if (item.source === 'launch') {
    const result = await transport.decideLaunch({
      id: item.requestId,
      aceitar: actionId === 'accept',
      // O botão dizia "acima do teto": é a resposta da pessoa à pergunta do teto de custo.
      ...(actionId === 'accept' && item.launch?.acimaDoTeto ? { acimaDoTeto: true } : {}),
    })
    if (!result.ok) return { ok: false, message: result.message ?? translate('agentes.navegador.falhaDecidir') }
    const tasks = result.abrir ?? []
    if (actionId === 'accept' && tasks.length === 0) {
      // Teto, modo ou pedido vencido: o main recusou e o motivo explica.
      return { ok: false, message: result.message ?? translate('agentes.aprov.nenhumAberto') }
    }
    return { ok: true, ...(tasks.length > 0 ? { opened: { tasks, cwd: item.launch?.cwd ?? '' } } : {}) }
  }

  const indice = actionId === 'dismiss' ? null : Number(actionId.slice('option:'.length))
  const result = await transport.answerQuestion({ id: item.requestId, indice })
  return result.ok ? { ok: true } : { ok: false, message: result.message ?? translate('agentes.pergunta.falhaResponder') }
}
