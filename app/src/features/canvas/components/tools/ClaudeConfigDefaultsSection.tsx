import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { SettingsHeader } from '../../../settings/SettingsSection'
import type { CliAccount } from '../../../shared/types/cli-accounts'
import type { ClaudeConfigOption, ClaudeTerminalDefaultsState } from '../../../shared/types/claude-terminal-defaults'
import {
  CHOICE_CLAUDE_DEFAULT,
  CHOICE_INHERIT,
  changeForChoice,
  currentChoice,
  describeOrigin,
  formatClaudeDefault,
  groupClaudeOptions,
  inheritLabel,
  optionOrigin,
  valueChoice,
} from '../../services/claude-terminal-defaults-view'

const GLOBAL_SCOPE = '__global'
const EMPTY_STATE: ClaudeTerminalDefaultsState = { global: {}, accounts: {} }

/**
 * Aba Config do `/status` do Claude Code, no app: padrão global dos terminais novos, com exceção
 * por conta. Vale só nos terminais do app (`--settings`, flag ou variável da CLI): o app não grava
 * o `settings.json` nem o `~/.claude.json`.
 */
export function ClaudeConfigDefaultsSection() {
  const [options, setOptions] = useState<ClaudeConfigOption[]>([])
  const [state, setState] = useState<ClaudeTerminalDefaultsState>(EMPTY_STATE)
  const [accounts, setAccounts] = useState<CliAccount[]>([])
  const [scopeId, setScopeId] = useState(GLOBAL_SCOPE)
  const [message, setMessage] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let active = true
    const api = window.felixo
    void api?.claudeTerminalDefaults?.get().then((result) => {
      if (!active) return
      if (result.ok) {
        setOptions(result.options)
        setState({ global: result.global, accounts: result.accounts })
      } else {
        setMessage(result.message)
      }
    })
    void api?.cliAccounts?.list('claude').then((result) => {
      if (active && result.ok) setAccounts((result.accounts ?? []).filter((account) => account.authKind !== 'api-key'))
    })
    return () => {
      active = false
    }
  }, [])

  const scope = useMemo(() => ({ accountId: scopeId === GLOBAL_SCOPE ? null : scopeId }), [scopeId])
  const scopeOptions = useMemo(
    () => [
      { value: GLOBAL_SCOPE, label: 'Padrão do app (todas as contas)' },
      ...accounts.map((account) => ({ value: account.id, label: `Exceção: ${account.label}` })),
    ],
    [accounts],
  )

  const choose = useCallback(
    async (option: ClaudeConfigOption, choice: string) => {
      const change = changeForChoice(option, scope, choice)
      if (!change) return
      const result = await window.felixo?.claudeTerminalDefaults?.set(change)
      if (result?.ok) {
        setState({ global: result.global, accounts: result.accounts })
        setMessage(null)
      } else {
        setMessage(result?.message ?? 'Não foi possível gravar o padrão dos terminais do Claude.')
      }
    },
    [scope],
  )

  // Só as opções que o app consegue aplicar: as do .claude.json sem flag nem variável na CLI não têm efeito aqui.
  const groups = useMemo(() => groupClaudeOptions(options.filter((option) => option.editable), query), [options, query])

  return (
    <section>
      <SettingsHeader icon={SlidersHorizontal} title="Configurações do Claude Code nos terminais do app">
        É a aba Config do /status do Claude Code, só para os terminais NOVOS abertos pelo app, com exceção opcional por
        conta. &quot;Padrão do Claude&quot; deixa valer o que já está configurado nele: o app não grava o settings.json nem
        o .claude.json. O Remote Control se escolhe no bloco de cada agente.
      </SettingsHeader>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <div>
          <FelixoSelect
            value={scopeId}
            options={scopeOptions}
            onChange={setScopeId}
            aria-label="Escopo do padrão: app inteiro ou exceção de uma conta"
          />
        </div>
        <label className="relative block">
          <span className="sr-only">Buscar opção do Claude</span>
          <Search size={13} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar opção do Claude"
            autoComplete="off"
            spellCheck={false}
            className="felixo-control w-full text-xs"
            // Fora de camada, `.felixo-control` vence as utilities: o recuo da lupa vai no style.
            style={{ paddingLeft: 28 }}
          />
        </label>
      </div>
      {message && (
        <p role="alert" className="mt-2 text-xs text-(--color-warning)">
          {message}
        </p>
      )}
      {query.trim() !== '' && groups.length === 0 && (
        <p role="status" className="mt-3 text-xs text-zinc-500">
          Nenhuma opção encontrada. Tente outra palavra.
        </p>
      )}
      {groups.map(({ group, options: groupOptions }) => (
        <div key={group} data-claude-option-group={group} className="mt-5">
          <h4 className="text-xs font-semibold text-zinc-200">{group}</h4>
          <ul className="mt-2 space-y-1.5">
            {groupOptions.map((option) => (
              <li key={option.key} className="felixo-settings-item flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-40 flex-1">
                  <div className="text-xs font-medium text-zinc-100">{option.label}</div>
                  <div className="text-[11px] text-zinc-500">
                    {describeOrigin(optionOrigin(state, scope, option))} · Claude: {formatClaudeDefault(option)}
                  </div>
                  {option.warning && (
                    <div className="max-w-md text-xs leading-snug text-(--color-warning)">{option.warning}</div>
                  )}
                </div>
                <div className="w-52 shrink-0">
                  <FelixoSelect
                    value={currentChoice(state, scope, option)}
                    options={[
                      {
                        value: CHOICE_INHERIT,
                        label: inheritLabel(option, scope),
                      },
                      ...(scope.accountId === null ? [] : [{ value: CHOICE_CLAUDE_DEFAULT, label: 'Padrão do Claude' }]),
                      ...option.options.map((candidate) => ({
                        value: valueChoice(candidate.value),
                        label: candidate.label,
                      })),
                    ]}
                    onChange={(choice) => void choose(option, choice)}
                    aria-label={option.label}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
