'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const BARE_KEY = /^[A-Za-z0-9_-]+$/

/**
 * Monta o que um terminal precisa para enxergar os MCPs do registro SEM gravar
 * na configuracao da CLI (`~/.claude.json`, `config.toml`, `settings.json`):
 * argumentos, ambiente e arquivos de sessao. Cada adaptador devolve
 * `{ args, env, files }` a partir dos servidores resolvidos; so o Claude e o
 * Codex sao entregues no spawn (o Gemini so tem o conteudo do arquivo, ver
 * `geminiSettings`).
 */

/**
 * Claude Code: `--mcp-config <arquivo de sessao>`. Medido na 2.1.326: o Claude
 * expande `${VAR}` no `command`, `args`, `env`, `url` e `headers` do
 * `--mcp-config`, entao o arquivo leva so `${FELIXO_MCP_<ID>_<NOME>}` e o valor
 * vai pelo ambiente do terminal: o segredo nunca chega ao disco nem ao argv.
 */
function claudeInjection(servers, file) {
  const mcpServers = {}
  const env = {}
  for (const server of servers) {
    const secrets = {}
    for (const [name, value] of Object.entries(server.secretValues)) {
      const variable = secretVariable(server, name)
      env[variable] = value
      secrets[name] = `\${${variable}}`
    }
    mcpServers[server.id] =
      server.transporte === 'stdio'
        ? { type: 'stdio', command: server.comando, args: server.args, env: { ...server.env, ...secrets } }
        : { type: 'http', url: server.url, headers: { ...server.cabecalhos, ...secrets } }
  }
  return { args: ['--mcp-config', file], env, files: [{ path: file, content: JSON.stringify({ mcpServers }, null, 2) }] }
}

function secretVariable(server, name) {
  return `FELIXO_MCP_${server.id.toUpperCase().replace(/-/g, '_')}_${name.toUpperCase().replace(/-/g, '_')}`
}

/**
 * Codex: `-c mcp_servers.<id>.*`. Segredo nunca vai em argv (a linha de
 * comando e legivel por qualquer processo do usuario): o stdio recebe o nome em
 * `env_vars` e o valor pelo ambiente do terminal; o HTTP aponta o cabecalho
 * para uma variavel propria em `env_http_headers`.
 */
function codexInjection(servers) {
  const args = []
  const env = {}
  const set = (id, field, value) => args.push('-c', `mcp_servers.${id}.${field}=${value}`)

  for (const server of servers) {
    const secretNames = Object.keys(server.secretValues)
    if (server.transporte === 'stdio') {
      set(server.id, 'command', toml(server.comando))
      if (server.args.length > 0) set(server.id, 'args', toml(server.args))
      if (Object.keys(server.env).length > 0) set(server.id, 'env', toml(server.env))
      if (secretNames.length > 0) set(server.id, 'env_vars', toml(secretNames))
      for (const name of secretNames) {
        // Mesmo nome com valores diferentes nao cabe num unico ambiente.
        if (name in env && env[name] !== server.secretValues[name]) {
          throw new Error(`Os MCPs usam o segredo "${name}" com valores diferentes; o Codex so aceita um por terminal.`)
        }
        env[name] = server.secretValues[name]
      }
    } else {
      set(server.id, 'url', toml(server.url))
      if (Object.keys(server.cabecalhos).length > 0) set(server.id, 'http_headers', toml(server.cabecalhos))
      const viaEnv = {}
      for (const name of secretNames) {
        const variable = secretVariable(server, name)
        viaEnv[name] = variable
        env[variable] = server.secretValues[name]
      }
      if (secretNames.length > 0) set(server.id, 'env_http_headers', toml(viaEnv))
    }
  }
  return { args, env, files: [] }
}

/** Gemini 0.65: `mcpServers` com `url` + `type: "http"` (o `httpUrl` esta obsoleto). */
function geminiSettings(servers) {
  const mcpServers = {}
  for (const server of servers) {
    mcpServers[server.id] =
      server.transporte === 'stdio'
        ? { command: server.comando, args: server.args, env: { ...server.env, ...server.secretValues } }
        : { url: server.url, type: 'http', headers: { ...server.cabecalhos, ...server.secretValues } }
  }
  return JSON.stringify({ mcpServers }, null, 2)
}

// JSON basico e TOML valido para string, lista de strings e tabela inline.
function toml(value) {
  if (Array.isArray(value)) return `[${value.map(texto).join(',')}]`
  if (value && typeof value === 'object') {
    const pairs = Object.entries(value).map(([key, item]) => `${BARE_KEY.test(key) ? key : texto(key)}=${texto(item)}`)
    return `{${pairs.join(',')}}`
  }
  return texto(value)
}

// No Windows o Codex abre por `cmd.exe /c`, que le estes caracteres mesmo entre as aspas escapadas
// (medido: `&` quebra o lancamento, `%VAR%` expande, `^` dobra). Como `\uXXXX`, vale em TOML e o
// cmd nao ve nada para interpretar.
function texto(value) {
  return JSON.stringify(value).replace(/[&|<>^%()!]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

function createMcpInjection({ registry, userData, fileSystem = fs } = {}) {
  const sessionsDir = path.join(userData, 'mcp', 'sessions')

  // Sobra de app que caiu ou foi morto: o arquivo de sessao nao pode viver mais que o app.
  try {
    for (const name of fileSystem.readdirSync(sessionsDir)) fileSystem.unlinkSync(path.join(sessionsDir, name))
  } catch {
    // Pasta ainda nao existe (primeira abertura).
  }

  /** @returns {{ args: string[], env: Record<string,string>, ignorados: string[], dispose: () => void } | null} */
  return function build({ ids, providerId, sessionId, env: terminalEnv = {}, cwd }) {
    if (providerId !== 'claude' && providerId !== 'codex') return null
    const pedidos = registry.resolve(ids)
    if (pedidos.length === 0) return null

    const daPessoa = providerId === 'codex' ? codexConfigNames(terminalEnv, cwd, fileSystem) : new Set()
    const servers = pedidos.filter((server) => !daPessoa.has(server.id))
    const ignorados = pedidos.filter((server) => daPessoa.has(server.id)).map((server) => server.id)

    const safeName = String(sessionId).replace(/[^A-Za-z0-9_-]/g, '_')
    const file = path.join(sessionsDir, `${safeName}.claude.json`)
    const { args, env, files } = providerId === 'claude' ? claudeInjection(servers, file) : codexInjection(servers)

    for (const entry of files) {
      fileSystem.mkdirSync(path.dirname(entry.path), { recursive: true })
      fileSystem.writeFileSync(entry.path, entry.content, { encoding: 'utf8', mode: 0o600 })
    }
    const dispose = () => {
      for (const entry of files) {
        try {
          fileSystem.unlinkSync(entry.path)
        } catch {
          // Ja apagado (outro spawn da mesma sessao ou limpeza da pasta).
        }
      }
    }
    return { args, env, ignorados, dispose }
  }
}

/**
 * Nomes de servidor MCP que a configuracao do Codex ja declara (a da conta e a do projeto). O `-c`
 * mescla campo a campo com eles: medido que transporte diferente impede o Codex de abrir, e no mesmo
 * transporte o token da pessoa seguiria para a url do app. Nome repetido, entao, nao e injetado.
 */
function codexConfigNames(env, cwd, fileSystem) {
  const casa = env.CODEX_HOME || path.join(env.USERPROFILE || env.HOME || os.homedir(), '.codex')
  const arquivos = [path.join(casa, 'config.toml'), ...(cwd ? [path.join(cwd, '.codex', 'config.toml')] : [])]
  const nomes = new Set()
  for (const arquivo of arquivos) {
    let conteudo
    try {
      conteudo = fileSystem.readFileSync(arquivo, 'utf8')
    } catch {
      continue
    }
    // shortcut: le cabecalhos e chaves por linha, sem parser TOML; uma tabela inline
    // `mcp_servers = { ... }` escapa. Trocar por um parser se isso aparecer.
    let tabela = ''
    for (const linha of String(conteudo).split(/\r?\n/)) {
      const cabecalho = linha.match(/^\s*\[+\s*([^\]]+?)\s*\]+/)
      if (cabecalho) tabela = cabecalho[1]
      const chave = cabecalho ? null : linha.match(/^\s*([^#=\s][^=]*?)\s*=/)
      const caminho = cabecalho ? tabela : chave ? [tabela, chave[1]].filter(Boolean).join('.') : ''
      const nome = caminho.match(/^mcp_servers\s*\.\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/)
      if (nome) nomes.add(nome[1] ?? nome[2] ?? nome[3])
    }
  }
  return nomes
}

module.exports = { createMcpInjection, claudeInjection, codexInjection, geminiSettings }
