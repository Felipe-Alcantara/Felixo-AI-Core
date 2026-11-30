'use strict'

/**
 * @module mcp-official-registry
 * Busca no registro oficial de MCPs e aviso de versão nova. Tudo o que vem da
 * rede é dado não confiável: o `server.json` é validado contra o schema oficial
 * e vira um rascunho **não curado**, que o validador do catálogo recusa como
 * curado. O registro confere quem publica, não o que é publicado.
 */

const crypto = require('node:crypto')
const Ajv = require('ajv')

const esquemaOficial = require('./server-2025-12-11.schema.json')
const { SECRET_NAME_PATTERN } = require('./mcp-registry.cjs')

const BASE = 'https://registry.modelcontextprotocol.io/v0.1'
const META = 'io.modelcontextprotocol.registry/official'
const TIMEOUT_MS = 20_000
const MAX_BYTES = 3_000_000
const VERSAO_FIXA = /^(?!latest$)(?!(?:.*\.)?x(?:\.|$))[0-9a-z][0-9a-z.+_-]*$/i
const PACOTE = { npm: /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i, pypi: /^[a-z0-9][a-z0-9._-]*$/i }
// Variável que um servidor desconhecido poderia usar para executar código ou trocar a conta do terminal.
const RESERVADAS = /^(PATH|PATHEXT|COMSPEC|SHELL|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|SYSTEMROOT|NODE_OPTIONS|NODE_PATH|ELECTRON_.*|LD_.*|DYLD_.*|PYTHON.*|UV_.*|PIP_.*|NPM_CONFIG_.*|CODEX_HOME|CLAUDE_.*|ANTHROPIC_.*|OPENAI_.*|GEMINI_.*|FELIXO_.*)$/i

const validarOficial = new Ajv({ allErrors: false, strict: false, validateFormats: false }).compile(esquemaOficial)

function createOfficialRegistry({ fetchImpl = fetch } = {}) {
  async function get(url) {
    let response
    try {
      response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } })
    } catch (error) {
      throw new Error('Não foi possível falar com o servidor. Confira a internet e tente de novo.', { cause: error })
    }
    if (!response.ok) throw new Error(`O servidor respondeu ${response.status}.`)
    const text = await response.text()
    if (text.length > MAX_BYTES) throw new Error('A resposta veio grande demais.')
    return JSON.parse(text)
  }

  /** Últimas versões que casam com a busca; o registro só compara o nome. */
  async function buscar(query, cursor) {
    const params = new URLSearchParams({ search: String(query ?? '').trim().slice(0, 100), limit: '30', version: 'latest' })
    if (cursor) params.set('cursor', String(cursor))
    const body = await get(`${BASE}/servers?${params}`)
    const resultados = (Array.isArray(body?.servers) ? body.servers : []).flatMap((item) => {
      const server = item?.server
      const meta = item?._meta?.[META]
      if (!server || meta?.isLatest === false || meta?.status === 'deleted' || !validarOficial(server)) return []
      return [
        {
          name: server.name,
          title: server.title ?? server.name,
          description: server.description,
          version: server.version,
          publicadoEm: String(meta?.publishedAt ?? '').slice(0, 10),
          obsoleto: meta?.status === 'deprecated',
        },
      ]
    })
    return { resultados, proximo: body?.metadata?.nextCursor ?? null }
  }

  async function ultima(name) {
    const body = await get(`${BASE}/servers/${encodeURIComponent(name)}/versions/latest`)
    return body?.server
  }

  /** Busca de novo pelo nome: o rascunho nunca nasce de um JSON vindo da tela. */
  async function rascunho(name, { hoje = new Date().toISOString().slice(0, 10) } = {}) {
    return criarRascunho(await ultima(name), { hoje })
  }

  /**
   * O que há de mais novo para cada MCP instalado. Só avisa; nada se atualiza.
   * @param {{ id: string, versao: string, pacote?: { tipo: string, nome: string, versao: string }, registro?: string }[]} instalados
   */
  async function novidades(instalados) {
    const achados = await Promise.all(
      instalados.map(async ({ id, versao, pacote, registro }) => {
        try {
          if (pacote?.tipo === 'npm') {
            const { version } = await get(`https://registry.npmjs.org/${pacote.nome.replace('/', '%2F')}/latest`)
            return aviso(id, pacote.versao, version, `https://www.npmjs.com/package/${pacote.nome}?activeTab=versions`)
          }
          if (pacote?.tipo === 'pypi') {
            const { info } = await get(`https://pypi.org/pypi/${encodeURIComponent(pacote.nome)}/json`)
            return aviso(id, pacote.versao, info?.version, `https://pypi.org/project/${pacote.nome}/#history`)
          }
          if (!registro) return null
          const server = await ultima(registro)
          return aviso(id, versao, server?.version, server?.repository?.url ?? `${BASE}/servers/${encodeURIComponent(registro)}/versions`)
        } catch {
          // Uma fonte fora do ar não esconde o aviso das outras.
          return null
        }
      }),
    )
    return achados.filter(Boolean)
  }

  return { buscar, rascunho, novidades }
}

function aviso(id, atual, nova, link) {
  return typeof nova === 'string' && nova !== atual && /^https:\/\//.test(link) ? { id, atual, nova, link } : null
}

/** Do `server.json` do registro para uma entrada instalável, marcada como não curada. */
function criarRascunho(server, { hoje }) {
  if (!server || !validarOficial(server)) throw new Error('O registro devolveu uma ficha fora do formato oficial.')
  if (!VERSAO_FIXA.test(server.version)) throw new Error('Este servidor não informa uma versão fixa.')

  // Serviço remoto primeiro: não executa código neste computador.
  const remoto = server.remotes?.find((item) => item.type === 'streamable-http' && /^https:\/\/[^{}\s]+$/.test(item.url))
  const pacote = remoto
    ? null
    : server.packages?.find((item) => PACOTE[item.registryType] && item.transport?.type === 'stdio')
  if (!remoto && !pacote) {
    throw new Error('O app ainda não sabe instalar este servidor (aceita endereço https, ou pacote npm ou PyPI).')
  }
  if (pacote && (!PACOTE[pacote.registryType].test(pacote.identifier) || !VERSAO_FIXA.test(pacote.version ?? ''))) {
    throw new Error('O pacote deste servidor não tem nome ou versão fixa válidos.')
  }

  const segredos = []
  const campos = (pacote ? pacote.environmentVariables : remoto.headers) ?? []
  const declarados = campos.map((campo) => {
    if (!SECRET_NAME_PATTERN.test(campo.name) || (pacote && RESERVADAS.test(campo.name))) {
      throw new Error(`Este servidor pede a variável "${String(campo.name).slice(0, 60)}", que o app não aceita de fonte não conferida.`)
    }
    const molde = /\{[^}]*\}/.test(campo.value ?? '')
    const fixo = molde ? undefined : (campo.value ?? campo.default)
    const pedir = campo.isSecret === true || molde || (campo.isRequired === true && fixo === undefined)
    if (!pedir) return { name: campo.name, ...(fixo === undefined ? {} : { value: String(fixo) }) }
    segredos.push({
      nome: campo.name,
      rotulo: campo.name,
      comoObter: [campo.description, molde ? `Escreva o valor completo, no formato ${campo.value}.` : null]
        .filter(Boolean)
        .join(' ')
        .slice(0, 400) || 'O registro não explica; veja a página do servidor.',
      obrigatorio: campo.isRequired === true || molde,
    })
    return { name: campo.name, isSecret: true }
  })

  const args = (pacote?.packageArguments ?? []).flatMap((arg) => {
    const value = arg.value ?? arg.default
    if (value === undefined || /\{[^}]*\}/.test(value)) {
      if (arg.isRequired) throw new Error('Este servidor pede argumentos que o app ainda não preenche.')
      return []
    }
    return arg.type === 'named' ? [arg.name, String(value)] : [String(value)]
  })

  const slug = server.name.split('/')[1].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28)
  const id = `reg-${slug || 'mcp'}-${crypto.createHash('sha256').update(server.name).digest('hex').slice(0, 5)}`
  const pagina = server.repository?.url ?? server.websiteUrl
  return {
    name: server.name,
    description: server.description,
    version: server.version,
    ...(server.repository ? { repository: server.repository } : {}),
    ...(server.websiteUrl ? { websiteUrl: server.websiteUrl } : {}),
    ...(pacote
      ? { packages: [{ ...pacote, environmentVariables: declarados }] }
      : { remotes: [{ ...remoto, headers: declarados }] }),
    felixo: {
      naoCurado: true,
      id,
      nome: (server.title ?? server.name).slice(0, 80),
      categoria: 'nao-curado',
      origem: {
        oficial: false,
        licenca: 'não informada pelo registro',
        mantenedor: server.name.split('/')[0],
        registroOficial: server.name,
      },
      instalacao: pacote
        ? {
            tipo: pacote.registryType,
            pacote: pacote.identifier,
            versao: pacote.version,
            comando: pacote.identifier.split('/').pop(),
            args,
            ...(pacote.registryType === 'pypi' ? { python: '3.12' } : {}),
          }
        : { tipo: 'remoto' },
      transporte: pacote ? 'stdio' : 'http',
      execucao: pacote ? 'por-agente' : 'remoto',
      autorizacao: { tipo: segredos.length ? 'chave' : 'nenhuma' },
      segredos,
      saude: { tipo: 'ferramenta' },
      sistemas: ['win32', 'darwin', 'linux'],
      ferramentasQueAgemFora: [],
      riscos: [
        'Ninguém da equipe do app conferiu este servidor.',
        pacote
          ? 'Ele executa código neste computador, com acesso ao que o seu usuário alcança.'
          : 'O que o agente enviar vai para um endereço que ninguém conferiu.',
        'Não se sabe quais ferramentas publicam, gastam ou apagam.',
        ...(pagina ? [] : ['Ele não informa onde está o código nem uma página.']),
      ],
      desinstalacao: { pastas: [], foraDoApp: ['Revogue no serviço qualquer chave que você tenha criado para ele.'] },
      verificadoEm: hoje,
      fontes: [`${BASE}/servers/${encodeURIComponent(server.name)}/versions/latest`],
    },
  }
}

module.exports = { createOfficialRegistry, criarRascunho }
