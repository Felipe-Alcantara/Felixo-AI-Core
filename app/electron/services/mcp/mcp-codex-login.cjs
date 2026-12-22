'use strict'

/**
 * Login de um MCP remoto no Codex sem a pessoa abrir terminal: o próprio
 * `codex mcp login` abre o navegador e guarda o token na conta escolhida; o app
 * nunca o vê. Os `-c` são os mesmos da sessão (medido: sem eles o Codex não
 * conhece um servidor que só existe por injeção).
 */

const { codexInjection } = require('./mcp-injection.cjs')

const PRAZO_MS = 5 * 60_000

function createMcpCodexLogin({ registry, resolveAccountEnv, runCommand, spawn, env = process.env } = {}) {
  const emCurso = new Map()

  async function entrar(id, accountId, { onUrl = () => {} } = {}) {
    const server = registry.resolve([id]).find((item) => item.id === id)
    if (!server) throw new Error('MCP não encontrado.')
    if (server.transporte !== 'http') throw new Error('O login pelo navegador só existe em MCP de endereço.')
    if (server.agentesSemSuporte?.includes('codex')) throw new Error(`O Codex ainda não consegue entrar no conector "${server.nome}".`)
    if (emCurso.has(id)) throw new Error('Já há um login em andamento para este MCP.')
    const conta = resolveAccountEnv(accountId || null)
    if (!conta.ok) throw new Error(conta.message)

    const injecao = codexInjection([server])
    const controller = new AbortController()
    emCurso.set(id, controller)
    let anunciado = false
    // O Codex escreve o endereço e fica esperando: ele precisa chegar à tela antes do fim.
    // E lê a entrada enquanto espera: fechada, ele desiste na hora. Fica aberta até o processo sair.
    const escutar = (comando, args, opcoes) => {
      const filho = spawn(comando, args, { ...opcoes, stdio: ['pipe', 'pipe', 'pipe'] })
      for (const saida of [filho.stdout, filho.stderr]) {
        saida?.on('data', (trecho) => {
          const url = String(trecho).match(/https?:\/\/\S+/)?.[0]
          if (url && !anunciado) {
            anunciado = true
            onUrl(url)
          }
        })
      }
      return filho
    }
    try {
      const resultado = await runCommand({
        command: 'codex',
        args: ['mcp', 'login', id, ...(env.FELIXO_MCP_LOGIN_NO_BROWSER === '1' ? ['--no-browser'] : []), ...injecao.args],
        env: { ...conta.env, ...injecao.env },
        timeoutMs: PRAZO_MS,
        signal: controller.signal,
        spawn: escutar,
      })
      if (resultado.cancelled) return { ok: false, cancelled: true, message: 'Login cancelado.' }
      if (resultado.ok) return { ok: true, message: 'Login feito. Os próximos agentes Codex desta conta já entram.' }
      if (resultado.timedOut) return { ok: false, message: 'O login não terminou em 5 minutos.' }
      const motivo = `${resultado.stderr ?? ''}\n${resultado.stdout ?? ''}`.trim().split('\n').pop() || resultado.message
      return { ok: false, message: `O Codex não concluiu o login: ${motivo.slice(0, 300)}` }
    } finally {
      emCurso.delete(id)
    }
  }

  function cancelar(id) {
    emCurso.get(id)?.abort()
    return { ok: true }
  }

  /** Ao fechar o app, nenhum login fica esperando num processo solto. */
  function encerrar() {
    for (const controller of emCurso.values()) controller.abort()
  }

  return { entrar, cancelar, encerrar }
}

module.exports = { createMcpCodexLogin }
