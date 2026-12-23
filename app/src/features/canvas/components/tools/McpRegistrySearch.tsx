import { useRef, useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import type { McpCatalogItem, McpSearchResult } from '../../services/mcp-catalog'

const BOTAO = 'felixo-btn felixo-settings-btn'
const falha = () => translate('mcp.registro.falha')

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
  const { t } = useI18n()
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
      else setError(result?.message ?? falha())
    } catch (failure) {
      if (request === requestRef.current) setError(mensagemDeFalha(failure, falha()))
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
    <div className="mt-4 border-t border-white/10 pt-3">
      <p className="text-xs font-medium text-zinc-300">{t('mcp.registro.titulo')}</p>
      <p className="mt-1 text-xs leading-relaxed text-(--color-warning)">
        {t('mcp.registro.aviso')}
      </p>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          search()
        }}
      >
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t('mcp.registro.nomeServidor')}
          placeholder={t('mcp.registro.dica')}
          spellCheck={false}
          className="felixo-control min-w-0 flex-1 text-xs"
        />
        <button type="submit" disabled={busy || !query.trim()} className={BOTAO}>
          {t('mcp.registro.buscar')}
        </button>
      </form>
      {busy && (
        <p className="mt-1 text-xs text-zinc-500" aria-live="polite">
          {t('mcp.registro.consultando')}
        </p>
      )}
      {results && results.length === 0 && !busy && (
        <p className="mt-1 text-xs text-zinc-500">{t('mcp.registro.nada')}</p>
      )}
      {results && results.length > 0 && (
        <ul className="mt-1 space-y-1" aria-label={t('mcp.registro.resultados')}>
          {results.map((result) => (
            <li key={`${result.name}@${result.version}`} className="felixo-settings-item">
              <p className="break-words text-xs text-zinc-200">{result.title}</p>
              <p className="break-all text-xs text-zinc-500">
                {result.name} · {result.version}
                {result.publicadoEm ? ` · ${result.publicadoEm.split('-').reverse().join('/')}` : ''}
                {result.obsoleto ? t('mcp.registro.obsoleto') : ''}
              </p>
              <p className="text-xs text-zinc-500">{result.description}</p>
              {result.recusa ? (
                <p className="text-xs text-(--color-warning)">{t('mcp.porQueNao')} {result.recusa}</p>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => (result.curadoComo ? onOpenCurated(result.curadoComo) : open(result))}
                  aria-label={result.curadoComo ? t('mcp.registro.abrirCuradaDe', { nome: result.title }) : t('mcp.registro.verNome', { nome: result.name })}
                  className={`${BOTAO} mt-1`}
                >
                  {result.curadoComo ? t('mcp.registro.abrirCurada') : t('mcp.registro.ver')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" disabled={busy} onClick={() => search(next)} className={`${BOTAO} mt-1`}>
          {t('mcp.registro.mais')}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-1 break-words text-xs text-(--color-error)">
          {error}
        </p>
      )}
    </div>
  )
}
