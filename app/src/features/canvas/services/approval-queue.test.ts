import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { ApprovalPanelView } from '../components/ApprovalPanel'
import { applyProviderSwitchEvent } from '../../chat/services/provider-switch'
import type { ProviderSwitchRequest } from '../../chat/types'
import type { CanvasAgentInputRequest, CanvasAgentLaunchRequest, CanvasAgentQuestion, CanvasAgentScriptRequest, CanvasGithubRequest } from '../types'
import {
  buildApprovalQueue,
  runApprovalAction,
  sameBlockedTerminals,
  scheduleBlocker,
  selectPermissionBlocked,
  type ApprovalTransport,
} from './approval-queue'

function decision(overrides: Partial<ProviderSwitchRequest>): ProviderSwitchRequest {
  return {
    decisionId: 'd1',
    kind: 'permission',
    runId: 'r1',
    agentId: 'conversa',
    parentThreadId: 't1',
    sessionId: 's1',
    fromCliType: 'codex-app-server',
    toCliType: 'codex-app-server',
    toModelId: null,
    toModelName: null,
    permissionDetail: 'npm publish',
    rule: 'cli-permission',
    reason: 'Rodar comando',
    requestedAt: '2026-11-18T14:00:00.000Z',
    expiresAt: '2026-11-18T14:10:00.000Z',
    ...overrides,
  }
}

function question(overrides: Partial<CanvasAgentQuestion> = {}): CanvasAgentQuestion {
  return {
    id: 'q1',
    acao: 'perguntar',
    pergunta: 'Qual branch?',
    opcoes: [{ label: 'main' }, { label: 'dev', descricao: 'só homologação' }],
    estado: 'pendente',
    pedidoEm: '2026-11-18T14:05:00.000Z',
    origem: 'Agente B',
    ...overrides,
  }
}

const transport = (): ApprovalTransport => ({
  respondDecision: vi.fn().mockResolvedValue({ ok: true }),
  answerQuestion: vi.fn().mockResolvedValue({ ok: true }),
  decideLaunch: vi.fn().mockResolvedValue({ ok: true, abrir: [] }),
  decideScript: vi.fn().mockResolvedValue({ ok: true }),
  decideGithub: vi.fn().mockResolvedValue({ ok: true }),
  decideRoutine: vi.fn().mockResolvedValue({ ok: true }),
  decideSystem: vi.fn().mockResolvedValue({ ok: true }),
  showTerminal: vi.fn(),
  terminalActivity: vi.fn().mockReturnValue('idle'),
  confirmSchedule: vi.fn().mockResolvedValue({ ok: true, run: { nodeId: 'n2', prompt: 'Resuma o dia' } }),
  dismissSchedule: vi.fn().mockResolvedValue({ ok: true }),
  sendPrompt: vi.fn().mockResolvedValue(true),
  decideWrite: vi.fn().mockResolvedValue({ error: null }),
  grant: vi.fn().mockResolvedValue({ ok: true }),
})

function script(overrides: Partial<CanvasAgentScriptRequest> = {}): CanvasAgentScriptRequest {
  return {
    id: 's1',
    acao: 'pagina-script',
    operacao: 'registrar',
    nome: 'Esconder banner',
    match: ['https://*.exemplo.com/*'],
    mundo: 'pagina',
    codigo: "GM_addStyle('.banner{display:none}')\ndocument.title = 'x'",
    estado: 'pendente',
    pedidoEm: '2026-11-18T14:20:00.000Z',
    origem: 'P:/projeto',
    ...overrides,
  }
}

function launch(overrides: Partial<CanvasAgentLaunchRequest> = {}): CanvasAgentLaunchRequest {
  return {
    id: 'l1',
    acao: 'abrir-agentes',
    tarefas: [{ titulo: 'Task A' }, { titulo: 'Task B', contexto: 'detalhe' }, { titulo: 'Task C' }],
    estado: 'pendente',
    pedidoEm: '2026-11-18T14:10:00.000Z',
    origem: 'P:/projeto',
    ...overrides,
  }
}

describe('fila de aprovações pendentes', () => {
  const dois = [
    decision({ decisionId: 'd2', agentId: 'sub-2', kind: 'cost', spentUsd: 5, capUsd: 5, requestedAt: '2026-11-18T14:02:00.000Z' }),
    decision({ decisionId: 'd1' }),
  ]

  it('junta decisões e perguntas de agentes diferentes, do mais antigo ao mais novo, sem as já respondidas', () => {
    const items = buildApprovalQueue({
      decisions: dois,
      questions: [question(), question({ id: 'q0', estado: 'aceito' })],
    })

    expect(items.map((item) => item.key)).toEqual(['decision:d1', 'decision:d2', 'question:q1'])
    expect(items[0].title).toBe('Permitir? Rodar comando')
    expect(items[1].title).toBe('Continuar acima do teto de custo?')
    expect(items[2].actions.map((action) => action.label)).toEqual(['main', 'dev', 'Dispensar'])
  })

  it('a troca de conta do orquestrador não aparece como sub-agente', () => {
    const [item] = buildApprovalQueue({
      decisions: [decision({ kind: 'account', agentId: 'orquestrador', toCliType: 'claude' })],
      questions: [],
    })
    expect(item.origin).toBe('Orquestrador (Claude)')
  })

  it('o painel mostra os dois pedidos simultâneos com os botões de cada um', () => {
    const items = buildApprovalQueue({ decisions: dois, questions: [] })
    const html = renderToStaticMarkup(
      createElement(ApprovalPanelView, { items, open: true, busyKey: null, error: null, onToggle() {}, onAct() {} }),
    )

    expect(html).toContain('2 aprovações pendentes')
    expect(html).toContain('Permitir? Rodar comando')
    expect(html).toContain('Continuar acima do teto de custo?')
    expect(html).toContain('Sub-agente sub-2')
    expect(html).toContain('Permitir')
    expect(html).toContain('Negar')
    expect(html).toContain('lembrete às 12h e 18h')
  })

  it('fechado, mostra só a contagem; sem pedidos, não renderiza nada', () => {
    const items = buildApprovalQueue({ decisions: dois })
    const fechado = renderToStaticMarkup(
      createElement(ApprovalPanelView, { items, open: false, busyKey: null, error: null, onToggle() {}, onAct() {} }),
    )
    expect(fechado).toContain('2 aprovações pendentes')
    expect(fechado).not.toContain('Negar')

    const vazio = renderToStaticMarkup(
      createElement(ApprovalPanelView, { items: [], open: true, busyKey: null, error: null, onToggle() {}, onAct() {} }),
    )
    expect(vazio).toBe('')
  })

  it('resolver um pedido tira só ele da fila; o outro segue esperando', async () => {
    const t = transport()
    const items = buildApprovalQueue({ decisions: dois, questions: [question()] })
    const permissao = items.find((item) => item.key === 'decision:d1')!

    expect(await runApprovalAction(permissao, 'refuse', t)).toEqual({ ok: true })
    expect(t.respondDecision).toHaveBeenCalledWith({ decisionId: 'd1', accept: false })

    // O main avisa pelo stream que d1 foi resolvido: a fila perde só d1.
    const restante = applyProviderSwitchEvent(dois, {
      type: 'provider_switch_resolved',
      decisionId: 'd1',
      agentId: 'conversa',
      outcome: 'refused',
      message: 'Permissão negada.',
      sessionId: 's1',
    })
    expect(buildApprovalQueue({ decisions: restante, questions: [question()] }).map((item) => item.key)).toEqual([
      'decision:d2',
      'question:q1',
    ])
  })

  it('responde pergunta pelo índice da opção e dispensa com índice nulo', async () => {
    const t = transport()
    const [pergunta] = buildApprovalQueue({ questions: [question()] })

    await runApprovalAction(pergunta, 'option:1', t)
    expect(t.answerQuestion).toHaveBeenLastCalledWith({ id: 'q1', indice: 1 })
    await runApprovalAction(pergunta, 'dismiss', t)
    expect(t.answerQuestion).toHaveBeenLastCalledWith({ id: 'q1', indice: null })
  })

  it('ação inexistente não chega ao IPC; pedido que o main não tem mais vira "stale"', async () => {
    const t = transport()
    const [permissao] = buildApprovalQueue({ decisions: [decision({})] })

    await runApprovalAction(permissao, 'refuse', t, '  arriscado demais  ')
    expect(t.respondDecision).toHaveBeenLastCalledWith({ decisionId: 'd1', accept: false, reason: 'arriscado demais' })
    await runApprovalAction(permissao, 'accept', t, 'não vale no sim')
    expect(t.respondDecision).toHaveBeenLastCalledWith({ decisionId: 'd1', accept: true })
    vi.mocked(t.respondDecision).mockClear()

    expect((await runApprovalAction(permissao, 'option:9', t)).ok).toBe(false)
    expect(t.respondDecision).not.toHaveBeenCalled()

    vi.mocked(t.respondDecision).mockResolvedValue({ ok: false, code: 'DECISION_NOT_PENDING' })
    expect(await runApprovalAction(permissao, 'accept', t)).toMatchObject({ ok: false, stale: true })
  })

  it('"aprovar tudo desta sessão" só aparece quando o main oferece, e vai como sim da sessão', async () => {
    const t = transport()
    const [semOferta] = buildApprovalQueue({ decisions: [decision({})] })
    expect(semOferta.actions.map((action) => action.id)).toEqual(['accept', 'refuse'])

    const [permissao] = buildApprovalQueue({ decisions: [decision({ allowsSession: true })] })
    expect(permissao.actions.at(-1)).toMatchObject({ id: 'session', label: 'Aprovar tudo desta sessão' })
    await runApprovalAction(permissao, 'session', t, 'não vale num sim')
    expect(t.respondDecision).toHaveBeenLastCalledWith({ decisionId: 'd1', accept: true, forSession: true })
  })

  it('pedido de agentes entra na fila com as tasks listadas e os botões de aceitar e recusar', () => {
    const items = buildApprovalQueue({
      decisions: dois,
      questions: [question()],
      launches: [launch(), launch({ id: 'l0', estado: 'aceito' })],
    })

    expect(items.map((item) => item.key)).toEqual(['decision:d1', 'decision:d2', 'question:q1', 'launch:l1'])
    const pedido = items[3]
    expect(pedido.title).toBe('Um coordenador pede 3 agentes, um por task')
    expect(pedido.details).toEqual(['1. Task A', '2. Task B', '3. Task C'])
    expect(pedido.origin).toBe('Coordenador em P:/projeto')
    expect(pedido.actions.map((action) => action.label)).toEqual(['Abrir 3 agentes', 'Recusar'])
  })

  it('aceitar devolve as tasks que o main autorizou e a pasta do coordenador; o app só abre isso', async () => {
    const t = transport()
    vi.mocked(t.decideLaunch).mockResolvedValue({ ok: true, abrir: [{ titulo: 'Task A' }, { titulo: 'Task B' }] })
    const [pedido] = buildApprovalQueue({ launches: [launch()] })

    const resultado = await runApprovalAction(pedido, 'accept', t)

    expect(t.decideLaunch).toHaveBeenCalledWith({ id: 'l1', aceitar: true })
    expect(resultado).toEqual({ ok: true, opened: { tasks: [{ titulo: 'Task A' }, { titulo: 'Task B' }], cwd: 'P:/projeto' } })
  })

  it('recusar não abre nada; aceitar com teto estourado vira mensagem, não terminal', async () => {
    const t = transport()
    const [pedido] = buildApprovalQueue({ launches: [launch()] })

    expect(await runApprovalAction(pedido, 'refuse', t)).toEqual({ ok: true })
    expect(t.decideLaunch).toHaveBeenLastCalledWith({ id: 'l1', aceitar: false })

    vi.mocked(t.decideLaunch).mockResolvedValue({ ok: true, abrir: [], message: 'Teto "Agentes no total" (10) atingido.' })
    expect(await runApprovalAction(pedido, 'accept', t)).toEqual({ ok: false, message: 'Teto "Agentes no total" (10) atingido.' })

    vi.mocked(t.decideLaunch).mockResolvedValue({ ok: false, message: 'Esse pedido não está mais pendente.' })
    expect(await runApprovalAction(pedido, 'accept', t)).toMatchObject({ ok: false, message: 'Esse pedido não está mais pendente.' })
  })

  it('com teto de custo, o pedido diz o gasto ou avisa que não há teto para aquela CLI', () => {
    const semTeto = launch({ custo: { gastoUsd: 9, tetoUsd: 0 } })
    expect(buildApprovalQueue({ launches: [semTeto], agentReportsCost: false })[0].details[0]).toBe('1. Task A')

    const comTeto = launch({ custo: { gastoUsd: 1.5, tetoUsd: 5 } })
    expect(buildApprovalQueue({ launches: [comTeto] })[0].details.slice(0, 2)).toEqual([
      'Teto de custo: os agentes abertos informaram US$ 1,50 de US$ 5,00.',
      '1. Task A',
    ])
    expect(buildApprovalQueue({ launches: [comTeto], agentReportsCost: false })[0].details.slice(0, 2)).toEqual([
      'Sem teto de custo para estes agentes: só o Claude Code informa o custo.',
      '1. Task A',
    ])
  })

  it('no teto, o botão diz "acima do teto" e é ele que manda passar', async () => {
    const t = transport()
    vi.mocked(t.decideLaunch).mockResolvedValue({ ok: true, abrir: [{ titulo: 'Task A' }] })
    const [pedido] = buildApprovalQueue({ launches: [launch({ custo: { gastoUsd: 5, tetoUsd: 5 } })] })

    expect(pedido.details[0]).toBe('Teto de custo atingido: os agentes abertos informaram US$ 5,00 de US$ 5,00.')
    expect(pedido.actions[0].label).toBe('Abrir 3 agentes acima do teto')
    await runApprovalAction(pedido, 'accept', t)
    expect(t.decideLaunch).toHaveBeenLastCalledWith({ id: 'l1', aceitar: true, acimaDoTeto: true })
    await runApprovalAction(pedido, 'refuse', t)
    expect(t.decideLaunch).toHaveBeenLastCalledWith({ id: 'l1', aceitar: false })
  })

  it('script proposto entra na fila com o alcance, o mundo e o código para a pessoa ler', () => {
    const [pedido] = buildApprovalQueue({ scripts: [script(), script({ id: 's0', estado: 'aceito' })] })

    expect(pedido.key).toBe('script:s1')
    expect(pedido.title).toContain('Esconder banner')
    expect(pedido.details[0]).toBe('Roda em: https://*.exemplo.com/*')
    expect(pedido.details[1]).toContain('DENTRO da página')
    expect(pedido.details).toContain("GM_addStyle('.banner{display:none}')")
    expect(pedido.actions.map((acao) => acao.label)).toEqual(['Instalar o script', 'Recusar'])
  })

  it('o alcance de todas as páginas é dito com todas as letras, o mundo isolado também', () => {
    const [pedido] = buildApprovalQueue({ scripts: [script({ match: ['*://*/*'], mundo: 'isolado' })] })

    expect(pedido.details[0]).toBe('Roda em: TODAS as páginas web')
    expect(pedido.details[1]).toContain('isolado da página')
  })

  it('código longo é cortado na tela com o aviso de quantas linhas ficaram de fora', () => {
    const codigo = Array.from({ length: 40 }, (_, i) => `linha${i}`).join('\n')
    const [pedido] = buildApprovalQueue({ scripts: [script({ codigo })] })

    expect(pedido.details).toContain('Código (40 linha(s)):')
    expect(pedido.details.at(-1)).toBe('… mais 16 linha(s)')
  })

  const githubRequest = (overrides: Partial<CanvasGithubRequest> = {}): CanvasGithubRequest => ({
    id: 'g1',
    conta: 'felipe-trabalho',
    contaLogin: 'felipe-trabalho',
    executavel: 'git',
    args: ['push', '--force', 'origin', 'main'],
    cwd: 'P:/cliente',
    motivo: 'push no repo do cliente',
    agente: 'claude',
    liberado: false,
    estado: 'pendente',
    pedidoEm: '2026-12-01T12:00:00.000Z',
    origem: 'P:/cliente',
    ...overrides,
  })

  it('rotina proposta entra na fila com o que o main escreveu, e a escolha volta com o id', async () => {
    const t = transport()
    const [pedido] = buildApprovalQueue({
      routines: [
        { id: 'p1', pedidoEm: '2026-10-05T10:00:00.000Z', origem: '/proj', titulo: 'Criar a rotina "OBS"?', detalhes: ['Quando: ao entrar.'], aceitar: 'Criar' },
      ],
    })

    expect(pedido).toMatchObject({ source: 'routine', title: 'Criar a rotina "OBS"?', details: ['Quando: ao entrar.'], origin: 'Agente em /proj' })
    expect(pedido.actions.map((action) => action.label)).toEqual(['Criar', 'Recusar'])
    expect(await runApprovalAction(pedido, 'accept', t)).toEqual({ ok: true })
    expect(t.decideRoutine).toHaveBeenLastCalledWith({ id: 'p1', aceitar: true })
    await runApprovalAction(pedido, 'refuse', t)
    expect(t.decideRoutine).toHaveBeenLastCalledWith({ id: 'p1', aceitar: false })
  })

  it('ajuste do sistema mostra o de e para, e Aplicar volta pelo canal do sistema', async () => {
    const t = transport()
    const [pedido] = buildApprovalQueue({
      systemChanges: [
        { id: 'p2', pedidoEm: '2026-12-22T10:00:00.000Z', origem: '/proj', titulo: 'Tema: claro → escuro', detalhes: [], aceitar: 'Aplicar' },
      ],
    })

    expect(pedido).toMatchObject({ source: 'system', title: 'Tema: claro → escuro' })
    expect(pedido.actions.map((action) => action.label)).toEqual(['Aplicar', 'Recusar'])
    await runApprovalAction(pedido, 'accept', t)
    expect(t.decideSystem).toHaveBeenLastCalledWith({ id: 'p2', aceitar: true })
    expect(t.decideRoutine).not.toHaveBeenCalled()
  })

  it('pedido de ação com outra conta mostra conta, comando exato, pasta e motivo, com três ações', () => {
    const [pedido] = buildApprovalQueue({ github: [githubRequest()] })

    expect(pedido.key).toBe('github:g1')
    expect(pedido.title).toContain('felipe-trabalho')
    expect(pedido.code).toBe('git push --force origin main')
    expect(pedido.details).toEqual([
      'Pasta: P:/cliente',
      'Motivo: push no repo do cliente',
      'Sempre permitir vale só para esta conta, até você desfazer em Configurações, Agentes.',
    ])
    expect(pedido.actions.map((acao) => acao.label)).toEqual(['Aprovar esta ação', 'Sempre permitir esta conta (Claude)', 'Recusar'])
  })

  it('sem saber qual agente pediu não há "Sempre permitir"; conta inexistente é dita na tela', () => {
    const [pedido] = buildApprovalQueue({ github: [githubRequest({ agente: undefined, contaLogin: null, conta: 'ninguem' })] })

    expect(pedido.actions.map((acao) => acao.id)).toEqual(['accept', 'refuse'])
    expect(pedido.details[0]).toContain('não existe')
  })

  it('aprovar, liberar e recusar o pedido de outra conta chamam o IPC com a decisão certa', async () => {
    const t = transport()
    const [pedido] = buildApprovalQueue({ github: [githubRequest()] })

    expect(await runApprovalAction(pedido, 'accept', t)).toEqual({ ok: true })
    expect(t.decideGithub).toHaveBeenLastCalledWith({ id: 'g1', decisao: 'aprovar' })
    await runApprovalAction(pedido, 'grant', t)
    expect(t.decideGithub).toHaveBeenLastCalledWith({ id: 'g1', decisao: 'liberar' })
    await runApprovalAction(pedido, 'refuse', t)
    expect(t.decideGithub).toHaveBeenLastCalledWith({ id: 'g1', decisao: 'recusar' })
  })

  it('escrita em nota e envio a terminal entram na fila com o texto inteiro, e cada resposta vai ao lugar certo', async () => {
    const t = transport()
    const base = { estado: 'pendente' as const, pedidoEm: '2026-11-18T14:05:00.000Z', origem: '/projeto', idDoElemento: 'n1' }
    const nota: CanvasAgentInputRequest = { ...base, id: 'w1', acao: 'canvas-escrever', conteudo: 'texto novo', agente: 'claude', liberado: false }
    const envio: CanvasAgentInputRequest = { ...base, id: 'w2', acao: 'canvas-enviar', origemTerminalId: 'canvas:n2', texto: 'rode os testes' }
    const nodes = [{ id: 'n1', data: { label: 'Plano' } }, { id: 'n2', data: { label: 'Coordenador' } }]
    const [pedidoDaNota, pedidoDoEnvio] = buildApprovalQueue({ writes: [nota, envio], nodes })

    expect(pedidoDaNota.title).toContain('Plano')
    expect(pedidoDaNota.code).toBe('texto novo')
    expect(pedidoDaNota.actions.map((acao) => acao.id)).toEqual(['accept', 'grant', 'refuse'])
    expect(pedidoDoEnvio.title).toContain('Coordenador')
    expect(pedidoDoEnvio.code).toBe('rode os testes')
    // Sem o app saber qual agente pediu, só dá para responder este pedido.
    expect(pedidoDoEnvio.actions.map((acao) => acao.id)).toEqual(['accept', 'refuse'])

    expect(await runApprovalAction(pedidoDaNota, 'grant', t)).toEqual({ ok: true })
    expect(t.grant).toHaveBeenCalledWith({ agente: 'claude', acao: 'canvas-escrever' })
    expect(t.decideWrite).not.toHaveBeenCalled()
    await runApprovalAction(pedidoDoEnvio, 'refuse', t)
    expect(t.decideWrite).toHaveBeenLastCalledWith(envio, false)
    vi.mocked(t.decideWrite).mockResolvedValue({ error: 'O terminal de destino não está rodando.' })
    expect(await runApprovalAction(pedidoDoEnvio, 'accept', t)).toEqual({ ok: false, message: 'O terminal de destino não está rodando.' })
  })

  it('aceitar ou recusar o script chama o IPC com o id e a escolha', async () => {
    const t = transport()
    const [pedido] = buildApprovalQueue({ scripts: [script()] })

    expect(await runApprovalAction(pedido, 'accept', t)).toEqual({ ok: true })
    expect(t.decideScript).toHaveBeenLastCalledWith({ id: 's1', aceitar: true })
    await runApprovalAction(pedido, 'refuse', t)
    expect(t.decideScript).toHaveBeenLastCalledWith({ id: 's1', aceitar: false })

    vi.mocked(t.decideScript).mockResolvedValue({ ok: false, message: 'Limite de 50 scripts instalados: remova algum antes.' })
    expect(await runApprovalAction(pedido, 'accept', t)).toEqual({ ok: false, message: 'Limite de 50 scripts instalados: remova algum antes.' })
  })
})

describe('permissão no terminal e aviso do agendador', () => {
  const terminal = { nodeId: 'n1', label: 'Revisor', since: Date.parse('2026-11-18T14:00:30.000Z'), message: 'Rodar git push?' }
  const notice = {
    id: 'n2:1',
    nodeId: 'n2',
    label: 'Diário',
    prompt: 'Resuma o dia',
    slotAt: Date.parse('2026-11-18T14:01:00.000Z'),
    missed: true,
  }
  const items = () =>
    buildApprovalQueue({ decisions: [decision({})], terminals: [terminal], schedules: [notice] })

  it('entram na mesma fila, em ordem de tempo, com os botões de cada um', () => {
    const [permissaoDeChat, noTerminal, agendado] = items()

    expect(permissaoDeChat.source).toBe('decision')
    expect(noTerminal).toMatchObject({ key: 'terminal:n1', origin: 'Agente Revisor', title: 'Permissão pedida no terminal' })
    expect(noTerminal.details[0]).toBe('Rodar git push?')
    expect(noTerminal.actions.map((action) => action.label)).toEqual(['Ir ao terminal'])
    expect(agendado).toMatchObject({ key: 'schedule:n2:1', origin: 'Agendamento do agente Diário', code: 'Resuma o dia' })
    expect(agendado.details[0]).toContain('passou com o app fechado')
    expect(agendado.actions.map((action) => action.label)).toEqual(['Rodar', 'Dispensar'])
  })

  it('só a permissão anunciada pela CLI vira item', () => {
    const base = { previewLines: [] }
    const blocked = selectPermissionBlocked({
      a: { ...base, activity: 'waiting_approval', blockKind: 'permission', blockedAt: 5 },
      pergunta: { ...base, activity: 'waiting_approval', blockKind: 'question', blockedAt: 5 },
      tela: { ...base, activity: 'waiting_approval' },
      morto: { ...base, activity: 'exited', blockKind: 'permission', blockedAt: 5 },
    })

    expect(blocked).toEqual([{ nodeId: 'a', since: 5, message: undefined }])
    expect(sameBlockedTerminals(blocked, [{ ...blocked[0] }])).toBe(true)
    expect(sameBlockedTerminals(blocked, [{ ...blocked[0], since: 6 }])).toBe(false)
    expect(sameBlockedTerminals(blocked, [])).toBe(false)
  })

  it('"Ir ao terminal" só leva até ele', async () => {
    const t = transport()

    expect(await runApprovalAction(items()[1], 'open', t)).toEqual({ ok: true })
    expect(t.showTerminal).toHaveBeenCalledWith('n1')
    expect(t.sendPrompt).not.toHaveBeenCalled()
  })

  it('Rodar confirma e envia o prompt; Dispensar não envia nada', async () => {
    const t = transport()
    const agendado = items()[2]

    expect(await runApprovalAction(agendado, 'accept', t)).toEqual({ ok: true })
    expect(t.terminalActivity).toHaveBeenCalledWith('n2')
    expect(t.confirmSchedule).toHaveBeenCalledWith('n2:1')
    expect(t.sendPrompt).toHaveBeenCalledWith('n2', 'Resuma o dia')

    vi.mocked(t.sendPrompt).mockClear()
    expect(await runApprovalAction(agendado, 'refuse', t)).toEqual({ ok: true })
    expect(t.dismissSchedule).toHaveBeenCalledWith('n2:1')
    expect(t.sendPrompt).not.toHaveBeenCalled()
  })

  it('não consome o aviso quando o terminal não pode receber o texto', async () => {
    const t = transport()
    for (const activity of [undefined, 'exited', 'error', 'starting', 'waiting_approval'] as const) {
      vi.mocked(t.terminalActivity).mockReturnValue(activity)
      const result = await runApprovalAction(items()[2], 'accept', t)
      expect(result).toEqual({ ok: false, message: scheduleBlocker(activity) })
    }
    expect(t.confirmSchedule).not.toHaveBeenCalled()
    expect(t.sendPrompt).not.toHaveBeenCalled()
    expect(scheduleBlocker('working')).toBeNull()
  })

  it('aviso que o main não tem mais, ou texto que não chegou, são ditos à pessoa', async () => {
    const t = transport()
    vi.mocked(t.confirmSchedule).mockResolvedValueOnce({ ok: true, run: null })
    expect(await runApprovalAction(items()[2], 'accept', t)).toEqual({ ok: false, message: 'Este aviso não vale mais.' })
    expect(t.sendPrompt).not.toHaveBeenCalled()

    vi.mocked(t.sendPrompt).mockResolvedValueOnce(false)
    expect(await runApprovalAction(items()[2], 'accept', t)).toEqual({
      ok: false,
      message: 'O texto agendado não chegou ao terminal.',
    })
  })
})
