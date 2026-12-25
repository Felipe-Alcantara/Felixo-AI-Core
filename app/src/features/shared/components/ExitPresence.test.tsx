// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useClosing } from './closing-context'
import { EXIT_PRESENCE_MS, ExitPresence } from './ExitPresence'

const Surface = ({ open }: { open: boolean }) => (
  <ExitPresence>{open && <div data-testid="surface">oi</div>}</ExitPresence>
)

function Portaled() {
  return <span data-testid="portaled">{useClosing() ? 'saindo' : 'aberta'}</span>
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  document.documentElement.removeAttribute('data-performance-mode')
  delete (Element.prototype as Partial<Element>).getAnimations
})

describe('ExitPresence', () => {
  it('sem motor de animação, remove na hora', () => {
    const view = render(<Surface open />)
    view.rerender(<Surface open={false} />)
    expect(view.queryByTestId('surface')).toBeNull()
  })

  describe('com animação', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      Element.prototype.getAnimations = () => []
    })

    it('segura o elemento, inerte e marcado, até o fim da saída', () => {
      const view = render(<Surface open />)
      view.rerender(<Surface open={false} />)
      const leaving = view.getByTestId('surface')
      expect(leaving.hasAttribute('data-felixo-closing')).toBe(true)
      expect(leaving.hasAttribute('inert')).toBe(true)
      act(() => void vi.advanceTimersByTime(EXIT_PRESENCE_MS))
      expect(view.queryByTestId('surface')).toBeNull()
    })

    it('reaberto no meio da saída, monta de novo e não some depois', () => {
      const view = render(<Surface open />)
      const first = view.getByTestId('surface')
      view.rerender(<Surface open={false} />)
      view.rerender(<Surface open />)
      act(() => void vi.advanceTimersByTime(EXIT_PRESENCE_MS * 2))
      const second = view.getByTestId('surface')
      expect(second).not.toBe(first)
      expect(second.hasAttribute('data-felixo-closing')).toBe(false)
    })

    it('componente mantém a instância ao sair e sabe que está saindo', () => {
      const view = render(<ExitPresence>{<Portaled />}</ExitPresence>)
      const open = view.getByTestId('portaled')
      view.rerender(<ExitPresence>{false}</ExitPresence>)
      expect(view.getByTestId('portaled')).toBe(open)
      expect(open.textContent).toBe('saindo')
      expect(open.parentElement?.hasAttribute('data-felixo-closing')).toBe(true)
    })

    it('no Modo Performance, remove na hora', () => {
      document.documentElement.setAttribute('data-performance-mode', 'on')
      const view = render(<Surface open />)
      view.rerender(<Surface open={false} />)
      expect(view.queryByTestId('surface')).toBeNull()
    })
  })
})
