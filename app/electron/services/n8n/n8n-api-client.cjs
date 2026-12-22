'use strict'

/**
 * @module n8n-api-client
 * Cliente da API pública do n8n (`/api/v1`, cabeçalho `X-N8N-API-KEY`), só no processo principal.
 *
 * Fora do Enterprise a chave tem acesso total à instância: limitar o app à leitura (mais repetir e
 * parar, com confirmação) é disciplina daqui. As execuções carregam dados de clientes e tokens nos
 * parâmetros, então nada além de metadados e de um resumo censurado do erro sai deste módulo.
 */

const { redactSensitiveText } = require('../git-secret-redaction.cjs')
const { redactUrlSecrets } = require('../url-secret-redaction.cjs')
const { appText } = require('../../core/app-locale.cjs')

const TIMEOUT_MS = 10000
/** Uma execução com muitos itens pode pesar dezenas de MB; acima disto não vale resumir. */
const MAX_RESPOSTA = 8 * 1024 * 1024
const MAX_PAGINAS = 5
const MAX_ERRO = 200

class N8nApiError extends Error {
  /** @param {'rede' | 'chave' | 'ausente' | 'http' | 'resposta'} tipo */
  constructor(tipo, mensagem) {
    super(mensagem)
    this.tipo = tipo
  }
}

/** Primeira linha do erro da execução, com o nó que falhou, sem token, senha, e-mail nem query de URL. */
function resumirErro(execucao) {
  const resultado = execucao?.data?.resultData
  const mensagem = resultado?.error?.message
  if (typeof mensagem !== 'string' || !mensagem.trim()) return null
  const no = resultado.error.node?.name ?? resultado.lastNodeExecuted
  const linha = mensagem.trim().split(/\r?\n/)[0].slice(0, 2000)
  const limpa = redactSensitiveText(linha.replace(/https?:\/\/[^\s"'<>)]+/g, (url) => redactUrlSecrets(url)))
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[A-Za-z]{2,}/g, '[e-mail]')
  return `${typeof no === 'string' ? `${no}: ` : ''}${limpa}`.slice(0, MAX_ERRO)
}

function createN8nApiClient({ fetchImpl = (...args) => fetch(...args) } = {}) {
  async function pedir(base, chave, caminho, { method = 'GET' } = {}) {
    let resposta
    let texto
    try {
      resposta = await fetchImpl(`${base}/api/v1${caminho}`, {
        method,
        headers: { 'X-N8N-API-KEY': chave, accept: 'application/json' },
        // Um redirecionamento levaria a chave para outro endereço.
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      texto = await resposta.text()
    } catch {
      throw new N8nApiError('rede', appText('O n8n não respondeu.', 'n8n didn\'t respond.'))
    }
    if (resposta.status === 401 || resposta.status === 403) {
      throw new N8nApiError('chave', appText('O n8n recusou a chave de API. Gere outra no editor e salve de novo.', 'n8n refused the API key. Generate another in the editor and save it again.'))
    }
    if (resposta.status === 404) throw new N8nApiError('ausente', appText('O n8n não encontrou esse item.', 'n8n couldn\'t find that item.'))
    if (!resposta.ok) throw new N8nApiError('http', appText(`O n8n respondeu com erro (${resposta.status}).`, `n8n responded with an error (${resposta.status}).`))
    if (texto.length > MAX_RESPOSTA) throw new N8nApiError('resposta', appText('A resposta do n8n é grande demais.', 'The n8n response is too large.'))
    try {
      return JSON.parse(texto)
    } catch {
      throw new N8nApiError('resposta', appText('O n8n devolveu uma resposta que não é JSON.', 'n8n returned a response that isn\'t JSON.'))
    }
  }

  const codificar = encodeURIComponent

  return {
    /** As mais recentes primeiro, sem os dados de cada execução. */
    async listarExecucoes(base, chave, { limite, workflowId, status } = {}) {
      const query = new URLSearchParams({ limit: String(limite) })
      if (workflowId) query.set('workflowId', workflowId)
      if (status) query.set('status', status)
      const corpo = await pedir(base, chave, `/executions?${query}`)
      return Array.isArray(corpo?.data) ? corpo.data : []
    },
    /** Só id e nome: o workflow inteiro traz os parâmetros dos nós. */
    async listarWorkflows(base, chave) {
      const todos = []
      let cursor = null
      for (let pagina = 0; pagina < MAX_PAGINAS; pagina += 1) {
        const query = new URLSearchParams({ limit: '100', excludePinnedData: 'true' })
        if (cursor) query.set('cursor', cursor)
        const corpo = await pedir(base, chave, `/workflows?${query}`)
        for (const item of corpo?.data ?? []) todos.push({ id: String(item.id), name: String(item.name ?? item.id) })
        cursor = corpo?.nextCursor
        if (!cursor) break
      }
      return todos
    },
    lerExecucaoComDados: (base, chave, id) => pedir(base, chave, `/executions/${codificar(id)}?includeData=true`),
    repetir: (base, chave, id) => pedir(base, chave, `/executions/${codificar(id)}/retry`, { method: 'POST' }),
    parar: (base, chave, id) => pedir(base, chave, `/executions/${codificar(id)}/stop`, { method: 'POST' }),
  }
}

module.exports = { createN8nApiClient, resumirErro, N8nApiError }
