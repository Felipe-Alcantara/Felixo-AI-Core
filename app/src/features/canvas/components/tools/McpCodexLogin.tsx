import { useEffect, useState } from 'react'
import { LogIn } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import type { McpServer } from '../../services/mcp-servers'

const BOTAO = 'felixo-btn felixo-settings-btn'
const SISTEMA = ''

/**
 * Login de um MCP de endereço no Codex, sem terminal: o Codex abre o navegador e
 * guarda o token na conta escolhida; o app não o vê.
 */
export function McpCodexLogin({ server }: { server: McpServer }) {
  const { t } = useI18n()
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
      setNotice({ ok: result?.ok === true, text: result?.message ?? translate('mcp.codex.erroLogin') })
    } catch (failure) {
      setNotice({ ok: false, text: mensagemDeFalha(failure, translate('mcp.codex.erroLogin')) })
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
          options={[{ value: SISTEMA, label: t('mcp.codex.loginSistema') }, ...accounts.map((account) => ({ value: account.id, label: account.label }))]}
          menuLabel={t('mcp.codex.conta')}
          aria-label={t('mcp.codex.contaPara', { nome: server.nome })}
        />
      )}
      {running ? (
        <button type="button" onClick={() => void window.felixo?.mcp?.cancelCodexLogin(server.id)} className={BOTAO}>
          {t('mcp.codex.cancelar')}
        </button>
      ) : (
        <button type="button" onClick={() => void login()} aria-label={t('mcp.codex.entrarEm', { nome: server.nome })} className={BOTAO}>
          <LogIn size={11} aria-hidden="true" /> {t('mcp.codex.entrar')}
        </button>
      )}
      {url && (
        <p className="w-full text-xs text-zinc-400">
          {t('mcp.codex.esperando')}{' '}
          <a href={url} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
            {t('mcp.codex.abraEndereco')}
          </a>
          .
        </p>
      )}
      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`w-full text-xs ${notice.ok ? 'text-emerald-300' : 'text-(--color-error)'}`}>
          {notice.text}
        </p>
      )}
    </div>
  )
}
