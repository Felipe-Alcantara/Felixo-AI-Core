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
    nome: string
    categoria: string
    origem: { oficial: boolean; licenca: string; mantenedor: string; registroOficial?: string }
    instalacao: { tipo: string }
    transporte: 'stdio' | 'http'
    autorizacao: { tipo: 'nenhuma' | 'chave' | 'oauth' | 'qr'; escopos?: string[]; passos?: string[]; quemPrecisaDoCelular?: string }
    segredos?: { nome: string; rotulo: string; comoObter: string; obrigatorio: boolean }[]
    preRequisitos?: string[]
    sistemas: string[]
    agentes?: { id: string; observacao?: string }[]
    ferramentasQueAgemFora: string[]
    riscos: string[]
    desinstalacao: { foraDoApp: string[] }
    verificadoEm: string
    fontes: string[]
  }
}

export type McpCatalogItem = { entrada: McpCatalogEntry; instalado: boolean; compativel: boolean }

export type McpHealth = { ok: boolean; message: string; precisaLogin?: boolean; cancelled?: boolean }
