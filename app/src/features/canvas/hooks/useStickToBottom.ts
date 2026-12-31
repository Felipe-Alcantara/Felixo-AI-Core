import { useEffect, useMemo, useRef, type UIEvent } from 'react'

const isNearEnd = (list: HTMLElement) => list.scrollHeight - list.scrollTop - list.clientHeight < 40

/**
 * Lista de conversa que gruda no fim enquanto a pessoa não rolou para cima. Um ResizeObserver no conteúdo,
 * e não só um efeito por mensagem: o Markdown carrega depois (Suspense) e cresce sem mudar a lista, o que
 * deixava a rolagem parada no meio da conversa ao abrir o bloco.
 */
export function useStickToBottom() {
  const listRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)

  useEffect(() => {
    const list = listRef.current
    const content = contentRef.current
    if (!list || !content) return
    const stick = () => {
      if (stickToBottomRef.current) list.scrollTop = list.scrollHeight
    }
    stick()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(stick)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])

  const listProps = useMemo(
    () => ({
      // Rolar com a roda é intenção da pessoa: decide pela posição depois do gesto.
      onWheel: () => {
        window.requestAnimationFrame(() => {
          if (listRef.current) stickToBottomRef.current = isNearEnd(listRef.current)
        })
      },
      onScroll: (event: UIEvent<HTMLElement>) => {
        stickToBottomRef.current = isNearEnd(event.currentTarget)
      },
    }),
    [],
  )

  return { listRef, contentRef, stickToBottomRef, listProps }
}
