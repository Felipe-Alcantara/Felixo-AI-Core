import { cloneElement, Fragment, isValidElement, useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { prefersNoAnimation } from '../../canvas/hooks/useExitAnimation'
import { ClosingContext } from './closing-context'

/** Duração das animações de saída em `index.css` (bloco `[data-felixo-closing]`). */
export const EXIT_PRESENCE_MS = 140

// Sem motor de animação (jsdom) ou com movimento cortado, esperar só atrasaria o desmonte.
const canAnimate = () =>
  typeof Element !== 'undefined' && typeof Element.prototype.getAnimations === 'function' && !prefersNoAnimation()

/**
 * Mantém o último conteúdo montado enquanto ele anima a saída:
 * `<ExitPresence>{aberto && <div />}</ExitPresence>`.
 *
 * Saindo, um elemento do DOM recebe `data-felixo-closing` e `inert`. Um componente fica dentro de um
 * `div` sem caixa (`contents`) com os mesmos atributos; quem desenha por portal lê `useClosing()`.
 * Não envolva um `createPortal` direto: ponha o `ExitPresence` dentro do portal.
 */
export function ExitPresence({ children }: { children: ReactNode }) {
  const child = isValidElement(children) ? children : null
  const [state, setState] = useState<{ element: ReactElement | null; open: boolean; generation: number }>({
    element: child,
    open: child !== null,
    generation: 0,
  })

  if (child && state.element !== child) {
    // Reaberto no meio da saída: monta de novo, como se já tivesse sumido.
    const reopened = !state.open && state.element !== null
    setState({ element: child, open: true, generation: state.generation + (reopened ? 1 : 0) })
  } else if (!child && state.open) {
    setState({ ...state, open: false, element: canAnimate() ? state.element : null })
  }

  useEffect(() => {
    if (state.open || !state.element) return
    const timer = setTimeout(
      () => setState((current) => (current.open ? current : { ...current, element: null })),
      EXIT_PRESENCE_MS,
    )
    return () => clearTimeout(timer)
  }, [state.open, state.element])

  const element = child ?? state.element
  if (!element) return null
  const closing = !child

  return (
    <Fragment key={state.generation}>
      <ClosingContext.Provider value={closing}>
        {typeof element.type === 'string' ? (
          closing ? (
            cloneElement(element as ReactElement<Record<string, unknown>>, { 'data-felixo-closing': '', inert: true })
          ) : (
            element
          )
        ) : (
          <div className="contents" data-felixo-closing={closing ? '' : undefined} inert={closing}>
            {element}
          </div>
        )}
      </ClosingContext.Provider>
    </Fragment>
  )
}
