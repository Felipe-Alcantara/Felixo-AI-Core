import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Edge } from '@xyflow/react'
import { useCanvasPersistence, type CanvasFlowNode } from '../canvas/hooks/useCanvasPersistence'
import { useCanvasPrompts } from '../canvas/hooks/useCanvasPrompts'
import { useContinueNow, useSettleAfterUpdate } from '../canvas/hooks/useContinueAfterUpdate'
import { useWorkflowRecovery } from '../canvas/hooks/useWorkflowRecovery'
import { readAccountModelEntry } from '../canvas/hooks/useAgentModelCatalog'
import { loadAgentCliVersions } from '../canvas/services/agent-cli-versions'
import { AGENTS, isKnownAgentCommand, getEffortLevels, isEffortValidForModel } from '../canvas/services/agent-launch-options'
import { applyAccountEntry, modelOption } from '../canvas/services/agent-model-overlay'
import { removeAgentSchedule, scheduleRunBlocker } from '../canvas/services/agent-schedule'
import { isAgentSessionReference, type AgentSessionReference, type AgentResumeFailure } from '../canvas/services/agent-session'
import { describeListedSession, loadAgentSessionList } from '../canvas/services/agent-session-list'
import { createCanvasConnectionIndex } from '../canvas/services/canvas-connection-index'
import { isTemporaryFile, judgeCanvasRemoval } from '../canvas/services/canvas-removal-guard'
import { deleteCanvasEdge, loadCanvasEdges } from '../canvas/services/canvas-storage'
import { buildGithubChoiceOptions } from '../canvas/services/github-session-choice'
import type { NewTerminalOptions } from '../canvas/services/new-terminal-options'
import { countTerminalOrder } from '../canvas/services/node-data-cache'
import { findFreeNodePosition, getDefaultNodeSize } from '../canvas/services/node-geometry'
import { captureRestoredTerminals } from '../canvas/services/surviving-terminals'
import { buildTerminalNodeData } from '../canvas/services/terminal-node-data'
import {
  agentSessionPatch,
  chosenSessionPatch,
  resolveTerminalRelaunch,
  resumeFailurePatch,
  terminalRelaunchInput,
  terminalResumeActionPatch,
  terminalResumeActionRelaunches,
  type TerminalResumeActionId,
} from '../canvas/services/terminal-resume-banner'
import { terminalRunRegistry } from '../canvas/services/terminal-run-registry'
import { resolveTerminalSpawnPlan, terminalSpawnData, type RestoredAgentTerminals } from '../canvas/services/terminal-spawn-plan'
import { workMarkPatch } from '../canvas/services/workflow-recovery'
import { activeWorktree, guidesFolder, isolateLaunch } from '../canvas/services/worktree'
import { toSubmittedTerminalText } from '../canvas/terminal/terminal-input'
import { ptySessionIdForNode } from '../canvas/terminal/pty-session-id'
import type { SessionOptions } from '../canvas/terminal/terminal-session-api'
import { useTerminalSessions } from '../canvas/terminal/terminal-session-context'
import type { CanvasNodeData, CanvasNodeType, TerminalNodeData } from '../canvas/types'
import { useGithubSessions } from '../canvas/hooks/useGithubSessions'
import { createPromptInsertion } from '../shared/types/prompt-insertion'
import { translate } from '../i18n/i18n-store'
import { lerArgsDoAgente, trocarArgsDoAgente, type EscolhasDoAgente } from './args-do-agente'
import { atividadeLeve, estaVivo, useEstadosLeves } from './estado-dos-agentes'
import type { Perguntas } from './perguntas'

// Os guias de cada pasta são lidos ao abrir um agente, não todos na entrada.
const SEM_BLOCOS: CanvasFlowNode[] = []
// Fixos: a retomada reassina o store quando estes mudam de identidade.
const SEM_LIGACOES: Edge[] = []
const SEM_IDS: ReadonlySet<string> = new Set()
const FIM = '@fim'
const PREFIXO_PTY = ptySessionIdForNode('')

/** `dados` de um terminal prontos para subir: o gravado mais o que o plano de retomada decide. */
type DadosProntos = TerminalNodeData & { initialTextReady?: boolean }

/**
 * Os blocos e agentes do modo texto. Usa os mesmos dados, a mesma gravação, o mesmo plano de
 * retomada e o mesmo store de terminais do canvas (`CanvasView`), sem React Flow e sem montar
 * cartão. Os agentes salvos sobem na abertura do app, como lá.
 */
export function useAgentesTexto(perguntas: Perguntas, avisar: (texto: string) => void) {
  const store = useTerminalSessions()
  const { nodes, setNodes, hydrated, loadFailed, persistNode, removeNode } = useCanvasPersistence()
  const { estados, esquecer } = useEstadosLeves()
  const prompts = useCanvasPrompts(SEM_BLOCOS)
  const { snapshot: github } = useGithubSessions()
  const [arestas, setArestas] = useState<Edge[] | null>(null)
  const [restaurados, setRestaurados] = useState<RestoredAgentTerminals | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)

  // Os comandos esperam respostas (perguntas, IPC): leem sempre o estado de agora.
  const agora = useRef({ nodes, estados, arestas, restaurados, prompts, github })
  const nodesRef = useRef(nodes)
  useEffect(() => {
    agora.current = { nodes, estados, arestas, restaurados, prompts, github }
    nodesRef.current = nodes
  })

  // Trocar de modo no meio de um comando: nada mais sobe por aqui, o canvas já assumiu os blocos.
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  useEffect(() => {
    let ativo = true
    void loadCanvasEdges().then((lidas) => ativo && setArestas(lidas))
    return () => {
      ativo = false
    }
  }, [])

  // A mesma captura do canvas: agente vindo do disco segue o plano de retomada ao subir.
  const capturou = useRef(false)
  useEffect(() => {
    if (!hydrated || capturou.current) return
    capturou.current = true
    const agentes = nodes.filter((node) => node.type === 'terminal' && isKnownAgentCommand(node.data.command)).map((node) => node.id)
    captureRestoredTerminals(terminalRunRegistry, agentes, (captura) =>
      setRestaurados({ captured: true, ids: captura.restored, holdable: captura.holdable }))
    setNodes((atuais) => terminalRunRegistry.applyChoices(atuais))
  }, [hydrated, nodes, setNodes])

  const pronto = hydrated && !loadFailed && arestas !== null && restaurados !== null

  const mudarDados = useCallback((id: string, derivar: (data: CanvasNodeData) => Partial<CanvasNodeData> | null) => {
    setNodes((atuais) => {
      let mudado: CanvasFlowNode | undefined
      const novos = atuais.map((node) => {
        if (node.id !== id) return node
        const patch = derivar(node.data)
        if (!patch) return node
        terminalRunRegistry.recordNodePatch(id, patch)
        mudado = { ...node, data: { ...node.data, ...patch } }
        return mudado
      })
      if (!mudado) return atuais
      persistNode(mudado)
      return novos
    })
  }, [persistNode, setNodes])

  // Quem estava no meio de um turno quando o app fechou: a mesma retomada do canvas (`WorkflowRecoveryNotice`).
  // Antes do efeito que sobe os agentes, para o `idle` da subida não apagar o ponto de salvamento.
  const continuarAgora = useContinueNow()
  const gravarPatch = useCallback((id: string, patch: Record<string, unknown>) => {
    mudarDados(id, () => patch as Partial<CanvasNodeData>)
  }, [mudarDados])
  const retomada = useWorkflowRecovery({
    ready: pronto,
    holdable: restaurados?.holdable ?? SEM_IDS,
    nodesRef,
    edges: arestas ?? SEM_LIGACOES,
    updateNodeData: gravarPatch,
    autoContinue: continuarAgora,
  })
  const retomando = retomada.run !== null
  useSettleAfterUpdate({ ready: pronto, continueNow: continuarAgora, running: retomando, pending: retomando || retomada.interrupted.length > 0 })

  // A retomada acima só vê quem está no store. Quem veio de pé do modo gráfico tem o ponto mantido pelo que a CLI anuncia.
  useEffect(() => {
    if (!pronto) return
    for (const node of nodesRef.current) {
      const atividade = atividadeLeve(estados[node.id])
      if (!atividade || store.getSnapshot(node.id) || !isKnownAgentCommand(node.data.command)) continue
      const patch = workMarkPatch(atividade, node.data.workMark, Date.now())
      if (patch) mudarDados(node.id, () => patch)
    }
  }, [estados, mudarDados, pronto, store])

  const anotarConversa = useCallback((id: string, reference: AgentSessionReference) => {
    if (!terminalRunRegistry.acceptAgentSession(id, reference.sessionId)) return
    mudarDados(id, (atual) => agentSessionPatch(atual, reference, Date.now()))
  }, [mudarDados])

  // Vale para todos os blocos, abertos aqui ou não: o store só escuta os que ele tem.
  useEffect(() => window.felixo?.pty?.onSession?.((evento) => {
    if (evento.ptySessionId.startsWith(PREFIXO_PTY) && isAgentSessionReference(evento)) {
      anotarConversa(evento.ptySessionId.slice(PREFIXO_PTY.length), evento)
    }
  }), [anotarConversa])

  const vivo = useCallback((id: string) => estaVivo(store.getSnapshot(id), agora.current.estados[id]), [store])

  /** Tudo que o canvas resolve aos poucos no render, resolvido de uma vez antes de subir. */
  const preparar = useCallback(async (node: CanvasFlowNode): Promise<DadosProntos> => {
    const { prompts, nodes, arestas, restaurados } = agora.current
    const pasta = guidesFolder(node.data)
    const worktree = activeWorktree(node.data)
    const nomes = createCanvasConnectionIndex(nodes, arestas ?? []).getConnectedCanvasFileNames(node.id)
    const [versoes, situacao, arquivos] = await Promise.all([
      loadAgentCliVersions(),
      worktree ? window.felixo?.git?.worktreeStatus({ worktree }).catch(() => undefined) : undefined,
      Promise.all(nomes.map((name) => window.felixo?.canvasFiles?.resolve({ name }))),
      prompts.projectGuides.ensure([pasta]),
    ])
    const data = worktree ? { ...node.data, worktreeRemoved: situacao?.ok === true && situacao.exists === false } : node.data
    const caminhos = arquivos.flatMap((arquivo) => (arquivo?.ok && arquivo.path ? [arquivo.path] : []))
    const projeto = prompts.projectGuides.getProject(pasta)
    const plano = resolveTerminalSpawnPlan(data, {
      nodeId: node.id,
      qualityStandard: prompts.qualityStandardRef.current,
      qualityInputs: prompts.qualityInputs,
      projectGuides: { projects: pasta && projeto ? { [pasta]: projeto } : {}, settled: pasta ? { [pasta]: true } : {} },
      // Só os que resolveram: um arquivo ligado que sumiu do disco não pode segurar o agente para sempre.
      connectedFileNames: caminhos,
      canvasFilePaths: caminhos,
      restoredAgentTerminals: restaurados ?? { captured: true, ids: new Set(), holdable: new Set() },
      edgesHydrated: true,
      agentCliVersions: versoes,
    })
    const terminais = countTerminalOrder(nodes).size
    return { ...data, ...terminalSpawnData(data, plano), terminalCount: terminais } as DadosProntos
  }, [])

  // Os mesmos campos que `TerminalNode` e `relaunchTerminal` (CanvasView) mandam ao store.
  const opcoesDaSessao = useCallback((id: string, data: DadosProntos): SessionOptions => ({
    command: data.command,
    args: data.args,
    cwd: data.cwd,
    initialText: data.resumeAgentSession ? undefined : data.initialText,
    initialTextIsHandoff: data.initialTextIsHandoff,
    contextWithoutRequest: data.contextWithoutRequest,
    sourceLabel: data.label,
    fallbackCommand: data.fallbackCommand,
    keepShellOpen: data.keepShellOpen,
    accountId: data.accountId,
    responsible: data.responsible,
    notionConnectionId: data.notionConnectionId,
    githubSessionChoice: data.githubSessionChoice,
    mcpIds: data.mcpIds,
    confirmRisky: data.confirmRisky,
    systemRecipesOnly: data.systemRecipesOnly,
    providerId: data.providerId,
    accountMode: data.accountMode,
    chainTicket: data.chainTicket,
    startedAt: data.sessionStartedAt,
    agentSession: data.agentSession,
    resumeAgentSession: data.resumeAgentSession,
    cliVersion: data.resumeCliVersion,
    resumeFailure: data.resumeFailure,
    resumeChoice: data.resumeChoice,
    terminalCount: data.terminalCount,
    // Modo texto é econômico: o xterm guarda menos linhas (o resto fica no Histórico em disco).
    performanceMode: true,
    onResumeFailure: (reason: AgentResumeFailure['reason'], tentada: AgentSessionReference) =>
      mudarDados(id, (atual) => resumeFailurePatch(atual, reason, Date.now(), tentada)),
  }), [mudarDados])

  /** Reiniciar, e as saídas da faixa de retomada: o caminho do `relaunchTerminal` do canvas. */
  const relancar = useCallback(async (node: CanvasFlowNode, patch: Partial<CanvasNodeData>, reenviarContexto: boolean): Promise<boolean> => {
    const data = await preparar({ ...node, data: { ...node.data, ...patch } })
    const subida = resolveTerminalRelaunch(terminalRelaunchInput(data, reenviarContexto))
    if (subida.kind === 'hold' || !montado.current) return false
    store.restart(node.id, {
      ...opcoesDaSessao(node.id, data),
      initialText: subida.initialText,
      initialTextIsHandoff: subida.initialTextIsHandoff,
      contextWithoutRequest: subida.contextWithoutRequest,
      resumeAgentSession: subida.resumeAgentSession,
      // Reiniciar é spawn comum na mesma conta: nunca leva ticket da cadeia.
      chainTicket: undefined,
      startedAt: undefined,
    })
    terminalRunRegistry.markStarted(node.id)
    mudarDados(node.id, () => ({ sessionStartedAt: Date.now() }))
    return true
  }, [mudarDados, opcoesDaSessao, preparar, store])

  /** A faixa "a conversa não pode ser retomada" em texto. `true` = algo subiu. */
  const decidirRetomada = useCallback(async (node: CanvasFlowNode, data: DadosProntos): Promise<boolean> => {
    const faixa = data.resumeBanner
    if (!faixa) return false
    const acao = (await perguntas.escolher(
      [faixa.title, faixa.detail, faixa.target].filter(Boolean).join('\n'),
      faixa.actions.map((item) => ({ valor: item.id, rotulo: item.label })),
    )) as TerminalResumeActionId | null
    if (!acao) return false
    if (acao !== 'choose') {
      const patch = terminalResumeActionPatch(acao, data)
      mudarDados(node.id, () => patch)
      return terminalResumeActionRelaunches(acao) ? relancar(node, patch, acao === 'new') : false
    }
    const lista = faixa.chooser ? await loadAgentSessionList(faixa.chooser) : null
    const conversas = [...(lista?.folder ?? []), ...(lista?.account ?? [])]
    if (!faixa.chooser || conversas.length === 0) {
      avisar(translate('texto.retomada.semConversas'))
      return false
    }
    const escolhida = await perguntas.escolher(
      translate('texto.retomada.qual'),
      conversas.map((item) => ({ valor: item.sessionId, rotulo: describeListedSession(item, true) })),
    )
    const sessao = conversas.find((item) => item.sessionId === escolhida)
    if (!sessao) return false
    const patch = chosenSessionPatch(
      data,
      {
        provider: faixa.chooser.command as AgentSessionReference['provider'],
        session: sessao,
        accountId: data.accountId,
        cliVersion: data.resumeCliVersion ?? undefined,
      },
      Date.now(),
    )
    mudarDados(node.id, () => patch)
    return relancar(node, patch, false)
  }, [avisar, mudarDados, perguntas, relancar])

  /** Sobe (ou reanexa) o processo. Devolve os dados quando a retomada espera uma escolha da pessoa. */
  const subir = useCallback(async (node: CanvasFlowNode): Promise<DadosProntos | null> => {
    const data = await preparar(node)
    if (!montado.current) return null
    if (data.initialTextReady === false && !vivo(node.id)) return data
    store.ensure(node.id, opcoesDaSessao(node.id, data))
    terminalRunRegistry.markStarted(node.id)
    return null
  }, [opcoesDaSessao, preparar, store, vivo])

  /** Deixa o agente de pé e ligado ao store, perguntando a conversa quando precisa. `false` = nada subiu. */
  const garantir = useCallback(async (node: CanvasFlowNode): Promise<boolean> => {
    if (store.getSnapshot(node.id)) return true
    const pendente = await subir(node)
    if (!montado.current) return false
    if (!pendente || (await decidirRetomada(node, pendente))) return true
    avisar(translate('texto.agente.nadaIniciado'))
    return false
  }, [avisar, decidirRetomada, store, subir])

  /** Sobe (ou reanexa) o agente e mostra o terminal dele. */
  const abrir = useCallback(async (node: CanvasFlowNode) => {
    if (await garantir(node)) setAberto(node.id)
  }, [garantir])

  // Uma vez por entrada no modo: acerta a conversa de quem está de pé (ela pode ter mudado durante a
  // troca de modo) e sobe quem veio do disco. Quem já subiu nesta execução e parou continua parado.
  const entrou = useRef(false)
  useEffect(() => {
    if (!pronto || entrou.current) return
    entrou.current = true
    void (async () => {
      const vivas = await window.felixo?.pty?.liveSessions?.().catch(() => undefined)
      const dePe = new Map((vivas?.sessions ?? []).map((sessao) => [sessao.sessionId, sessao.agentSession]))
      const ids = agora.current.nodes.filter((node) => node.type === 'terminal').map((node) => node.id)
      // Um por vez: cada subida pesa, e a pessoa pode remover um bloco no meio.
      for (const [indice, id] of ids.entries()) {
        const node = agora.current.nodes.find((item) => item.id === id)
        if (!montado.current) return
        if (!node) continue
        const sessao = ptySessionIdForNode(id)
        if (dePe.has(sessao)) {
          const conversa = dePe.get(sessao)
          const salva = node.data.agentSession as { sessionId?: string } | undefined
          if (isAgentSessionReference(conversa) && conversa.sessionId !== salva?.sessionId) anotarConversa(id, conversa)
          continue
        }
        if (terminalRunRegistry.hasStarted(id) || store.getSnapshot(id)) continue
        try {
          if (await subir(node)) avisar(translate('texto.agente.esperaEscolha', { nome: node.data.label || 'Terminal', n: indice + 1 }))
        } catch (error) {
          console.error('[felixo] falha ao subir o agente no modo texto:', error)
        }
      }
    })()
  }, [anotarConversa, avisar, pronto, store, subir])

  const criarBloco = useCallback((type: CanvasNodeType, data: Record<string, unknown>): CanvasFlowNode => {
    const { nodes } = agora.current
    const size = getDefaultNodeSize(type, window.innerWidth)
    const node: CanvasFlowNode = {
      id: `${type}-${crypto.randomUUID()}`,
      type,
      position: findFreeNodePosition(nodes, size),
      ...size,
      data: { ...data, orderIndex: nodes.length },
    }
    agora.current.nodes = [...nodes, node]
    setNodes((atuais) => [...atuais, node])
    persistNode(node)
    return node
  }, [persistNode, setNodes])

  const criarAgente = useCallback(async (pedido: NewTerminalOptions) => {
    // Sem a worktree pedida o motivo aparece nos avisos e nada é criado.
    const options = await isolateLaunch(pedido)
    if (!options) return
    const { prompts } = agora.current
    await Promise.all([prompts.projectGuides.ensure([guidesFolder(options)]), prompts.reloadAvailableSkills()])
    if (!montado.current) return
    const node = criarBloco('terminal', buildTerminalNodeData(options, {
      quality: prompts.qualityStandardRef.current,
      qualityPrompt: prompts.qualityPromptFor(guidesFolder(options)),
      availableSkills: prompts.availableSkillsRef.current,
      everyAgentMcpIds: prompts.everyAgentMcpIdsRef.current,
    }))
    await abrir(node)
  }, [abrir, criarBloco])

  const reiniciar = useCallback(async (node: CanvasFlowNode) => {
    if (vivo(node.id) && !(await perguntas.confirmar(translate('agentes.gaveta.reiniciarVivo')))) return
    const data = await preparar(node)
    if (!(await relancar(node, {}, true)) && !(await decidirRetomada(node, data))) {
      avisar(translate('texto.agente.nadaIniciado'))
      return
    }
    setAberto(node.id)
  }, [avisar, decidirRetomada, perguntas, preparar, relancar, vivo])

  /** Encerra o processo. O store só conhece quem foi aberto aqui, então o pedido vai também direto ao principal (repetido, não faz nada). */
  const encerrarProcesso = useCallback(async (id: string) => {
    if (store.getSnapshot(id)) store.remove(id)
    esquecer(id)
    const sessionId = ptySessionIdForNode(id)
    await window.felixo?.pty?.kill({ sessionId, force: true })
    await window.felixo?.contextFiles?.release({ sessionId })
  }, [esquecer, store])

  const parar = useCallback(async (node: CanvasFlowNode, nome: string) => {
    if (!vivo(node.id)) {
      avisar(translate('texto.agente.jaParado', { nome }))
      return
    }
    if (!(await perguntas.confirmar(translate('texto.agente.confirmarParar', { nome })))) return
    await encerrarProcesso(node.id)
    // Parado de propósito não é trabalho interrompido: a próxima abertura não pode mandá-lo continuar.
    mudarDados(node.id, (data) => (data.workMark ? { workMark: undefined } : null))
    setAberto((atual) => (atual === node.id ? null : atual))
    avisar(translate('texto.agente.parou', { nome }))
  }, [avisar, encerrarProcesso, mudarDados, perguntas, vivo])

  /** Remove o bloco (com os de dentro, se for grupo), as conexões e o que ele deixou, como o canvas. */
  const remover = useCallback(async (node: CanvasFlowNode, nome: string) => {
    const saem = [node]
    for (const pai of saem) saem.push(...agora.current.nodes.filter((item) => item.parentId === pai.id && !saem.includes(item)))
    const veredito = judgeCanvasRemoval(saem, { locked: false, isLiveTerminal: vivo })
    const detalhe = veredito.allow ? veredito.confirmMessage : undefined
    if (!(await perguntas.confirmar(detalhe ?? translate('texto.bloco.confirmarRemover', { nome })))) return
    const ids = new Set(saem.map((item) => item.id))
    for (const item of saem) {
      if (item.type === 'terminal') {
        await encerrarProcesso(item.id)
        void removeAgentSchedule(item.id)
      }
      if (item.type === 'claude-api') {
        const { claudeApiConversations } = await import('../canvas/services/claude-api-conversation-store')
        claudeApiConversations.dispose(item.id)
      }
      const caminho = (item.data as { filePath?: string }).filePath
      if (caminho && isTemporaryFile(item.data)) void window.felixo?.files?.removeGeneratedImage?.({ path: caminho })
      removeNode(item.id)
    }
    for (const aresta of agora.current.arestas ?? []) {
      if (ids.has(aresta.source) || ids.has(aresta.target)) void deleteCanvasEdge(aresta.id)
    }
    setArestas((atuais) => atuais?.filter((aresta) => !ids.has(aresta.source) && !ids.has(aresta.target)) ?? null)
    setNodes((atuais) => atuais.filter((item) => !ids.has(item.id)))
    setAberto((atual) => (atual && ids.has(atual) ? null : atual))
    avisar(translate('texto.bloco.removido', { nome }))
  }, [avisar, encerrarProcesso, perguntas, removeNode, setNodes, vivo])

  /** `false` = a mensagem não saiu; o motivo já foi avisado. */
  const dizer = useCallback(async (node: CanvasFlowNode, texto: string): Promise<boolean> => {
    const snapshot = store.getSnapshot(node.id)
    // Um Enter às cegas numa pergunta de permissão aprovaria a ação: a mesma trava dos horários.
    const impedimento = !texto
      ? translate('texto.agente.dizerVazio')
      : !snapshot
        ? translate('texto.agente.dizerAbraAntes')
        : scheduleRunBlocker(node.data.command, node.data.args, snapshot.activity)
    if (impedimento) {
      avisar(impedimento)
      return false
    }
    const resultado = await store.pasteText(node.id, texto, { submit: true, insertion: createPromptInsertion({ source: 'manual', content: texto }) })
    avisar(translate(resultado.delivered ? 'texto.agente.dito' : 'texto.agente.naoDito'))
    return resultado.delivered
  }, [avisar, store])

  const renomear = useCallback((node: CanvasFlowNode, nome: string) => {
    if (!nome) return
    mudarDados(node.id, () => ({ label: nome }))
    // Com o terminal aberto, o agente fica sabendo do nome novo, como no canvas.
    if (node.type === 'terminal' && isKnownAgentCommand(node.data.command) && store.getSnapshot(node.id)) {
      void store.sendText(node.id, toSubmittedTerminalText(`A partir de agora, seu nome neste canvas é "${nome}".`), { kind: 'rename' })
    }
  }, [mudarDados, store])

  const esquecerConversa = useCallback(async (node: CanvasFlowNode) => {
    if (!(await perguntas.confirmar(translate('agentes.detalhes.confirmaEsquecer')))) return
    const salva = node.data.agentSession as unknown
    terminalRunRegistry.forgetAgentSessions(node.id, [
      store.getSessionMetadata(node.id)?.agentSession?.sessionId,
      isAgentSessionReference(salva) ? salva.sessionId : undefined,
    ])
    mudarDados(node.id, () => ({ agentSession: undefined, resumeFailure: undefined }))
    avisar(translate('texto.agente.esquecida'))
  }, [avisar, mudarDados, perguntas, store])

  /** `agente N configurar`: um campo por vez, até escolher "pronto". Agente, pasta e conta são fixos, como no canvas. */
  const configurar = useCallback(async (id: string) => {
    for (;;) {
      const node = agora.current.nodes.find((item) => item.id === id)
      if (!node) return
      const { data } = node
      const fixo = AGENTS.find((item) => item.command === data.command && !item.isLauncher)
      // A lista de modelos é a da conta do bloco; sem ela, a fixa.
      const agente = fixo && applyAccountEntry(AGENTS, fixo.id, await readAccountModelEntry(fixo.id, data.accountId ?? '')).find((item) => item.id === fixo.id)
      const args = lerArgsDoAgente(data.args)
      const { github } = agora.current
      const githubOpcoes = github ? buildGithubChoiceOptions(github, data.githubSessionChoice).filter((item) => !item.disabled) : []
      const padrao = translate('agentes.esforco.padrao')
      const simNao = (valor: boolean) => translate(valor ? 'texto.sim' : 'texto.nao')
      const esforcos = agente ? getEffortLevels(agente, args.modelo) : null
      const campo = await perguntas.escolher(translate('texto.configurar.titulo', { nome: data.label || 'Terminal' }), [
        { valor: 'nome', rotulo: translate('texto.campo.nome'), detalhe: data.label },
        ...(agente && !agente.terminalOnly ? [{ valor: 'modelo', rotulo: translate('texto.campo.modelo'), detalhe: args.modelo || padrao }] : []),
        ...(esforcos ? [{ valor: 'esforco', rotulo: translate('texto.campo.esforco'), detalhe: args.esforco || padrao }] : []),
        ...(agente ? [{ valor: 'acesso', rotulo: translate('texto.campo.acesso'), detalhe: simNao(args.acessoTotal) }] : []),
        { valor: 'responsavel', rotulo: translate('texto.campo.responsavel'), detalhe: data.responsible || '-' },
        ...(githubOpcoes.length
          ? [{ valor: 'github', rotulo: 'GitHub', detalhe: githubOpcoes.find((item) => item.value === (data.githubSessionChoice ?? 'default'))?.label }]
          : []),
        { valor: FIM, rotulo: translate('texto.configurar.pronto') },
      ])
      if (!campo || campo === FIM) return

      const gravar = (patch: Partial<CanvasNodeData>) => {
        // O laço relê o bloco antes do próximo render.
        agora.current.nodes = agora.current.nodes.map((item) => (item.id === id ? { ...item, data: { ...item.data, ...patch } } : item))
        mudarDados(id, () => patch)
      }
      const gravarArgs = (mudanca: Partial<EscolhasDoAgente>) => {
        if (!agente) return
        gravar({ args: trocarArgsDoAgente(agente, data.args, mudanca) })
        avisar(translate(vivo(id) ? 'texto.configurar.valeAoReiniciar' : 'texto.configurar.salvo'))
      }
      if (campo === 'nome') {
        const nome = await perguntas.texto(translate('texto.campo.nome'))
        if (nome) {
          renomear(node, nome)
          agora.current.nodes = agora.current.nodes.map((item) => (item.id === id ? { ...item, data: { ...item.data, label: nome } } : item))
        }
      } else if (campo === 'modelo' && agente) {
        const modelo = await perguntas.escolher(translate('texto.campo.modelo'), ['', ...agente.models].map((item) => {
          const opcao = modelOption(agente, item)
          return { valor: opcao.value, rotulo: opcao.label, detalhe: opcao.description }
        }))
        if (modelo !== null) gravarArgs({ modelo, ...(isEffortValidForModel(agente, modelo, args.esforco) ? {} : { esforco: '' }) })
      } else if (campo === 'esforco') {
        const esforco = await perguntas.escolher(translate('texto.campo.esforco'), [
          { valor: '', rotulo: padrao },
          ...(esforcos ?? []).map((nivel) => ({ valor: nivel, rotulo: nivel })),
        ])
        if (esforco !== null) gravarArgs({ esforco })
      } else if (campo === 'acesso') {
        if (args.acessoTotal || (await perguntas.confirmar(translate('texto.configurar.confirmarAcesso')))) gravarArgs({ acessoTotal: !args.acessoTotal })
      } else if (campo === 'responsavel') {
        const responsavel = await perguntas.texto(translate('texto.campo.responsavel'))
        if (responsavel !== null) gravar({ responsible: responsavel.slice(0, 60) || undefined })
      } else if (campo === 'github') {
        const escolha = await perguntas.escolher('GitHub', githubOpcoes.map((item) => ({ valor: item.value, rotulo: item.label, detalhe: item.description })))
        if (escolha !== null) gravar({ githubSessionChoice: escolha })
      }
    }
  }, [avisar, mudarDados, perguntas, renomear, vivo])

  /** A hora em que o processo subiu, para o "aberto há" do canvas. */
  const registrarInicio = useCallback((id: string, startedAt: number) => {
    mudarDados(id, (data) => (data.sessionStartedAt === startedAt ? null : { sessionStartedAt: startedAt }))
  }, [mudarDados])

  const terminais = useMemo(() => nodes.filter((node) => node.type === 'terminal'), [nodes])

  return {
    nodes, terminais, estados, pronto, loadFailed, aberto,
    // Até saber se o app acabou de atualizar, não dá para dizer se eles continuam sozinhos.
    retomada: continuarAgora === null ? null : retomada,
    voltar: useCallback(() => setAberto(null), []),
    abrir, garantir, criarAgente, criarBloco, configurar, reiniciar, parar, remover, dizer, renomear, esquecerConversa, mudarDados, registrarInicio,
  }
}

export type AgentesTexto = ReturnType<typeof useAgentesTexto>
