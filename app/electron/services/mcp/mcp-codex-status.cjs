'use strict'

/**
 * Estado dos MCPs do cadastro em cada conta do Codex, pelo `mcpServerStatus/list`
 * do app-server da própria CLI: é o que diz que falta o login de um MCP OAuth.
 * Só sob demanda: cada conta abre um processo, que conecta em todos os servidores.
 */

const { appText } = require('../../core/app-locale.cjs')
const os = require('node:os')
const fs = require('node:fs')

const { runCodexAppServerSession } = require('../codex-app-server-client.cjs')
const { codexConfigNames, codexInjection } = require('./mcp-injection.cjs')

const PRAZO_MS = 60_000
const METODO = 'mcpServerStatus/list'

/**
 * @param {object} options
 * @param {() => Array<{ id: string | null, label: string }>} options.contas
 * @param {(accountId: string | null) => { ok: boolean, message?: string, env?: object }} options.resolveAccountEnv
 */
function createMcpCodexStatus({ registry, contas, resolveAccountEnv, runSession = runCodexAppServerSession, fileSystem = fs } = {}) {
  let emCurso = null

  async function consultar(conta) {
    const base = { providerId: 'codex', accountId: conta.id, conta: conta.label, servidores: {} }
    const resolvida = resolveAccountEnv(conta.id)
    if (!resolvida.ok) return { ...base, erro: resolvida.message }

    // De instância única fica de fora: a consulta abriria mais uma cópia dele.
    const servidores = registry
      .resolve(registry.list().map((server) => server.id))
      .filter((server) => !(server.transporte === 'stdio' && server.execucao === 'compartilhado'))
      .filter((server) => !server.agentesSemSuporte?.includes('codex'))
    // O que já está no config.toml da conta não vai por `-c` (ver `codexConfigNames`).
    const declarados = codexConfigNames(resolvida.env, os.tmpdir(), fileSystem)
    const injecao = codexInjection(servidores.filter((server) => !declarados.has(server.id)))
    const sessao = await runSession({
      accountEnv: { ...resolvida.env, ...injecao.env },
      args: injecao.args,
      timeoutMs: PRAZO_MS,
      requests: [{ method: METODO, params: { detail: 'toolsAndAuthOnly', limit: 200 }, required: true }],
    })
    if (!sessao.ok) return { ...base, erro: sessao.message ?? 'O Codex não respondeu.' }

    const cadastrados = new Set(servidores.map((server) => server.id))
    for (const item of sessao.responses[METODO]?.result?.data ?? []) {
      if (cadastrados.has(item?.name)) base.servidores[item.name] = estadoDe(item)
    }
    return base
  }

  /** Uma conta por vez: nove app-servers juntos pesam demais. */
  function listar() {
    emCurso ??= (async () => {
      const lidas = []
      for (const conta of contas()) {
        lidas.push(await consultar(conta).catch((error) => ({ providerId: 'codex', accountId: conta.id, conta: conta.label, servidores: {}, erro: error.message })))
      }
      return lidas
    })().finally(() => (emCurso = null))
    return emCurso
  }

  return { listar }
}

/** Do `McpServerStatus` do Codex para o estado do app. */
function estadoDe({ authStatus, runtimeStatus, toolsError, tools }) {
  if (authStatus === 'notLoggedIn' || runtimeStatus === 'authenticationRequired') {
    return { estado: 'precisa-login', motivo: appText('Precisa de login: use "Entrar pelo Codex".', 'Sign-in needed: use "Sign in with Codex".') }
  }
  if (toolsError || runtimeStatus === 'failed') return { estado: 'falhou', motivo: String(toolsError ?? 'O Codex não conectou.').slice(0, 300) }
  if (Object.keys(tools ?? {}).length > 0) return { estado: 'pronto', motivo: '' }
  return { estado: 'desconhecido', motivo: 'O Codex não listou ferramentas.' }
}

module.exports = { createMcpCodexStatus, estadoDe }
