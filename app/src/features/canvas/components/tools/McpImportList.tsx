import { useState } from 'react'
import { Download, Search } from 'lucide-react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import type { McpExisting } from '../../services/mcp-servers'

const BOTAO = 'felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]'
const FALHA = 'Não foi possível ler as configurações das CLIs.'

type Found = { candidatos: McpExisting[]; falhas: string[]; lidos: number }

/**
 * Os MCPs que a pessoa já cadastrou nas CLIs e nas contas, para trazer ao app.
 * A procura só lê; trazer não apaga nem altera a origem.
 */
export function McpImportList({ onImported }: { onImported: () => void }) {
  const [found, setFound] = useState<Found | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setProblem(null)
    try {
      await action()
    } catch (failure) {
      setProblem(mensagemDeFalha(failure, FALHA))
    } finally {
      setBusy(false)
    }
  }

  async function search() {
    const result = await window.felixo?.mcp?.scanExisting()
    if (!result?.ok) throw new Error(result?.message ?? FALHA)
    setFound({ candidatos: result.candidatos ?? [], falhas: result.falhas ?? [], lidos: result.lidos ?? 0 })
  }

  async function bring(key: string) {
    const result = await window.felixo?.mcp?.importExisting(key)
    if (!result?.ok) throw new Error(result?.message ?? 'Não foi possível trazer este MCP.')
    onImported()
    await search()
  }

  return (
    <div className="mt-2">
      <button type="button" disabled={busy} onClick={() => void run(search)} className={BOTAO}>
        <Search size={11} aria-hidden="true" /> Procurar MCPs já instalados
      </button>
      {found && (
        <>
          {found.candidatos.length === 0 && (
            <p className="mt-1 text-[11px] text-zinc-500">Nenhum MCP encontrado em {found.lidos} configurações.</p>
          )}
          <ul className="mt-2 space-y-1" aria-label="MCPs encontrados nas CLIs">
            {found.candidatos.map((item) => (
              <li key={item.chave} className="flex items-start gap-2 rounded-lg border border-white/8 px-2 py-1.5">
                <span className="min-w-0 flex-1 text-[11px] text-zinc-300">
                  <span className="block truncate">{item.nome}</span>
                  <span className="block truncate text-zinc-500">{item.destino}</span>
                  <span className="block text-zinc-500">
                    em {item.locais.length} {item.locais.length === 1 ? 'lugar' : 'lugares'}: {item.locais.join(', ')}
                    {item.variantes > 1 ? ' · há versões diferentes; vem a mais repetida' : ''}
                  </span>
                  {item.semValor.length > 0 && (
                    <span className="block text-amber-300/90">Preencha depois: {item.semValor.join(', ')}</span>
                  )}
                  {item.impedimento && <span className="block text-amber-300/90">{item.impedimento}</span>}
                </span>
                {item.jaCadastrado ? (
                  <span className="text-[11px] text-zinc-500">já está no app</span>
                ) : (
                  !item.impedimento && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => bring(item.chave))}
                      aria-label={`Trazer ${item.nome}`}
                      className={BOTAO}
                    >
                      <Download size={11} aria-hidden="true" /> Trazer
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
          {found.falhas.length > 0 && (
            <p className="mt-1 text-[11px] text-amber-300/90">Não deu para ler: {found.falhas.join(', ')}.</p>
          )}
        </>
      )}
      {problem && (
        <p role="alert" className="mt-1 text-[11px] text-red-300">
          {problem}
        </p>
      )}
    </div>
  )
}
