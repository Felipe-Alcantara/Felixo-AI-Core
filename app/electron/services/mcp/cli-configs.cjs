'use strict'

/**
 * Os arquivos em que cada CLI guarda os MCPs: onde ficam, como se leem e como
 * se acrescenta ou tira um sem mexer no resto. Quem decide o que escrever é o
 * `cli-sync.cjs`; a importação só lê.
 */

const crypto = require('node:crypto')
const os = require('node:os')
const path = require('node:path')
const { isDeepStrictEqual } = require('node:util')
const toml = require('smol-toml')

const { comandoParaOGemini } = require('./gemini-home.cjs')

const CLIS = ['claude', 'codex', 'gemini']
const MARCA = '# Gravado pelo Felixo AI Core; remova em Configurações → Integrações.'
// Textos que o app já gravou: continuam reconhecidos, para não deixar comentário órfão no arquivo da pessoa.
const MARCAS_ANTIGAS = ['# Gravado pelo Felixo AI Core; remova em Configurações → MCPs dos agentes.']

/** O arquivo de MCPs que um processo com este ambiente lê. */
function configPath(cli, { env = {}, home = os.homedir(), platformName = process.platform } = {}) {
  const casa = (platformName === 'win32' ? env.USERPROFILE : env.HOME) || home
  if (cli === 'claude') return path.join(env.CLAUDE_CONFIG_DIR || casa, '.claude.json')
  if (cli === 'codex') return path.join(env.CODEX_HOME || path.join(casa, '.codex'), 'config.toml')
  return path.join(env.GEMINI_CLI_HOME || casa, '.gemini', 'settings.json')
}

/** O Gemini aceita comentários no settings.json; o `JSON.parse` não. */
function semComentarios(texto) {
  return texto.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_trecho, string) => string ?? '')
}

/** @returns {{ raiz: object, servidores: Record<string, object>, comentado: boolean }} */
function readConfig(cli, texto) {
  const limpo = String(texto ?? '')
  const comentado = cli === 'gemini' && semComentarios(limpo) !== limpo
  let raiz = {}
  if (limpo.trim()) raiz = cli === 'codex' ? toml.parse(limpo) : JSON.parse(cli === 'gemini' ? semComentarios(limpo) : limpo)
  if (!raiz || typeof raiz !== 'object' || Array.isArray(raiz)) throw new Error('configuração em formato inesperado')
  return { raiz, servidores: raiz[campo(cli)] ?? {}, comentado }
}

function campo(cli) {
  return cli === 'codex' ? 'mcp_servers' : 'mcpServers'
}

/** A entrada de um servidor do registro (com `secretValues`) no formato da CLI; os segredos vão em texto. */
function toCliEntry(cli, server, pastaDeAtalhos) {
  if (server.transporte === 'stdio') {
    const env = { ...server.env, ...server.secretValues }
    if (cli === 'claude') return { type: 'stdio', command: server.comando, args: server.args, env }
    if (cli === 'gemini') return comandoParaOGemini({ command: server.comando, args: server.args, env }, pastaDeAtalhos)
    return {
      command: server.comando,
      ...(server.args.length > 0 ? { args: server.args } : {}),
      ...(Object.keys(env).length > 0 ? { env } : {}),
    }
  }
  const headers = { ...server.cabecalhos, ...server.secretValues }
  if (cli === 'claude') return { type: 'http', url: server.url, headers, ...(server.oauth ? { oauth: server.oauth } : {}) }
  if (cli === 'gemini') return { url: server.url, type: 'http', headers }
  return { url: server.url, ...(Object.keys(headers).length > 0 ? { http_headers: headers } : {}) }
}

/** O que identifica o mesmo servidor com outro nome: o endereço, ou o comando com os argumentos. */
function destinationOf(entry) {
  const url = entry?.url ?? entry?.httpUrl
  if (typeof url === 'string') return `url:${url}`
  if (typeof entry?.command === 'string') return `cmd:${JSON.stringify([entry.command, ...(entry.args ?? [])])}`
  return null
}

function digest(entry) {
  const ordenar = (valor) => {
    if (Array.isArray(valor)) return valor.map(ordenar)
    if (!valor || typeof valor !== 'object') return valor
    return Object.fromEntries(Object.keys(valor).sort().map((chave) => [chave, ordenar(valor[chave])]))
  }
  return crypto.createHash('sha256').update(JSON.stringify(ordenar(entry))).digest('hex')
}

/**
 * O texto do arquivo com o servidor `id` trocado por `entry` (ou sem ele, com
 * `null`). Confere o resultado relendo: se qualquer outra coisa mudasse, lança
 * em vez de devolver.
 */
function composeConfig(cli, texto, id, entry) {
  const antes = readConfig(cli, texto).raiz
  const novo = cli === 'codex' ? composeToml(texto, id, entry) : composeJson(cli, texto, id, entry)
  const esperado = structuredClone(antes)
  const servidores = { ...esperado[campo(cli)] }
  if (entry) servidores[id] = entry
  else delete servidores[id]
  const semVazio = (raiz) => {
    const copia = { ...raiz }
    if (Object.keys(copia[campo(cli)] ?? {}).length === 0) delete copia[campo(cli)]
    return copia
  }
  esperado[campo(cli)] = servidores
  // O leitor de TOML devolve objetos sem protótipo; o JSON compara só os dados.
  const dados = (raiz) => JSON.parse(JSON.stringify(semVazio(raiz)))
  if (!isDeepStrictEqual(dados(readConfig(cli, novo).raiz), dados(esperado))) {
    throw new Error('a escrita mudaria mais do que o MCP')
  }
  return novo
}

function composeJson(cli, texto, id, entry) {
  const { raiz } = readConfig(cli, texto)
  const servidores = { ...raiz.mcpServers }
  if (entry) servidores[id] = entry
  else delete servidores[id]
  if (Object.keys(servidores).length > 0) raiz.mcpServers = servidores
  else delete raiz.mcpServers
  const eol = String(texto ?? '').includes('\r\n') ? '\r\n' : '\n'
  const fim = !texto || texto.endsWith('\n') ? eol : ''
  return `${JSON.stringify(raiz, null, 2).replace(/\n/g, eol)}${fim}`
}

function composeToml(texto, id, entry) {
  const original = String(texto ?? '')
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  const linhas = original.split(/(?<=\n)/)
  const nossa = new RegExp(`^\\s*\\[\\[?\\s*mcp_servers\\s*\\.\\s*(?:"${id}"|'${id}'|${id})\\s*(?:\\.[^\\]]*)?\\]`)
  const outraTabela = (linha) => /^\s*\[/.test(linha) && !nossa.test(linha)

  // Tira as seções do id; comentários e linhas em branco que antecedem a próxima tabela são dela.
  for (let inicio = linhas.findIndex((linha) => nossa.test(linha)); inicio >= 0; inicio = linhas.findIndex((linha) => nossa.test(linha))) {
    let fim = inicio + 1
    for (let i = inicio + 1; i < linhas.length && !outraTabela(linhas[i]); i += 1) {
      if (linhas[i].trim() && !linhas[i].trim().startsWith('#')) fim = i + 1
    }
    let de = inicio
    if ([MARCA, ...MARCAS_ANTIGAS].includes(linhas[de - 1]?.trim())) de -= 1
    if (de > 0 && linhas[de - 1].trim() === '') de -= 1
    linhas.splice(de, fim - de)
  }

  const base = linhas.join('')
  if (!entry) return base
  const corpo = Object.entries(entry).map(([chave, valor]) => `${chave} = ${tomlValue(valor)}`)
  const bloco = [MARCA, `[mcp_servers.${id}]`, ...corpo].join(eol)
  if (!base) return `${bloco}${eol}`
  return `${base}${base.endsWith('\n') ? '' : eol}${eol}${bloco}${eol}`
}

function tomlValue(valor) {
  const texto = (item) => JSON.stringify(item).replace(/\u007f/g, '\\u007f')
  if (Array.isArray(valor)) return `[${valor.map(texto).join(', ')}]`
  if (valor && typeof valor === 'object') {
    const pares = Object.entries(valor).map(([chave, item]) => `${/^[A-Za-z0-9_-]+$/.test(chave) ? chave : texto(chave)} = ${texto(item)}`)
    return pares.length > 0 ? `{ ${pares.join(', ')} }` : '{}'
  }
  return texto(valor)
}

module.exports = { CLIS, composeConfig, configPath, destinationOf, digest, readConfig, toCliEntry }
