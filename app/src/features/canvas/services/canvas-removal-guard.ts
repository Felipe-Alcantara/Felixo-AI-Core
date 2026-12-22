/**
 * Decide se uma remoção do canvas pode seguir (gancho `onBeforeDelete` do
 * React Flow) e, quando ela perde algo que não volta, o texto da confirmação.
 *
 * Todo caminho de remoção passa por aqui: Delete/Backspace, o Remover da barra
 * de status, o X do cabeçalho e o "Remover grupo". O React Flow entrega a lista
 * já com os filhos de grupo em cascata, então a contagem inclui quem sai junto.
 */
import { translate } from '../../i18n/i18n-store'

/** Motivo mostrado nos botões de remover enquanto a trava está ligada. */
export const lockedRemoveMessage = () => translate('blocos.remover.travado')

export type RemovalCandidate = {
  id: string
  type?: string
  parentId?: string
  data?: unknown
}

export type RemovalVerdict =
  | { allow: false }
  | { allow: true; confirmMessage?: string }

/** Bloco cujo arquivo é apagado junto: imagem gerada (`image.temporary`) ou áudio/vídeo (`temporary`). */
export function isTemporaryFile(data: unknown): boolean {
  const file = data as { temporary?: boolean; image?: { temporary?: boolean } } | undefined
  return file?.temporary === true || file?.image?.temporary === true
}

const count = (n: number, chave: 'grupo' | 'bloco' | 'terminal' | 'imagem' | 'midia') =>
  translate(`blocos.remover.${chave}.${n === 1 ? 'um' : 'varios'}`, { n })

export function judgeCanvasRemoval(
  nodes: readonly RemovalCandidate[],
  options: { locked: boolean; isLiveTerminal: (nodeId: string) => boolean },
): RemovalVerdict {
  // Trava ligada: nem tecla nem botão removem.
  if (options.locked) return { allow: false }

  const groupIds = new Set(nodes.filter((node) => node.type === 'group').map((node) => node.id))
  const groups = groupIds.size
  const insideGroups = nodes.filter((node) => node.parentId && groupIds.has(node.parentId)).length
  const liveTerminals = nodes.filter(
    (node) => node.type === 'terminal' && options.isLiveTerminal(node.id),
  ).length
  const temporary = nodes.filter((node) => isTemporaryFile(node.data))
  const temporaryImages = temporary.filter((node) => (node.data as { image?: unknown }).image).length
  const temporaryMedia = temporary.length - temporaryImages

  const lines: string[] = []
  if (insideGroups > 0) {
    lines.push(translate('blocos.remover.linhaGrupos', { grupos: count(groups, 'grupo'), blocos: count(insideGroups, 'bloco') }))
  }
  if (liveTerminals > 0) {
    lines.push(translate('blocos.remover.linhaTerminais', { itens: count(liveTerminals, 'terminal') }))
  }
  if (temporaryImages > 0) {
    lines.push(translate('blocos.remover.linhaArquivo', { itens: count(temporaryImages, 'imagem') }))
  }
  if (temporaryMedia > 0) {
    lines.push(translate('blocos.remover.linhaArquivo', { itens: count(temporaryMedia, 'midia') }))
  }
  if (lines.length === 0) return { allow: true }

  return {
    allow: true,
    confirmMessage: translate('blocos.remover.confirmar', { blocos: count(nodes.length, 'bloco'), linhas: lines.join('\n') }),
  }
}

/**
 * Limpar e importar apagam todos os blocos fora do React Flow (IPC direto),
 * então não passam pelo onBeforeDelete: a trava é conferida aqui.
 */
export const lockedReplaceMessage = () => translate('blocos.remover.substituirTravado')

/** Devolve true quando pode seguir; com a trava ligada avisa e recusa. */
export function allowWholeCanvasReplace(locked: boolean, notify: (message: string) => void): boolean {
  if (!locked) return true
  notify(lockedReplaceMessage())
  return false
}

/** Estado do botão Limpar da barra lateral. */
export function clearButtonState(locked: boolean, busy: boolean): { disabled: boolean; title: string } {
  if (locked) return { disabled: true, title: translate('blocos.remover.limparTravado') }
  return { disabled: busy, title: translate('blocos.remover.limparDica') }
}
