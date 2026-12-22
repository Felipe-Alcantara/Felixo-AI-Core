import ELK, { type ElkExtendedEdge, type ElkNode } from 'elkjs/lib/elk-api.js'
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url'
import type { Diagrama, Ligacao, No } from './modelo'

export interface Ponto {
  x: number
  y: number
}
export interface Caixa extends Ponto {
  largura: number
  altura: number
}
export interface Rota {
  pontos: Ponto[]
  rotulo?: Caixa
}
export interface Posicoes {
  /** Tamanho do desenho inteiro. */
  largura: number
  altura: number
  /** Posição relativa ao grupo que contém a caixa. */
  caixas: Record<string, Caixa>
  /** Na mesma ordem de `diagrama.ligacoes`, em coordenadas do desenho inteiro. */
  rotas: Rota[]
}

const limitar = (n: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, n)))

// shortcut: tamanho estimado pelo número de letras; medir no DOM se algum texto real for cortado.
function tamanhoDaCaixa({ nome, descricao = '' }: No) {
  const width = limitar(Math.max(nome.length * 9.4 + 68, descricao.length * 3.6 + 40), 160, 250)
  const linhas = Math.min(4, Math.ceil((descricao.length * 8) / (width - 28)))
  return { width, height: 56 + (linhas ? linhas * 17 + 6 : 0) }
}
function tamanhoDoRotulo({ rotulo = '' }: Ligacao) {
  const width = limitar(rotulo.length * 6.8 + 16, 30, 170)
  return { width, height: Math.ceil((rotulo.length * 6.8) / (width - 16)) * 15 + 6 }
}

const OPCOES = {
  'elk.algorithm': 'layered',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.edgeRouting': 'ORTHOGONAL',
  // Numa volta (a -> b -> a), quem aparece primeiro na leitura fica antes no desenho.
  'elk.layered.cycleBreaking.strategy': 'DEPTH_FIRST',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.json.edgeCoords': 'ROOT',
  'elk.spacing.nodeNode': '34',
  'elk.spacing.edgeNode': '22',
  'elk.spacing.edgeEdge': '16',
  'elk.layered.spacing.nodeNodeBetweenLayers': '24',
  'elk.layered.spacing.edgeNodeBetweenLayers': '16',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '16',
}

// O ELK (1,6 MB) roda no próprio worker dele, criado no primeiro desenho.
let elk: InstanceType<typeof ELK> | undefined

export async function posicionar(d: Diagrama): Promise<Posicoes> {
  elk ??= new ELK({ workerFactory: () => new Worker(elkWorkerUrl) })
  const opcoes = { ...OPCOES, 'elk.direction': d.direcao === 'baixo' ? 'DOWN' : 'RIGHT' }
  const filhos = (grupo?: string): ElkNode[] => [
    ...d.grupos
      .filter((g) => g.grupo === grupo)
      .map((g) => ({
        id: g.id,
        layoutOptions: {
          ...opcoes,
          'elk.padding': '[top=52,left=22,bottom=22,right=22]',
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': `(${Math.round(g.nome.length * 8.4 + 50)}, 80)`,
        },
        children: filhos(g.id),
      })),
    ...d.nos.filter((n) => n.grupo === grupo).map((n) => ({ id: n.id, ...tamanhoDaCaixa(n) })),
  ]
  const edges: ElkExtendedEdge[] = d.ligacoes.map((l, i) => ({
    id: `ligacao:${i}`,
    sources: [l.de],
    targets: [l.para],
    labels: l.rotulo ? [{ text: l.rotulo, ...tamanhoDoRotulo(l), layoutOptions: { 'elk.edgeLabels.inline': 'true' } }] : [],
  }))
  // Segue a ordem do arquivo: mudar uma linha não embaralha o desenho. O ELK só aceita isto na raiz.
  const daRaiz = { ...opcoes, 'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES' }
  const grafo: ElkNode = { id: 'raiz:', layoutOptions: daRaiz, children: filhos(), edges }
  const pronto = await elk.layout(grafo)

  // Sem protótipo: o id vem do texto, e "__proto__" é um id que os leitores aceitam.
  const caixas: Posicoes['caixas'] = Object.create(null)
  const guardar = (nos: ElkNode[] = []) => {
    for (const { id, x = 0, y = 0, width = 0, height = 0, children } of nos) {
      caixas[id] = { x, y, largura: width, altura: height }
      guardar(children)
    }
  }
  guardar(pronto.children)

  const rotas = (pronto.edges as ElkExtendedEdge[]).map(({ sections, labels }): Rota => {
    const [rotulo] = labels ?? []
    return {
      pontos: (sections ?? []).flatMap((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]),
      rotulo: rotulo && { x: rotulo.x!, y: rotulo.y!, largura: rotulo.width!, altura: rotulo.height! },
    }
  })
  return { largura: pronto.width ?? 0, altura: pronto.height ?? 0, caixas, rotas }
}
