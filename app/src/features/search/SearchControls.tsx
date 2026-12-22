import { useEffect, useRef, useState, type ReactNode } from 'react'

export function highlight(text: string, query: string): ReactNode {
  if (!query) return text
  const index = text.toLowerCase().indexOf(query.toLowerCase())
  if (index < 0) return text
  return <>{text.slice(0, index)}<mark className="rounded-xs bg-[color-mix(in_srgb,var(--color-warning)_34%,transparent)] text-inherit">{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</>
}

export function useSearchQuery() {
  const [query, setQuery] = useState('')
  return [query, setQuery] as const
}

/** Foca o campo ao abrir e a cada novo `openRequest`, selecionando o termo anterior. */
export function useSearchInputFocus(openRequest?: number) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [openRequest])
  return inputRef
}
