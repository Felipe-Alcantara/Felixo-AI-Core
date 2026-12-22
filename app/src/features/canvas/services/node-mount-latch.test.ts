import { describe, expect, it } from 'vitest'
import {
  drawerNeedsEveryNode,
  INITIAL_NODE_MOUNT_LATCH,
  rectsIntersect,
  reduceNodeMountLatch,
  shouldKeepCanvasNodesMounted,
  type NodeMountLatchEvent,
  type NodeMountLatchState,
} from './node-mount-latch'

function run(events: NodeMountLatchEvent[], start: NodeMountLatchState = INITIAL_NODE_MOUNT_LATCH) {
  return events.reduce(reduceNodeMountLatch, start)
}

describe('trava de blocos montados em volta da gaveta do terminal', () => {
  it('começa com a virtualização ligada', () => {
    expect(shouldKeepCanvasNodesMounted(INITIAL_NODE_MOUNT_LATCH)).toBe(false)
  })

  it('a gaveta aberta, sozinha, não desliga a virtualização', () => {
    expect(shouldKeepCanvasNodesMounted(run([{ type: 'drawer-opened' }]))).toBe(false)
  })

  it('com a gaveta aberta, só monta tudo para criar uma sessão que falta ou preservar um webview', () => {
    const blocos = [{ type: 'terminal' }, { type: 'note' }]
    const sessoes = { a: {}, b: {} }
    expect(drawerNeedsEveryNode(['a', 'b'], sessoes, blocos)).toBe(false)
    // O cartão é quem cria o PTY: fora da janela, ele precisa montar.
    expect(drawerNeedsEveryNode(['a', 'sem-sessao'], sessoes, blocos)).toBe(true)
    // Nota na mesa não tem sessão: ela é fixada sozinha, sem montar o canvas inteiro.
    expect(drawerNeedsEveryNode(['a', 'nota'], sessoes, [...blocos, { id: 'nota', type: 'note' }])).toBe(false)
    // Bloco de página web desmontado recarrega a página.
    expect(drawerNeedsEveryNode(['a'], sessoes, [...blocos, { type: 'webpage' }])).toBe(true)
    expect(drawerNeedsEveryNode([], sessoes, [{ type: 'webpage' }])).toBe(false)
  })

  it('fechar sem precisar do cartão não monta nada', () => {
    const state = run([{ type: 'drawer-opened' }, { type: 'drawer-closed', generation: 1, settle: false }])
    expect(shouldKeepCanvasNodesMounted(state)).toBe(false)
  })

  it('logo depois de fechar ainda segura: o layout novo precisa assentar antes de religar', () => {
    // Soltar no mesmo lote do fechamento fazia o React Flow medir os visíveis
    // com a largura antiga e desmontar/remontar os cartões da faixa da gaveta.
    const fechando = run([{ type: 'drawer-opened' }, { type: 'drawer-closed', generation: 1, settle: true }])
    expect(shouldKeepCanvasNodesMounted(fechando)).toBe(true)
  })

  it('assentado sem foco para devolver, religa a virtualização — a trava não é mais permanente', () => {
    const state = run([
      { type: 'drawer-opened' },
      { type: 'drawer-closed', generation: 1, settle: true },
      { type: 'settled', generation: 1 },
    ])
    expect(shouldKeepCanvasNodesMounted(state)).toBe(false)
  })

  it('segura enquanto o foco devolvido está num bloco fora da área visível e solta quando sai', () => {
    const noGatilho = run([
      { type: 'drawer-opened' },
      { type: 'drawer-closed', generation: 1, settle: true },
      { type: 'focus-restored-to-node', generation: 1 },
    ])
    expect(shouldKeepCanvasNodesMounted(noGatilho)).toBe(true)

    const saiu = reduceNodeMountLatch(noGatilho, { type: 'restored-focus-left', generation: 1 })
    expect(shouldKeepCanvasNodesMounted(saiu)).toBe(false)
  })

  it('evento atrasado de um fechamento antigo não solta a trava de um fechamento novo', () => {
    const state = run([
      { type: 'drawer-opened' },
      { type: 'drawer-closed', generation: 1, settle: true },
      { type: 'focus-restored-to-node', generation: 1 },
      { type: 'drawer-opened' },
      { type: 'drawer-closed', generation: 2, settle: true },
      { type: 'focus-restored-to-node', generation: 2 },
      // O ouvinte de foco do primeiro fechamento dispara depois.
      { type: 'restored-focus-left', generation: 1 },
      { type: 'settled', generation: 1 },
    ])
    expect(shouldKeepCanvasNodesMounted(state)).toBe(true)
    expect(shouldKeepCanvasNodesMounted(
      reduceNodeMountLatch(state, { type: 'restored-focus-left', generation: 2 }),
    )).toBe(false)
  })

  it('reabrir a gaveta enquanto o fechamento assentava solta a trava, e eventos velhos não mexem nela', () => {
    const reaberta = run([
      { type: 'drawer-opened' },
      { type: 'drawer-closed', generation: 1, settle: true },
      { type: 'drawer-opened' },
    ])
    expect(reaberta.drawerOpen).toBe(true)
    expect(shouldKeepCanvasNodesMounted(reaberta)).toBe(false)
    expect(reduceNodeMountLatch(reaberta, { type: 'focus-restored-to-node', generation: 1 })).toBe(reaberta)
  })
})

describe('rectsIntersect', () => {
  const container = { left: 0, top: 0, right: 1000, bottom: 700 }

  it('bloco dentro ou cruzando a borda do container conta como visível', () => {
    expect(rectsIntersect({ left: 100, top: 100, right: 300, bottom: 200 }, container)).toBe(true)
    expect(rectsIntersect({ left: 950, top: 650, right: 1200, bottom: 900 }, container)).toBe(true)
  })

  it('bloco fora do container, ou só encostando na borda, não conta', () => {
    expect(rectsIntersect({ left: 1200, top: 100, right: 1400, bottom: 200 }, container)).toBe(false)
    expect(rectsIntersect({ left: -400, top: -300, right: -10, bottom: -5 }, container)).toBe(false)
    expect(rectsIntersect({ left: 1000, top: 0, right: 1100, bottom: 100 }, container)).toBe(false)
  })
})
