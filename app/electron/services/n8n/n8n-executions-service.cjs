'use strict'

/**
 * @module n8n-executions-service
 * O que o bloco "Execuções do n8n" pede: a lista recente (metadados e erro censurado), repetir,
 * parar e guardar a chave de API.
 *
 * Com a instância no ar, a lista vai direto na API (sem `docker` a cada consulta). Quando a API não
 * responde e o estado confirma que o n8n está fora, só o estado é consultado até ele voltar.
 *
 * Com o bloco fora da tela, `createN8nFailureWatch` consulta só as falhas, de tempos em tempos.
 */

const { resumirErro } = require('./n8n-api-client.cjs')
const { appText } = require('../../core/app-locale.cjs')

const LIMITE = 30
const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/
const FALHAS = new Set(['error', 'crashed'])
const EM_CURSO = new Set(['running', 'waiting', 'new'])
const CACHE_DE_ERROS = 200
const INTERVALO_AVISO_MS = 5 * 60_000
const RECUO_AVISO_MS = 15 * 60_000

/**
 * @param {object} deps
 * @param {{ status: () => Promise<{ estado: string, modo: string }>, editorUrl: () => string }} deps.n8n
 * @param {ReturnType<typeof import('./n8n-api-client.cjs').createN8nApiClient>} deps.client
 * @param {{ ler: (url: string) => string | null, salvar: (url: string, chave: string) => object }} deps.chaves
 */
function createN8nExecutionsService({ n8n, client, chaves }) {
  const erros = new Map()
  const nomesDeWorkflow = new Map()
  let fora = false

  async function estadoFora() {
    const { estado, modo } = await n8n.status()
    fora = estado !== 'rodando'
    return fora ? { ok: true, estado, modo } : null
  }

  /** O erro de uma execução terminada não muda: lê os dados dela uma vez só. */
  async function erroDe(base, chave, id) {
    const marca = `${base} ${id}`
    if (erros.has(marca)) return erros.get(marca)
    let resumo = null
    try {
      resumo = resumirErro(await client.lerExecucaoComDados(base, chave, id))
    } catch (error) {
      // Sem cache: uma queda passageira não pode apagar o motivo para sempre.
      if (error.tipo !== 'resposta') return null
    }
    erros.set(marca, resumo)
    if (erros.size > CACHE_DE_ERROS) erros.delete(erros.keys().next().value)
    return resumo
  }

  async function listar({ workflowId } = {}) {
    if (fora) {
      const resposta = await estadoFora()
      if (resposta) return resposta
    }
    const base = n8n.editorUrl()
    const chave = chaves.ler(base)
    if (!chave) return (await estadoFora()) ?? { ok: true, estado: 'rodando', semChave: true }

    const filtro = ID_VALIDO.test(workflowId ?? '') ? workflowId : undefined
    try {
      const [recentes, emCurso, workflows] = await Promise.all([
        client.listarExecucoes(base, chave, { limite: LIMITE, workflowId: filtro }),
        // A listagem padrão pode omitir o que ainda está rodando.
        client.listarExecucoes(base, chave, { limite: LIMITE, workflowId: filtro, status: 'running' }),
        client.listarWorkflows(base, chave),
      ])
      const nomes = new Map(workflows.map((w) => [w.id, w.name]))
      const porId = new Map([...emCurso, ...recentes].map((item) => [String(item.id), item]))
      const execucoes = []
      const ordenadas = [...porId.values()].sort((a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')))
      for (const item of ordenadas.slice(0, LIMITE)) {
        const id = String(item.id)
        const inicio = Date.parse(item.startedAt)
        const fim = Date.parse(item.stoppedAt)
        const status = String(item.status ?? (item.finished ? 'success' : 'unknown'))
        execucoes.push({
          id,
          workflowId: String(item.workflowId),
          workflowName: nomes.get(String(item.workflowId)) ?? `Workflow ${item.workflowId}`,
          status,
          mode: String(item.mode ?? ''),
          startedAt: item.startedAt ?? null,
          durationMs: !EM_CURSO.has(status) && Number.isFinite(inicio) && Number.isFinite(fim) && fim >= inicio ? fim - inicio : null,
          erro: FALHAS.has(status) ? await erroDe(base, chave, id) : null,
        })
      }
      return { ok: true, estado: 'rodando', execucoes, workflows }
    } catch (error) {
      if (error.tipo === 'rede') {
        const resposta = await estadoFora()
        if (resposta) return resposta
      }
      return { ok: false, estado: 'rodando', chaveRecusada: error.tipo === 'chave', message: error.message }
    }
  }

  /**
   * Só as falhas recentes, sem os dados das execuções: é o que o aviso usa com o bloco fora da tela.
   * `null` sem chave (nenhuma requisição); n8n fora ou chave recusada lançam.
   */
  async function falhas() {
    const base = n8n.editorUrl()
    const chave = chaves.ler(base)
    if (!chave) return null
    const [comErro, travadas] = await Promise.all([
      client.listarExecucoes(base, chave, { limite: LIMITE, status: 'error' }),
      // O filtro `error` do n8n não traz as que travaram; um n8n antigo pode recusar `crashed`.
      client.listarExecucoes(base, chave, { limite: LIMITE, status: 'crashed' }).catch(() => []),
    ])
    const itens = [...comErro, ...travadas]
    const nomeDe = (item) => nomesDeWorkflow.get(`${base} ${item.workflowId}`)
    // A lista de workflows só é relida quando aparece um que ainda não tem nome.
    if (itens.some((item) => !nomeDe(item))) {
      for (const w of await client.listarWorkflows(base, chave)) nomesDeWorkflow.set(`${base} ${w.id}`, w.name)
      for (const item of itens) {
        if (!nomeDe(item)) nomesDeWorkflow.set(`${base} ${item.workflowId}`, `Workflow ${item.workflowId}`)
      }
    }
    return itens
      .map((item) => ({
        id: String(item.id),
        workflowId: String(item.workflowId),
        workflowName: nomeDe(item),
        status: String(item.status ?? 'error'),
        startedAt: item.startedAt ?? null,
      }))
      .sort((a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')))
  }

  function acao(metodo, feito) {
    return async (request) => {
      if (request?.confirmed !== true) return { ok: false, needsConfirmation: true, message: appText('Confirme a ação.', 'Confirm the action.') }
      const id = String(request.id ?? '')
      if (!ID_VALIDO.test(id)) return { ok: false, message: appText('Execução inválida.', 'Invalid execution.') }
      const base = n8n.editorUrl()
      const chave = chaves.ler(base)
      if (!chave) return { ok: false, message: appText('Falta a chave de API do n8n.', 'The n8n API key is missing.') }
      try {
        await client[metodo](base, chave, id)
        return { ok: true, message: feito }
      } catch (error) {
        return { ok: false, message: error.message }
      }
    }
  }

  async function salvarChave(bruta) {
    const chave = String(bruta ?? '').trim()
    if (!chave || chave.length > 4096 || /\s/.test(chave)) return { ok: false, message: appText('Cole a chave de API inteira, sem espaços.', 'Paste the whole API key, with no spaces.') }
    const { estado, url } = await n8n.status()
    if (estado !== 'rodando') return { ok: false, message: appText('O n8n precisa estar rodando para a chave ser testada.', 'n8n needs to be running to test the key.') }
    try {
      await client.listarWorkflows(url, chave)
    } catch (error) {
      return { ok: false, message: error.message }
    }
    const salvo = await chaves.salvar(url, chave)
    return salvo.ok ? { ok: true, message: appText('Chave salva.', 'Key saved.') } : salvo
  }

  return { listar, falhas, repetir: acao('repetir', appText('Execução repetida.', 'Execution retried.')), parar: acao('parar', appText('Pedido de parada enviado.', 'Stop request sent.')), salvarChave }
}

/**
 * Checagem periódica das falhas. `ligar(true)` consulta na hora e recomeça o intervalo; enquanto a
 * consulta falha (n8n fora, chave recusada), o intervalo dobra até o teto.
 *
 * @param {object} deps
 * @param {() => Promise<object[] | null>} deps.consultar - `null` = nada a consultar.
 * @param {(falhas: object[]) => void} deps.avisar
 */
function createN8nFailureWatch({ consultar, avisar }) {
  let timer
  let vez = 0

  async function rodada(minha, espera) {
    let proxima = INTERVALO_AVISO_MS
    try {
      const falhas = await consultar()
      if (falhas && minha === vez) avisar(falhas)
    } catch {
      proxima = Math.min(espera * 2, RECUO_AVISO_MS)
    }
    // Desligado ou religado durante a consulta: esta corrente termina aqui.
    if (minha === vez) timer = setTimeout(rodada, proxima, minha, proxima)
  }

  return {
    ligar(ligado) {
      vez += 1
      clearTimeout(timer)
      if (ligado) void rodada(vez, INTERVALO_AVISO_MS)
    },
  }
}

module.exports = { createN8nExecutionsService, createN8nFailureWatch }
