/**
 * O que um bloco mostrava, guardado fora do React. O canvas desmonta o bloco
 * que sai da vista (`onlyRenderVisibleElements`); sem isto, cada volta relia
 * tudo da rede e perdia a busca, a rolagem e a edição pela metade.
 *
 * shortcut: a memória de um bloco apagado fica até fechar o app; limpar na remoção se pesar.
 */
export type PanelMemory = Map<string, unknown>

const memories = new Map<string, PanelMemory>()

/** A memória do bloco, vazia se ela é de outro alvo (`scope`: a conexão e a database, por exemplo). */
export function panelMemory(blockId: string, scope: string): PanelMemory {
  const kept = memories.get(blockId)
  if (kept?.get('scope') === scope) return kept
  const fresh: PanelMemory = new Map([['scope', scope]])
  memories.set(blockId, fresh)
  return fresh
}
