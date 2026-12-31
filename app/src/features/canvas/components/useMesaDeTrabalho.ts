/**
 * O lado do canvas na mesa de trabalho: o que cada painel de bloco mostra, o que
 * o "+" oferece e o que acontece quando o conteúdo de um painel some.
 */
import { translate } from '../../i18n/i18n-store'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Node, NodeChange } from '@xyflow/react'
import { marcarNaMesa } from './bloco-na-mesa'
import { soltarAusentes } from './janelas-encaixadas'
import type { AddablePane } from './MesaPane'
import type { TerminalDrawerPane } from './TerminalDrawer'
import type { DrawerPanesAction } from './terminal-drawer-panes'
import { isEmptyPane, newEmptyPaneId } from './terminal-mosaic'

const NOME_DO_BLOCO: Record<string, Parameters<typeof translate>[0]> = {
  file: 'blocos.arquivo.arquivo',
  note: 'blocos.nota.nota',
  webpage: 'blocos.toolbar.paginaWeb',
  notionTasks: 'blocos.notion.tarefas',
  n8nExecutions: 'blocos.n8n.execucoes',
  drawing: 'blocos.desenho.titulo',
  excalidrawDrawing: 'blocos.desenho.excalidraw',
  diagram: 'blocos.diagrama.diagrama',
  'cloud-session': 'blocos.mesa.nuvem',
  'claude-api': 'blocos.mesa.claudeApi',
  'phone-session': 'blocos.celular.nome',
}

/** O nome do bloco na mesa: o que a pessoa deu, o do arquivo, o começo do texto ou o tipo. */
const tipoDoBloco = (type = '') => (NOME_DO_BLOCO[type] ? translate(NOME_DO_BLOCO[type]) : undefined)

function nomeDoBloco({ type, data }: Node): string {
  const texto = typeof data.text === 'string' ? data.text.trim().split('\n')[0].slice(0, 40) : ''
  return String(data.label || data.fileName || texto || translate(NOME_DO_BLOCO[type ?? ''] ?? 'blocos.mesa.bloco'))
}

/** O painel de `paneId` quando não é um terminal; `null` para o terminal, que a gaveta monta como sempre. */
export function painelDeBloco(paneId: string, node: Node | undefined): TerminalDrawerPane | null {
  // Sem bloco (vazio, ou recém-excluído, antes de o efeito trocar o id): nada de montar um terminal aqui.
  if (!node) return { sessionId: paneId, title: translate('blocos.mesa.vazio'), tipo: 'vazio' }
  if (node.type === 'terminal') return null
  return {
    sessionId: paneId,
    title: nomeDoBloco(node),
    tipo: 'bloco',
    kind: tipoDoBloco(node.type),
    webPage: node.type === 'webpage',
  }
}

/** O que o "+" oferece. Grupo não é conteúdo, e o bloco em janela própria já está em outro lugar. */
export function blocosForaDaMesa(
  nodes: readonly Node[],
  paneIds: readonly string[],
  emJanela: readonly { id: string }[],
): AddablePane[] {
  return nodes
    .filter(
      (node) =>
        node.type !== 'group' &&
        !node.hidden &&
        !paneIds.includes(node.id) &&
        !emJanela.some((item) => item.id === `node:${node.id}`),
    )
    .map((node) =>
      node.type === 'terminal'
        ? { id: node.id, title: String(node.data.label ?? 'Terminal') }
        : { id: node.id, title: nomeDoBloco(node), kind: tipoDoBloco(node.type) ?? translate('blocos.mesa.bloco') },
    )
}

export function useMesaDeTrabalho(
  paneIds: readonly string[] | undefined,
  nodes: readonly Node[],
  commit: (action: DrawerPanesAction) => void,
) {
  const paneIdsRef = useRef(paneIds)
  // O cartão de quem tem painel passa a dizer "Na mesa", e o conteúdo vai para lá.
  useLayoutEffect(() => {
    paneIdsRef.current = paneIds
    marcarNaMesa((paneIds ?? []).filter((id) => !isEmptyPane(id)))
  }, [paneIds])
  useEffect(() => () => marcarNaMesa([]), [])
  // Painel que sumiu ou ganhou um bloco solta a janela de outro programa.
  useEffect(() => soltarAusentes(paneIds ?? []), [paneIds])
  // O bloco excluído deixa o painel no lugar, vazio. Só a mudança dos blocos conta, não a dos painéis.
  useEffect(() => {
    const vivos = new Set(nodes.map((node) => node.id))
    for (const id of paneIdsRef.current ?? []) {
      if (!isEmptyPane(id) && !vivos.has(id)) commit({ type: 'empty', id, emptyId: newEmptyPaneId() })
    }
  }, [nodes, commit])
  // Fora da vista só ficam montados os blocos da mesa (é o cartão que desenha o conteúdo) e a Página Web que
  // passou por lá (desmontar a recarregaria). O resto do canvas segue virtualizado.
  const [paginas, setPaginas] = useState<ReadonlySet<string>>(() => new Set())
  const novas = (paneIds ?? []).filter((id) => !paginas.has(id) && nodes.some((node) => node.id === id && node.type === 'webpage'))
  if (novas.length > 0) setPaginas(new Set([...paginas, ...novas]))
  const fixados = useMemo(
    () => new Set([...paginas, ...(paneIds ?? []).filter((id) => nodes.some((node) => node.id === id && node.type !== 'terminal'))]),
    [paginas, paneIds, nodes],
  )
  // shortcut: o React Flow só monta um bloco fora da vista se ele estiver `dragging`, e a caixa de seleção também
  // pega quem está assim: enquanto ela é arrastada, os fixados ficam de fora. Trocar quando houver um "fixar" próprio.
  const fixadosRef = useRef(fixados)
  useLayoutEffect(() => {
    fixadosRef.current = fixados
  }, [fixados])
  const selecionando = useRef(false)
  const caixaDeSelecao = useMemo(
    () => ({
      onSelectionStart: () => {
        selecionando.current = true
      },
      onSelectionEnd: () => {
        selecionando.current = false
      },
    }),
    [],
  )
  // O clique no conteúdo da mesa sobe na árvore do React até o nó e selecionaria o cartão no canvas: com o foco caindo no
  // corpo da página (um botão que some), o Delete seguinte apagava o bloco. A mesa não mexe na seleção do canvas.
  const semSelecaoDaMesa = useCallback((changes: NodeChange[]) => {
    const daMesa = (window.event?.target as Element | null | undefined)?.closest?.('[data-felixo-mesa-bloco]')
    if (!daMesa && !selecionando.current) return changes
    return changes.filter((change) => change.type !== 'select' || (!daMesa && !(change.selected && fixadosRef.current.has(change.id))))
  }, [])
  return { fixados, caixaDeSelecao, semSelecaoDaMesa }
}

const marcados = new WeakMap<Node, Node>()

/**
 * O que a mesa acrescenta ao `<ReactFlow>` da janela principal: os blocos fixados saem marcados `dragging`, que é
 * o que o React Flow monta mesmo fora da vista, e a caixa de seleção avisa quando começa e acaba. As telas extras
 * recebem os blocos sem a marca.
 */
export function useFluxoDaMesa(nodes: Node[], fixados: ReadonlySet<string>, caixaDeSelecao: { onSelectionStart: () => void; onSelectionEnd: () => void }) {
  const comMarca = useMemo(() => {
    if (fixados.size === 0) return nodes
    return nodes.map((node) => {
      if (!fixados.has(node.id)) return node
      // O mesmo objeto para o mesmo bloco: um novo a cada render o remontaria no React Flow.
      let marcado = marcados.get(node)
      if (!marcado) marcados.set(node, (marcado = { ...node, dragging: true }))
      return marcado
    })
  }, [nodes, fixados])
  return { nodes: comMarca, ...caixaDeSelecao }
}
