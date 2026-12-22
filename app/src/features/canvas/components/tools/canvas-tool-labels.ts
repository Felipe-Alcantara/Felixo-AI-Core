import { translate } from '../../../i18n/i18n-store'
import type { CanvasTool } from './CanvasToolsMenu'

/**
 * Rótulo de exibição de cada ferramenta. Módulo próprio (em vez de morar em
 * `CanvasToolPanels.tsx`) porque esse arquivo só pode exportar componentes —
 * uma constante ali quebra o fast refresh (react-refresh/only-export-components).
 */
export const TOOL_LABELS: Record<CanvasTool, string> = {
  get search() {
    return translate('ferramentas.busca')
  },
  get notifications() {
    return translate('ferramentas.notificacoes')
  },
  get projects() {
    return translate('ferramentas.projetos')
  },
  get notes() {
    return translate('ferramentas.notas')
  },
  get models() {
    return translate('ferramentas.modelos')
  },
  prompts: 'Prompts',
  skills: 'Skills',
  git: 'Source Control',
  fetchAll: 'Fetch All',
  get notionTasks() {
    return translate('ferramentas.tarefasNotion')
  },
  get n8nExecutions() {
    return translate('ferramentas.n8n')
  },
  get agentUsage() {
    return translate('ferramentas.limites')
  },
  get orchestrator() {
    return translate('orquestrador.titulo')
  },
  qaLogger: 'QA Logger',
  get agentCanvasWrite() {
    return translate('ferramentas.pedidos')
  },
  get agentPresets() {
    return translate('ferramentas.presets')
  },
  cliPlugins: 'Plugins',
  get androidDevice() {
    return translate('android.titulo')
  },
  get shortcuts() {
    return translate('ferramentas.atalhos')
  },
}
