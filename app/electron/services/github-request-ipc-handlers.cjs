'use strict'

const electron = require('electron')
const { execFile } = require('node:child_process')

const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { gitEnvironment } = require('../core/git-failure.cjs')
const { redactSensitiveText } = require('./git-secret-redaction.cjs')
const { createCliEnv } = require('./cli-process-manager.cjs')
const { applyGithubSessionEnv } = require('./github-session-env.cjs')
const { criarRepositorioDePedidos, pedidoAindaVale } = require('./fetch-all/agent-requests.cjs')

const GITHUB_ACTION = 'github-comando'
/** Avisa a interface que a fila de pedidos de ação com outra conta mudou. */
const REQUESTS_CHANNEL = 'github:agent-requests'
const DECISOES = ['aprovar', 'liberar', 'recusar']
const EXECUCAO_TIMEOUT_MS = 5 * 60 * 1000
const EXECUCAO_BUFFER_MAX = 8 * 1024 * 1024
/** O que volta ao agente (e fica no arquivo da fila) de cada saída. */
const SAIDA_MAX = 200 * 1024

const NAO_PENDENTE = 'Esse pedido não está mais pendente.'
const EM_ANDAMENTO = 'Esse pedido já está sendo atendido.'
const EXPIROU = 'O pedido expirou sem resposta da pessoa.'

/**
 * Pedidos de agente para rodar `git`/`gh` com OUTRA sessão do GitHub
 * (`felixo github pedir`). Quem roda é este processo, com o env da sessão pedida
 * e no diretório do agente; o terminal do agente nunca recebe a outra sessão,
 * só o resultado, que sai redigido (tokens mascarados) e cortado.
 *
 * "Liberar" guarda a concessão `terminal + sessão` na memória do app: os
 * próximos pedidos do mesmo par rodam sem clique até o terminal fechar
 * (`onSessionExit`). Pedido sem `terminalId` nunca é auto-aprovado.
 *
 * @param {{
 *   getMainWindow: () => import('electron').BrowserWindow | undefined,
 *   appPaths: { agentRequests: string },
 *   githubSessions: { list: () => object[], buildEnvForChoice: (choice: string, env: object) => { ok: boolean, patch?: object | null, message?: string } },
 *   resolveGhPath: () => string | null,
 *   dependencies?: object,
 * }} options
 */
function registerGithubRequestIpcHandlers({ getMainWindow, appPaths, githubSessions, resolveGhPath, dependencies = {} }) {
  const agora = dependencies.agora ?? (() => Date.now())
  const pedidos = (dependencies.createRequests ?? criarRepositorioDePedidos)({ pasta: appPaths.agentRequests, agora })
  const ipcMain = dependencies.ipcMain ?? electron.ipcMain
  const rodar = dependencies.execFile ?? execFile
  const baseEnv = dependencies.baseEnv ?? (() => gitEnvironment({ baseEnv: createCliEnv() }))
  const emAndamento = new Set()
  /** `terminalId\0sessionId` das concessões de "Liberar o agente". */
  const concessoes = new Set()

  const chaveDe = (terminalId, sessionId) => `${terminalId}\0${sessionId}`

  /** A sessão pedida por login ou id; `null` se não existe. */
  function sessaoDaConta(conta) {
    const alvo = String(conta ?? '').trim().toLowerCase()
    if (!alvo) return null
    const sessoes = githubSessions.list()
    return sessoes.find((sessao) => sessao.id.toLowerCase() === alvo) ?? sessoes.find((sessao) => sessao.login?.toLowerCase() === alvo) ?? null
  }

  function formatoBom(pedido) {
    return (
      pedido.acao === GITHUB_ACTION &&
      typeof pedido.conta === 'string' &&
      (pedido.executavel === 'git' || pedido.executavel === 'gh') &&
      Array.isArray(pedido.args) &&
      typeof pedido.cwd === 'string' &&
      typeof pedido.pedidoEm === 'string'
    )
  }

  function pedidosPendentes() {
    return pedidos.listarPendentes({ acao: GITHUB_ACTION }).filter((pedido) => pedidoAindaVale(pedido, agora()) && formatoBom(pedido))
  }

  function concedido(pedido) {
    if (!pedido.terminalId) return false
    const sessao = sessaoDaConta(pedido.conta)
    return Boolean(sessao) && concessoes.has(chaveDe(pedido.terminalId, sessao.id))
  }

  /** O que o painel mostra: o que ainda precisa da pessoa. */
  function listRequests() {
    return pedidosPendentes()
      .filter((pedido) => !concedido(pedido))
      .map((pedido) => ({
        id: pedido.id,
        conta: pedido.conta,
        contaLogin: sessaoDaConta(pedido.conta)?.login ?? null,
        executavel: pedido.executavel,
        args: pedido.args,
        cwd: pedido.cwd,
        motivo: typeof pedido.motivo === 'string' ? pedido.motivo : '',
        terminalId: pedido.terminalId ?? null,
        estado: 'pendente',
        origem: typeof pedido.origem === 'string' ? pedido.origem : '',
        pedidoEm: pedido.pedidoEm,
      }))
  }

  function janelaViva() {
    const window = getMainWindow?.()
    return window && !window.isDestroyed?.() ? window : null
  }

  function avisar() {
    janelaViva()?.webContents.send(REQUESTS_CHANNEL, { requests: listRequests() })
  }

  function recusar(pedido, resultado) {
    return pedidos.resolver(pedido.id, { aceito: false, resultado: { ok: false, ...resultado } })
  }

  const limitar = (texto) => {
    const redigido = redactSensitiveText(texto)
    return redigido.length > SAIDA_MAX ? `${redigido.slice(0, SAIDA_MAX)}\n[saída cortada em ${SAIDA_MAX / 1024} KB]` : redigido
  }

  /** Roda o comando na sessão e dá o desfecho do pedido. */
  async function executar(pedido, sessao) {
    const ghPath = pedido.executavel === 'gh' ? resolveGhPath?.() : null
    if (pedido.executavel === 'gh' && !ghPath) {
      return recusar(pedido, { recusadoPor: 'app', message: 'GitHub CLI (gh) não está instalado.' })
    }
    const montado = githubSessions.buildEnvForChoice(sessao.id, baseEnv())
    if (!montado.ok || !montado.patch) {
      return recusar(pedido, { recusadoPor: 'app', message: montado.message ?? 'Não foi possível montar a sessão do GitHub.' })
    }
    const env = applyGithubSessionEnv(baseEnv(), montado.patch)

    const resultado = await new Promise((resolve) => {
      rodar(
        pedido.executavel === 'gh' ? ghPath : 'git',
        pedido.args,
        { cwd: pedido.cwd, env, timeout: EXECUCAO_TIMEOUT_MS, maxBuffer: EXECUCAO_BUFFER_MAX, windowsHide: true },
        (error, stdout, stderr) => {
          const exitCode = error ? (typeof error.code === 'number' ? error.code : null) : 0
          resolve({
            ok: exitCode === 0,
            exitCode,
            stdout: limitar(stdout),
            stderr: limitar(stderr),
            ...(exitCode === null ? { message: limitar(error?.killed ? 'O comando passou do tempo limite e foi encerrado.' : `Não foi possível rodar o comando: ${error?.message ?? ''}`) } : {}),
          })
        },
      )
    })
    // `aceito` = o app rodou o comando; o sucesso do comando está em `resultado.ok`/`exitCode`.
    return pedidos.resolver(pedido.id, { aceito: true, resultado })
  }

  /** Pedidos pendentes cobertos por uma concessão rodam sem cartão. */
  async function atenderDaSessao() {
    for (const pedido of pedidosPendentes()) {
      if (emAndamento.has(pedido.id) || !concedido(pedido)) continue
      emAndamento.add(pedido.id)
      try {
        await executar(pedido, sessaoDaConta(pedido.conta))
      } finally {
        emAndamento.delete(pedido.id)
      }
    }
    avisar()
  }

  /**
   * A escolha da pessoa: `aprovar` (só este), `liberar` (este e os próximos do
   * mesmo terminal+conta) ou `recusar`.
   *
   * @param {{ id?: unknown, decisao?: unknown }} params
   */
  async function decide(params) {
    const id = typeof params?.id === 'string' ? params.id.trim() : ''
    if (!id) return { resolved: null, message: NAO_PENDENTE }
    if (!DECISOES.includes(params?.decisao)) return { resolved: null, message: 'Decisão desconhecida.' }
    if (emAndamento.has(id)) return { resolved: null, message: EM_ANDAMENTO }
    emAndamento.add(id)
    try {
      const pedido = pedidos.ler(id)
      if (!pedido || pedido.estado !== 'pendente' || !formatoBom(pedido)) return { resolved: null, message: NAO_PENDENTE }
      if (!pedidoAindaVale(pedido, agora())) {
        return { resolved: recusar(pedido, { recusadoPor: 'app', expirou: true, message: EXPIROU }), message: EXPIROU }
      }
      if (params.decisao === 'recusar') {
        return { resolved: recusar(pedido, { recusadoPor: 'pessoa', message: 'A pessoa recusou o pedido.' }) }
      }
      const sessao = sessaoDaConta(pedido.conta)
      if (!sessao || !sessao.loggedIn) {
        const message = sessao ? `A conta "${pedido.conta}" saiu do GitHub neste app; entre de novo em Configurações.` : `Não existe uma sessão do GitHub chamada "${pedido.conta}".`
        return { resolved: recusar(pedido, { recusadoPor: 'app', message }) }
      }
      if (params.decisao === 'liberar' && pedido.terminalId) concessoes.add(chaveDe(pedido.terminalId, sessao.id))
      const resolved = await executar(pedido, sessao)
      // Os próximos do mesmo par que já esperavam entram agora, sem clique.
      void atenderDaSessao().catch(() => avisar())
      return { resolved }
    } finally {
      emAndamento.delete(id)
      avisar()
    }
  }

  /** O terminal fechou: as concessões dele acabam junto. */
  function onSessionExit(sessionId) {
    for (const chave of [...concessoes]) {
      if (chave.startsWith(`${sessionId}\0`)) concessoes.delete(chave)
    }
  }

  ipcMain?.handle?.('github:list-requests', () => guard(() => ({ requests: listRequests() })))
  ipcMain?.handle?.('github:decide-request', (_event, params) => guardAsync(() => decide(params)))

  const watcher = (dependencies.observeRequests ?? observeAgentRequests)(appPaths.agentRequests, () => {
    void atenderDaSessao().catch(() => avisar())
    avisar()
  })
  return {
    pedidos,
    listRequests,
    decide,
    onSessionExit,
    aoMudarAFila: atenderDaSessao,
    pararDeObservarPedidos: () => {
      concessoes.clear()
      watcher?.close()
    },
  }
}

function guard(run) {
  try {
    return { ok: true, ...run() }
  } catch (error) {
    return { ok: false, message: error instanceof Error && error.message ? error.message : 'Falha ao ler os pedidos.' }
  }
}

async function guardAsync(run) {
  try {
    return { ok: true, ...(await run()) }
  } catch (error) {
    return { ok: false, message: error instanceof Error && error.message ? error.message : 'Falha ao atender o pedido.' }
  }
}

module.exports = {
  GITHUB_ACTION,
  REQUESTS_CHANNEL,
  registerGithubRequestIpcHandlers,
}
