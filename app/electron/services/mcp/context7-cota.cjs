'use strict'

/**
 * @module context7-cota
 * Quanto da cota do mês o Context7 já gastou, para avisar antes de acabar. Só
 * com a chave guardada no app: sem conta, ou com o login feito dentro da CLI, o
 * serviço não informa. `GET /api/v2/usage` não conta como consulta.
 */

const USO_URL = 'https://context7.com/api/v2/usage'

function createContext7Cota({ registry, fetchImpl = fetch }) {
  async function uso() {
    await registry.pronto
    const server = registry.resolve(['context7']).find((item) => item.id === 'context7' && item.origem === 'catalogo:context7')
    if (!server) return { instalado: false }
    const chave = server.secretValues.Authorization?.replace(/^Bearer\s+/i, '').trim()
    if (!chave) return { instalado: true, temChave: false }
    const resposta = await fetchImpl(USO_URL, { headers: { authorization: `Bearer ${chave}` }, signal: AbortSignal.timeout(10_000) })
    if (!resposta.ok) {
      throw new Error(resposta.status === 401 ? 'O Context7 recusou a chave guardada.' : `O Context7 não informou o uso (resposta ${resposta.status}).`)
    }
    const { member, usageResetsAt, plan } = await resposta.json()
    if (!Number.isFinite(member?.requests) || !Number.isFinite(member?.includedInPlan)) {
      throw new Error('O Context7 informou o uso em um formato que o app não conhece.')
    }
    return {
      instalado: true,
      temChave: true,
      usadas: member.requests,
      inclusas: member.includedInPlan,
      renovaEm: String(usageResetsAt ?? ''),
      // No plano grátis as consultas param; nos pagos, o excedente é cobrado.
      gratis: plan === 'free',
    }
  }

  return { uso }
}

module.exports = { createContext7Cota }
