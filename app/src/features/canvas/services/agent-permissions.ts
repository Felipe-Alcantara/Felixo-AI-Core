import { resultadoDeIpc } from '../../shared/ipc/ipc-result'
import { translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import type { AgentKind } from '../types'

/** Nome próprio não muda com o idioma; `outro` é o terminal comum. */
const AGENT_KIND_NAMES: Record<Exclude<AgentKind, 'outro'>, string> = {
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
  antigravity: 'Antigravity',
  opencode: 'OpenCode',
  hermes: 'Hermes',
  openia: 'Openia',
}

export function agentKindName(agente: AgentKind): string {
  return agente === 'outro' ? translate('permissoes.outros') : AGENT_KIND_NAMES[agente]
}

const ACTION_LABELS: Record<string, MessageKey> = {
  'canvas-escrever': 'permissoes.acao.escrever',
  'canvas-enviar': 'permissoes.acao.enviar',
  'abrir-agentes': 'permissoes.acao.agentes',
  'abrir-pagina': 'permissoes.acao.abrirPagina',
  'pagina-inspecionar': 'permissoes.acao.olhar',
  'pagina-agir': 'permissoes.acao.agir',
  'github-comando': 'permissoes.acao.github',
}

/** `github-comando:<login>` é uma conta só, liberada pelo cartão do pedido. */
export function agentActionLabel(acao: string): string {
  const conta = /^github-comando:(.+)$/.exec(acao)?.[1]
  if (conta) return translate('permissoes.acao.conta', { conta })
  const key = ACTION_LABELS[acao]
  return key ? translate(key) : acao
}

/** Libera (ou volta a perguntar) para todo terminal desse tipo de agente. Quem grava e confere é o main. */
export function setAgentPermission(agente: AgentKind, acoes: string[], liberar: boolean) {
  return resultadoDeIpc(
    () => window.felixo?.agentPermissions?.set({ agente, acoes, liberar }),
    translate('permissoes.falhaGravar'),
  )
}
