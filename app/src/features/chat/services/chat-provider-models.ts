import { translate } from '../../i18n/i18n-store'
import type { AgentDefinition, AgentId } from '../../canvas/services/agent-launch-options'
import { modelOption } from '../../canvas/services/agent-model-overlay'
import type { CliType } from '../types'

/** O agente do canvas cuja lista de modelos vale para cada tipo de modelo do chat. */
export const CHAT_MODEL_AGENT: Partial<Record<CliType, AgentId>> = {
  claude: 'claude',
  codex: 'codex',
  'codex-app-server': 'codex',
}

/**
 * O Gemini não lista modelos fora do modo interativo: a lista do chat fica
 * fixa (são os modelos rápidos que o chat usa, não os do canvas).
 */
const GEMINI_CHAT_MODELS = [
  { value: 'gemini-3-flash-preview', label: 'Gemini 3 Flash' },
  { value: 'gemini-3.1-flash-lite-preview', label: 'Gemini 3.1 Flash Lite' },
  { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { value: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite' },
]

export type ProviderModelOption = { value: string; label: string; description?: string }

/**
 * As opções de "modelo do provedor" do chat: para Claude e Codex, a mesma
 * lista (e os mesmos rótulos com a versão real) do menu de agentes do canvas;
 * o valor atual continua visível mesmo fora da lista.
 */
export function chatProviderModelOptions(
  cliType: CliType | undefined,
  agents: AgentDefinition[],
  current = '',
): ProviderModelOption[] {
  const agentId = cliType ? CHAT_MODEL_AGENT[cliType] : undefined
  const agent = agentId ? agents.find((item) => item.id === agentId) : undefined
  const options: ProviderModelOption[] = agent
    ? ['', ...agent.models].map((model) => modelOption(agent, model))
    : [{ value: '', label: translate('config.padrao') }, ...(cliType === 'gemini' || cliType === 'gemini-acp' ? GEMINI_CHAT_MODELS : [])]

  if (current && !options.some((option) => option.value === current)) {
    options.push({ value: current, label: current, description: translate('chat.modelo.foraDaLista') })
  }
  return options
}
