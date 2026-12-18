/**
 * @module agent-models/agent-model-parsers
 * Leitura dos modelos que cada CLI de agente oferece HOJE.
 *
 * A lista de modelos vivia fixa no código e envelhecia a cada release das
 * empresas — modelo novo não aparecia, modelo removido continuava sendo
 * oferecido. Cada CLI publica essa informação de um jeito diferente:
 *
 * - Codex mantém `~/.codex/models_cache.json`, atualizado pela própria CLI,
 *   com os níveis de esforço aceitos por modelo.
 * - Claude responde a `claude -p "/model"` com uma linha `Available: ...`.
 * - Gemini não tem cache nem flag de listagem; sobra ler a saída do `/model`,
 *   que pode nem vir (a CLI falha quando a conta perde elegibilidade).
 *
 * Só o parsing mora aqui: sem I/O, sem spawn, sem cache. Assim os formatos —
 * que são exatamente o que muda quando uma CLI é atualizada — ficam cobertos
 * por teste com as saídas reais capturadas das CLIs instaladas.
 */

/** Níveis de esforço que o app sabe transformar em flag de linha de comando. */
const KNOWN_EFFORT_LEVELS = new Set(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])

/** Encerra a lista do Claude: vem depois dos modelos, não é um deles. */
const CLAUDE_LIST_TERMINATOR = /^or a full model id\.?$/i

/**
 * Modelos anunciados por `claude -p "/model"`.
 *
 * @param {string} output - stdout cru da CLI.
 * @returns {string[]} ids na ordem anunciada, sem repetição.
 */
function parseClaudeModelOutput(output) {
  const texto = String(output ?? '')
  const match = /Available:\s*([^\n]+)/i.exec(texto)

  if (!match) {
    return []
  }

  const modelos = match[1]
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item && !CLAUDE_LIST_TERMINATOR.test(item))

  return [...new Set(modelos)]
}

/**
 * Modelos e níveis de esforço do cache que a CLI do Codex mantém.
 *
 * @param {unknown} cache - conteúdo já parseado de `models_cache.json`.
 * Na ordem do próprio Codex (`priority`: o primeiro é o recomendado), com o
 * modo fast (`service_tiers` com `priority`) e o sucessor de um modelo que vai
 * sair de linha (`upgrade`). O campo `identity` do arquivo nunca é lido.
 *
 * @returns {{ models: Array<{ id: string, label?: string, effortLevels: string[], defaultEffort?: string, fast: boolean, upgrade?: { model: string, retirementAt?: string } }> }}
 */
function parseCodexModelsCache(cache) {
  const lista = Array.isArray(cache?.models) ? cache.models : []

  const models = lista
    // `hide` marca modelos internos da CLI (variantes -wm, auto-review); o
    // menu de agentes não deve oferecê-los.
    .filter((modelo) => modelo?.slug && modelo.visibility !== 'hide')
    .map((modelo, indice) => ({ modelo, ordem: Number.isFinite(modelo.priority) ? modelo.priority : Number.MAX_SAFE_INTEGER, indice }))
    .sort((a, b) => a.ordem - b.ordem || a.indice - b.indice)
    .map(({ modelo }) => ({
      id: String(modelo.slug),
      label: typeof modelo.display_name === 'string' ? modelo.display_name : undefined,
      effortLevels: parseCodexEffortLevels(modelo.supported_reasoning_levels),
      defaultEffort:
        typeof modelo.default_reasoning_level === 'string'
          ? modelo.default_reasoning_level
          : undefined,
      fast: [modelo.service_tiers].flat().some((tier) => tier?.id === 'priority'),
      ...(typeof modelo.upgrade?.model === 'string'
        ? {
            upgrade: {
              model: modelo.upgrade.model,
              ...(typeof modelo.upgrade.retirement_at === 'string' ? { retirementAt: modelo.upgrade.retirement_at } : {}),
            },
          }
        : {}),
    }))

  return { models }
}

/** Valor de modelo que pode virar `--model` sem surpresa. */
const MODEL_VALUE = /^[A-Za-z0-9][A-Za-z0-9._:\-[\]]{0,119}$/

/**
 * A lista de modelos que o Claude Code devolve no `initialize` do protocolo
 * stream-json (o mesmo do Agent SDK, `supportedModels()`): cada apelido com a
 * versão real (`resolvedModel`), o nome de exibição, os esforços e o fast. O
 * item `default` vira o rótulo do "Padrão". A conta (`account`) nunca é lida.
 *
 * @returns {{ models: string[], labels: Record<string,string>, resolved: Record<string,string>, effortLevels: Record<string,string[]>, fastModels: string[], defaultLabel?: string }}
 */
function parseClaudeInitialize(resposta) {
  const lista = Array.isArray(resposta?.models) ? resposta.models : []
  const validos = lista.filter((item) => typeof item?.value === 'string' && MODEL_VALUE.test(item.value))
  const comuns = validos.filter((item) => item.value !== 'default')
  const texto = (valor) => (typeof valor === 'string' && valor.trim() ? valor.trim().slice(0, 80) : null)
  // Algumas contas respondem só "Opus": a versão sai do id real (claude-opus-5-5 → "Opus 5.5").
  const nome = (item) => {
    const exibido = texto(item.displayName)
    if (exibido && /\d/.test(exibido)) return exibido
    const partes = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{6,})?$/.exec(String(item.resolvedModel ?? ''))
    if (!partes) return exibido
    const familia = partes[1][0].toUpperCase() + partes[1].slice(1)
    return `${familia} ${partes[2]}${partes[3] ? `.${partes[3]}` : ''}`
  }

  const labels = {}
  const resolved = {}
  const effortLevels = {}
  const fastModels = []
  for (const item of comuns) {
    if (nome(item)) labels[item.value] = nome(item)
    if (typeof item.resolvedModel === 'string' && MODEL_VALUE.test(item.resolvedModel)) resolved[item.value] = item.resolvedModel
    const niveis = Array.isArray(item.supportedEffortLevels) ? item.supportedEffortLevels.filter((nivel) => KNOWN_EFFORT_LEVELS.has(nivel)) : []
    if (niveis.length > 0) effortLevels[item.value] = niveis
    if (item.supportsFastMode === true) fastModels.push(item.value)
  }

  // "Default (recommended)" não diz a versão: o rótulo é o do apelido para o qual ele resolve.
  const padrao = validos.find((item) => item.value === 'default')
  const alvo = padrao && comuns.find((item) => item.resolvedModel && item.resolvedModel === padrao.resolvedModel)
  const defaultLabel = (alvo && nome(alvo)) ?? texto(padrao?.resolvedModel)
  // O "Padrão" do seletor é o modelo vazio: os esforços dele são os do item default (ou do modelo para o qual resolve).
  const niveisDe = (item) => (Array.isArray(item?.supportedEffortLevels) ? item.supportedEffortLevels.filter((nivel) => KNOWN_EFFORT_LEVELS.has(nivel)) : [])
  const niveisDoPadrao = niveisDe(padrao).length > 0 ? niveisDe(padrao) : niveisDe(alvo)
  if (niveisDoPadrao.length > 0) effortLevels[''] = niveisDoPadrao

  return {
    models: [...new Set(comuns.map((item) => item.value))],
    labels,
    resolved,
    effortLevels,
    fastModels,
    ...(defaultLabel ? { defaultLabel } : {}),
  }
}

function parseCodexEffortLevels(levels) {
  if (!Array.isArray(levels)) {
    return []
  }

  // Um nível desconhecido viraria uma flag inválida na linha de comando, então
  // fica de fora mesmo que a CLI o anuncie.
  return levels
    .map((nivel) => (typeof nivel === 'string' ? nivel : nivel?.effort))
    .filter((efeito) => typeof efeito === 'string' && KNOWN_EFFORT_LEVELS.has(efeito))
}

/** Identificador com cara de modelo Gemini, para não capturar log solto. */
const GEMINI_MODEL_PATTERN = /^gemini-[a-z0-9][a-z0-9.\-]*$/i

/**
 * Modelos encontrados na saída do Gemini.
 *
 * A CLI não tem listagem própria, então isto é reconhecimento por formato: só
 * linhas que são exatamente um identificador `gemini-*` contam. É deliberado
 * que uma saída de erro produza lista vazia — a CLI falha inteira quando a
 * conta perde elegibilidade, e um traceback não pode virar opção de menu.
 *
 * @param {string} output
 * @returns {string[]}
 */
function parseGeminiModelOutput(output) {
  const modelos = String(output ?? '')
    .split('\n')
    .map((linha) => linha.trim().replace(/^[-*•]\s*/, ''))
    .filter((linha) => GEMINI_MODEL_PATTERN.test(linha))

  return [...new Set(modelos)]
}

module.exports = {
  KNOWN_EFFORT_LEVELS,
  MODEL_VALUE,
  parseClaudeInitialize,
  parseClaudeModelOutput,
  parseCodexModelsCache,
  parseGeminiModelOutput,
}
