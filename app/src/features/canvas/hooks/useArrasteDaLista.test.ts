// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PANE_DRAG_TYPE } from '../components/pane-drag'
import { MAX_DRAWER_PANES, type DrawerPanes } from '../components/terminal-drawer-panes'
import { useArrasteDaLista } from './useArrasteDaLista'

afterEach(cleanup)

const gaveta = (ids: string[]) => ({ panes: ids }) as unknown as DrawerPanes
function montar(panes: DrawerPanes | null) {
  const openTerminal = vi.fn()
  const commitDrawerPanes = vi.fn()
  const ref = { current: panes }
  const hook = renderHook(() => useArrasteDaLista({ drawerPanesRef: ref, drawerAberta: panes !== null, openTerminal, commitDrawerPanes }))
  return { hook, openTerminal, commitDrawerPanes }
}
const soltar = (tipos: string[]) => ({ preventDefault: vi.fn(), dataTransfer: { types: tipos, dropEffect: 'none' } })

describe('useArrasteDaLista', () => {
  it('no meio do painel ocupa o lugar; numa borda divide; na gaveta cheia ocupa', () => {
    const { hook, openTerminal, commitDrawerPanes } = montar(gaveta(['a']))
    hook.result.current.dropNodeOnDrawer('b', 'a', 'center', false, { width: 700, height: 500 } as never)
    expect(openTerminal).toHaveBeenLastCalledWith('b', { replace: 'a' })

    hook.result.current.dropNodeOnDrawer('b', 'a', 'right', false, { width: 700, height: 500 } as never)
    expect(openTerminal).toHaveBeenLastCalledWith('b', expect.objectContaining({ sideBySide: true, beside: 'a' }))
    expect(commitDrawerPanes).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'move', id: 'b', target: 'a', side: 'right' }))

    hook.result.current.dropNodeOnDrawer('b', 'a', 'bottom', true, { width: 700, height: 500 } as never)
    expect(commitDrawerPanes).toHaveBeenLastCalledWith(expect.objectContaining({ target: null, side: 'bottom' }))

    const cheia = montar(gaveta(Array.from({ length: MAX_DRAWER_PANES }, (_, i) => `p${i}`)))
    cheia.hook.result.current.dropNodeOnDrawer('b', 'p1', 'right', false, { width: 700, height: 500 } as never)
    expect(cheia.openTerminal).toHaveBeenCalledWith('b', { replace: 'p1' })
    expect(cheia.commitDrawerPanes).not.toHaveBeenCalled()
  })

  it('o canvas só aceita o que se solta da lista quando a gaveta está fechada', () => {
    const fechada = montar(null)
    const antes = soltar([PANE_DRAG_TYPE])
    act(() => fechada.hook.result.current.canvasDragProps.onDrop(antes as never))
    expect(fechada.openTerminal).not.toHaveBeenCalled()

    act(() => fechada.hook.result.current.setListDrag('a'))
    const sobre = soltar([PANE_DRAG_TYPE])
    fechada.hook.result.current.canvasDragProps.onDragOver(sobre as never)
    expect(sobre.preventDefault).toHaveBeenCalled()
    act(() => fechada.hook.result.current.canvasDragProps.onDrop(soltar([PANE_DRAG_TYPE]) as never))
    expect(fechada.openTerminal).toHaveBeenCalledWith('a')

    const aberta = montar(gaveta(['x']))
    act(() => aberta.hook.result.current.setListDrag('a'))
    const noCanvas = soltar([PANE_DRAG_TYPE])
    aberta.hook.result.current.canvasDragProps.onDragOver(noCanvas as never)
    act(() => aberta.hook.result.current.canvasDragProps.onDrop(noCanvas as never))
    expect(noCanvas.preventDefault).not.toHaveBeenCalled()
    expect(aberta.openTerminal).not.toHaveBeenCalled()
  })
})
