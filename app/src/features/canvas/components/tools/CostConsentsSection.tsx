import { useEffect, useState } from 'react'
import { costConsent } from '../../services/usage-cost-consent'

/** A chave é `recurso:destino` (usage-cost-consent.ts); aqui vira uma frase. */
function describeConsent(key: string, accountNames: ReadonlyMap<string, string>): string {
  const separator = key.indexOf(':')
  const target = key.slice(separator + 1)
  switch (key.slice(0, separator)) {
    case 'imagem':
      return `Geração de imagem com ${target}`
    case 'ditado': {
      const [url, model] = target.split(' ')
      return `Ditado pela nuvem com ${model} (${url})`
    }
    case 'claude-api':
      return `Claude API na conta ${accountNames.get(target) ?? 'que foi removida'}`
    default:
      return key
  }
}

/** O que a pessoa mandou "não perguntar de novo" antes de gastar, com o desfazer de cada um. */
export function CostConsentsSection() {
  const [keys, setKeys] = useState(() => costConsent.list())
  const [accountNames, setAccountNames] = useState<ReadonlyMap<string, string>>(new Map())

  useEffect(() => {
    let cancelled = false
    // Sem a lista de contas o texto só perde o nome: o desfazer continua funcionando.
    window.felixo?.cliAccounts
      ?.list('claude')
      .then((result) => {
        if (!cancelled) setAccountNames(new Map((result.accounts ?? []).map((account) => [account.id, account.label])))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <section aria-label="Avisos de custo desligados">
      <h3 className="text-xs font-medium text-zinc-200">Avisos de custo desligados</h3>
      {keys.length === 0 ? (
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          Nenhum. O app pergunta antes de todo gasto: geração de imagem, ditado pela nuvem e Claude API.
        </p>
      ) : (
        <ul className="mt-2 space-y-1">
          {keys.map((key) => (
            <li key={key} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/2 p-2">
              <span className="min-w-0 text-xs break-all text-zinc-200">{describeConsent(key, accountNames)}</span>
              <button
                type="button"
                onClick={() => {
                  costConsent.forget(key)
                  setKeys(costConsent.list())
                }}
                className="felixo-btn shrink-0 rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700"
              >
                Voltar a perguntar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
