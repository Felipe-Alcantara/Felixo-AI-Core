/**
 * Como abrir um terminal do canvas.
 *
 * Mora num módulo próprio porque três lugares precisam do tipo — o menu da
 * toolbar, o diálogo de passar responsabilidade e o `CanvasView` — e importar
 * um deles a partir do outro só para pegar o tipo criaria dependência entre
 * componentes que não têm nada a ver um com o outro.
 */
import type { AgentFolder } from './agent-folders'
import type { AgentPreset } from './agent-preset'
import type { FrameColor, TerminalChainOrigin, TerminalWorktree } from '../types'

/** O que um preset de agente acrescenta ao terminal que nasce dele. */
export type NewTerminalPreset = {
  id?: string
  name: string
  /** Contexto inicial; segue por arquivo (initialText), nunca digitado inteiro. */
  contextPrompt: string
  skillIds: string[]
  /** Vira a moldura do terminal. */
  color?: FrameColor
  /** Entradas preenchidas ao abrir (a principal vai em `firstRequest`). */
  entries?: { label: string; value: string }[]
  maxSubagents?: number
  /** Prompts do catálogo já resolvidos e compostos. */
  catalogPrompt?: string
  /** Primeiro pedido, enviado ao agente uma única vez. */
  firstRequest?: string
  qualityStandard?: false
  skillsManifest?: 'preset'
  /** Só entre a abertura e `applyPresetLaunch`, que o leva para `NewTerminalOptions.notionConnectionId`. */
  notionConnectionId?: string
}

export type NewTerminalOptions = {
  command?: string
  args?: string[]
  cwd?: string
  /** Pedido de "Isolar numa worktree": vira `cwd` + `worktree` na hora de criar o bloco. */
  isolate?: { name: string; base: 'head' | 'default' }
  worktree?: TerminalWorktree
  label: string
  planningFile?: string
  /**
   * Marca lançadores configurados antes de o terminal nascer. O spawn direto
   * do Openia ainda recebe o contexto do canvas; nós antigos sem `run`
   * continuam no modo opaco do menu manual.
   */
  launchMode?: 'agent' | 'launcher'
  /**
   * Conta com login próprio escolhida no configurador. Cada conta tem a
   * própria pasta de credencial, então duas convivem sem logout.
   */
  accountId?: string
  /** Pessoa que responde por este agente; entra no registro de sessões e no resumo do dia. */
  responsible?: string
  /** Conexão Notion do app (só o id): o terminal recebe o token dela em NOTION_TOKEN, no main. */
  notionConnectionId?: string
  /** Sessão do GitHub do agente: `'default'` (a global), `'system'` ou o id da sessão. */
  githubSessionChoice?: string
  /** Login da sessão do GitHub em uso, só para o contexto do agente; não autentica nada. */
  githubSessionLogin?: string
  /** MCPs do registro do app escolhidos para este agente (só os ids). */
  mcpIds?: string[]
  /** Pastas liberadas, só para a lista no contexto inicial; o acesso vai em `args`. */
  folders?: AgentFolder[]
  /** Preset "Parar nas ações de risco": acompanha o terminal, inclusive ao reiniciar e retomar. */
  confirmRisky?: boolean
  /** Claude limitado a `felixo sistema` (preset "Ajustes do PC"). */
  systemRecipesOnly?: boolean
  /** Provedor da CLI; acompanha a conta até o boundary principal para validação. */
  providerId?: string
  /** Ausente = fixa. `chain` só com "Automática (cadeia)" ou continuação confirmada. */
  accountMode?: 'pinned' | 'chain'
  /** Ticket de uso único devolvido pelo `confirm` da cadeia; nunca persistido. */
  chainTicket?: string
  /** Continuação da cadeia: de qual bloco e troca este nasce. */
  chainOrigin?: TerminalChainOrigin
  /** Preset de agente de onde o terminal nasce (contexto, skills e cor). */
  preset?: NewTerminalPreset
  /**
   * Preset com campos v2: o canvas pergunta as entradas e confere as ferramentas
   * antes de criar o bloco. Só existe entre o clique e a criação; não é salvo.
   */
  presetSource?: AgentPreset
}

/**
 * Como abrir um cartão "Agente na nuvem". Nasce em rascunho: nada é disparado
 * até a confirmação dentro do cartão, que é o que protege o crédito da conta.
 */
export type NewCloudSessionOptions = {
  label: string
  task: string
  /** Pasta do projeto: o `claude --cloud` precisa de uma. */
  cwd: string
  accountId?: string
}

/**
 * Bloco de conversa do Claude por chave de API (`ClaudeApiNode`). Nasce pelo
 * mesmo menu de agentes; `terminalOptions` é o que viraria um terminal, usado
 * só para montar o mesmo contexto do canvas que o terminal receberia.
 */
export type NewClaudeApiOptions = {
  label: string
  accountId: string
  accountLabel?: string
  cwd: string
  model?: string
  effort?: string
  yolo: boolean
  terminalOptions: NewTerminalOptions
}
