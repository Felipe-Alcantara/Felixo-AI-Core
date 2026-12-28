'use strict'

const { randomUUID } = require('node:crypto')
const { ipcMain } = require('electron')

const { SEM_PERMISSAO, SEM_PERMISSOES, aceiteSemPermissao } = require('./agent-permissions.cjs')
const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { AGENTES_LOTE_MAX, criarRepositorioDePedidos, pedidoAindaVale } = require('./fetch-all/agent-requests.cjs')
const { DEFAULT_LIMITS } = require('./orchestration/orchestration-store.cjs')
const { createOrchestratorSettingsStore } = require('./orchestrator-settings-store.cjs')
const { createSettingsRepository } = require('./storage/settings-repository.cjs')

const LAUNCH_ACTION = 'abrir-agentes'

/** Avisa a interface que um coordenador pediu agentes e espera a pessoa. */
const LAUNCHES_CHANNEL = 'canvas:agent-launches'

const NAO_PENDENTE = 'Esse pedido não está mais pendente.'
const EXPIROU = 'O pedido expirou sem resposta da pessoa.'
const SOMENTE_LEITURA = 'O orquestrador está em "Somente leitura": nenhum agente é aberto.'

/** Chave, no banco, dos agentes abertos por esta via: o total e o gasto sobrevivem a reiniciar. */
const LANCADOS_KEY = 'orchestrator.launches'

/**
 * Decide quantas tasks do pedido viram terminal, pelos tetos do orquestrador:
 * "Agentes por rodada" limita o pedido, "Agentes no total" limita a soma da
 * execução (a janela de "Minutos de execução") e o "Teto de custo" barra tudo
 * quando o gasto informado chega nele. O que passa do teto é recusado, com o
 * motivo, e o coordenador lê isso para pedir de novo depois. Função pura.
 *
 * @param {{ titulo: string }[]} tarefas
 * @param {{ maxAgentsPerTurn?: number, maxTotalAgents?: number, maxRuntimeMinutes?: number, maxCostEstimate?: number, mode?: string }} settings
 * @param {number} jaAbertos - Agentes que o app abriu por esta via dentro da janela.
 * @param {number} [ocupadas] - Vagas da rodada que o lote ainda ocupa (a fila abre só o que sobrou).
 * @param {number} [gastoUsd] - Custo que esses agentes já informaram.
 * @returns {{ abrir: number, recusadas: { titulo: string, motivo: string }[], esgotado?: true, noTetoDeCusto?: true }}
 *   `esgotado`: um teto acabou, a fila não anda só por sobrar vaga.
 */
function planLaunch(tarefas, settings, jaAbertos, ocupadas = 0, gastoUsd = 0) {
  if (settings?.mode === 'read_only') {
    return { abrir: 0, recusadas: tarefas.map(({ titulo }) => ({ titulo, motivo: SOMENTE_LEITURA })), esgotado: true }
  }

  const teto = tetoDeCusto(settings)
  if (teto > 0 && gastoUsd >= teto) {
    const motivo = `Teto de custo (${dolar(teto)}) atingido: os agentes abertos já informaram ${dolar(gastoUsd)}.`
    return { abrir: 0, recusadas: tarefas.map(({ titulo }) => ({ titulo, motivo })), esgotado: true, noTetoDeCusto: true }
  }

  const porRodada = positivo(settings?.maxAgentsPerTurn) ?? DEFAULT_LIMITS.maxAgentsPerTurn
  const noTotal = positivo(settings?.maxTotalAgents) ?? DEFAULT_LIMITS.maxTotalAgents
  const restanteNoTotal = Math.max(0, noTotal - jaAbertos)
  const vagas = Math.max(0, porRodada - ocupadas)
  const abrir = Math.min(tarefas.length, vagas, restanteNoTotal)
  // O teto que mais restringe é o que explica o corte.
  const motivo =
    restanteNoTotal === 0 || restanteNoTotal < vagas
      ? `Teto "Agentes no total" (${noTotal}) atingido: ${jaAbertos} abertos nos últimos ${minutosDaExecucao(settings)} min.`
      : `Teto "Agentes por rodada" (${porRodada}) atingido.`

  return {
    abrir,
    recusadas: tarefas.slice(abrir).map(({ titulo }) => ({ titulo, motivo })),
    ...(restanteNoTotal === 0 ? { esgotado: true } : {}),
  }
}

function positivo(valor) {
  const numero = Number(valor)
  return Number.isInteger(numero) && numero > 0 ? numero : undefined
}

/** Uma "execução", para o total e o custo, dura o "Minutos de execução" do painel. */
function minutosDaExecucao(settings) {
  return positivo(settings?.maxRuntimeMinutes) ?? DEFAULT_LIMITS.maxRuntimeMinutes
}

function tetoDeCusto(settings) {
  const teto = Number(settings?.maxCostEstimate)
  return Number.isFinite(teto) && teto > 0 ? teto : 0
}

function dolar(valor) {
  return `US$ ${valor.toFixed(2).replace('.', ',')}`
}

/**
 * Os agentes abertos por esta via, com o custo que cada um informou. Só o
 * Claude informa, e só pela status line do terminal (acumulado do processo).
 *
 * @param {{ load: () => unknown, save: (lista: object[]) => void } | null} store
 * @param {() => number} agora
 */
function criarRegistroDeLancados(store, agora) {
  let lista = []
  try {
    const gravada = store?.load()
    if (Array.isArray(gravada)) lista = gravada.filter((item) => typeof item?.id === 'string' && Number.isFinite(item.em))
  } catch {
    // Registro ilegível: a contagem recomeça, como na primeira vez.
  }
  /** Terminais com leitura viva: seguem gastando, mesmo fora da janela. */
  const vivos = new Set()
  const salvar = () => {
    try {
      store?.save(lista)
    } catch {
      // Sem gravar, vale o que está em memória até o app fechar.
    }
  }
  const naJanela = (item, minutos) => item.em > agora() - minutos * 60_000

  return {
    somar(minutos) {
      const gasto = lista
        .filter((item) => naJanela(item, minutos) || vivos.has(item.id))
        .reduce((soma, item) => soma + (Number(item.usd) || 0), 0)
      return { abertos: lista.filter((item) => naJanela(item, minutos)).length, gastoUsd: Math.round(gasto * 1e6) / 1e6 }
    },

    /** Reserva os ids dos blocos que o canvas vai criar, para o custo de cada um achar o seu dono. */
    abrir(quantos, minutos) {
      const ids = Array.from({ length: quantos }, () => `terminal-${randomUUID()}`)
      lista = lista.filter((item) => naJanela(item, minutos) || vivos.has(item.id))
      // A sessão PTY de um bloco é `canvas:<id do bloco>` (ver `pty-session-id.ts`).
      lista.push(...ids.map((id) => ({ id: `canvas:${id}`, em: agora(), usd: 0, lido: 0 })))
      salvar()
      return ids
    },

    /** O que a captura de consumo leu dos terminais (`agent-usage-session-capture.cjs`). */
    registrarCustos({ changed = [], removed = [] } = {}) {
      for (const id of removed) vivos.delete(id)
      let mudou = false
      for (const leitura of changed) {
        const item = lista.find((lancado) => lancado.id === leitura.ptySessionId)
        if (!item) continue
        vivos.add(item.id)
        const usd = leitura.session?.costUsdEquivalent
        if (!Number.isFinite(usd) || usd === item.lido) continue
        // Valor menor que o anterior é processo novo (Reiniciar): soma inteiro, não desconta.
        item.usd = (Number(item.usd) || 0) + (usd > item.lido ? usd - item.lido : usd)
        item.lido = usd
        mudou = true
      }
      if (mudou) salvar()
    },
  }
}

/**
 * Pedidos de um coordenador para abrir um agente por task
 * (`felixo canvas abrir-agentes`). Espera a pessoa aceitar no painel de
 * aprovações (ou já ter liberado esse tipo de agente, `agent-permissions.cjs`), e
 * o orquestrador não executa nada — só propõe as tasks. Liberado, os tetos valem
 * igual, e passar do teto de custo continua sendo pergunta.
 *
 * O que chega do renderer é o id e a escolha. As tasks que viram terminal são
 * relidas do pedido gravado aqui, e o corte pelos tetos acontece aqui, com as
 * configurações salvas: o renderer nunca escolhe o que abre nem quantos.
 *
 * @param {{ getMainWindow: () => import('electron').BrowserWindow | undefined, appPaths: { agentRequests: string, config?: string }, database?: object, dependencies?: object }} options
 */
function registerAgentLaunchIpcHandlers({ getMainWindow, appPaths, database, dependencies = {} }) {
  const pedidos = (dependencies.createRequests ?? criarRepositorioDePedidos)({ pasta: appPaths.agentRequests })
  const agora = dependencies.agora ?? (() => Date.now())
  const ipc = dependencies.ipcMain ?? ipcMain
  const permissoes = dependencies.permissoes ?? SEM_PERMISSOES
  const loadSettings =
    dependencies.loadSettings ??
    (() => createOrchestratorSettingsStore({ configDir: appPaths.config, database }).load())
  const lancados = criarRegistroDeLancados(dependencies.launchStore ?? guardarNoBanco(database), agora)
  /** Ids com uma decisão em curso: um clique duplo não abre duas vezes. */
  const emAndamento = new Set()

  /** Os pedidos pendentes, cada um com o gasto e o teto de agora para o painel de aprovações. */
  const pendentes = async () => {
    const settings = await loadSettings().catch(() => null)
    const custo = { gastoUsd: lancados.somar(minutosDaExecucao(settings)).gastoUsd, tetoUsd: tetoDeCusto(settings) }
    return pedidos.listarPendentes({ acao: LAUNCH_ACTION }).map((pedido) => ({ ...pedido, custo, ...permissoes.anotar(pedido) }))
  }

  function avisar() {
    void pendentes()
      .then((requests) => {
        const window = getMainWindow?.()
        if (window && !window.isDestroyed()) window.webContents.send(LAUNCHES_CHANNEL, { requests })
      })
      .catch(() => {})
  }

  const watcher = (dependencies.observeRequests ?? observeAgentRequests)(appPaths.agentRequests, avisar)
  permissoes.aoMudar(avisar)

  ipc.handle('canvas:list-agent-launches', () =>
    guard('Falha ao ler os pedidos de agentes.', async () => ({ requests: await pendentes() })),
  )

  ipc.handle('canvas:decide-agent-launch', (_event, params) =>
    guard('Falha ao decidir o pedido de agentes.', async () => {
      const id = typeof params?.id === 'string' ? params.id.trim() : ''
      const pedido = id ? pedidos.ler(id) : null
      if (!pedido || pedido.estado !== 'pendente' || pedido.acao !== LAUNCH_ACTION) {
        return { resolved: null, abrir: [], message: NAO_PENDENTE }
      }
      if (aceiteSemPermissao(permissoes, pedido, params)) return { resolved: null, abrir: [], message: SEM_PERMISSAO }
      if (emAndamento.has(id)) return { resolved: null, abrir: [], message: 'Esse pedido já está sendo atendido.' }
      emAndamento.add(id)

      try {
        if (!pedidoAindaVale(pedido, agora())) {
          const resolved = pedidos.resolver(id, {
            aceito: false,
            resultado: { ok: false, recusadoPor: 'app', expirou: true, message: EXPIROU },
          })
          return { resolved, abrir: [], message: EXPIROU }
        }

        if (params?.aceitar !== true) {
          const resolved = pedidos.resolver(id, {
            aceito: false,
            resultado: { ok: false, recusadoPor: 'pessoa', message: 'A pessoa recusou abrir os agentes.' },
          })
          return { resolved, abrir: [] }
        }

        const settings = await loadSettings().catch(() => null)
        const minutos = minutosDaExecucao(settings)
        const { abertos, gastoUsd } = lancados.somar(minutos)
        const plano = planLaunch(pedido.tarefas, settings, abertos, 0, params.acimaDoTeto === true ? 0 : gastoUsd)
        // No teto de custo o pedido segue pendente: passar dele é a pessoa quem decide, no painel.
        if (plano.noTetoDeCusto) return { resolved: null, abrir: [], message: plano.recusadas[0]?.motivo }
        if (plano.abrir === 0) {
          const message = plano.recusadas[0]?.motivo ?? 'Nenhum agente pôde ser aberto.'
          const resolved = pedidos.resolver(id, {
            aceito: false,
            resultado: { ok: false, recusadoPor: 'app', message, recusadas: plano.recusadas },
          })
          return { resolved, abrir: [], recusadas: plano.recusadas, message }
        }

        const ids = lancados.abrir(plano.abrir, minutos)
        const resolved = pedidos.resolver(id, {
          aceito: true,
          resultado: { ok: true, abertas: plano.abrir, recusadas: plano.recusadas },
        })
        const abrir = pedido.tarefas.slice(0, plano.abrir).map((tarefa, indice) => ({ ...tarefa, nodeId: ids[indice] }))
        return { resolved, abrir, recusadas: plano.recusadas }
      } finally {
        emAndamento.delete(id)
      }
    }),
  )

  // Lote que a própria pessoa escreveu no painel Orquestrador: o clique dela já é o aceite, mas os
  // tetos valem do mesmo jeito e somam no mesmo registro do pedido de um coordenador. Só quantidade:
  // o texto das tasks nunca passa por aqui.
  ipc.handle('canvas:plan-agent-launch', (_event, params) =>
    guard('Falha ao planejar a abertura dos agentes.', async () => {
      const count = Number(params?.count)
      const ocupadas = Number(params?.ocupadas ?? 0)
      if (!Number.isInteger(count) || count < 1 || count > AGENTES_LOTE_MAX || !Number.isInteger(ocupadas) || ocupadas < 0) {
        return { abrir: 0, message: 'Quantidade de tasks inválida.' }
      }
      const settings = await loadSettings().catch(() => null)
      const minutos = minutosDaExecucao(settings)
      const { abertos, gastoUsd } = lancados.somar(minutos)
      const tasks = Array.from({ length: count }, () => ({ titulo: '' }))
      const plano = planLaunch(tasks, settings, abertos, ocupadas, gastoUsd)
      return {
        abrir: plano.abrir,
        ids: lancados.abrir(plano.abrir, minutos),
        ...(plano.recusadas[0] ? { message: plano.recusadas[0].motivo } : {}),
        ...(plano.esgotado ? { esgotado: true } : {}),
      }
    }),
  )

  return { pedidos, registrarCustos: lancados.registrarCustos, pararDeObservarPedidos: () => watcher?.close() }
}

function guardarNoBanco(database) {
  if (!database) return null
  const repositorio = createSettingsRepository(database)
  return { load: () => repositorio.get(LANCADOS_KEY), save: (lista) => repositorio.set(LANCADOS_KEY, lista) }
}

async function guard(fallbackMessage, run) {
  try {
    return { ok: true, ...(await run()) }
  } catch (error) {
    return { ok: false, message: error instanceof Error && error.message ? error.message : fallbackMessage }
  }
}

module.exports = { LAUNCH_ACTION, LAUNCHES_CHANNEL, planLaunch, registerAgentLaunchIpcHandlers }
