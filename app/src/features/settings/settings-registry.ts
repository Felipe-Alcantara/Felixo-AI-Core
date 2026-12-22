/**
 * Registro das configurações do app: só metadados (nunca valores). Serve à busca
 * do diálogo, ao selo "quando vale" e ao teste de completude
 * (`settings-registry.test.ts`). Cada configuração segue gravando onde gravava;
 * seções complexas (MCP, GitHub, padrões do Claude) são uma entrada só.
 */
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

export const SETTINGS_TOPIC_LABELS: Record<SettingsTopicId, string> = {
  geral: 'Geral',
  aparencia: 'Aparência',
  desempenho: 'Desempenho',
  notificacoes: 'Notificações',
  atalhos: 'Atalhos',
  voz: 'Voz',
  agentes: 'Agentes',
  orquestrador: 'Orquestrador',
  'terminal-claude': 'Terminal do Claude',
  'contas-e-limites': 'Contas e limites',
  integracoes: 'Integrações',
  github: 'GitHub',
  navegador: 'Navegador',
  privacidade: 'Privacidade e segurança',
}

/** Uma linha sob o título do tópico: o que se encontra nele (os grupos são os da lista de entradas abaixo). */
export const SETTINGS_TOPIC_DESCRIPTIONS: Record<SettingsTopicId, string> = {
  geral: 'Iniciar com o sistema, fechar a janela, idioma, tutorial, atualizações e instalação das CLIs.',
  aparencia: 'O estilo do app (cores, cantos e painéis), o tema (claro, escuro, alto contraste ou o do sistema) e o zoom.',
  desempenho: 'Modo Performance, modo gráfico e placa de vídeo.',
  notificacoes: 'O som e os avisos do sistema para quando um agente precisa de você.',
  atalhos: 'Os atalhos que você pode mudar e os que são fixos.',
  voz: 'Motor de transcrição, microfone e atalho para ditar no terminal.',
  agentes: 'Acesso dos agentes, pergunta rápida, padrão de qualidade, System Design e instruções.',
  orquestrador: 'Modo, limites, modelos e memórias de quem delega tarefas aos agentes.',
  'terminal-claude': 'Rolagem e padrões do terminal do Claude Code.',
  'contas-e-limites': 'Contas das CLIs, cadeia de contas e coleta de limites.',
  integracoes: 'MCPs dos agentes (os seus e os do catálogo) e workflows do n8n.',
  github: 'As contas do GitHub que os agentes usam.',
  navegador: 'Permissões que os sites do bloco Página Web receberam e os scripts que mudam essas páginas.',
  privacidade: 'Avisos de custo e o cofre do sistema onde ficam as chaves.',
}

/**
 * Quando a mudança passa a valer: `agora` (sem reabrir nada), `terminais-novos`
 * (só terminais abertos depois) ou `reabrir-app` (limite do Chromium).
 */
export type SettingsWhenApplies = 'agora' | 'terminais-novos' | 'reabrir-app'

export const SETTINGS_WHEN_LABELS: Record<SettingsWhenApplies, string> = {
  agora: 'Vale agora',
  'terminais-novos': 'Vale em terminais novos',
  'reabrir-app': 'Vale ao reabrir o app',
}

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

export const SETTINGS_REGISTRY = [
  {
    id: 'estilo',
    topico: 'aparencia',
    rotulo: 'Estilo',
    descricao: 'A cara do app: colorido, preto e branco, discreto ou clássico. Vale no claro e no escuro.',
    palavrasDeBusca: ['estilo', 'visual', 'aparência', 'cores', 'colorido', 'preto e branco', 'discreto', 'clássico', 'antigo', 'layout'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'EstiloField',
    dono: `${TOPICOS}/EstiloField.tsx`,
  },
  {
    id: 'tema',
    topico: 'aparencia',
    rotulo: 'Tema',
    descricao: 'Sistema (segue o do computador), escuro, claro ou alto contraste para o app inteiro.',
    palavrasDeBusca: ['cores', 'escuro', 'claro', 'contraste', 'aparência', 'sistema', 'automático', 'dark', 'light'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'ThemeField',
    dono: `${TOPICOS}/Aparencia.tsx`,
  },
  {
    id: 'zoom',
    topico: 'aparencia',
    rotulo: 'Zoom da interface',
    descricao: 'Aumenta ou diminui o app inteiro; o valor é lembrado ao reabrir.',
    palavrasDeBusca: ['zoom', 'tamanho', 'escala', 'letra', 'aumentar', 'diminuir', 'acessibilidade'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'ZoomField',
    dono: `${TOPICOS}/Aparencia.tsx`,
  },
  {
    id: 'idioma',
    topico: 'geral',
    rotulo: 'Idioma',
    descricao: 'Língua da interface (tradução parcial).',
    palavrasDeBusca: ['língua', 'português', 'inglês', 'tradução', 'i18n'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'LanguageField',
    dono: 'src/features/i18n/LanguageField.tsx',
  },
  {
    id: 'modo-performance',
    topico: 'desempenho',
    rotulo: 'Modo Performance',
    descricao: 'Corta céu animado, grade, Mini Map e transições para rodar liso em máquinas fracas.',
    palavrasDeBusca: ['lento', 'travando', 'animações', 'minimapa', 'mini map', 'histórico do terminal', 'leve', 'terminais novos'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'PerformanceModeSection',
    dono: `${SHARED}/performance/PerformanceModeSection.tsx`,
  },
  {
    id: 'renderizacao',
    topico: 'desempenho',
    rotulo: 'Modo gráfico e placa de vídeo',
    descricao: 'Modo gráfico (salvo e desta abertura) e placa de vídeo no mesmo bloco; exige reabrir o app, com Reiniciar agora.',
    palavrasDeBusca: ['gpu', 'placa de vídeo', 'compatível', 'software', 'tela preta', 'aceleração', 'renderização', 'reiniciar', 'recomendação'],
    quandoVale: 'reabrir-app',
    avancada: true,
    componente: 'GraphicsRecoverySection',
    dono: `${SHARED}/graphics/GraphicsRecoverySection.tsx`,
  },
  {
    id: 'iniciar-com-o-sistema',
    topico: 'geral',
    rotulo: 'Iniciar com o sistema',
    descricao: 'Abre o Felixo sozinho quando você entra no computador.',
    palavrasDeBusca: ['autostart', 'inicialização', 'login', 'abrir ao ligar', 'boot'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'AutoStartSection',
    dono: `${SHARED}/autostart/AutoStartSection.tsx`,
  },
  {
    id: 'rotinas',
    topico: 'geral',
    rotulo: 'Rotinas',
    descricao: 'O que o app agendou neste computador, com pausar e remover.',
    palavrasDeBusca: ['agendador de tarefas', 'agendar', 'horário', 'cron', 'launchd', 'systemd', 'atalhos', 'automação', 'rotina'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'RoutinesSection',
    dono: `${SHARED}/routines/RoutinesSection.tsx`,
  },
  {
    id: 'ajustes-do-sistema',
    topico: 'geral',
    rotulo: 'Ajustes do sistema',
    descricao: 'O que o app mudou no computador a pedido de um agente, com desfazer.',
    palavrasDeBusca: ['windows', 'macos', 'linux', 'sistema', 'tema', 'modo escuro', 'abrir com o windows', 'inicialização', 'desfazer'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'SystemChangesSection',
    dono: `${SHARED}/system-changes/SystemChangesSection.tsx`,
  },
  {
    id: 'ao-fechar-a-janela',
    topico: 'geral',
    rotulo: 'Ao fechar a janela',
    descricao: 'O X da janela esconde o app na bandeja (os agentes seguem rodando) ou encerra o app.',
    palavrasDeBusca: ['bandeja', 'fechar', 'sair', 'encerrar', 'minimizar', 'segundo plano', 'tray', 'x da janela'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'CloseBehaviorField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'tutorial-primeiro-uso',
    topico: 'geral',
    rotulo: 'Abrir o tutorial no primeiro uso',
    descricao: 'Abre o tutorial e os avisos de novidade sozinhos; desligado, só abrem pela Ajuda.',
    palavrasDeBusca: ['tutorial', 'onboarding', 'primeira vez', 'novidades', 'ajuda', 'tour'],
    quandoVale: 'reabrir-app',
    avancada: false,
    componente: 'TutorialAutoOpenField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'tutorial-redefinir',
    topico: 'geral',
    rotulo: 'Redefinir tutoriais',
    descricao: 'Esquece o que já foi mostrado e abre o tutorial inicial de novo.',
    palavrasDeBusca: ['tutorial', 'onboarding', 'resetar', 'recomeçar', 'ajuda', 'tour'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'TutorialResetField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'atualizacoes',
    topico: 'geral',
    rotulo: 'Atualizações',
    descricao: 'Versão instalada, última verificação, Verificar agora e Baixar agora.',
    palavrasDeBusca: ['versão', 'atualizar', 'update', 'verificar', 'baixar', 'nova versão', 'release'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'UpdatesField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'atualizacoes-baixar-sozinho',
    topico: 'geral',
    rotulo: 'Baixar atualizações automaticamente',
    descricao: 'Baixa a versão nova assim que ela aparece; desligado, espera você clicar em Baixar agora.',
    palavrasDeBusca: ['download', 'atualização', 'automático', 'auto-update', 'dados', 'rede'],
    quandoVale: 'agora',
    avancada: true,
    componente: 'AutoDownloadField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'clis-instalacao-automatica',
    topico: 'geral',
    rotulo: 'Instalar e atualizar as CLIs sozinho',
    descricao: 'Instalação e atualização automáticas do Claude, do Codex e do Gemini quando o app abre.',
    palavrasDeBusca: ['cli', 'claude', 'codex', 'gemini', 'instalação automática', 'desligar', 'npm', 'reparo'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'CliAutoInstallField',
    dono: `${TOPICOS}/Geral.tsx`,
  },
  {
    id: 'ditado',
    topico: 'voz',
    rotulo: 'Ditado por voz',
    descricao: 'Motor de transcrição, chave da API, microfone e atalho para ditar no terminal.',
    palavrasDeBusca: ['voz', 'microfone', 'transcrição', 'whisper', 'atalho', 'falar'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'DictationSettingsSection',
    dono: `${TOOLS}/DictationSettingsSection.tsx`,
  },
  {
    id: 'pergunta-rapida',
    topico: 'agentes',
    rotulo: 'Pergunta rápida',
    descricao: 'CLI, conta e atalho da caixa de pergunta rápida.',
    palavrasDeBusca: ['perguntar', 'atalho', 'conta', 'cli', 'login do sistema', 'cadeia'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'QuickQuestionSettingsSection',
    dono: `${TOOLS}/QuickQuestionSettingsSection.tsx`,
  },
  {
    id: 'pergunta-rapida-modelo',
    topico: 'agentes',
    rotulo: 'Pergunta rápida: modelo e esforço',
    descricao: 'Modelo e esforço da CLI da pergunta rápida; vazio usa o padrão da CLI.',
    palavrasDeBusca: ['perguntar', 'modelo', 'esforço', 'raciocínio', 'opus', 'sonnet'],
    quandoVale: 'agora',
    avancada: true,
    componente: 'QuickQuestionModelFields',
    dono: `${TOOLS}/QuickQuestionSettingsSection.tsx`,
  },
  {
    id: 'agentes-acesso-total',
    topico: 'agentes',
    rotulo: 'Agentes nascem com acesso total',
    descricao: 'Valor inicial da caixa de acesso total (yolo) nos blocos de agente novos e na troca de conta.',
    palavrasDeBusca: ['yolo', 'permissões', 'confirmações', 'sem confirmação', 'troca de conta'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'AgentsFullAccessSection',
    dono: `${TOOLS}/AgentsFullAccessSection.tsx`,
  },
  {
    id: 'agentes-sempre-vivos',
    topico: 'agentes',
    rotulo: 'Manter os agentes vivos quando o app atualiza ou trava',
    descricao: 'Atualizar ou travar o app deixa de encerrar os agentes; ao reabrir, os terminais voltam como estavam.',
    palavrasDeBusca: ['atualização', 'travar', 'sobreviver', 'segundo plano', 'serviço de terminais', 'reanexar', 'manter vivos'],
    quandoVale: 'terminais-novos',
    avancada: true,
    componente: 'KeepAgentsAliveField',
    dono: 'src/features/settings/KeepAgentsAliveField.tsx',
  },
  {
    id: 'rolagem-do-claude',
    topico: 'terminal-claude',
    rotulo: 'Modo clássico (barra de rolagem e histórico, sem mouse na interface do Claude)',
    descricao: 'Terminais novos do Claude abrem com barra de rolagem e histórico; a interface dele deixa de responder ao mouse.',
    palavrasDeBusca: ['rolagem', 'scroll', 'barra de rolagem', 'histórico', 'tui', 'fullscreen', 'mouse', 'tela alternativa'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'ClaudeTerminalScrollSection',
    dono: `${TOOLS}/ClaudeTerminalScrollSection.tsx`,
  },
  {
    id: 'padroes-do-claude',
    topico: 'terminal-claude',
    rotulo: 'Padrões do Claude',
    descricao: 'Opções com que todo terminal do Claude nasce, em grupos: aparência, conversa, notificações e IDE.',
    palavrasDeBusca: ['claude code', 'defaults', 'opções', 'settings.json', 'chrome', 'tema do claude', 'modo fast', 'vim', 'compactar', 'ide'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'ClaudeConfigDefaultsSection',
    dono: `${TOOLS}/ClaudeConfigDefaultsSection.tsx`,
  },
  {
    id: 'permissoes-de-sites',
    topico: 'navegador',
    rotulo: 'Permissões dos sites',
    descricao: 'Câmera, microfone, localização e outras permissões que os sites do bloco Página Web receberam.',
    palavrasDeBusca: ['webview', 'revogar', 'câmera', 'microfone', 'notificações do site', 'permitir'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'WebviewSitePermissionsSection',
    dono: `${TOOLS}/WebviewSitePermissionsSection.tsx`,
  },
  {
    id: 'scripts-de-usuario',
    topico: 'navegador',
    rotulo: 'Scripts de usuário',
    descricao: 'Scripts instalados nas páginas do bloco Página Web: ver o código, ligar, desligar e remover.',
    palavrasDeBusca: ['tampermonkey', 'userscript', 'greasemonkey', 'extensão', 'remover', 'desligar', 'código'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'UserScriptsSection',
    dono: `${TOOLS}/UserScriptsSection.tsx`,
  },
  {
    id: 'mcp-catalogo',
    topico: 'integracoes',
    rotulo: 'Catálogo de MCPs',
    descricao: 'Servidores MCP prontos para instalar nos agentes.',
    palavrasDeBusca: ['mcp', 'model context protocol', 'instalar', 'ferramentas dos agentes', 'servidor'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'McpCatalogSection',
    dono: `${TOOLS}/McpCatalogSection.tsx`,
  },
  {
    id: 'mcp-servidores',
    topico: 'integracoes',
    rotulo: 'Meus MCPs',
    descricao: 'Servidores MCP configurados: adicionar, importar, testar e remover.',
    palavrasDeBusca: ['mcp', 'importar', 'segredos', 'token', 'servidor', 'claude.json', 'codex', 'gemini'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'McpServersSection',
    dono: `${TOOLS}/McpServersSection.tsx`,
  },
  {
    id: 'n8n',
    topico: 'integracoes',
    rotulo: 'Workflows do n8n',
    descricao: 'Instalar o n8n oficial pelo Docker ou conectar ao seu, ligar, desligar e abrir o editor num bloco Página Web.',
    palavrasDeBusca: ['n8n', 'workflow', 'automação', 'docker', 'fluxo', 'integração', 'webhook', 'agendar'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'N8nSection',
    dono: `${TOPICOS}/N8n.tsx`,
  },
  {
    id: 'github',
    topico: 'github',
    rotulo: 'Contas do GitHub',
    descricao: 'Contas conectadas, conta padrão dos agentes novos, nome e e-mail dos commits.',
    palavrasDeBusca: ['git', 'login', 'commit', 'gh', 'conta padrão', 'sessões'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'GithubSessionsSection',
    dono: `${TOOLS}/GithubSessionsSection.tsx`,
  },
  {
    id: 'system-design',
    topico: 'agentes',
    rotulo: 'System Design',
    descricao: 'Guias de projeto: fonte, sincronização, guias por pasta e a chave que os entrega ao orquestrador do Chat.',
    palavrasDeBusca: ['guias', 'design system', 'sincronizar', 'repositório', 'branch', 'padrão de projeto', 'entregar os guias', 'orquestrador'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'SystemDesignSettingsSection',
    dono: `${SHARED}/system-design/SystemDesignSettingsSection.tsx`,
  },
  {
    id: 'padrao-de-qualidade',
    topico: 'agentes',
    rotulo: 'Padrão de qualidade',
    descricao: 'Lembrete enviado ao abrir um terminal com agente (Claude, Gemini, Codex).',
    palavrasDeBusca: ['lembrete', 'instrução', 'prompt', 'qualidade', 'agente'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'QualityStandardField',
    dono: INSTRUCOES,
  },
  {
    id: 'workflow',
    topico: 'agentes',
    rotulo: 'Workflow no contexto inicial',
    descricao: 'Subopção do padrão de qualidade: entrega aos agentes novos o contrato de execução de onze etapas (WORKFLOW 3.0) e, à parte, o complemento do Notion.',
    palavrasDeBusca: ['contrato', 'etapas', 'workflow 3.0', 'contexto inicial', 'notion', 'notion-tasks', 'complemento'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'WorkflowField',
    dono: INSTRUCOES,
  },
  {
    id: 'instrucao-arquivo',
    topico: 'agentes',
    rotulo: 'Instrução ao ligar arquivo a um terminal',
    descricao: 'Texto enviado ao conectar um bloco de arquivo a um terminal.',
    palavrasDeBusca: ['prompt', 'scratchpad', 'bloco de arquivo', 'ligar', 'path', 'agent'],
    quandoVale: 'agora',
    avancada: true,
    componente: 'PromptField',
    dono: INSTRUCOES,
  },
  {
    id: 'instrucao-bootstrap',
    topico: 'agentes',
    rotulo: 'Instrução de bootstrap (repo + arquivo vazio)',
    descricao: 'Texto enviado quando o terminal está num projeto e o arquivo ligado está vazio.',
    palavrasDeBusca: ['prompt', 'diagnóstico', 'repositório', 'arquivo vazio', 'path', 'agent'],
    quandoVale: 'agora',
    avancada: true,
    componente: 'PromptField',
    dono: INSTRUCOES,
  },
  {
    id: 'contas-das-clis',
    topico: 'contas-e-limites',
    rotulo: 'Contas das CLIs',
    descricao: 'Contas cadastradas no app: renomear, trocar a chave e remover.',
    palavrasDeBusca: ['conta', 'claude', 'codex', 'gemini', 'openia', 'chave', 'api key', 'login', 'renomear', 'remover'],
    quandoVale: 'terminais-novos',
    avancada: false,
    componente: 'CliAccountsSection',
    dono: `${TOOLS}/CliAccountsSection.tsx`,
  },
  {
    id: 'cadeia-de-contas',
    topico: 'contas-e-limites',
    rotulo: 'Cadeia de contas',
    descricao: 'Troca de conta quando uma bate no limite: ligar, estratégia, ordem e teto de trocas.',
    palavrasDeBusca: ['cadeia', 'limite', 'trocar de conta', 'rate limit', 'rodízio', 'teto', 'ordem'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'AccountChainSection',
    dono: `${TOOLS}/AccountChainSection.tsx`,
  },
  {
    id: 'coleta-de-limites',
    topico: 'contas-e-limites',
    rotulo: 'Coletar também de terminais fora do app',
    descricao: 'Registra uma status line no Claude para o uso fora do app aparecer em Limites e uso.',
    palavrasDeBusca: ['rate limit', 'statusline', 'status line', 'uso', 'limites', 'settings.json', 'coleta'],
    quandoVale: 'terminais-novos',
    avancada: true,
    componente: 'ClaudeUsageCollectionSection',
    dono: `${TOOLS}/ClaudeUsageCollectionSection.tsx`,
  },
  {
    id: 'avisos-de-custo',
    topico: 'privacidade',
    rotulo: 'Avisos de custo desligados',
    descricao: 'O que você mandou não perguntar de novo antes de gastar: imagem, ditado e Claude API.',
    palavrasDeBusca: ['custo', 'cobrança', 'não perguntar de novo', 'confirmação', 'privacidade', 'dinheiro', 'voltar a perguntar'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'CostConsentsSection',
    dono: `${TOOLS}/CostConsentsSection.tsx`,
  },
  {
    id: 'cofre-do-sistema',
    topico: 'privacidade',
    rotulo: 'Cofre do sistema',
    descricao: 'Onde as chaves das contas, do Notion, do MCP e do ditado ficam guardadas, e quantas têm cópia no cofre do sistema.',
    palavrasDeBusca: ['cofre', 'senha', 'chave', 'segredo', 'token', 'credenciais', 'gerenciador de credenciais', 'keychain', 'chaveiro', 'segurança'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'CofreDoSistemaSection',
    dono: `${TOPICOS}/CofreDoSistema.tsx`,
  },
  {
    id: 'som-das-notificacoes',
    topico: 'notificacoes',
    rotulo: 'Som das notificações',
    descricao: 'Volume do aviso sonoro (zero é mudo), com teste.',
    palavrasDeBusca: ['som', 'volume', 'mudo', 'áudio', 'barulho', 'testar'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'NotificationSoundSettings',
    dono: `${TOOLS}/NotificationSettingsSection.tsx`,
  },
  {
    id: 'avisos-do-sistema',
    topico: 'notificacoes',
    rotulo: 'Avisos pelo sistema',
    descricao: 'Notificação do sistema e ícone piscando quando o app está fora de foco, por categoria.',
    palavrasDeBusca: ['notificação', 'barra de tarefas', 'dock', 'piscar', 'segundo plano', 'foco'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'SystemNotificationSettings',
    dono: `${TOOLS}/NotificationSettingsSection.tsx`,
  },
  {
    id: 'atalhos-configuraveis',
    topico: 'atalhos',
    rotulo: 'Atalhos do teclado',
    descricao: 'Organizar, abrir Prompts, pular entre agentes, painéis da gaveta, ditado e pergunta rápida, com aviso de conflito.',
    palavrasDeBusca: ['atalho', 'teclado', 'tecla', 'organizar', 'prompts', 'agente', 'pular', 'painel', 'gaveta', 'zoom', 'foco', 'ditado', 'perguntar', 'conflito'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'ShortcutsEditor',
    dono: `${TOOLS}/ShortcutsEditor.tsx`,
  },
  {
    id: 'atalhos-fixos',
    topico: 'atalhos',
    rotulo: 'Atalhos fixos',
    descricao: 'Os atalhos do app que não mudam, para consulta.',
    palavrasDeBusca: ['atalho', 'teclado', 'lista', 'busca', 'copiar', 'colar'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'FixedShortcutsList',
    dono: `${TOOLS}/ShortcutsEditor.tsx`,
  },
  {
    id: 'orquestrador',
    topico: 'orquestrador',
    rotulo: 'Orquestrador',
    descricao: 'Modo, limites por execução, modelos, workflow padrão, contexto fixo e memórias de quem delega tarefas.',
    palavrasDeBusca: ['orquestração', 'limites', 'sub-agentes', 'memórias', 'contexto', 'custo', 'confirmação', 'modelos', 'workflow padrão', 'delegar'],
    quandoVale: 'agora',
    avancada: false,
    componente: 'OrchestratorSettingsSection',
    dono: `${TOOLS}/OrchestratorSettingsFields.tsx`,
  },
] as const satisfies readonly SettingsEntry[]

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
