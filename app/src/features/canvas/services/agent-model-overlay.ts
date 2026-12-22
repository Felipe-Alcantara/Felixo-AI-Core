import { formatRelativeTime } from '../components/notification-time'
import { modelVersionLabel, type AgentDefinition, type EffortLevel } from './agent-launch-options'
import { translate } from '../../i18n/i18n-store'

/** Catálogo descoberto, como o processo principal o entrega. */
export type AgentModelCatalog = Record<
  string,
  {
    models?: string[]
    labels?: Record<string, string>
    resolved?: Record<string, string>
    effortLevels?: Record<string, string[]>
    fastModels?: string[]
    upgrades?: Record<string, { model: string; retirementAt?: string }>
    defaultLabel?: string
    discoveredAt?: string
  }
> & { discoveredAt?: string }

/** A lista de uma conta, como `agent-models:get-account`/`refresh-account` a entregam. */
export type AgentModelEntry = AgentModelCatalog[string]

/** De onde vem a lista de modelos de um agente depois da última rodada. */
export type AgentModelStatus = {
  origem: 'descoberta' | 'cache' | 'fixa'
  motivo: string | null
  discoveredAt: string | null
}

/** Resposta do `agent-models:refresh`. */
export type AgentModelRefreshResult = {
  ok?: boolean
  message?: string
  catalog?: AgentModelCatalog
  agents?: Record<string, AgentModelStatus>
}

/** " agora" ou " há X", para encaixar no fim da frase. */
const quando = (idade: string, now: number) =>
  idade === formatRelativeTime(now, now) ? ` ${translate('conta.agora')}` : ` ${translate('conta.ha', { tempo: idade })}`

/**
 * A linha que fica sob o seletor de modelo: diz de onde vem a lista e, quando
 * não é a da CLI, por quê — em vez de deixar a lista fixa passar por atual.
 */
export function describeModelListStatus(
  status: AgentModelStatus | undefined,
  now: number = Date.now(),
): string | null {
  if (!status) {
    return null
  }

  const motivo = status.motivo ? ` (${status.motivo.replace(/\.$/, '')})` : ''
  const data = status.discoveredAt ? Date.parse(status.discoveredAt) : Number.NaN
  const idade = Number.isNaN(data) ? '' : formatRelativeTime(data, now)

  if (status.origem === 'descoberta') {
    return translate('modelos.lista.cli', { quando: quando(idade, now) })
  }
  if (status.origem === 'cache') {
    return translate('modelos.lista.cache', { quando: idade ? quando(idade, now) : '', motivo })
  }
  return translate('modelos.lista.fixa', { motivo })
}

/** A linha sob o seletor quando a lista é a da conta escolhida. */
export function describeAccountListStatus(discoveredAt: string | undefined, now: number = Date.now()): string {
  const data = discoveredAt ? Date.parse(discoveredAt) : Number.NaN
  if (Number.isNaN(data)) return translate('modelos.lista.conta')
  const idade = formatRelativeTime(data, now)
  return translate('modelos.lista.contaAtualizada', { quando: quando(idade, now).trim() })
}

/**
 * Aplica sobre o catálogo fixo os modelos que as CLIs anunciaram.
 *
 * A lista em `agent-launch-options` deixa de ser a verdade e passa a ser o
 * último recurso: quando a descoberta traz dados para um agente, eles vencem;
 * quando não traz, o agente segue com a lista fixa, para que o menu nunca
 * abra vazio.
 *
 * A decisão vale por agente, não para o catálogo todo — no ambiente do dono
 * do projeto o Gemini falha por elegibilidade da conta enquanto Claude e
 * Codex respondem, e ele não pode ficar sem opção nenhuma por causa disso.
 */

/** Níveis que o app sabe transformar em flag; espelha o parser do backend. */
const KNOWN_EFFORT_LEVELS: EffortLevel[] = ['low', 'medium', 'high', 'max', 'xhigh', 'ultra']

export function applyDiscoveredCatalog(
  agents: AgentDefinition[],
  discovered: AgentModelCatalog | null | undefined,
): AgentDefinition[] {
  if (!discovered || Object.keys(discovered).length === 0) {
    return agents
  }

  return agents.map((agent) => aplicarEntrada(agent, discovered[agent.id]))
}

/** O agente com a lista que uma fonte trouxe; sem lista, o agente como estava. */
function aplicarEntrada(agent: AgentDefinition, entrada: AgentModelEntry | null | undefined): AgentDefinition {
  // Lista vazia é "não descobri", não "não há modelos".
  const models = Array.isArray(entrada?.models) && entrada.models.length > 0 ? entrada.models : null
  if (!models || !entrada) {
    return agent
  }

  return {
    ...agent,
    models: [...models],
    effortLevels: resolveEffortLevels(agent, entrada.effortLevels),
    ...(entrada.labels ? { modelLabels: { ...entrada.labels } } : {}),
    ...(entrada.resolved ? { resolvedModels: { ...entrada.resolved } } : {}),
    ...(entrada.defaultLabel ? { defaultModelLabel: entrada.defaultLabel } : {}),
    ...(entrada.upgrades ? { modelUpgrades: { ...entrada.upgrades } } : {}),
    // Fast vem da fonte quando ela diz (Codex `service_tiers`, Claude `supportsFastMode`).
    ...(Array.isArray(entrada.fastModels) ? { fastModels: [...entrada.fastModels] } : {}),
  }
}

/** A lista da conta escolhida vence a global, só para o agente daquela conta. */
export function applyAccountEntry(
  agents: AgentDefinition[],
  providerId: string,
  entrada: AgentModelEntry | null | undefined,
): AgentDefinition[] {
  if (!entrada?.models?.length) {
    return agents
  }
  return agents.map((agent) => (agent.id === providerId ? aplicarEntrada(agent, entrada) : agent))
}

/**
 * A opção do seletor: o apelido com a versão real ("opus · Opus 5.5"), o nome
 * do Codex com o slug embaixo, e "Padrão · <o que ele abre hoje>".
 */
export function modelOption(agent: AgentDefinition, model: string): { value: string; label: string; description?: string } {
  if (!model) {
    return {
      value: '',
      label: agent.defaultModelLabel ? translate('modelos.padraoDe', { modelo: agent.defaultModelLabel }) : translate('conta.dialogo.padrao'),
      description: translate('modelos.recomendado'),
    }
  }
  const nome = agent.modelLabels?.[model]
  const real = agent.resolvedModels?.[model]
  const versao = modelVersionLabel(agent, model)
  // "GPT-6.3-Astra" é o próprio slug escrito bonito: basta o nome, com o slug embaixo.
  if (nome && !versao && nome !== model) return { value: model, label: nome, description: model }
  const label = versao ? `${model} · ${versao}` : model
  return real ? { value: model, label, description: real } : { value: model, label }
}

/** Vazio ("Padrão") sempre vale; os outros, só se a lista atual do agente os traz. */
export function isModelAvailable(agent: AgentDefinition, model: string): boolean {
  return !model || agent.models.includes(model)
}

/** O sucessor que a CLI indica para um modelo que sai de linha; `null` sem indicação. */
export function modelUpgrade(agent: AgentDefinition, model: string): { model: string; retirementAt?: string } | null {
  return (model && agent.modelUpgrades?.[model]) || null
}

function resolveEffortLevels(
  agent: AgentDefinition,
  discovered: Record<string, string[]> | undefined,
): AgentDefinition['effortLevels'] {
  if (!discovered || Object.keys(discovered).length === 0) {
    return agent.effortLevels
  }

  const porModelo: Record<string, EffortLevel[]> = {}

  for (const [modelo, niveis] of Object.entries(discovered)) {
    // Um nível desconhecido viraria uma flag inválida na linha de comando.
    const validos = niveis.filter((nivel): nivel is EffortLevel =>
      (KNOWN_EFFORT_LEVELS as string[]).includes(nivel),
    )

    if (validos.length > 0) {
      porModelo[modelo] = validos
    }
  }

  if (Object.keys(porModelo).length === 0) {
    return agent.effortLevels
  }
  // O "Padrão" (modelo vazio) precisa de esforços: sem os descobertos, valem os da lista fixa.
  if (!porModelo[''] && Array.isArray(agent.effortLevels)) {
    porModelo[''] = [...agent.effortLevels]
  }
  return porModelo
}

export type ModelSwitchOffer = {
  /** O modelo escolhido, que a conta não oferece mais. */
  model: string
  /** O que usar no lugar (vazio = Padrão). */
  suggestion: string
  suggestionLabel: string
}

/** Palavras que não dizem a família de um modelo. */
const SEM_FAMILIA = new Set(['gpt', 'claude', 'gemini', 'preview', 'latest', 'exp'])

/** A família de um id ("gpt-5.6-sol" → "sol", "claude-opus-4-6" → "opus"); `null` sem uma. */
function familia(model: string): string | null {
  const palavras = model.toLowerCase().split(/[^a-z0-9]+/).filter((p) => /^[a-z]+$/.test(p) && !SEM_FAMILIA.has(p))
  return palavras.at(-1) ?? null
}

/**
 * O que perguntar antes de abrir quando o modelo escolhido não está na lista
 * da conta ("X não está mais nesta conta — usar Y?"): o sucessor que a CLI
 * indicou, senão o da mesma família, senão o Padrão. `null` quando não há o
 * que perguntar (o modelo está na conta, é o Padrão, ou a lista da conta
 * ainda não é conhecida — aí quem decide é a CLI).
 */
export function modelSwitchOffer(entry: AgentModelEntry | null | undefined, model: string): ModelSwitchOffer | null {
  const models = entry?.models ?? []
  if (!model || models.length === 0 || models.includes(model)) return null

  const indicado = entry?.upgrades?.[model]?.model
  const fam = familia(model)
  const daFamilia = fam ? (models.find((m) => m === fam) ?? models.find((m) => familia(m) === fam)) : undefined
  const suggestion = indicado && models.includes(indicado) ? indicado : (daFamilia ?? '')

  const comoAgente: AgentDefinition = {
    id: 'claude',
    command: '',
    label: '',
    models,
    effortLevels: null,
    ...(entry?.labels ? { modelLabels: entry.labels } : {}),
    ...(entry?.defaultLabel ? { defaultModelLabel: entry.defaultLabel } : {}),
  }
  return { model, suggestion, suggestionLabel: modelOption(comoAgente, suggestion).label }
}
