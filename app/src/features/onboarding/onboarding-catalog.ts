import type { CanvasTool } from '../canvas/components/tools/CanvasToolsMenu'
import type { CanvasTriggerNodeType } from './onboarding-canvas-triggers'
import type { MessageKey } from './onboarding-messages'
import { TOPIC_TOURS, criar, elementos, ferramentas, organizar, type TopicTourId } from './onboarding-topic-tours'

/**
 * Catálogo versionado do tutorial e das novidades.
 *
 * O catálogo diz O QUE existe neste build: os tours, os passos, onde cada passo
 * aponta e quais funções contam como novidade. O que a pessoa já viu fica no
 * estado persistido (`onboarding-state.ts`), e a detecção de "novo" é sempre por
 * IDENTIDADE: um id deste catálogo que não está em `knownFeatures`. Nunca por
 * versão do app, hash ou comparação de arquivo, que mudam a cada build sem que
 * nada de novo exista para a pessoa.
 *
 * Os textos ficam só como chaves (`MessageKey`): as mensagens moram no chunk
 * preguiçoso da interface. Este módulo vem no chunk preguiçoso da store (a
 * interface o reusa); o chunk do canvas não o carrega.
 *
 * Como anunciar uma função nova: acrescente a entrada em `ONBOARDING_FEATURES`
 * (e o tour dela em `ONBOARDING_TOURS`), suba `ONBOARDING_CATALOG_REVISION` e
 * registre a revisão nova em `CATALOG_HISTORY`. Um gatilho de canvas também põe
 * o tipo do bloco em `CANVAS_TRIGGER_NODE_TYPES` (`onboarding-canvas-triggers.ts`);
 * sem isso o build reprova. Ids nunca são removidos nem renomeados: uma entrada
 * aposentada ganha `retired: true`.
 *
 * O tour inicial é curto (só o essencial para começar). Para que serve cada
 * função fica nos tours por assunto (`onboarding-topic-tours.ts`), que a Ajuda
 * lista sempre; um tour novo ali entra em `CATALOG_HISTORY` como os outros.
 */

/** Onde um passo pode apontar; cada id vira um seletor estável no DOM. */
export type AnchorId =
  | 'rail-menu'
  | 'rail-projetos'
  | 'rail-ajuda'
  | 'rail-configuracoes'
  | 'secao-criar'
  | 'criar-agente'
  | 'criar-bloco'
  | 'criar-pagina-web'
  | 'criar-imagem'
  | 'criar-abrir-imagem'
  | 'criar-grupo'
  | 'secao-organizar'
  | 'secao-ferramentas'
  | 'inspector-elementos'
  | 'inspector-puck'
  | 'rail-chat'
  | 'rail-notificacoes'
  | 'rail-atalhos'
  | 'topo-buscar'
  | 'topo-telas'
  | 'topo-perguntar'
  | 'topo-ditado'
  | ToolAnchorId
  | 'canvas-zoom'
  | 'canvas-minimapa'
  | 'canvas'

/** Botões da seção Ferramentas (`CanvasToolsMenu`). */
export type ToolAnchorId =
  | 'tool-notes'
  | 'tool-models'
  | 'tool-prompts'
  | 'tool-skills'
  | 'tool-git'
  | 'tool-fetch-all'
  | 'tool-notion-tasks'
  | 'tool-n8n-executions'
  | 'tool-agent-usage'
  | 'tool-orchestrator'
  | 'tool-qa-logger'
  | 'tool-agent-canvas-write'
  | 'tool-agent-presets'
  | 'tool-cli-plugins'
  | 'tool-android-device'
  | 'tool-export'

export type CardSide = 'direita' | 'esquerda' | 'baixo' | 'cima'

/**
 * Um alvo de um passo. Os alvos de um passo formam uma cadeia: o primeiro visível
 * vence, e o texto (`body`) acompanha o alvo escolhido. `label` é o nome acessível
 * real do alvo, e o texto precisa citá-lo (conferido em teste e no smoke).
 */
export type StepTarget = {
  anchor: AnchorId
  body: MessageKey
  /** Linha a mais no card quando este alvo é o que abre o controle do texto ("abra a seção X"). */
  hint?: MessageKey
  label: string
  side?: CardSide
}

export type StepDef = {
  id: string
  title: MessageKey
  targets: readonly StepTarget[]
  /** Passo omitido quando a capability não está disponível neste ambiente. */
  requires?: string
}

export type TourKind = 'primeiro-uso' | 'novidade' | 'assunto'

export type TourDef = {
  id: string
  /** Sobe quando o roteiro muda; não reabre nada, só marca "Atualizado" na Ajuda. */
  version: number
  kind: TourKind
  title: MessageKey
  steps: readonly StepDef[]
  /** O tour começa perguntando quem é a pessoa; sem resposta vale `steps`. */
  perfil?: { pergunta: StepDef; roteiros: Readonly<Record<Perfil, readonly StepDef[]>> }
  retired?: boolean
}

export const PERFIS = ['programador', 'fora-da-area', 'curioso', 'hobby', 'aprender'] as const
export type Perfil = (typeof PERFIS)[number]

export type FeatureTrigger =
  | { tipo: 'capability'; requires?: string }
  | { tipo: 'canvas'; nodeType: string }

export type FeatureDef = {
  id: string
  tourId: string
  title: MessageKey
  trigger: FeatureTrigger
  /** Quem já usava o app antes desta função também recebe o aviso (uma vez). */
  anunciarParaQuemJaUsa?: boolean
  retired?: boolean
}

/** Forma genérica do catálogo, usada também pelos catálogos de fixture dos testes. */
export type OnboardingCatalog = {
  revision: number
  tours: Readonly<Record<string, TourDef>>
  features: readonly FeatureDef[]
}

const anchor = (id: AnchorId) => `[data-felixo-tour-anchor="${id}"]`

/** Seletor de cada âncora. O canvas usa a própria região, que sempre existe no canvas. */
export const ONBOARDING_ANCHORS: Readonly<Record<AnchorId, string>> = Object.freeze({
  'rail-menu': anchor('rail-menu'),
  'rail-projetos': anchor('rail-projetos'),
  'rail-ajuda': anchor('rail-ajuda'),
  'rail-configuracoes': anchor('rail-configuracoes'),
  'secao-criar': anchor('secao-criar'),
  'criar-agente': anchor('criar-agente'),
  'criar-bloco': anchor('criar-bloco'),
  'criar-pagina-web': anchor('criar-pagina-web'),
  'criar-imagem': anchor('criar-imagem'),
  'criar-abrir-imagem': anchor('criar-abrir-imagem'),
  'criar-grupo': anchor('criar-grupo'),
  'secao-organizar': anchor('secao-organizar'),
  'secao-ferramentas': anchor('secao-ferramentas'),
  'inspector-elementos': anchor('inspector-elementos'),
  'inspector-puck': anchor('inspector-puck'),
  'rail-chat': anchor('rail-chat'),
  'rail-notificacoes': anchor('rail-notificacoes'),
  'rail-atalhos': anchor('rail-atalhos'),
  'topo-buscar': anchor('topo-buscar'),
  'topo-telas': anchor('topo-telas'),
  'topo-perguntar': anchor('topo-perguntar'),
  'topo-ditado': anchor('topo-ditado'),
  'tool-notes': anchor('tool-notes'),
  'tool-models': anchor('tool-models'),
  'tool-prompts': anchor('tool-prompts'),
  'tool-skills': anchor('tool-skills'),
  'tool-git': anchor('tool-git'),
  'tool-fetch-all': anchor('tool-fetch-all'),
  'tool-notion-tasks': anchor('tool-notion-tasks'),
  'tool-n8n-executions': anchor('tool-n8n-executions'),
  'tool-agent-usage': anchor('tool-agent-usage'),
  'tool-orchestrator': anchor('tool-orchestrator'),
  'tool-qa-logger': anchor('tool-qa-logger'),
  'tool-agent-canvas-write': anchor('tool-agent-canvas-write'),
  'tool-agent-presets': anchor('tool-agent-presets'),
  'tool-cli-plugins': anchor('tool-cli-plugins'),
  'tool-android-device': anchor('tool-android-device'),
  'tool-export': anchor('tool-export'),
  'canvas-zoom': anchor('canvas-zoom'),
  // O Mini Map é do React Flow, que não repassa atributo: a classe que o canvas põe nele serve de âncora.
  'canvas-minimapa': '.react-flow__minimap.felixo-canvas-minimap',
  canvas: '[data-felixo-region="canvas"]',
})

/**
 * Âncoras que não somem com a sidebar recolhida nem com seção fechada. Toda cadeia
 * de alvos termina numa delas, então nenhum passo fica sem ter para onde apontar.
 */
export const ALWAYS_VISIBLE_ANCHORS: readonly AnchorId[] = Object.freeze([
  'rail-menu',
  'rail-projetos',
  'rail-ajuda',
  'rail-configuracoes',
  'rail-chat',
  'rail-notificacoes',
  'rail-atalhos',
  'topo-buscar',
  'topo-telas',
  'topo-perguntar',
  'topo-ditado',
  'canvas',
])

export type TourId = 'inicial' | 'novidade-ajuda' | 'novidade-cadeia-contas' | 'novidade-tours' | TopicTourId
export type FeatureId = 'feature.ajuda' | 'feature.cadeia-contas' | 'feature.tours-por-assunto'
/** Nenhuma capability condicional no catálogo v1; o tipo existe para os passos e features futuros. */
export type CapabilityId = string

export const ONBOARDING_CATALOG_REVISION = 3

/**
 * Livro de versões do catálogo: cada revisão lista TODOS os ids vigentes nela.
 * O teste exige que os ids atuais sejam a união do histórico, que a última
 * revisão seja a atual e que nenhum id suma. Um bump esquecido reprova o teste,
 * mas nunca quebra a detecção, que é por id.
 */
export const CATALOG_HISTORY = [
  { revision: 1, tours: ['inicial', 'novidade-ajuda'], features: ['feature.ajuda'] },
  {
    revision: 2,
    tours: ['inicial', 'novidade-ajuda', 'novidade-cadeia-contas'],
    features: ['feature.ajuda', 'feature.cadeia-contas'],
  },
  {
    revision: 3,
    tours: [
      'inicial',
      'novidade-ajuda',
      'novidade-cadeia-contas',
      'novidade-tours',
      'assunto-agentes',
      'assunto-receitas',
      'assunto-notas',
      'assunto-organizar',
      'assunto-git',
      'assunto-projetos',
      'assunto-operacao',
      'assunto-contas',
      'assunto-voz',
      'assunto-config',
    ],
    features: ['feature.ajuda', 'feature.cadeia-contas', 'feature.tours-por-assunto'],
  },
] as const

const PASSO_MENU_AGENTE = {
  anchor: 'rail-menu',
  body: 'passo.agente.corpo-menu',
  label: 'menu do canvas',
  side: 'direita',
} as const satisfies StepTarget

const PASSO_PROJETO: StepDef = {
  id: 'projeto',
  title: 'passo.projeto.titulo',
  targets: [{ anchor: 'rail-projetos', body: 'passo.projeto.corpo', label: 'Projetos', side: 'direita' }],
}
const PASSO_AGENTE: StepDef = {
  id: 'agente',
  title: 'passo.agente.titulo',
  targets: [
    // A moldura das duas metades, nunca a metade "Agente" que lança a CLI.
    { anchor: 'criar-agente', body: 'passo.agente.corpo', label: 'Agente', side: 'direita' },
    { anchor: 'secao-criar', body: 'passo.agente.corpo-secao', label: 'Criar', side: 'direita' },
    PASSO_MENU_AGENTE,
  ],
}
const PASSO_CONTEXTO: StepDef = {
  id: 'contexto',
  title: 'passo.contexto.titulo',
  targets: [
    { anchor: 'criar-bloco', body: 'passo.contexto.corpo', label: 'Novo bloco', side: 'direita' },
    { anchor: 'secao-criar', body: 'passo.contexto.corpo-secao', label: 'Criar', side: 'direita' },
    { anchor: 'rail-menu', body: 'passo.contexto.corpo-menu', label: 'menu do canvas', side: 'direita' },
  ],
}
const PASSO_ORGANIZAR: StepDef = {
  id: 'organizar',
  title: 'passo.organizar.titulo',
  // O cabeçalho da seção (sempre à vista com a sidebar aberta); o tour não clica em Organizar.
  targets: [
    { anchor: 'secao-organizar', body: 'passo.organizar.corpo', label: 'Organizar', side: 'direita' },
    { anchor: 'rail-menu', body: 'passo.organizar.corpo-menu', label: 'menu do canvas', side: 'direita' },
  ],
}
const PASSO_TERMINAL: StepDef = {
  id: 'terminal',
  title: 'passo.terminal.titulo',
  targets: [
    { anchor: 'inspector-elementos', body: 'passo.terminal.corpo', label: 'Elementos', side: 'esquerda' },
    { anchor: 'inspector-puck', body: 'passo.terminal.corpo-puck', label: 'elementos', side: 'esquerda' },
    { anchor: 'canvas', body: 'passo.terminal.corpo-canvas', label: 'canvas' },
  ],
}
const PASSO_AJUDA: StepDef = {
  id: 'ajuda',
  title: 'passo.ajuda.titulo',
  targets: [{ anchor: 'rail-ajuda', body: 'passo.ajuda.corpo', label: 'Ajuda', side: 'direita' }],
}

/** Variantes de texto por perfil: mesmo passo e mesma âncora, outra explicação. */
const agente = (body: MessageKey): StepDef => ({ ...PASSO_AGENTE, targets: criar('criar-agente', 'Agente', body) })
const projeto = (body: MessageKey): StepDef => ({ ...PASSO_PROJETO, targets: [{ ...PASSO_PROJETO.targets[0], body }] })
const contexto = (body: MessageKey): StepDef => ({ ...PASSO_CONTEXTO, targets: criar('criar-bloco', 'Novo bloco', body) })

const AGENTE_SIMPLES = agente('passo.simples-agente.corpo')
const PROJETO_SIMPLES = projeto('passo.simples-projeto.corpo')
const CONTEXTO_SIMPLES = contexto('passo.simples-contexto.corpo')

const ROTEIROS: Readonly<Record<Perfil, readonly StepDef[]>> = {
  // Terminal cedo e o que o agente mudou no código; organizar o canvas fica na Ajuda.
  programador: [
    PASSO_PROJETO,
    PASSO_AGENTE,
    PASSO_TERMINAL,
    { id: 'mudancas', title: 'passo.git-mudancas.titulo', targets: ferramentas('tool-git', 'Source Control', 'passo.git-mudancas.corpo') },
    PASSO_CONTEXTO,
    PASSO_AJUDA,
  ],
  'fora-da-area': [AGENTE_SIMPLES, PROJETO_SIMPLES, CONTEXTO_SIMPLES, PASSO_AJUDA],
  curioso: [AGENTE_SIMPLES, CONTEXTO_SIMPLES, PASSO_AJUDA],
  hobby: [
    AGENTE_SIMPLES,
    PROJETO_SIMPLES,
    CONTEXTO_SIMPLES,
    { ...PASSO_ORGANIZAR, targets: organizar('passo.simples-organizar.corpo') },
    PASSO_AJUDA,
  ],
  aprender: [
    agente('passo.conceito-agente.corpo'),
    { id: 'terminal', title: 'passo.terminal.titulo', targets: elementos('passo.conceito-terminal.corpo') },
    contexto('passo.conceito-contexto.corpo'),
    projeto('passo.conceito-projeto.corpo'),
    PASSO_AJUDA,
  ],
}

/** A pergunta aponta a Ajuda, que é onde dá para trocar a resposta. */
const PERGUNTA_PERFIL: StepDef = {
  id: 'perfil',
  title: 'perfil.pergunta.titulo',
  targets: [{ anchor: 'rail-ajuda', body: 'perfil.pergunta.corpo', label: 'Ajuda', side: 'direita' }],
}

export const ONBOARDING_TOURS = {
  inicial: {
    id: 'inicial',
    version: 4,
    kind: 'primeiro-uso',
    title: 'tour.inicial.titulo',
    steps: [PASSO_PROJETO, PASSO_AGENTE, PASSO_CONTEXTO, PASSO_ORGANIZAR, PASSO_TERMINAL, PASSO_AJUDA],
    perfil: { pergunta: PERGUNTA_PERFIL, roteiros: ROTEIROS },
  },
  'novidade-ajuda': {
    id: 'novidade-ajuda',
    version: 1,
    kind: 'novidade',
    title: 'tour.novidade-ajuda.titulo',
    steps: [
      {
        id: 'ajuda-novidade',
        title: 'passo.ajuda-novidade.titulo',
        targets: [{ anchor: 'rail-ajuda', body: 'passo.ajuda-novidade.corpo', label: 'Ajuda', side: 'direita' }],
      },
    ],
  },
  'novidade-cadeia-contas': {
    id: 'novidade-cadeia-contas',
    version: 2,
    kind: 'novidade',
    title: 'tour.novidade-cadeia-contas.titulo',
    steps: [
      {
        id: 'cadeia-contas-novidade',
        title: 'passo.cadeia-contas-novidade.titulo',
        // A cadeia mora nas Configurações, que o tour não abre: aponta o botão delas
        // (sempre visível no trilho) e o texto dá o resto do caminho.
        targets: [{ anchor: 'rail-configuracoes', body: 'passo.cadeia-contas-novidade.corpo', label: 'Configurações', side: 'direita' }],
      },
    ],
  },
  'novidade-tours': {
    id: 'novidade-tours',
    version: 1,
    kind: 'novidade',
    title: 'tour.novidade-tours.titulo',
    steps: [
      {
        id: 'tours-novidade',
        title: 'passo.tours-novidade.titulo',
        targets: [{ anchor: 'rail-ajuda', body: 'passo.tours-novidade.corpo', label: 'Ajuda', side: 'direita' }],
      },
    ],
  },
  ...TOPIC_TOURS,
} as const satisfies Record<TourId, TourDef & { id: TourId }>

/**
 * Gatilho aceito no catálogo deste build: um de canvas só com tipo listado em
 * `CANVAS_TRIGGER_NODE_TYPES`, que é o que o canvas observa sem carregar o catálogo.
 */
type BuildFeatureTrigger =
  | Extract<FeatureTrigger, { tipo: 'capability' }>
  | { tipo: 'canvas'; nodeType: CanvasTriggerNodeType }

export const ONBOARDING_FEATURES = [
  {
    id: 'feature.ajuda',
    tourId: 'novidade-ajuda',
    title: 'novidade.ajuda.titulo',
    trigger: { tipo: 'capability' },
    // A própria Ajuda é novidade para quem já usava o app: sem o aviso, ninguém
    // descobriria onde reabrir o tutorial (decisão a + c do plano).
    anunciarParaQuemJaUsa: true,
  },
  {
    id: 'feature.cadeia-contas',
    tourId: 'novidade-cadeia-contas',
    title: 'novidade.cadeia-contas.titulo',
    trigger: { tipo: 'capability' },
    // A cadeia vem desligada: sem o aviso, quem já usava o app não a descobre.
    anunciarParaQuemJaUsa: true,
  },
  {
    id: 'feature.tours-por-assunto',
    tourId: 'novidade-tours',
    title: 'novidade.tours.titulo',
    trigger: { tipo: 'capability' },
    // Os tours só aparecem na Ajuda: sem o aviso, quem já usava não os procura.
    anunciarParaQuemJaUsa: true,
  },
] as const satisfies ReadonlyArray<FeatureDef & { id: FeatureId; tourId: TourId; trigger: BuildFeatureTrigger }>

/**
 * Guarda de compilação: toda ferramenta do canvas é "base" (coberta pelo tutorial
 * ou fora dele de propósito) ou uma novidade do catálogo. Uma ferramenta nova em
 * `CanvasTool` reprova o build até alguém decidir o que ela é.
 */
export const CANVAS_TOOL_FEATURES = {
  search: 'base',
  notifications: 'base',
  projects: 'base',
  notes: 'base',
  models: 'base',
  prompts: 'base',
  skills: 'base',
  git: 'base',
  fetchAll: 'base',
  notionTasks: 'base',
  n8nExecutions: 'base',
  agentUsage: 'base',
  orchestrator: 'base',
  qaLogger: 'base',
  agentCanvasWrite: 'base',
  agentPresets: 'base',
  cliPlugins: 'base',
  androidDevice: 'base',
  shortcuts: 'base',
} as const satisfies Record<CanvasTool, 'base' | FeatureId>

export const defaultOnboardingCatalog: OnboardingCatalog = Object.freeze({
  revision: ONBOARDING_CATALOG_REVISION,
  tours: ONBOARDING_TOURS,
  features: ONBOARDING_FEATURES,
})
