import { useCallback, useEffect, useState } from 'react'
import { Code2, Trash2 } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import type { UserScript } from '../../types'

const data = (iso: string) => {
  const quando = new Date(iso)
  return Number.isNaN(quando.getTime()) ? 'data desconhecida' : quando.toLocaleDateString('pt-BR')
}

const FALHA = 'Não foi possível falar com o app.'

/**
 * Scripts de usuário instalados (o Tampermonkey nativo): ver o código, ligar,
 * desligar e remover sem terminal. Instalar continua sendo o agente propor e a
 * pessoa aceitar no painel de aprovações.
 */
export function UserScriptsSection() {
  const [scripts, setScripts] = useState<UserScript[] | null>(null)
  const [codigoAberto, setCodigoAberto] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const receber = useCallback((resposta: { ok: boolean; message?: string; scripts?: UserScript[] }) => {
    if (resposta.ok) setScripts(resposta.scripts ?? [])
    setErro(resposta.ok ? null : (resposta.message ?? FALHA))
  }, [])
  const aplicar = (pedido: ReturnType<NonNullable<NonNullable<Window['felixo']>['userscripts']>['list']> | undefined) =>
    void pedido?.then(receber, () => setErro(FALHA))

  useEffect(() => {
    void window.felixo?.userscripts?.list().then(receber, () => setErro(FALHA))
  }, [receber])

  return (
    <section>
      <SettingsHeader icon={Code2} title="Scripts de usuário (Página Web)">
        Scripts que mudam as páginas abertas nos blocos Página Web, com o que a página tiver logado. Um agente propõe e
        você aceita no painel de aprovações. Ligar ou remover vale nas páginas que carregarem depois.
      </SettingsHeader>
      {scripts?.length === 0 && <p className="felixo-settings-notice mt-3 text-center">Nenhum script instalado.</p>}
      {scripts && scripts.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Scripts de usuário instalados">
          {scripts.map((script) => {
            const aberto = codigoAberto === script.id
            return (
              <li key={script.id} className="felixo-settings-item">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 break-words text-xs font-medium text-zinc-100">{script.nome}</p>
                  <FelixoToggle
                    checked={script.ativo}
                    label={`Ligar o script ${script.nome}`}
                    onChange={(ativo) => void aplicar(window.felixo?.userscripts?.setActive({ id: script.id, ativo }))}
                  />
                </div>
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 text-[11px] text-zinc-400">
                  <dt className="text-zinc-500">Roda em</dt>
                  <dd className="break-all">{script.alcance}</dd>
                  <dt className="text-zinc-500">Mundo</dt>
                  <dd>{script.mundo === 'pagina' ? 'Dentro da página' : 'Isolado da página'}</dd>
                  <dt className="text-zinc-500">Momento</dt>
                  <dd>{script.noInicio ? 'No início, antes do código da página' : 'Com a página montada'}</dd>
                  <dt className="text-zinc-500">Instalado em</dt>
                  <dd>{data(script.instaladoEm)}</dd>
                </dl>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    aria-expanded={aberto}
                    aria-label={`${aberto ? 'Ocultar' : 'Ver'} o código de ${script.nome}`}
                    onClick={() => setCodigoAberto(aberto ? null : script.id)}
                    className="felixo-btn felixo-settings-btn"
                  >
                    <Code2 size={12} aria-hidden="true" />
                    {aberto ? 'Ocultar código' : 'Ver código'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remover o script ${script.nome}`}
                    onClick={() => {
                      if (window.confirm(`Remover o script "${script.nome}"? O código e o que ele guardou são apagados.`)) {
                        void aplicar(window.felixo?.userscripts?.remove({ id: script.id }))
                      }
                    }}
                    className="felixo-btn felixo-settings-btn"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    Remover
                  </button>
                </div>
                {aberto && (
                  <pre
                    tabIndex={0}
                    aria-label={`Código de ${script.nome}`}
                    className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-sm bg-black/20 p-2 text-[11px] text-zinc-200"
                  >
                    {script.codigo}
                  </pre>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {erro && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3">
          {erro}
        </p>
      )}
    </section>
  )
}
