import { useRef, useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import type { McpCatalogItem, McpSearchResult } from '../../services/mcp-catalog'

const BOTAO = 'felixo-btn felixo-secondary-action rounded-sm px-2 py-1 text-[11px] disabled:opacity-50'
const FALHA = 'Não foi possível buscar no registro oficial.'

type Props = {
  onOpen: (item: McpCatalogItem) => void
  onOpenCurated: (id: string) => void
}

/**
 * Busca no registro oficial de MCPs, aberta a todos (decisão de 30/11/2026),
 * sempre marcada como não curada. Abrir um resultado leva à mesma tela de
 * confiança, com uma confirmação a mais.
 */
export function McpRegistrySearch({ onOpen, onOpenCurated }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<McpSearchResult[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Só a resposta do último pedido vale. */
  const requestRef = useRef(0)
  const searchedRef = useRef('')

  async function run<T extends { ok: boolean; message?: string }>(action: () => Promise<T> | undefined, done: (result: T) => void) {
    const request = ++requestRef.current
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (request !== requestRef.current) return
      if (result?.ok) done(result)
      else setError(result?.message ?? FALHA)
    } catch (failure) {
      if (request === requestRef.current) setError(mensagemDeFalha(failure, FALHA))
    } finally {
      if (request === requestRef.current) setBusy(false)
    }
  }

  function search(cursor?: string) {
    const term = cursor ? searchedRef.current : query.trim()
    if (!term) return
    searchedRef.current = term
    void run(
      () => window.felixo?.mcpCatalog?.search(term, cursor),
      (result) => {
        setResults((current) => [...(cursor ? (current ?? []) : []), ...(result.resultados ?? [])])
        setNext(result.proximo ?? null)
      },
    )
  }

  function open(result: McpSearchResult) {
    void run(
      () => window.felixo?.mcpCatalog?.draft(result.name),
      (answer) => {
        if (answer.item) onOpen(answer.item)
      },
    )
  }

  return (
    <div className="mt-3 border-t border-white/10 pt-2">
      <p className="text-[11px] font-medium text-zinc-300">Buscar no registro oficial (não curado)</p>
      <p className="mt-1 text-[11px] leading-relaxed text-amber-300/90">
        Qualquer pessoa publica lá e ninguém confere o conteúdo. Prefira o catálogo acima.
      </p>
      <form
        className="mt-1 flex gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          search()
        }}
      >
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Nome do servidor no registro oficial"
          placeholder="parte do nome (ex.: github)"
          spellCheck={false}
          className="felixo-control min-w-0 flex-1 text-xs"
        />
        <button type="submit" disabled={busy || !query.trim()} className={BOTAO}>
          Buscar
        </button>
      </form>
      {busy && (
        <p className="mt-1 text-[11px] text-zinc-500" aria-live="polite">
          Consultando o registro…
        </p>
      )}
      {results && results.length === 0 && !busy && (
        <p className="mt-1 text-[11px] text-zinc-500">Nada com esse nome. O registro só compara o nome do servidor.</p>
      )}
      {results && results.length > 0 && (
        <ul className="mt-1 space-y-1" aria-label="Resultados do registro oficial">
          {results.map((result) => (
            <li key={`${result.name}@${result.version}`} className="rounded-lg border border-white/8 px-2 py-1.5">
              <p className="break-words text-[11px] text-zinc-200">{result.title}</p>
              <p className="break-all text-[11px] text-zinc-500">
                {result.name} · {result.version}
                {result.publicadoEm ? ` · ${result.publicadoEm.split('-').reverse().join('/')}` : ''}
                {result.obsoleto ? ' · marcado como obsoleto' : ''}
              </p>
              <p className="text-[11px] text-zinc-500">{result.description}</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => (result.curadoComo ? onOpenCurated(result.curadoComo) : open(result))}
                aria-label={result.curadoComo ? `Abrir a versão curada de ${result.title}` : `Ver ${result.name} (não curado)`}
                className={`${BOTAO} mt-1`}
              >
                {result.curadoComo ? 'Abrir a versão curada' : 'Ver (não curado)'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" disabled={busy} onClick={() => search(next)} className={`${BOTAO} mt-1`}>
          Mais resultados
        </button>
      )}
      {error && (
        <p role="alert" className="mt-1 break-words text-[11px] text-red-300">
          {error}
        </p>
      )}
    </div>
  )
}
