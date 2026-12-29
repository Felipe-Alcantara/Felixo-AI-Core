'use strict'

/**
 * O catalogo de skills que o app conhece, em tres origens:
 *
 * - `builtin`: a biblioteca que acompanha o app (`app/resources/skills`),
 *   materializada em disco para o agente poder ler e o usuario poder editar.
 * - `community`: skills publicas de terceiros, referenciadas pela **fonte
 *   original** (URL). Nao sao baixadas nem reescritas — o agente busca no
 *   endereco quando precisar, entao o catalogo nao envelhece com o app e o
 *   credito fica com quem escreveu.
 * - `user`: as que a pessoa cadastrou no painel de Skills.
 *
 * O agente nunca recebe o conteudo das skills no prompt: recebe a **lista**
 * (nome, descricao e onde encontrar) e le o arquivo so quando a tarefa combina
 * — o mesmo "progressive disclosure" da especificacao Agent Skills.
 */

/** Skills que acompanham o app. `slug` e a pasta em `resources/skills`. */
const BUILTIN_SKILLS = [
  {
    slug: 'fetch-all',
    name: 'Fetch All pela linha de comando',
    description:
      'Descobrir quais repositorios git da maquina estao fora de sincronia com `felixo fetch-all`, e pedir a sincronizacao sem executa-la: pull/push/commit continuam dependendo de confirmacao da pessoa no painel.',
  },
  {
    slug: 'abrir-paginas-no-navegador',
    name: 'Abrir páginas no navegador pelo app',
    description:
      'Pedir ao Felixo AI Core para abrir uma URL http(s) com `felixo browser`, pela fila compartilhada com o Fetch All. Nada abre sozinho: a pessoa confirma no app e escolhe o navegador externo ou um bloco Página Web no canvas. Também pede captura de tela ou leitura do DOM de um bloco Página Web aberto (`felixo browser capture`/`read`), sempre com a permissão da pessoa. Clicar e digitar (`felixo browser click`/`type`) só dentro de uma sessão curta que a pessoa abre; senha e pagamento pedem confirmação a cada vez.',
  },
  {
    slug: 'ler-elementos-do-canvas',
    name: 'Ler outros elementos do canvas',
    description:
      'Listar e ler outros blocos da mesma instância — terminal, nota, arquivo, diagrama, tarefas do Notion — com `felixo canvas listar`/`ler`, sem digitar em outro terminal nem editar nada; leitura é auto-resolvida, sem confirmação humana.',
  },
  {
    slug: 'escrever-em-elementos-do-canvas',
    name: 'Escrever numa nota do canvas',
    description:
      'Pedir com `felixo canvas escrever <id> <conteúdo>` para substituir o texto de uma nota ou de um diagrama de outro bloco — nunca escreve sozinho, sempre depende de confirmação humana no painel "Pedidos de escrita".',
  },
  {
    slug: 'esperar-e-enviar-no-canvas',
    name: 'Esperar e enviar a outro terminal',
    description:
      'Coordenar outros agentes do canvas: esperar um terminal ficar ocioso, sair ou mostrar um texto com `felixo canvas esperar`, e pedir para digitar num terminal com `felixo canvas enviar`, que só acontece depois de a pessoa confirmar.',
  },
  {
    slug: 'perguntar-com-opcoes',
    name: 'Perguntar com opções clicáveis',
    description:
      'Fazer uma pergunta com 2 a 4 opções à pessoa com `felixo perguntar` e receber a escolha no stdout — para agentes sem ferramenta nativa de perguntas (Codex); só uma pessoa responde, clicando.',
  },
  {
    slug: 'usar-outra-conta-github',
    name: 'Usar outra conta do GitHub, a pedido',
    description:
      'Pedir com `felixo github pedir` para rodar UM comando git ou gh com outra conta do GitHub logada no app, quando a conta do seu terminal não tem acesso — exceção, nunca o caminho normal; só roda depois de a pessoa aprovar no painel, e você recebe stdout, stderr e o código de saída.',
  },
  {
    slug: 'controlar-pagina-web',
    name: 'Controlar uma página web do canvas',
    description:
      'Usar o navegador interno (bloco Página Web) com qualquer modelo, por `felixo browser`: abrir, capturar a tela, ler o DOM com retângulos, clicar e digitar por coordenada, ler os logs e o log de rede, sempre com a permissão da pessoa.',
  },
  {
    slug: 'dominios-br',
    name: 'Domínios .br (vencimento e DNS)',
    description:
      'Saber quando um domínio .br vence, onde está o DNS e se alguém já registrou, com `felixo dominio <nome>`, e guiar a pessoa no painel do Registro.br para registrar, renovar ou mudar DNS. Para "quando vence o meu domínio" e "meu site ou e-mail não abre".',
  },
  {
    slug: 'abrir-agentes-por-task',
    name: 'Abrir um agente por task (coordenador)',
    description:
      'Coordenar um lote de tasks pedindo ao app um agente por task com `felixo canvas abrir-agentes`: a pessoa aceita no painel de aprovações, o app respeita os tetos do orquestrador e o coordenador lê o desfecho com `felixo canvas ver-pedido`, sem executar nenhuma task.',
  },
  {
    slug: 'notion-operacoes',
    name: 'Operar o Notion sem estragar nada',
    description:
      'Contrato da CLI notion-tasks e dos MCPs do Notion: ler antes de escrever, trabalhar nas linhas quando a pagina contem database, conferir schema, ligar relacoes nos dois sentidos e nao apagar o que nao se recria.',
  },
  {
    slug: 'notion-anotacoes-para-tarefas',
    name: 'Anotacoes cruas viram tarefas no Notion',
    description:
      'Investiga cada link e repositorio citado numa anotacao e escreve tarefas ricas no database — sem executar o trabalho que elas descrevem.',
  },
  {
    slug: 'capturar-contexto-da-sessao',
    name: 'Capturar o contexto da sessao',
    description:
      'Salva decisoes, descobertas, becos sem saida, estado real e proximo passo num arquivo duravel antes que a sessao acabe e o contexto se perca.',
  },
  {
    slug: 'retomar-contexto',
    name: 'Retomar um trabalho ja comecado',
    description:
      'Entrar em trabalho de outra sessao/agente e ficar produtivo rapido: ler o que existe, reconciliar documento com codigo e declarar o que nao conferiu.',
  },
  {
    slug: 'handoff-entre-agentes',
    name: 'Passar o trabalho para outro agente',
    description:
      'Escrever um handoff que outro agente executa sem refazer a investigacao — missao, estado, tentativas que falharam, armadilhas e como validar.',
  },
  {
    slug: 'destilar-anotacoes',
    name: 'Destilar anotacoes cruas',
    description:
      'Transformar despejo de ideias, reuniao ou mensagens soltas em conhecimento estruturado, sem perder informacao e sem inventar o que nao foi dito.',
  },
  {
    slug: 'memoria-viva-ia-md',
    name: 'IA.md como memoria viva',
    description:
      'Manter o IA.md como linha do tempo append-only: decisao com motivo, evidencia do que foi medido e validacao real, em vez de resumo reescrito.',
  },
  {
    slug: 'briefing-de-atualizacao',
    name: 'Briefing de atualizacao',
    description:
      'Responder "me atualiza sobre X" com evidencia: o que mudou desde um marco, o que esta travado e por quem, e o que exige decisao.',
  },
  {
    slug: 'investigar-repo-desconhecido',
    name: 'Entrar em um repositorio desconhecido',
    description:
      'Leitura minima antes da primeira linha alterada: convencoes locais, gate de qualidade, estrutura real, historico e onde mora o risco.',
  },
  {
    slug: 'depurar-causa-raiz',
    name: 'Depurar ate a causa, nao ate o sintoma',
    description:
      'Reproduzir, isolar, provar a hipotese e corrigir na camada certa — com o teste que falha antes e passa depois.',
  },
  {
    slug: 'refatorar-com-rede-de-seguranca',
    name: 'Refatorar sem quebrar',
    description:
      'Caracterizar o comportamento atual com testes, mover em passos reversiveis e provar equivalencia. Separa modularizacao real de cosmetica.',
  },
  {
    slug: 'escrever-testes-que-valem',
    name: 'Testes que pegam regressao',
    description:
      'Testar comportamento e nao implementacao, cobrir a regra critica e as bordas, e garantir que o teste falha quando a regra quebra.',
  },
  {
    slug: 'revisar-pull-request',
    name: 'Revisar um pull request',
    description:
      'Review de revisor senior: correcao, seguranca, perda de dado, contratos e testes, com achados priorizados e severidade declarada.',
  },
  {
    slug: 'atualizar-dependencias',
    name: 'Atualizar dependencias com triagem de risco',
    description:
      'Separar seguranca de conveniencia, subir em lotes reversiveis, ler o changelog certo e validar rodando a aplicacao, nao so os testes.',
  },
  {
    slug: 'investigar-performance',
    name: 'Performance: medir antes de otimizar',
    description:
      'Definir lentidao com numero, perfilar em vez de adivinhar, corrigir uma coisa por vez e provar o ganho por percentil.',
  },
  {
    slug: 'migracao-de-banco-segura',
    name: 'Migracao de banco sem perder dado',
    description:
      'Expand/migrate/contract, backfill idempotente e retomavel, e o cuidado com o que nao volta. Codigo se reverte, dado nao.',
  },
  {
    slug: 'postmortem-de-incidente',
    name: 'Postmortem sem culpado',
    description:
      'Linha do tempo factual, causa em camadas (gatilho, falha tecnica, deteccao, barreira) e acoes ordenadas por robustez, com dono e prazo.',
  },
]

/**
 * Skills publicas de terceiros, referenciadas na fonte. Curadoria enxuta e de
 * proposito: entram as que cobrem trabalho que a biblioteca propria nao cobre
 * (formatos de arquivo, construcao de MCP, teste de webapp), nao um diretorio
 * inteiro. `url` aponta para o SKILL.md/pasta original.
 */
const COMMUNITY_SKILLS = [
  {
    id: 'community-anthropic-pdf',
    name: 'PDF (Anthropic)',
    description:
      'Ler, extrair, preencher e gerar PDF — inclusive formularios e extracao de texto/tabela de documento escaneado.',
    url: 'https://github.com/anthropics/skills/tree/main/skills/pdf',
    origin: 'anthropics/skills',
    // Licenca source-available: uso restrito aos servicos da Anthropic, so agentes Claude.
    agents: ["claude"],
    licenca: "source-available, restrita aos servicos da Anthropic",
  },
  {
    id: 'community-anthropic-docx',
    name: 'DOCX (Anthropic)',
    description:
      'Criar e editar documentos Word preservando formatacao, estilos e controle de alteracoes.',
    url: 'https://github.com/anthropics/skills/tree/main/skills/docx',
    origin: 'anthropics/skills',
    // Licenca source-available: uso restrito aos servicos da Anthropic, so agentes Claude.
    agents: ["claude"],
    licenca: "source-available, restrita aos servicos da Anthropic",
  },
  {
    id: 'community-anthropic-xlsx',
    name: 'XLSX (Anthropic)',
    description:
      'Ler e escrever planilhas Excel com formulas, formatacao e multiplas abas.',
    url: 'https://github.com/anthropics/skills/tree/main/skills/xlsx',
    origin: 'anthropics/skills',
    // Licenca source-available: uso restrito aos servicos da Anthropic, so agentes Claude.
    agents: ["claude"],
    licenca: "source-available, restrita aos servicos da Anthropic",
  },
  {
    id: 'community-anthropic-pptx',
    name: 'PPTX (Anthropic)',
    description: 'Criar e editar apresentacoes PowerPoint a partir de conteudo estruturado.',
    url: 'https://github.com/anthropics/skills/tree/main/skills/pptx',
    origin: 'anthropics/skills',
    // Licenca source-available: uso restrito aos servicos da Anthropic, so agentes Claude.
    agents: ["claude"],
    licenca: "source-available, restrita aos servicos da Anthropic",
  },
  {
    id: 'community-anthropic-mcp-builder',
    name: 'MCP builder (Anthropic)',
    description:
      'Construir um servidor MCP do zero: ferramentas, esquemas, transporte e empacotamento.',
    url: 'https://github.com/anthropics/skills/tree/main/skills/mcp-builder',
    origin: 'anthropics/skills',
    licenca: "Apache-2.0",
  },
  {
    id: 'community-anthropic-webapp-testing',
    name: 'Teste de webapp (Anthropic)',
    description:
      'Dirigir um navegador para testar uma aplicacao web de verdade: fluxo, screenshot e verificacao do que o usuario ve.',
    url: 'https://github.com/anthropics/skills/tree/main/skills/webapp-testing',
    origin: 'anthropics/skills',
    licenca: "Apache-2.0",
  },
  {
    id: 'community-anthropic-frontend-design',
    name: 'Design de frontend (Anthropic)',
    description:
      'Decisoes de interface com criterio: hierarquia, espacamento, tipografia, estados e acessibilidade.',
    url: 'https://github.com/anthropics/skills/tree/main/skills/frontend-design',
    origin: 'anthropics/skills',
    licenca: "Apache-2.0",
  },
  {
    id: 'community-anthropic-skill-creator',
    name: 'Criar uma skill (Anthropic)',
    description:
      'Escrever uma skill nova no padrao Agent Skills, com frontmatter, descricao que dispara na hora certa e progressive disclosure.',
    url: 'https://github.com/anthropics/skills/tree/main/skills/skill-creator',
    origin: 'anthropics/skills',
    licenca: "Apache-2.0",
  },
  {
    id: 'community-porkbun-change-dns-safely',
    name: 'Mudar DNS com cuidado (Porkbun)',
    description:
      'Ler o DNS antes, dizer o que vai criar, mudar ou apagar, esperar o OK e saber desfazer. Para apontar domínio para um site ou configurar e-mail.',
    url: 'https://github.com/oborseth/Porkbun-MCP/tree/main/plugin/skills/change-dns-safely',
    origin: 'oborseth/Porkbun-MCP',
    licenca: 'MIT',
    // Sem o MCP, a skill só gastaria contexto.
    mcp: ['porkbun'],
  },
  {
    id: 'community-porkbun-diagnose-domain',
    name: 'Diagnosticar domínio que não funciona (Porkbun)',
    description:
      'Site fora do ar, e-mail que não chega, DNS que não propaga ou erro de HTTPS em um domínio do Porkbun.',
    url: 'https://github.com/oborseth/Porkbun-MCP/tree/main/plugin/skills/diagnose-domain',
    origin: 'oborseth/Porkbun-MCP',
    licenca: 'MIT',
    // Sem o MCP, a skill só gastaria contexto.
    mcp: ['porkbun'],
  },
  {
    id: 'community-porkbun-move-dns-to-porkbun',
    name: 'Mover o DNS para o Porkbun (Porkbun)',
    description:
      'Trocar os nameservers de um domínio para o Porkbun sem tirar o site nem o e-mail do ar: copiar, conferir e só então trocar.',
    url: 'https://github.com/oborseth/Porkbun-MCP/tree/main/plugin/skills/move-dns-to-porkbun',
    origin: 'oborseth/Porkbun-MCP',
    licenca: 'MIT',
    // Sem o MCP, a skill só gastaria contexto.
    mcp: ['porkbun'],
  },
  {
    id: 'community-porkbun-publish-website',
    name: 'Publicar site na hospedagem do Porkbun (Porkbun)',
    description:
      'Publicar um site estático que o agente montou na hospedagem de um domínio do Porkbun.',
    url: 'https://github.com/oborseth/Porkbun-MCP/tree/main/plugin/skills/publish-website',
    origin: 'oborseth/Porkbun-MCP',
    licenca: 'MIT',
    // Sem o MCP, a skill só gastaria contexto.
    mcp: ['porkbun'],
  },
  // As oficiais do Remotion, sem a `remotion-saas` (render pago na nuvem).
  ...[
    ['best-practices', 'o guia geral para fazer vídeo com código'],
    ['create', 'começar um vídeo novo'],
    ['markup', 'animar texto, imagem, som e transições'],
    ['studio', 'a prévia no Remotion Studio'],
    ['render', 'gerar o MP4 ou a imagem'],
    ['docs', 'buscar na documentação atual do Remotion'],
    ['captions', 'legendas'],
    ['multimedia', 'recortar e converter vídeo e áudio'],
    ['upgrade', 'atualizar a versão do Remotion'],
  ].map(([nome, uso]) => ({
    id: `community-remotion-${nome}`,
    name: `Remotion: ${nome}`,
    description: `Skill oficial do Remotion (vídeo com código em React): ${uso}.`,
    url: `https://github.com/remotion-dev/skills/tree/main/skills/remotion-${nome}`,
    origin: 'remotion-dev/skills',
    licenca: 'Remotion License (grátis para pessoa e empresa com até 3 funcionários)',
  })),
]

/** Diretorios publicos para quem quiser procurar mais skills. */
const SKILL_DIRECTORIES = [
  { name: 'anthropics/skills', url: 'https://github.com/anthropics/skills' },
  {
    name: 'awesome-claude-skills',
    url: 'https://github.com/travisvn/awesome-claude-skills',
  },
  { name: 'Especificacao Agent Skills', url: 'https://agentskills.io' },
]

/**
 * Skills do sistema (biblioteca do app + terceiros, se ligados) antes de
 * aplicar o que a pessoa ocultou. Base comum das disponiveis e das ocultas,
 * para as duas listas nunca divergirem sobre o que e "do sistema".
 *
 * @param {object} options
 * @param {(slug: string) => string} options.resolveBuiltinPath - caminho do SKILL.md.
 * @param {boolean} [options.communityEnabled] - inclui as skills de terceiros.
 * @param {Array<object>} [options.extraSkills] - de terceiros já instaladas em disco (as oficiais
 *   do n8n, `n8n-skills.cjs`), com o `mcp` que pressupõem. Seguem o interruptor de terceiros.
 * @returns {Array<{id: string, name: string, description: string, path: string, source: string, origin?: string}>}
 */
function listSystemSkills(options = {}) {
  const { resolveBuiltinPath, communityEnabled = true, extraSkills = [] } = options

  const builtin = BUILTIN_SKILLS.map((skill) => ({
    id: `builtin-${skill.slug}`,
    name: skill.name,
    description: skill.description,
    path: typeof resolveBuiltinPath === 'function' ? resolveBuiltinPath(skill.slug) : '',
    source: 'builtin',
  })).filter((skill) => skill.path)

  const community = communityEnabled
    ? COMMUNITY_SKILLS.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        path: skill.url,
        source: 'community',
        origin: skill.origin,
        ...(skill.agents ? { agents: skill.agents } : {}),
        ...(skill.mcp ? { mcp: skill.mcp } : {}),
      }))
    : []

  return [...builtin, ...community, ...(communityEnabled ? extraSkills : [])]
}

/**
 * Monta a lista de skills disponiveis, ja com a origem marcada.
 *
 * Funcao pura: recebe o que resolveu os caminhos e o que veio das
 * configuracoes, e nao toca em disco. Assim a ordem e a filtragem tem teste.
 *
 * @param {object} options
 * @param {(slug: string) => string} options.resolveBuiltinPath - caminho do SKILL.md.
 * @param {boolean} [options.communityEnabled] - inclui as skills de terceiros.
 * @param {Array<object>} [options.userSkills] - skills cadastradas pela pessoa.
 * @param {Array<string>} [options.hiddenBuiltinIds] - skills do sistema (built-in
 *   ou de terceiros) que a pessoa tirou da lista que todo agente recebe.
 * @returns {Array<{id: string, name: string, description: string, path: string, source: string, origin?: string}>}
 */
function listAvailableSkills(options = {}) {
  const { userSkills = [], hiddenBuiltinIds = [] } = options

  const hidden = new Set(hiddenBuiltinIds)
  const system = listSystemSkills(options).filter((skill) => !hidden.has(skill.id))

  // As do usuario vem por ultimo e vencem: um id repetido substitui o do
  // catalogo, para dar como editar uma skill que acompanha o app.
  const porId = new Map()
  for (const skill of system) {
    porId.set(skill.id, skill)
  }
  for (const skill of userSkills) {
    if (skill && skill.id && skill.name && skill.path) {
      porId.set(skill.id, {
        id: String(skill.id),
        name: String(skill.name),
        description: String(skill.description ?? ''),
        path: String(skill.path),
        source: 'user',
      })
    }
  }

  return [...porId.values()]
}

/**
 * Skills do sistema que a pessoa ocultou e que voltariam para a lista se ela
 * restaurasse. Sem isto o painel so teria ids crus para mostrar.
 *
 * Um terceiro oculto com terceiros desligados fica de fora: restaura-lo nao o
 * traria de volta. Id que nao existe mais no catalogo tambem fica de fora.
 *
 * @param {object} options - mesmas opcoes de `listAvailableSkills`, sem `userSkills`.
 * @returns {Array<{id: string, name: string, description: string, path: string, source: string, origin?: string}>}
 */
function listHiddenSkills(options = {}) {
  const hidden = new Set(options.hiddenBuiltinIds ?? [])
  return listSystemSkills(options).filter((skill) => hidden.has(skill.id))
}

module.exports = {
  BUILTIN_SKILLS,
  COMMUNITY_SKILLS,
  SKILL_DIRECTORIES,
  listAvailableSkills,
  listHiddenSkills,
}
