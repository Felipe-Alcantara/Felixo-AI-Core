/**
 * Conta de uma CLI com login próprio.
 *
 * Cada uma tem a própria pasta de credencial, então duas contas do mesmo
 * provedor convivem sem logout — o terminal escolhe em qual nasce. Nada de
 * segredo trafega neste tipo: só metadados e, na conta que guarda chave, o
 * booleano seguro que informa se ela existe.
 */
export type CliAccount = {
  id: string
  providerId: string
  label: string
  createdAt: string
  legacyAccountIds?: readonly string[]
  /** Nunca contém a chave; só existe para o provedor que usa segredo por conta. */
  secretConfigured?: boolean
  /**
   * Conta que entra por chave em vez de login. `api-key`: Claude, que abre o
   * bloco de conversa (Claude sem tela), não um terminal. `gemini-api-key` e
   * `vertex-ai`: Gemini, que abre o terminal com a chave no ambiente dele.
   */
  authKind?: CliAccountAuthKind
}

export type CliAccountAuthKind = 'api-key' | 'gemini-api-key' | 'vertex-ai'

export function isClaudeApiKeyAccount(account: Pick<CliAccount, 'providerId' | 'authKind'> | null | undefined): boolean {
  return account?.providerId === 'claude' && account?.authKind === 'api-key'
}

/**
 * Terminal vivo que nasceu na conta, como a confirmação de remoção o mostra.
 * Não traz ambiente nem caminho de perfil: só o que ajuda a reconhecer o bloco.
 */
export type CliAccountAffectedSession = {
  sessionId: string
  cwd: string
  startedAt: number | null
}

/**
 * Pedido de remoção. Sem `confirmed: true` o processo principal não apaga
 * nada; com ele, `acknowledgedSessionIds` precisa cobrir todo terminal vivo na
 * conta, senão a confirmação volta com a lista nova.
 */
export type CliAccountRemoveOptions = {
  confirmed?: boolean
  acknowledgedSessionIds?: string[]
}

export type CliAccountRemoveResult = {
  ok: boolean
  removed?: boolean
  /** A remoção foi recusada por falta de confirmação que cubra os terminais vivos. */
  requiresConfirmation?: boolean
  sessions?: CliAccountAffectedSession[]
  message?: string
}
