import { useCallback, useEffect, useState } from 'react'
import { Code2, Trash2 } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import type { UserScript } from '../../types'
import { useI18n } from '../../../i18n/useI18n'
import { getLocale, translate } from '../../../i18n/i18n-store'

const data = (iso: string) => {
  const quando = new Date(iso)
  return Number.isNaN(quando.getTime()) ? translate('scripts.dataDesconhecida') : quando.toLocaleDateString(getLocale())
}

const falha = () => translate('scripts.falhaApp')

/**
 * Scripts de usuário instalados (o Tampermonkey nativo): ver o código, ligar,
 * desligar e remover sem terminal. Instalar continua sendo o agente propor e a
 * pessoa aceitar no painel de aprovações.
 */
export function UserScriptsSection() {
  const { t } = useI18n()
  const [scripts, setScripts] = useState<UserScript[] | null>(null)
  const [codigoAberto, setCodigoAberto] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const receber = useCallback((resposta: { ok: boolean; message?: string; scripts?: UserScript[] }) => {
    if (resposta.ok) setScripts(resposta.scripts ?? [])
    setErro(resposta.ok ? null : (resposta.message ?? falha()))
  }, [])
  const aplicar = (pedido: ReturnType<NonNullable<NonNullable<Window['felixo']>['userscripts']>['list']> | undefined) =>
    void pedido?.then(receber, () => setErro(falha()))

  useEffect(() => {
    void window.felixo?.userscripts?.list().then(receber, () => setErro(falha()))
  }, [receber])

  return (
    <section>
      <SettingsHeader icon={Code2} title={t('scripts.titulo')}>
        {t('scripts.ajuda')}
      </SettingsHeader>
      {scripts?.length === 0 && <p className="felixo-settings-notice mt-3 text-center">{t('scripts.nenhum')}</p>}
      {scripts && scripts.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label={t('scripts.instalados')}>
          {scripts.map((script) => {
            const aberto = codigoAberto === script.id
            return (
              <li key={script.id} className="felixo-settings-item">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 break-words text-xs font-medium text-zinc-100">{script.nome}</p>
                  <FelixoToggle
                    checked={script.ativo}
                    label={t('scripts.ligar', { nome: script.nome })}
                    onChange={(ativo) => void aplicar(window.felixo?.userscripts?.setActive({ id: script.id, ativo }))}
                  />
                </div>
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 text-[11px] text-zinc-400">
                  <dt className="text-zinc-500">{t('scripts.rodaEm')}</dt>
                  <dd className="break-all">{script.alcance}</dd>
                  <dt className="text-zinc-500">{t('scripts.mundo')}</dt>
                  <dd>{script.mundo === 'pagina' ? t('scripts.dentro') : t('scripts.isolado')}</dd>
                  <dt className="text-zinc-500">{t('scripts.momento')}</dt>
                  <dd>{script.noInicio ? t('scripts.inicio') : t('scripts.montada')}</dd>
                  <dt className="text-zinc-500">{t('scripts.instaladoEm')}</dt>
                  <dd>{data(script.instaladoEm)}</dd>
                </dl>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    aria-expanded={aberto}
                    aria-label={t(aberto ? 'scripts.ocultarDe' : 'scripts.verDe', { nome: script.nome })}
                    onClick={() => setCodigoAberto(aberto ? null : script.id)}
                    className="felixo-btn felixo-settings-btn"
                  >
                    <Code2 size={12} aria-hidden="true" />
                    {aberto ? t('scripts.ocultarCodigo') : t('scripts.verCodigo')}
                  </button>
                  <button
                    type="button"
                    aria-label={t('scripts.removerScript', { nome: script.nome })}
                    onClick={() => {
                      if (window.confirm(t('scripts.confirmarRemover', { nome: script.nome }))) {
                        void aplicar(window.felixo?.userscripts?.remove({ id: script.id }))
                      }
                    }}
                    className="felixo-btn felixo-settings-btn"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    {t('scripts.remover')}
                  </button>
                </div>
                {aberto && (
                  <pre
                    tabIndex={0}
                    aria-label={t('scripts.codigoDe', { nome: script.nome })}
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
