import { useState } from 'react'
import { Download, Search } from 'lucide-react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import type { McpExisting } from '../../services/mcp-servers'

const BOTAO = 'felixo-btn felixo-settings-btn'
const falha = () => translate('mcp.importar.falha')

type Found = { candidatos: McpExisting[]; falhas: string[]; lidos: number }

/**
 * Os MCPs que a pessoa já cadastrou nas CLIs e nas contas, para trazer ao app.
 * A procura só lê; trazer não apaga nem altera a origem.
 */
export function McpImportList({ onImported }: { onImported: () => void }) {
  const { t } = useI18n()
  const [found, setFound] = useState<Found | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setProblem(null)
    try {
      await action()
    } catch (failure) {
      setProblem(mensagemDeFalha(failure, falha()))
    } finally {
      setBusy(false)
    }
  }

  async function search() {
    const result = await window.felixo?.mcp?.scanExisting()
    if (!result?.ok) throw new Error(result?.message ?? falha())
    setFound({ candidatos: result.candidatos ?? [], falhas: result.falhas ?? [], lidos: result.lidos ?? 0 })
  }

  async function bring(key: string) {
    const result = await window.felixo?.mcp?.importExisting(key)
    if (!result?.ok) throw new Error(result?.message ?? translate('mcp.importar.erroTrazer'))
    onImported()
    await search()
  }

  return (
    <div className="mt-2">
      <button type="button" disabled={busy} onClick={() => void run(search)} className={BOTAO}>
        <Search size={11} aria-hidden="true" /> {t('mcp.importar.procurar')}
      </button>
      {found && (
        <>
          {found.candidatos.length === 0 && (
            <p className="mt-1 text-xs text-zinc-500">{t('mcp.importar.nenhum', { total: found.lidos })}</p>
          )}
          <ul className="mt-2 space-y-1" aria-label={t('mcp.importar.encontrados')}>
            {found.candidatos.map((item) => (
              <li key={item.chave} className="flex items-start gap-2 felixo-settings-item">
                <span className="min-w-0 flex-1 text-xs text-zinc-300">
                  <span className="block truncate">{item.nome}</span>
                  <span className="block truncate text-zinc-500">{item.destino}</span>
                  <span className="block text-zinc-500">
                    {t(item.locais.length === 1 ? 'mcp.importar.lugar.um' : 'mcp.importar.lugar.varios', { total: item.locais.length })} {item.locais.join(', ')}
                    {item.variantes > 1 ? t('mcp.importar.versoes') : ''}
                  </span>
                  {item.semValor.length > 0 && (
                    <span className="block text-(--color-warning)">{t('mcp.importar.preencha')} {item.semValor.join(', ')}</span>
                  )}
                  {item.impedimento && <span className="block text-(--color-warning)">{item.impedimento}</span>}
                </span>
                {item.jaCadastrado ? (
                  <span className="text-xs text-zinc-500">{t('mcp.importar.jaNoApp')}</span>
                ) : (
                  !item.impedimento && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => bring(item.chave))}
                      aria-label={t('mcp.importar.trazerNome', { nome: item.nome })}
                      className={BOTAO}
                    >
                      <Download size={11} aria-hidden="true" /> {t('mcp.importar.trazer')}
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
          {found.falhas.length > 0 && (
            <p className="mt-1 text-xs text-(--color-warning)">{t('mcp.importar.naoLeu')} {found.falhas.join(', ')}.</p>
          )}
        </>
      )}
      {problem && (
        <p role="alert" className="mt-1 text-xs text-(--color-error)">
          {problem}
        </p>
      )}
    </div>
  )
}
