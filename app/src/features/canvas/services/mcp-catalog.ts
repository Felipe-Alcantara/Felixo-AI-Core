/**
 * Tipos do catálogo curado de MCPs como a interface os recebe. O contrato
 * completo é o JSON Schema em `electron/services/mcp/mcp-catalog-entry.schema.json`;
 * aqui fica só o que a tela lê.
 */

export type McpCatalogEntry = {
  name: string
  title?: string
  description: string
  version: string
  repository?: { url?: string }
  websiteUrl?: string
  felixo: {
    id: string
    /** Veio da busca no registro oficial: ninguém da equipe do app conferiu. */
    naoCurado?: boolean
    /** Ausente = servidor. Os outros não instalam nada: os campos de servidor não vêm. */
    tipo?: 'servidor' | 'nativo' | 'recusado' | 'modulo' | 'externo'
    /** Sem `abre`, a função mora no próprio cartão. */
    funcao?: { abre?: string; descricao: string }
    motivo?: string
    conteudo?: string[]
    naoOferecidos?: string[]
    avancado?: boolean
    aceiteDeTermos?: { versao: number; regras?: string[]; texto: string; url: string }
    jobLongo?: { descricao: string }
    nome: string
    categoria: string
    origem: { oficial: boolean; licenca: string; mantenedor: string; registroOficial?: string }
    instalacao: { tipo: string }
    /** O MCP só liga preso a uma pasta que a pessoa escolhe no seletor do sistema. */
    pasta?: { pergunta: string; argumento?: string; variavel?: string; somenteLeitura?: string }
    /** O MCP remoto só liga preso ao projeto do link colado; `aoAlterar` é a escrita, desligada por padrão. */
    projeto?: { pergunta: string; exemplo: string; aoAlterar?: { pergunta: string; aviso: string } }
    transporte: 'stdio' | 'http'
    autorizacao: { tipo: 'nenhuma' | 'chave' | 'oauth' | 'qr' | 'conta-github' | 'conta-google' | 'codigo'; escopos?: string[]; passos?: string[]; quemPrecisaDoCelular?: string; cliente?: { id: string; porta: number } }
    /** `true`: Edge, Chrome ou Chromium baixado; `chrome`: só o Google Chrome instalado. */
    navegador?: boolean | 'chrome'
    segredos?: { nome: string; rotulo: string; comoObter: string; obrigatorio: boolean }[]
    preRequisitos?: string[]
    sistemas: string[]
    agentes?: { id: string; observacao?: string }[]
    ferramentasQueAgemFora: string[]
    /** Revelam segredo; liberadas por decisão de 30/11/2026, só avisadas na tela. */
    ferramentasForaDaSessao?: string[]
    /** Não chegam ao agente, nem no modo yolo. */
    ferramentasBloqueadas?: string[]
    /** Só estas chegam ao agente, nem no modo yolo outra. */
    ferramentasLiberadas?: string[]
    /** Chegam só ao Claude, cada chamada com o sim da pessoa. */
    ferramentasComConfirmacao?: string[]
    /** As que agem fora só entram em agente que pede confirmação: no yolo ficam de fora. */
    exigeConfirmacao?: boolean
    confirmarSempre?: boolean
    /** Só rodam com o sim da pessoa no Claude; o Codex e o Gemini não as recebem. */
    confirmacao?: { ferramentas: string[] }
    /** Lista fechada: só estas rodam sem o sim; o que não está aqui nem em `confirmacao` não roda. */
    ferramentasLivres?: string[]
    /**
     * Com `url`, a pessoa escolhe uma antes de instalar, e a primeira é a sugerida. No login
     * por código, é o tipo de conta que ela escolhe.
     */
    variantes?: {
      id: string
      nome: string
      descricao: string
      url?: string
      autorizacao?: McpCatalogEntry['felixo']['autorizacao']
      segredos?: McpCatalogEntry['felixo']['segredos']
    }[]
    riscos: string[]
    desinstalacao: { foraDoApp: string[] }
    verificadoEm: string
    fontes: string[]
  }
}

export type McpCatalogItem = {
  entrada: McpCatalogEntry
  instalado: boolean
  compativel: boolean
  /** Só em MCP de navegador: o que este computador já tem; `null` = falta (o app baixa o Chromium ou pede o Chrome). */
  navegador?: 'msedge' | 'chrome' | null
  /** CLIs do login do sistema que já recebem este servidor por plugin ou extensão. */
  peloPlugin?: string[]
  /** A conta do Claude do sistema já ligou o conector do claude.ai para este servidor. */
  peloClaudeAi?: boolean
  /** Só no Notion: a conta do Claude do sistema já tem o conector do claude.ai. */
  peloConector?: boolean
}

/** Endereço e código do login por código; sem os dois, vale a mensagem como veio. */
export type McpLoginCode = { id: string; url: string | null; codigo: string | null; mensagem: string }

/** `imagem`: captura da página de teste (data URL), quando o teste tira uma. */
export type McpHealth = { ok: boolean; message: string; precisaLogin?: boolean; cancelled?: boolean; imagem?: string }

/** Um servidor achado no registro oficial. */
export type McpSearchResult = {
  name: string
  title: string
  description: string
  version: string
  publicadoEm: string
  obsoleto: boolean
  /** Id da entrada curada do mesmo servidor, quando há. */
  curadoComo: string | null
}

/** Há versão mais nova que a instalada; atualizar continua sendo ato da pessoa. */
export type McpUpdate = { id: string; atual: string; nova: string; link: string }

const CATEGORIAS: Record<string, string> = {
  criativo: 'Criação',
  social: 'Redes sociais',
  programacao: 'Programação',
  documentos: 'Documentos',
  escritorio: 'Escritório',
  comunicacao: 'Comunicação',
  negocios: 'Negócios',
  dados: 'Dados',
  sistema: 'Sistema',
}

/** `criativo/transmissao` → área da vitrine; área desconhecida aparece como veio. */
export function categoryLabel(categoria: string): string {
  const area = categoria.split('/')[0]
  return CATEGORIAS[area] ?? area.charAt(0).toUpperCase() + area.slice(1)
}

/** O que a pessoa entrega ao instalar, em português simples. */
export function describeAccess(entrada: McpCatalogEntry): string {
  const { transporte, autorizacao } = entrada.felixo
  const onde =
    transporte === 'stdio'
      ? `Um programa instalado e executado neste computador, ${
          entrada.felixo.pasta ? 'que só abre arquivos da pasta que você escolher.' : 'com acesso ao que o seu usuário alcança.'
        }`
      : 'Um serviço na internet: o que o agente enviar vai para ele.'
  const login =
    autorizacao.tipo === 'chave'
      ? ' Usa uma senha ou chave, guardada no cofre do sistema.'
      : autorizacao.tipo === 'oauth'
        ? ` Pede login no navegador${autorizacao.escopos?.length ? ` com estas permissões: ${autorizacao.escopos.join(', ')}` : ''}.`
        : autorizacao.tipo === 'qr'
          ? ` Pede a leitura de um QR no celular (${autorizacao.quemPrecisaDoCelular}).`
          : autorizacao.tipo === 'conta-github'
            ? ' Usa a conta do GitHub que você já conectou no app, sem criar nem colar token; o acesso fica no cofre do sistema.'
          : autorizacao.tipo === 'conta-google'
            ? ` Pede login no Google pelo navegador, com um projeto que você mesmo cria; o login fica no cofre do sistema. Permissões: ${autorizacao.escopos?.join(', ')}.`
            : autorizacao.tipo === 'codigo'
              ? ` Pede login com um código no site do serviço${autorizacao.escopos?.length ? `, com estas permissões: ${autorizacao.escopos.join(', ')}` : ''}.`
              : ' Não pede login.'
  return onde + login
}
