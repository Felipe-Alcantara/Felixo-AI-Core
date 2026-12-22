import { translate } from '../../../i18n/i18n-store'
import type { MessageKey } from '../../../i18n/messages.pt-BR'
import { useI18n } from '../../../i18n/useI18n'
import type { CanvasTool } from './CanvasToolsMenu'

/**
 * Rótulo de exibição de cada ferramenta. Módulo próprio (em vez de morar em
 * `CanvasToolPanels.tsx`) porque esse arquivo só pode exportar componentes —
 * uma constante ali quebra o fast refresh (react-refresh/only-export-components).
 */
export const TOOL_LABELS: Record<CanvasTool, MessageKey> = {
  search: 'ferramentas.busca',
  notifications: 'ferramentas.notificacoes',
  projects: 'ferramentas.projetos',
  notes: 'ferramentas.notas',
  models: 'ferramentas.modelos',
  prompts: 'ferramentas.prompts',
  skills: 'ferramentas.skills',
  git: 'ferramentas.git',
  fetchAll: 'ferramentas.fetchAll',
  notionTasks: 'ferramentas.tarefasNotion',
  n8nExecutions: 'ferramentas.n8n',
  agentUsage: 'ferramentas.limites',
  orchestrator: 'orquestrador.titulo',
  qaLogger: 'ferramentas.qaLogger',
  agentCanvasWrite: 'ferramentas.pedidos',
  agentPresets: 'ferramentas.presets',
  cliPlugins: 'ferramentas.plugins',
  androidDevice: 'android.titulo',
  shortcuts: 'ferramentas.atalhos',
}

/** Os nomes das ferramentas já traduzidos. */
export function toolLabels(t: typeof translate = translate): Record<CanvasTool, string> {
  return Object.fromEntries(Object.entries(TOOL_LABELS).map(([tool, key]) => [tool, t(key)])) as Record<CanvasTool, string>
}

/** O mesmo, para quem precisa acompanhar a troca de idioma. */
export function useToolLabels() {
  return toolLabels(useI18n().t)
}
