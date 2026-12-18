/**
 * @module agent-models/agent-model-accounts
 * A lista de modelos de cada conta (provedor + conta; o login do sistema é a
 * conta vazia), em `agent-models-contas.json`.
 *
 * Cada conta vê modelos diferentes: medido em 18/12/2026, o login do sistema
 * do Codex via 2 modelos, sete contas do app viam 3 e uma via 9. Oferecer a
 * lista de outra conta leva o agente a falhar só na primeira mensagem.
 *
 * - Codex: o `models_cache.json` do `CODEX_HOME` da conta, que a própria CLI
 *   mantém. Ler o arquivo é instantâneo e não abre processo.
 * - Claude: o `initialize` no `CLAUDE_CONFIG_DIR` da conta (ver
 *   `agent-model-claude-init.cjs`); leva segundos, então só roda quando a conta
 *   é escolhida, uma consulta de cada vez.
 * - Gemini: a CLI não lista modelos fora do modo interativo; fica a lista fixa.
 *
 * Falha numa consulta nunca apaga a lista boa que a conta já tinha.
 */

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { writeFileAtomically } = require('../../core/atomic-write.cjs')
const { parseCodexModelsCache } = require('./agent-model-parsers.cjs')

const ARQUIVO = 'agent-models-contas.json'
const CONTA_VALIDA = /^[A-Za-z0-9_-]{0,120}$/

const chave = (providerId, accountId) => `${providerId}:${accountId || 'sistema'}`

/** A entrada do catálogo a partir dos modelos do cache do Codex; `null` sem modelos. */
function entradaDoCodex(models, discoveredAt) {
  if (!Array.isArray(models) || models.length === 0) return null
  const effortLevels = Object.fromEntries(models.filter((m) => m.effortLevels?.length).map((m) => [m.id, m.effortLevels]))
  const upgrades = Object.fromEntries(models.filter((m) => m.upgrade).map((m) => [m.id, m.upgrade]))
  const labels = Object.fromEntries(models.filter((m) => m.label).map((m) => [m.id, m.label]))
  return {
    models: models.map((m) => m.id),
    ...(Object.keys(labels).length ? { labels } : {}),
    ...(Object.keys(effortLevels).length ? { effortLevels } : {}),
    fastModels: models.filter((m) => m.fast).map((m) => m.id),
    ...(Object.keys(upgrades).length ? { upgrades } : {}),
    // O primeiro da ordem do Codex é o recomendado: é o que "Padrão" abre hoje.
    ...(models[0].label ? { defaultLabel: models[0].label } : {}),
    discoveredAt,
  }
}

/** A entrada do catálogo a partir da resposta do `initialize` do Claude; `null` sem modelos. */
function entradaDoClaude(resultado, discoveredAt) {
  if (!resultado?.models?.length) return null
  const { models, labels, resolved, effortLevels, fastModels, defaultLabel } = resultado
  return {
    models,
    ...(Object.keys(labels ?? {}).length ? { labels } : {}),
    ...(Object.keys(resolved ?? {}).length ? { resolved } : {}),
    ...(Object.keys(effortLevels ?? {}).length ? { effortLevels } : {}),
    fastModels: fastModels ?? [],
    ...(defaultLabel ? { defaultLabel } : {}),
    discoveredAt,
  }
}

/**
 * O Codex tira da lista o modelo que saiu de linha, e o aviso de troca
 * (`upgrade`) vai junto. Guardar o sucessor de quem saiu é o que deixa o app
 * perguntar "X não está mais nesta conta — usar Y?" com o Y certo. Quem
 * continua na lista sem aviso perde o aviso antigo.
 */
function herdarSucessores(anterior, nova) {
  const herdados = Object.fromEntries(
    Object.entries(anterior?.upgrades ?? {}).filter(([modelo]) => !nova.models.includes(modelo)),
  )
  const upgrades = { ...herdados, ...(nova.upgrades ?? {}) }
  return Object.keys(upgrades).length > 0 ? { ...nova, upgrades } : nova
}

/**
 * @param {{
 *   cacheDir: string,
 *   buildEnv: (accountId: string, providerId: string) => Record<string, string>,
 *   consultarClaude: (opcoes: { env: Record<string, string> }) => Promise<object>,
 *   now?: () => Date,
 * }} deps
 */
function createAccountModelCatalog({ cacheDir, buildEnv, consultarClaude, now = () => new Date() }) {
  const arquivo = path.join(cacheDir, ARQUIVO)
  const emAndamento = new Map()
  // O Claude abre um processo pesado: uma consulta por vez, na ordem pedida.
  let filaDoClaude = Promise.resolve()

  function ler() {
    try {
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'))
      return dados && typeof dados === 'object' && !Array.isArray(dados) ? dados : {}
    } catch {
      return {}
    }
  }

  function gravar(chaveDaConta, entrada) {
    const todos = ler()
    const final = herdarSucessores(todos[chaveDaConta], entrada)
    todos[chaveDaConta] = final
    fs.mkdirSync(cacheDir, { recursive: true })
    writeFileAtomically(fs, arquivo, `${JSON.stringify(todos, null, 2)}\n`)
    return final
  }

  async function descobrir(providerId, accountId) {
    const env = buildEnv(accountId, providerId)
    const quando = now().toISOString()
    if (providerId === 'codex') {
      const home = env.CODEX_HOME || path.join(os.homedir(), '.codex')
      // O motivo vai à tela: sem o caminho (que traz o nome de usuário).
      const bruto = await fsp.readFile(path.join(home, 'models_cache.json'), 'utf8').catch((error) => {
        throw new Error(error?.code === 'ENOENT' ? 'o Codex ainda não gravou a lista de modelos desta conta' : 'não foi possível ler a lista de modelos do Codex')
      })
      return entradaDoCodex(parseCodexModelsCache(JSON.parse(bruto)).models, quando)
    }
    if (providerId === 'claude') {
      const consulta = filaDoClaude.then(() => consultarClaude({ env }))
      filaDoClaude = consulta.catch(() => {})
      return entradaDoClaude(await consulta, quando)
    }
    throw new Error('esta CLI não lista modelos fora do modo interativo')
  }

  /** O que está guardado para a conta, sem consultar nada; `null` quando nunca foi descoberto. */
  async function get(providerId, accountId = '') {
    if (!CONTA_VALIDA.test(accountId)) return null
    return ler()[chave(providerId, accountId)] ?? null
  }

  /**
   * Consulta a fonte da conta e guarda. Nunca lança: falha volta com o motivo e
   * `entry: null`, e a lista anterior da conta continua guardada.
   * @returns {Promise<{ ok: boolean, entry: object | null, motivo?: string }>}
   */
  function refresh(providerId, accountId = '') {
    if (!CONTA_VALIDA.test(accountId)) return Promise.resolve({ ok: false, entry: null, motivo: 'conta inválida' })
    const k = chave(providerId, accountId)
    if (!emAndamento.has(k)) {
      emAndamento.set(
        k,
        descobrir(providerId, accountId)
          .then((entry) => {
            if (!entry) return { ok: false, entry: null, motivo: 'a CLI respondeu sem lista de modelos' }
            return { ok: true, entry: gravar(k, entry) }
          })
          .catch((error) => ({ ok: false, entry: null, motivo: String(error?.message ?? error).slice(0, 200) }))
          .finally(() => emAndamento.delete(k)),
      )
    }
    return emAndamento.get(k)
  }

  return { get, refresh }
}

module.exports = { createAccountModelCatalog, entradaDoClaude, entradaDoCodex, herdarSucessores, ARQUIVO }
