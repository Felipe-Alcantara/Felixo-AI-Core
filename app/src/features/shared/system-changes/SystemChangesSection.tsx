import { Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CanvasSystemChange } from '../../canvas/types'
import { getLocale, translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { SettingsHeader } from '../../settings/SettingsSection'

const formatWhen = (value: string) =>
  new Date(value).toLocaleString(getLocale() === 'en' ? 'en-US' : 'pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function describeState(change: CanvasSystemChange): string {
  if (change.desfeito) return translate('ajustes.desfeitaEm', { quando: formatWhen(change.desfeito) })
  if (change.ok === false) return translate('ajustes.naoDeuCerto', { motivo: (change.mensagem ?? translate('ajustes.semMotivo')).replace(/\.$/, '') })
  return translate(change.ok ? 'ajustes.aplicada' : 'ajustes.naoTerminou')
}

/** O que o app mudou no computador a pedido de um agente, com o desfazer de cada mudança. */
export function SystemChangesSection() {
  const [changes, setChanges] = useState<CanvasSystemChange[] | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const { t } = useI18n()

  useEffect(() => {
    let cancelled = false
    void window.felixo?.systemRecipes
      ?.history()
      .then((result) => {
        if (cancelled) return
        if (result.ok) setChanges(result.mudancas ?? [])
        else setMessage(result.message ?? translate('ajustes.semLer'))
      })
      .catch(() => {
        if (!cancelled) setMessage(translate('ajustes.semLer'))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.systemRecipes
  if (!bridge) return null

  const undo = async (id: string) => {
    setBusy(true)
    const result = await bridge.undo(id).catch(() => ({ ok: false, message: undefined, mudancas: undefined }))
    setBusy(false)
    setMessage(result.ok ? '' : (result.message ?? translate('ajustes.semDesfazer')))
    if (result.mudancas) setChanges(result.mudancas)
  }

  return (
    <section>
      <SettingsHeader icon={Undo2} title={t('ajustes.titulo')}>
        {t('ajustes.descricao')}
      </SettingsHeader>
      {message && (
        <p role="alert" data-tone="warn" className="felixo-settings-notice mt-3">{message}</p>
      )}
      {changes?.length === 0 && (
        <p className="mt-3 text-xs leading-relaxed text-zinc-500">
          {t('ajustes.vazio')}
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {changes?.map((change) => {
          const summary = `${change.titulo}: ${change.de} → ${change.para}`
          return (
            <li key={change.id} className="flex flex-wrap items-start justify-between gap-2 text-xs leading-relaxed text-zinc-500">
              <div className="min-w-0 flex-1 break-words">
                <p className="text-sm text-zinc-200">{summary}</p>
                <p>{formatWhen(change.em)}{change.origem ? t('ajustes.pedidoEm', { origem: change.origem }) : ''}. {describeState(change)}.</p>
              </div>
              {!change.desfeito && (
                <button
                  type="button"
                  className="felixo-btn felixo-settings-btn"
                  disabled={busy}
                  aria-label={t('ajustes.desfazerNome', { resumo: summary })}
                  onClick={() => void undo(change.id)}
                >
                  {t('ajustes.desfazer')}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
