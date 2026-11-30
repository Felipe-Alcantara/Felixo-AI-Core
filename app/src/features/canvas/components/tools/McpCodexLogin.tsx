import { useEffect, useState } from 'react'
import { LogIn } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import type { McpServer } from '../../services/mcp-servers'

const BOTAO = 'felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]'
const SISTEMA = ''

/**
 * Login de um MCP de endereço no Codex, sem terminal: o Codex abre o navegador e
 * guarda o token na conta escolhida; o app não o vê.
 */
export function McpCodexLogin({ server }: { server: McpServer }) {
  const [accounts, setAccounts] = useState<{ id: string; label: string }[]>([])
  const [accountId, setAccountId] = useState(SISTEMA)
  const [running, setRunning] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.felixo?.cliAccounts?.list('codex').then((result) => {
      if (!cancelled) setAccounts(result?.accounts ?? [])
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(
    () =>
      window.felixo?.mcp?.onCodexLoginUrl((entry) => {
        if (entry.id === server.id) setUrl(entry.url)
      }),
    [server.id],
  )

  async function login() {
    setRunning(true)
    setUrl(null)
    setNotice(null)
    try {
      const result = await window.felixo?.mcp?.codexLogin(server.id, accountId || null)
      setNotice({ ok: result?.ok === true, text: result?.message ?? 'Não foi possível fazer o login.' })
    } catch (failure) {
      setNotice({ ok: false, text: mensagemDeFalha(failure, 'Não foi possível fazer o login.') })
    } finally {
      setRunning(false)
      setUrl(null)
    }
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {accounts.length > 0 && (
        <FelixoSelect
          value={accountId}
          onChange={setAccountId}
          options={[{ value: SISTEMA, label: 'Login do sistema' }, ...accounts.map((account) => ({ value: account.id, label: account.label }))]}
          menuLabel="Conta do Codex"
          aria-label={`Conta do Codex para o login em ${server.nome}`}
        />
      )}
      {running ? (
        <button type="button" onClick={() => void window.felixo?.mcp?.cancelCodexLogin(server.id)} className={BOTAO}>
          Cancelar o login
        </button>
      ) : (
        <button type="button" onClick={() => void login()} aria-label={`Entrar pelo Codex em ${server.nome}`} className={BOTAO}>
          <LogIn size={11} aria-hidden="true" /> Entrar pelo Codex
        </button>
      )}
      {url && (
        <p className="w-full text-[11px] text-zinc-400">
          Esperando o navegador. Se ele não abrir,{' '}
          <a href={url} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
            abra este endereço
          </a>
          .
        </p>
      )}
      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`w-full text-[11px] ${notice.ok ? 'text-emerald-300' : 'text-red-300'}`}>
          {notice.text}
        </p>
      )}
    </div>
  )
}
