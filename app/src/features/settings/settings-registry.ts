/**
 * Registro das configurações do app: só metadados (nunca valores). Serve à busca
 * do diálogo, ao selo "quando vale" e ao teste de completude
 * (`settings-registry.test.ts`). Cada configuração segue gravando onde gravava;
 * seções complexas (MCP, GitHub, padrões do Claude) são uma entrada só.
 */
import { translate } from '../i18n/i18n-store'
import type { MessageKey } from '../i18n/messages.pt-BR'
import { TOPIC_VIEWS } from './topicos'

/** Tópicos da lateral (plano, seção 3.4). */
export type SettingsTopicId =
  | 'geral'
  | 'aparencia'
  | 'desempenho'
  | 'notificacoes'
  | 'atalhos'
  | 'voz'
  | 'agentes'
  | 'orquestrador'
  | 'terminal-claude'
  | 'contas-e-limites'
  | 'integracoes'
  | 'github'
  | 'navegador'
  | 'privacidade'

/** Mapa cujos valores saem do catálogo na hora da leitura. */
function traduzidos<K extends string>(chaves: Record<K, MessageKey>): Record<K, string> {
  const mapa = {} as Record<K, string>
  for (const id of Object.keys(chaves) as K[]) Object.defineProperty(mapa, id, { enumerable: true, get: () => translate(chaves[id]) })
  return mapa
}

export const SETTINGS_TOPIC_LABELS: Record<SettingsTopicId, string> = traduzidos({
  geral: 'config.topico.geral',
  aparencia: 'config.topico.aparencia',
  desempenho: 'config.topico.desempenho',
  notificacoes: 'config.topico.notificacoes',
  atalhos: 'config.topico.atalhos',
  voz: 'config.topico.voz',
  agentes: 'config.topico.agentes',
  orquestrador: 'config.topico.orquestrador',
  'terminal-claude': 'config.topico.terminal-claude',
  'contas-e-limites': 'config.topico.contas-e-limites',
  integracoes: 'config.topico.integracoes',
  github: 'config.topico.github',
  navegador: 'config.topico.navegador',
  privacidade: 'config.topico.privacidade',
})

/** Uma linha sob o título do tópico: o que se encontra nele (os grupos são os da lista de entradas abaixo). */
export const SETTINGS_TOPIC_DESCRIPTIONS: Record<SettingsTopicId, string> = traduzidos({
  geral: 'config.topicoDesc.geral',
  aparencia: 'config.topicoDesc.aparencia',
  desempenho: 'config.topicoDesc.desempenho',
  notificacoes: 'config.topicoDesc.notificacoes',
  atalhos: 'config.topicoDesc.atalhos',
  voz: 'config.topicoDesc.voz',
  agentes: 'config.topicoDesc.agentes',
  orquestrador: 'config.topicoDesc.orquestrador',
  'terminal-claude': 'config.topicoDesc.terminal-claude',
  'contas-e-limites': 'config.topicoDesc.contas-e-limites',
  integracoes: 'config.topicoDesc.integracoes',
  github: 'config.topicoDesc.github',
  navegador: 'config.topicoDesc.navegador',
  privacidade: 'config.topicoDesc.privacidade',
})

/**
 * Quando a mudança passa a valer: `agora` (sem reabrir nada), `terminais-novos`
 * (só terminais abertos depois) ou `reabrir-app` (limite do Chromium).
 */
export type SettingsWhenApplies = 'agora' | 'terminais-novos' | 'reabrir-app'

export const SETTINGS_WHEN_LABELS: Record<SettingsWhenApplies, string> = traduzidos({
  agora: 'config.quando.agora',
  'terminais-novos': 'config.quando.terminais-novos',
  'reabrir-app': 'config.quando.reabrir-app',
})

export type SettingsEntry = {
  id: string
  topico: SettingsTopicId
  rotulo: string
  descricao: string
  palavrasDeBusca: readonly string[]
  quandoVale: SettingsWhenApplies
  /** Escondida atrás de "Mostrar opções avançadas" quando o tópico existir. */
  avancada: boolean
  /** Nome do componente React que desenha a seção. */
  componente: string
  /** Arquivo (relativo a `app/`) que declara o componente. */
  dono: string
}

const INSTRUCOES = 'src/features/settings/InstrucoesAgentes.tsx'
const TOPICOS = 'src/features/settings/topicos'
const TOOLS = 'src/features/canvas/components/tools'
const SHARED = 'src/features/shared'

const ENTRADAS = [
  {
    id: 'estilo',
    topico: 'aparencia',
    quandoVale: 'agora',
    avancada: false,
    componente: 'EstiloField',
    dono: `${TOPICOS}/EstiloField.tsx`,
  },
  {
    id: 'tema',
    topico: 'aparencia',
    quandoVale: 'agora',
    avancada: false,
    componente: 'ThemeField',
    dono: `${TOPICOS}/Aparencia.tsx`,
  },
  {
    id: 'zoom',
    topico: 'aparencia',
    quandoVale: 'agora',
    avancada: false,
    componente: 'ZoomField',
    dono: `${TOPICOS}/Aparencia.tsx`,
  },
  {
    id: 'idioma',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'LanguageField',
    dono: 'src/features/i18n/LanguageField.tsx',
  },
  {
    id: 'modo-performance',
    topico: 'desempenho',
    quandoVale: 'agora',
    avancada: false,
    componente: 'PerformanceModeSection',
    dono: `${SHARED}/performance/PerformanceModeSection.tsx`,
  },
  {
    id: 'modo-texto',
    topico: 'desempenho',
    quandoVale: 'agora',
    avancada: false,
    componente: 'ModoTextoField',
    dono: 'src/features/modo-texto/ModoTextoField.tsx',
  },
  {
    id: 'renderizacao',
    topico: 'desempenho',
    quandoVale: 'reabrir-app',
    avancada: true,
    componente: 'GraphicsRecoverySection',
    dono: `${SHARED}/graphics/GraphicsRecoverySection.tsx`,
  },
  {
    id: 'iniciar-com-o-sistema',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'AutoStartSection',
    dono: `${SHARED}/autostart/AutoStartSection.tsx`,
  },
  {
    id: 'rotinas',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'RoutinesSection',
    dono: `${SHARED}/routines/RoutinesSection.tsx`,
  },
  {
    id: 'ajustes-do-sistema',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'SystemChangesSection',
    dono: `${SHARED}/system-changes/SystemChangesSection.tsx`,
  },
  {
    id: 'ao-fechar-a-janela',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'CloseBehaviorField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'tutorial-primeiro-uso',
    topico: 'geral',
    quandoVale: 'reabrir-app',
    avancada: false,
    componente: 'TutorialAutoOpenField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'tutorial-redefinir',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'TutorialResetField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'atualizacoes',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'UpdatesField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'atualizacoes-continuar-agentes',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'ContinueAfterUpdateField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'atualizacoes-baixar-sozinho',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: true,
    componente: 'AutoDownloadField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'clis-instalacao-automatica',
    topico: 'geral',
    quandoVale: 'agora',
    avancada: false,
    componente: 'CliAutoInstallField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'ditado',
    topico: 'voz',
    quandoVale: 'agora',
    avancada: false,
    componente: 'DictationSettingsSection',
    dono: `${TOOLS}/DictationSettingsSection.tsx`,
  },
  {
    id: 'pergunta-rapida',
    topico: 'agentes',
    quandoVale: 'agora',
    avancada: false,
    componente: 'QuickQuestionSettingsSection',
    dono: `${TOOLS}/QuickQuestionSettingsSection.tsx`,
  },
  {
    id: 'pergunta-rapida-modelo',
    topico: 'agentes',
    quandoVale: 'agora',
    avancada: true,
    componente: 'QuickQuestionModelFields',
    dono: `${TOOLS}/QuickQuestionSettingsSection.tsx`,
  },
  {
    id: 'agentes-acesso-total',
    topico: 'agentes',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'AgentsFullAccessSection',
    dono: `${TOOLS}/AgentsFullAccessSection.tsx`,
  },
  {
    id: 'sessoes-do-celular',
    topico: 'agentes',
    quandoVale: 'agora',
    avancada: false,
    componente: 'PhoneSessionsSection',
    dono: 'src/features/settings/PhoneSessionsSection.tsx',
  },
  {
    id: 'agentes-sem-perguntar',
    topico: 'agentes',
    quandoVale: 'agora',
    avancada: false,
    componente: 'AgentPermissionsSection',
    dono: `${TOOLS}/AgentPermissionsSection.tsx`,
  },
  {
    id: 'agentes-sempre-vivos',
    topico: 'agentes',
    quandoVale: 'terminais-novos',
    avancada: true,
    componente: 'KeepAgentsAliveField',
    dono: 'src/features/settings/KeepAgentsAliveField.tsx',
  },
  {
    id: 'rolagem-do-claude',
    topico: 'terminal-claude',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'ClaudeTerminalScrollSection',
    dono: `${TOOLS}/ClaudeTerminalScrollSection.tsx`,
  },
  {
    id: 'padroes-do-claude',
    topico: 'terminal-claude',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'ClaudeConfigDefaultsSection',
    dono: `${TOOLS}/ClaudeConfigDefaultsSection.tsx`,
  },
  {
    id: 'permissoes-de-sites',
    topico: 'navegador',
    quandoVale: 'agora',
    avancada: false,
    componente: 'WebviewSitePermissionsSection',
    dono: `${TOOLS}/WebviewSitePermissionsSection.tsx`,
  },
  {
    id: 'scripts-de-usuario',
    topico: 'navegador',
    quandoVale: 'agora',
    avancada: false,
    componente: 'UserScriptsSection',
    dono: `${TOOLS}/UserScriptsSection.tsx`,
  },
  {
    id: 'mcp-catalogo',
    topico: 'integracoes',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'McpCatalogSection',
    dono: `${TOOLS}/McpCatalogSection.tsx`,
  },
  {
    id: 'mcp-servidores',
    topico: 'integracoes',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'McpServersSection',
    dono: `${TOOLS}/McpServersSection.tsx`,
  },
  {
    id: 'n8n',
    topico: 'integracoes',
    quandoVale: 'agora',
    avancada: false,
    componente: 'N8nSection',
    dono: `${TOPICOS}/N8n.tsx`,
  },
  {
    id: 'github',
    topico: 'github',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'GithubSessionsSection',
    dono: `${TOOLS}/GithubSessionsSection.tsx`,
  },
  {
    id: 'system-design',
    topico: 'agentes',
    quandoVale: 'agora',
    avancada: false,
    componente: 'SystemDesignSettingsSection',
    dono: `${SHARED}/system-design/SystemDesignSettingsSection.tsx`,
  },
  {
    id: 'padrao-de-qualidade',
    topico: 'agentes',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'QualityStandardField',
    dono: INSTRUCOES,
  },
  {
    id: 'workflow',
    topico: 'agentes',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'WorkflowField',
    dono: INSTRUCOES,
  },
  {
    id: 'instrucao-arquivo',
    topico: 'agentes',
    quandoVale: 'agora',
    avancada: true,
    componente: 'PromptField',
    dono: INSTRUCOES,
  },
  {
    id: 'instrucao-bootstrap',
    topico: 'agentes',
    quandoVale: 'agora',
    avancada: true,
    componente: 'PromptField',
    dono: INSTRUCOES,
  },
  {
    id: 'contas-das-clis',
    topico: 'contas-e-limites',
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'CliAccountsSection',
    dono: `${TOOLS}/CliAccountsSection.tsx`,
  },
  {
    id: 'cadeia-de-contas',
    topico: 'contas-e-limites',
    quandoVale: 'agora',
    avancada: false,
    componente: 'AccountChainSection',
    dono: `${TOOLS}/AccountChainSection.tsx`,
  },
  {
    id: 'coleta-de-limites',
    topico: 'contas-e-limites',
    quandoVale: 'terminais-novos',
    avancada: true,
    componente: 'ClaudeUsageCollectionSection',
    dono: `${TOOLS}/ClaudeUsageCollectionSection.tsx`,
  },
  {
    id: 'avisos-de-custo',
    topico: 'privacidade',
    quandoVale: 'agora',
    avancada: false,
    componente: 'CostConsentsSection',
    dono: `${TOOLS}/CostConsentsSection.tsx`,
  },
  {
    id: 'cofre-do-sistema',
    topico: 'privacidade',
    quandoVale: 'agora',
    avancada: false,
    componente: 'CofreDoSistemaSection',
    dono: `${TOPICOS}/CofreDoSistema.tsx`,
  },
  {
    id: 'som-das-notificacoes',
    topico: 'notificacoes',
    quandoVale: 'agora',
    avancada: false,
    componente: 'NotificationSoundSettings',
    dono: `${TOOLS}/NotificationSettingsSection.tsx`,
  },
  {
    id: 'avisos-do-sistema',
    topico: 'notificacoes',
    quandoVale: 'agora',
    avancada: false,
    componente: 'SystemNotificationSettings',
    dono: `${TOOLS}/NotificationSettingsSection.tsx`,
  },
  {
    id: 'atalhos-configuraveis',
    topico: 'atalhos',
    quandoVale: 'agora',
    avancada: false,
    componente: 'ShortcutsEditor',
    dono: `${TOOLS}/ShortcutsEditor.tsx`,
  },
  {
    id: 'atalhos-fixos',
    topico: 'atalhos',
    quandoVale: 'agora',
    avancada: false,
    componente: 'FixedShortcutsList',
    dono: `${TOOLS}/ShortcutsEditor.tsx`,
  },
  {
    id: 'orquestrador',
    topico: 'orquestrador',
    quandoVale: 'agora',
    avancada: false,
    componente: 'OrchestratorSettingsSection',
    dono: `${TOOLS}/OrchestratorSettingsFields.tsx`,
  },
] as const satisfies readonly Omit<SettingsEntry, 'rotulo' | 'descricao' | 'palavrasDeBusca'>[]

/** Os textos são lidos na hora: o idioma pode trocar com o app aberto. */
function comTextos<E extends { id: (typeof ENTRADAS)[number]['id'] }>(entry: E) {
  return {
    ...entry,
    get rotulo() {
      return translate(`config.reg.${entry.id as E['id']}.rotulo`)
    },
    get descricao() {
      return translate(`config.reg.${entry.id as E['id']}.descricao`)
    },
    get palavrasDeBusca(): readonly string[] {
      return translate(`config.reg.${entry.id as E['id']}.busca`).split(', ')
    },
  }
}

export const SETTINGS_REGISTRY = ENTRADAS.map((entry) => comTextos(entry))

/** Os ids declarados acima; `SettingsSection` só aceita um deles. */
export type SettingsEntryId = (typeof SETTINGS_REGISTRY)[number]['id']

/** Tira acentos e caixa para comparar o que a pessoa digitou com o texto das seções. */
function normalizeForSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * Seções cujo rótulo, descrição ou palavras de busca contêm todas as palavras
 * digitadas (sem acento, sem caixa). Consulta vazia devolve lista vazia: quem
 * chama decide mostrar tudo. Rótulo que casa vem antes dos demais.
 */
export function searchSettings(
  query: string,
  registry: readonly SettingsEntry[] = SETTINGS_REGISTRY,
): SettingsEntry[] {
  const terms = normalizeForSearch(query).split(/\s+/).filter(Boolean)
  if (terms.length === 0) return []
  const matches = registry.flatMap((entry) => {
    const label = normalizeForSearch(entry.rotulo)
    const haystack = `${label} ${normalizeForSearch(entry.descricao)} ${normalizeForSearch(entry.palavrasDeBusca.join(' '))}`
    if (!terms.every((term) => haystack.includes(term))) return []
    return [{ entry, inLabel: terms.every((term) => label.includes(term)) }]
  })
  return [...matches.filter((m) => m.inLabel), ...matches.filter((m) => !m.inLabel)].map((m) => m.entry)
}

/** Tópicos da lateral, na ordem do plano: os que têm conteúdo em `topicos/` e seções no registro. */
export function listSettingsTopics(registry: readonly SettingsEntry[] = SETTINGS_REGISTRY): SettingsTopicId[] {
  const withEntries = new Set<string>(registry.map((entry) => entry.topico))
  return (Object.keys(SETTINGS_TOPIC_LABELS) as SettingsTopicId[]).filter((id) => id in TOPIC_VIEWS && withEntries.has(id))
}
