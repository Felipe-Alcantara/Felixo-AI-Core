'use strict'

/**
 * Estado dos MCPs de endereço em cada conta do Claude, por `claude mcp get <id>`: é o
 * que diz em qual conta falta o login. Um servidor por vez de propósito: o `claude mcp
 * list` sobe também os stdio que a pessoa configurou quando a pasta herda a confiança de
 * uma de cima (medido na 2.1.356), e um de instância única derrubaria a sessão dele.
 * Só sob demanda.
 */

const fs = require('node:fs')
const path = require('node:path')

const { runSupervisedProcess } = require('../../core/supervised-process.cjs')
const { createAccountCliEnv } = require('../cli-process-manager.cjs')
const { REDACTED, redactSecrets } = require('../secret-redaction.cjs')
const { claudeInjection, temConector, temPlugin, TAMBEM_PLUGIN } = require('./mcp-injection.cjs')
const { ehNotion, notionDoClaude } = require('./notion-mcp.cjs')
const { appText } = require('../../core/app-locale.cjs')

const PRAZO_MS = 60_000

/** O que o terminal desta conta já recebe sem o app: conferir a cópia do app diria outra coisa. */
function porOutroCaminho(server, env, fileSystem) {
  const opcoes = { env, fileSystem }
  const doCatalogo = server.origem === `catalogo:${server.id}`
  return (
    (ehNotion(server) && Boolean(notionDoClaude(opcoes))) ||
    (doCatalogo && temConector('claude', server.id, opcoes)) ||
    (doCatalogo && TAMBEM_PLUGIN.has(server.id) && temPlugin('claude', server.id, opcoes))
  )
}

/** Do texto do `claude mcp get` para o estado do app. */
function estadoDoClaude(saida, segredos = []) {
  const campo = (nome) => new RegExp(`^\\s*${nome}:\\s*(.+?)\\s*$`, 'm').exec(saida)?.[1] ?? ''
  const status = campo('Status')
  if (/needs authentication/i.test(status)) return { estado: 'precisa-login', motivo: appText('Precisa de login nesta conta: no Claude, digite /mcp.', 'Sign-in needed on this account: in Claude, type /mcp.') }
  if (/failed|error/i.test(status)) {
    const causa = segredos.reduce((texto, valor) => texto.split(valor).join(REDACTED), campo('Issue'))
    return { estado: 'falhou', motivo: redactSecrets(causa).slice(0, 300) || appText('O Claude não conectou.', "Claude didn't connect.") }
  }
  if (/\bconnected\b/i.test(status)) return { estado: 'pronto', motivo: '' }
  return { estado: 'desconhecido', motivo: appText('O Claude não disse como este MCP está.', "Claude didn't say how this MCP is doing.") }
}

/**
 * @param {object} options
 * @param {() => Array<{ id: string | null, label: string }>} options.contas
 * @param {(accountId: string | null) => { ok: boolean, message?: string, env?: object }} options.resolveAccountEnv
 * @param {string} options.pasta Onde fica o `.mcp.json` da conferência (só `${VAR}`, sem segredo).
 */
function createMcpClaudeStatus({ registry, contas, resolveAccountEnv, pasta, run = runSupervisedProcess, fileSystem = fs } = {}) {
  let emCurso = null

  async function consultar(conta, servidores, ambiente, aprovacao) {
    const base = { providerId: 'claude', accountId: conta.id, conta: conta.label, servidores: {} }
    const resolvida = resolveAccountEnv(conta.id)
    if (!resolvida.ok) return { ...base, erro: resolvida.message }
    const env = createAccountCliEnv({
      providerId: 'claude',
      // Sem isto o `mcp get` de uma conta sem login leva 45 s esperando tráfego que não usa (medido).
      profileEnv: { ...resolvida.env, ...ambiente, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
    })
    for (const server of servidores) {
      if (porOutroCaminho(server, env, fileSystem)) {
        base.servidores[server.id] = { estado: 'desconhecido', motivo: appText('Chega pelo conector ou plugin do Claude desta conta: confira no /mcp.', "Comes from this account's Claude connector or plugin: check it in /mcp.") }
        continue
      }
      const saida = await run({ command: 'claude', args: ['--settings', aprovacao, 'mcp', 'get', server.id], cwd: pasta, env, timeoutMs: PRAZO_MS })
      if (saida.error) return { ...base, erro: appText('Não foi possível abrir o Claude.', "Couldn't open Claude.") }
      base.servidores[server.id] = saida.timedOut
        ? { estado: 'falhou', motivo: appText('O Claude não respondeu a tempo.', "Claude didn't respond in time.") }
        : estadoDoClaude(saida.stdout, Object.values(server.secretValues).filter(Boolean))
    }
    return base
  }

  async function consultarTodas() {
    // Só MCP de endereço: o login é o que muda de uma conta para outra.
    const servidores = registry
      .resolve(registry.list().map((server) => server.id))
      .filter((server) => server.transporte === 'http' && !server.agentesSemSuporte?.includes('claude'))
    if (servidores.length === 0) return []
    const aprovacao = path.join(pasta, 'aprovar.json')
    const injecao = claudeInjection(servidores, path.join(pasta, '.mcp.json'))
    fileSystem.mkdirSync(pasta, { recursive: true })
    fileSystem.writeFileSync(injecao.files[0].path, injecao.files[0].content, { mode: 0o600 })
    // Aprova só o `.mcp.json` desta pasta, que é o que o app acabou de escrever.
    fileSystem.writeFileSync(aprovacao, '{"enableAllProjectMcpServers":true}', { mode: 0o600 })

    const lidas = []
    // Um processo por vez: cada um é um Claude inteiro.
    for (const conta of contas()) {
      lidas.push(
        await consultar(conta, servidores, injecao.env, aprovacao).catch((error) => ({
          providerId: 'claude',
          accountId: conta.id,
          conta: conta.label,
          servidores: {},
          erro: redactSecrets(error.message),
        })),
      )
    }
    return lidas
  }

  function listar() {
    emCurso ??= consultarTodas().finally(() => (emCurso = null))
    return emCurso
  }

  return { listar }
}

module.exports = { createMcpClaudeStatus, estadoDoClaude }
