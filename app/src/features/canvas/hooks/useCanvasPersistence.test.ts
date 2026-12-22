import { describe, expect, it } from 'vitest'
import {
  sortByOrderIndex,
  toFlowNode,
  toPersistedNode,
  withOrderIndex,
} from './useCanvasPersistence'
import type { CanvasNodeData, CanvasNodeType, PersistedCanvasNode } from '../types'

function node(
  id: string,
  data: CanvasNodeData = {},
  type: CanvasNodeType = 'terminal',
): PersistedCanvasNode {
  return { id, type, position: { x: 0, y: 0 }, data }
}

describe('sortByOrderIndex', () => {
  it('restores the user dock order regardless of how the backend listed the nodes', () => {
    // The repository lists by `updated_at`, so a node saved last comes back
    // last no matter where the user put it — this is what the stored index is
    // for.
    const loaded = [
      node('c', { orderIndex: 2 }),
      node('a', { orderIndex: 0 }),
      node('b', { orderIndex: 1 }),
    ]
    expect(sortByOrderIndex(loaded).map((item) => item.id)).toEqual(['a', 'b', 'c'])
  })

  it('keeps nodes without a stored index after the ordered ones, in load order', () => {
    const loaded = [node('new'), node('older'), node('placed', { orderIndex: 0 })]
    expect(sortByOrderIndex(loaded).map((item) => item.id)).toEqual([
      'placed',
      'new',
      'older',
    ])
  })

  it('keeps load order for a canvas that has never been reordered', () => {
    const loaded = [node('a'), node('b'), node('c')]
    expect(sortByOrderIndex(loaded).map((item) => item.id)).toEqual(['a', 'b', 'c'])
  })

  it('falls back to load order for duplicate indices instead of ordering arbitrarily', () => {
    const loaded = [
      node('second', { orderIndex: 1 }),
      node('tie-a', { orderIndex: 0 }),
      node('tie-b', { orderIndex: 0 }),
    ]
    expect(sortByOrderIndex(loaded).map((item) => item.id)).toEqual([
      'tie-a',
      'tie-b',
      'second',
    ])
  })

  it('does not mutate the loaded array', () => {
    const loaded = [node('b', { orderIndex: 1 }), node('a', { orderIndex: 0 })]
    sortByOrderIndex(loaded)
    expect(loaded.map((item) => item.id)).toEqual(['b', 'a'])
  })
})

describe('withOrderIndex', () => {
  it('carimba o índice em quem não tem, congelando a ordem carregada', () => {
    // Um canvas que nunca foi reordenado volta na ordem de `updated_at`:
    // arrastar um bloco o jogaria para o fim do dock no próximo início. O
    // carimbo transforma a ordem atual em identidade.
    const stamped = withOrderIndex([node('a'), node('b'), node('c')])

    expect(stamped.map((item) => item.data.orderIndex)).toEqual([0, 1, 2])
  })

  it('corrige índice desalinhado da posição real', () => {
    const stamped = withOrderIndex([node('a', { orderIndex: 7 }), node('b')])

    expect(stamped.map((item) => item.data.orderIndex)).toEqual([0, 1])
  })

  it('devolve o mesmo objeto para quem já está certo, para não gravar à toa', () => {
    const correct = node('a', { orderIndex: 0 })
    const wrong = node('b')

    const stamped = withOrderIndex([correct, wrong])

    expect(stamped[0]).toBe(correct)
    expect(stamped[1]).not.toBe(wrong)
  })
})

describe('canvas persistence boundaries', () => {
  it('does not persist the one-shot handoff transcript', () => {
    const persisted = toPersistedNode({
      id: 'handoff',
      type: 'terminal',
      position: { x: 0, y: 0 },
      data: {
        command: 'codex',
        initialText: 'standing instruction',
        handoffText: 'terminal output that may contain a secret',
        initialTextIsHandoff: true,
        // Primeiro pedido de preset: o par sem o pedido e o da caixa do bloco da API.
        contextWithoutRequest: 'standing instruction',
        apiFirstRequest: 'first request',
      },
    })

    expect(persisted.data.initialText).toBe('standing instruction')
    expect(persisted.data.handoffText).toBeUndefined()
    expect(persisted.data).not.toHaveProperty('contextWithoutRequest')
    expect(persisted.data).not.toHaveProperty('apiFirstRequest')
    // Derivado da passagem a cada render; gravado, sobreviveria à passagem.
    expect(persisted.data).not.toHaveProperty('initialTextIsHandoff')
  })

  it('não persiste o ticket da cadeia; modo e origem da continuação ficam', () => {
    const origin = {
      switchEventId: 'proposta-1',
      fromNodeId: 'bloco-1',
      reasonClass: 'limit' as const,
      decidedAt: '2026-09-28T17:33:00.000Z',
    }
    const persisted = toPersistedNode({
      id: 'continuacao',
      type: 'terminal',
      position: { x: 0, y: 0 },
      data: {
        command: 'codex',
        accountId: 'conta-b',
        accountMode: 'chain',
        chainTicket: 'proposta-1',
        chainOrigin: origin,
        chainSuccessorNodeId: 'bloco-3',
      },
    })

    // Um ticket gravado seria reapresentado no reload; ele vale uma vez.
    expect(persisted.data).not.toHaveProperty('chainTicket')
    expect(persisted.data).toMatchObject({
      accountId: 'conta-b',
      accountMode: 'chain',
      chainOrigin: origin,
      chainSuccessorNodeId: 'bloco-3',
    })
  })

  it('retomada: falha e conversa anterior ficam; escolha, plano e faixa não', () => {
    const agentSession = {
      version: 1 as const,
      provider: 'codex' as const,
      sessionId: 'conversa-atual-123',
      cwd: '/repo',
      capturedAt: 2,
    }
    const resumeFailure = { sessionId: 'conversa-atual-123', reason: 'expired' as const, at: 3 }
    const previousAgentSession = {
      reference: { ...agentSession, sessionId: 'conversa-velha-456', capturedAt: 1 },
      replacedAt: 2,
    }
    const persisted = toPersistedNode({
      id: 'retomada',
      type: 'terminal',
      position: { x: 0, y: 0 },
      data: {
        command: 'codex',
        agentSession,
        resumeFailure,
        previousAgentSession,
        resumeChoice: 'new',
        resumePlan: {
          outcome: 'new',
          reason: 'expired',
          reasons: ['expired'],
          capability: { provider: 'codex', version: '0.156.1', method: 'exact-id', basis: 'documented' },
        },
        resumeCliVersion: '0.156.1',
        resumeVersionPending: true,
        resumeBanner: null,
      },
    })

    // A falha evita repetir a mesma retomada no próximo reload; a conversa
    // anterior é o registro de onde o bloco veio. Nenhum dos dois é apagado.
    expect(persisted.data).toMatchObject({ agentSession, resumeFailure, previousAgentSession })
    // A escolha vale para esta execução: reabrir pergunta de novo.
    expect(persisted.data).not.toHaveProperty('resumeChoice')
    expect(persisted.data).not.toHaveProperty('resumePlan')
    expect(persisted.data).not.toHaveProperty('resumeBanner')
    expect(persisted.data).not.toHaveProperty('resumeCliVersion')
    expect(persisted.data).not.toHaveProperty('resumeVersionPending')
  })

  it('persiste identidade da inserção sem guardar o corpo do prompt', () => {
    const persisted = toPersistedNode({
      id: 'prompt-safe',
      type: 'terminal',
      position: { x: 0, y: 0 },
      data: {
        lastPromptInsertion: {
          id: 'catalog-1',
          name: 'Revisão',
          source: 'catalog',
          content: 'segredo que não deve ser serializado',
          combinedNames: ['Revisão'],
          autoSubmit: true,
          timestamp: '2026-09-16T12:00:00.000Z',
        },
      } as CanvasNodeData,
    })

    expect(persisted.data.lastPromptInsertion).toEqual({
      id: 'catalog-1',
      name: 'Revisão',
      source: 'catalog',
      combinedNames: ['Revisão'],
      autoSubmit: true,
      timestamp: '2026-09-16T12:00:00.000Z',
    })
    expect((persisted.data.lastPromptInsertion as Record<string, unknown>).content).toBeUndefined()
  })

  // Fatia 3 da task Canvas Excalidraw: os dois nodes de desenho usam formatos
  // deliberadamente separados — o leve guarda um JSON de traços simples, o
  // Excalidraw guarda a cena nativa dele — mas o caminho de ida e volta pelo
  // storage é o mesmo bridge genérico dos outros node types, então o que
  // importa testar é que nenhum dos dois campos se perde no round-trip.
  it('round-trips o desenho leve (drawing) entre sessões', () => {
    const strokes = JSON.stringify([{ d: 'M 0 0 L 10 10', color: '#f4f4f5', width: 2 }])
    const flowNode = toFlowNode(node('d1', { strokes, label: 'Rabisco' }, 'drawing'))

    expect(flowNode.data.strokes).toBe(strokes)

    const persisted = toPersistedNode({ ...flowNode, data: { ...flowNode.data, strokes } })
    expect(persisted.type).toBe('drawing')
    expect(persisted.data.strokes).toBe(strokes)
  })

  it('round-trips a cena do Excalidraw (excalidrawDrawing) entre sessões', () => {
    const scene = JSON.stringify({
      elements: [{ id: 'el1', type: 'rectangle' }],
      appState: { viewBackgroundColor: '#ffffff' },
    })
    const flowNode = toFlowNode(node('e1', { scene, label: 'Diagrama' }, 'excalidrawDrawing'))

    expect(flowNode.data.scene).toBe(scene)

    const persisted = toPersistedNode(flowNode)
    expect(persisted.type).toBe('excalidrawDrawing')
    expect(persisted.data.scene).toBe(scene)
  })

  it('abre no mínimo atual o bloco Excalidraw gravado menor, que cortava o menu do editor', () => {
    const antigo = { ...node('e2', {}, 'excalidrawDrawing'), width: 360, height: 280 }
    // Medido no app: o menu "More tools" tem 445 px de largura e termina a 316 px do topo do cartão.
    const aberto = toFlowNode(antigo)
    expect(aberto.width).toBeGreaterThanOrEqual(447)
    expect(aberto.height).toBeGreaterThanOrEqual(318)

    // Bloco maior e os outros tipos ficam como foram gravados.
    expect(toFlowNode({ ...antigo, width: 900, height: 600 })).toMatchObject({ width: 900, height: 600 })
    expect(toFlowNode({ ...node('n2', {}, 'note'), width: 100, height: 90 })).toMatchObject({ width: 100, height: 90 })
  })

  it('nunca persiste o onDataChange injetado nos nodes de desenho', () => {
    // `onDataChange` não é um campo formal de `CanvasNodeData` — é injetado em
    // runtime pelo CanvasView (ver `updateNodeData`), do mesmo jeito pros
    // outros node types. O cast espelha isso; o que o teste garante é que
    // `stripFunctions` some com ele antes de gravar.
    const dataWithHandler = { strokes: '[]', onDataChange: () => {} } as unknown as CanvasNodeData
    const persisted = toPersistedNode({
      id: 'd2',
      type: 'drawing',
      position: { x: 0, y: 0 },
      data: dataWithHandler,
    })

    expect(persisted.data.strokes).toBe('[]')
    expect((persisted.data as Record<string, unknown>).onDataChange).toBeUndefined()
  })
})

describe('frameColor (cor de moldura)', () => {
  it('sobrevive ao ciclo persistir → carregar em todo tipo de bloco', () => {
    const types: CanvasNodeType[] = ['terminal', 'note', 'group', 'file', 'webpage', 'notionTasks', 'drawing', 'excalidrawDrawing']
    for (const type of types) {
      const original = node(`n-${type}`, { frameColor: 'violet' }, type)
      const roundTrip = toPersistedNode(toFlowNode(original))
      expect(roundTrip.data.frameColor).toBe('violet')
    }
  })

  it('nota antiga mantém a cor de papel e não ganha moldura', () => {
    const legacy = node('n1', { color: 'rose', text: 'oi' }, 'note')
    const roundTrip = toPersistedNode(toFlowNode(legacy))
    expect(roundTrip.data.color).toBe('rose')
    expect(roundTrip.data.frameColor).toBeUndefined()
  })
})

describe('cartão "Agente na nuvem" (cloud-session)', () => {
  it('um cartão salvo como launching reabre como falha interrompida e nunca relança (I9)', () => {
    const flow = toFlowNode(
      node('c1', { cloudStatus: 'launching', cloudTask: 'Tarefa', cloudCwd: '/p', orderIndex: 3 }, 'cloud-session'),
    )

    expect(flow.data.cloudStatus).toBe('failed')
    expect(flow.data.cloudError?.code).toBe('interrupted')
    expect(flow.data.cloudTask).toBe('Tarefa')
    // Os campos de outros tipos de dado do bloco continuam intactos.
    expect(flow.data.orderIndex).toBe(3)
  })

  it('um cartão sem dados abre como rascunho vazio', () => {
    const flow = toFlowNode(node('c2', {}, 'cloud-session'))

    expect(flow.data.cloudStatus).toBe('draft')
    expect(flow.data.cloudTask).toBe('')
  })

  it('não grava a lista de projetos injetada nem as funções do cartão', () => {
    const injected = {
      cloudStatus: 'draft',
      cloudTask: 'T',
      cloudProjects: [{ id: 'p', name: 'Projeto', path: '/p' }],
      onDataChange: () => undefined,
      onOpenTerminal: () => undefined,
    } as unknown as CanvasNodeData

    const persisted = toPersistedNode({
      id: 'c3',
      type: 'cloud-session',
      position: { x: 0, y: 0 },
      data: injected,
    })

    expect(persisted.data).toEqual({ cloudStatus: 'draft', cloudTask: 'T' })
  })

  it('o bloco "Tarefas Notion" também não grava a lista de projetos injetada', () => {
    const persisted = toPersistedNode({
      id: 'n1',
      type: 'notionTasks',
      position: { x: 0, y: 0 },
      data: { canvasProjects: [{ id: 'p', name: 'Projeto', path: '/p' }] } as unknown as CanvasNodeData,
    })

    expect(persisted.data).toEqual({})
  })
})

describe('cartão "Agente na nuvem": só os campos permitidos atravessam o carregamento', () => {
  it('descarta o que não pertence ao cartão e o que não é coerente com o status', () => {
    const sujo = {
      label: 'Meu cartão',
      orderIndex: 4,
      frameColor: 'sky',
      cloudStatus: 'draft',
      cloudTask: 'T',
      // Incoerente com "draft": uma sessão e um erro soltos não podem sobreviver.
      cloudSession: { id: 'session_01EXEMPLO', url: 'https://claude.ai/code/session_01EXEMPLO', title: 'x', createdAt: '2026-10-12T00:00:00.000Z' },
      cloudError: { code: 'unknown', message: 'resto de um estado antigo' },
      // Campos de outro tipo de bloco, vindos de um banco adulterado.
      command: 'rm -rf /',
      initialText: 'executa isto',
    } as unknown as CanvasNodeData

    const flow = toFlowNode(node('c9', sujo, 'cloud-session'))

    expect(flow.data).toEqual({
      label: 'Meu cartão',
      orderIndex: 4,
      frameColor: 'sky',
      cloudTask: 'T',
      cloudStatus: 'draft',
      cloudFollowUps: [],
    })
    expect(flow.data).not.toHaveProperty('command')
    expect(flow.data.cloudSession).toBeUndefined()
    expect(flow.data.cloudError).toBeUndefined()
  })
})
