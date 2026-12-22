import { useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'

import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import type { SystemDesignGuideInput } from './types'

/**
 * URL + branch de um guia. Não valida sozinho: quem decide é o processo
 * principal (`validateSourceUrl`), e a recusa volta como mensagem — a mesma
 * regra para a lista da pessoa e para a de um projeto.
 */
export function GuideInputForm({
  disabled,
  submitLabel,
  onSubmit,
}: {
  disabled?: boolean
  submitLabel?: string
  onSubmit: (guide: SystemDesignGuideInput) => Promise<{ ok: boolean; message?: string }>
}) {
  useI18n()
  const [repoUrl, setRepoUrl] = useState('')
  const [branch, setBranch] = useState('main')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!repoUrl.trim()) return
    setBusy(true)
    setMessage(null)
    const result = await onSubmit({ repoUrl: repoUrl.trim(), branch: branch.trim() || 'main' })
    setBusy(false)
    if (result.ok) {
      setRepoUrl('')
      setBranch('main')
    } else {
      setMessage(result.message ?? translate('guias.falhaAdicionar'))
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="mt-2 flex flex-wrap items-center gap-1.5">
      <input
        type="url"
        value={repoUrl}
        onChange={(event) => setRepoUrl(event.target.value)}
        placeholder={translate('guias.urlExemplo')}
        aria-label={translate('guias.url')}
        disabled={disabled || busy}
        className="min-w-0 basis-full felixo-control text-xs"
      />
      <input
        type="text"
        value={branch}
        onChange={(event) => setBranch(event.target.value)}
        aria-label={translate('guias.branch')}
        disabled={disabled || busy}
        className="w-20 felixo-control font-mono text-xs"
      />
      <button
        type="submit"
        disabled={disabled || busy || !repoUrl.trim()}
        className="felixo-btn felixo-settings-btn"
      >
        <Plus size={11} aria-hidden="true" />
        {submitLabel ?? translate('guias.adicionar')}
      </button>
      {message ? <p className="w-full text-xs text-theme-error" role="alert">{message}</p> : null}
    </form>
  )
}
