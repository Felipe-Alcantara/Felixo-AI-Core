import { CircleAlert } from 'lucide-react'
import { FelixoSelect, type FelixoSelectOption } from '../../../shared/components/FelixoSelect'
import { AUTOMATION_SCOPE_LABELS } from '../../../shared/types/automations'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import type {
  PromptImportAction,
  PromptImportRow,
  PromptImportStatus,
} from '../../services/prompt-markdown'

const ACTION_LABELS: Record<PromptImportAction, string> = {
  get create() { return translate('prompts.acao.criar') },
  get overwrite() { return translate('prompts.acao.sobrescrever') },
  get both() { return translate('prompts.acao.manter') },
  get skip() { return translate('prompts.acao.pular') },
}

const ACTIONS_BY_STATUS: Record<PromptImportStatus, PromptImportAction[]> = {
  new: ['create', 'skip'],
  changed: ['overwrite', 'both', 'skip'],
  unchanged: ['skip', 'both'],
  invalid: ['skip'],
}

const STATUS_LABELS: Record<PromptImportStatus, string> = {
  get new() { return translate('prompts.status.novo') },
  get changed() { return translate('prompts.status.mudou') },
  get unchanged() { return translate('prompts.status.igual') },
  get invalid() { return translate('prompts.status.invalido') },
}

type PromptImportPreviewProps = {
  rows: PromptImportRow[]
  actions: PromptImportAction[]
  busy: boolean
  onActionChange: (index: number, action: PromptImportAction) => void
  onConfirm: () => void
  onCancel: () => void
}

/** Prévia da importação de `.md`: nada é gravado até a pessoa confirmar. */
export function PromptImportPreview({
  rows,
  actions,
  busy,
  onActionChange,
  onConfirm,
  onCancel,
}: PromptImportPreviewProps) {
  const { t } = useI18n()
  const toWrite = actions.filter((action) => action !== 'skip').length

  return (
    <section
      aria-label={t('prompts.importacao.rotulo')}
      className="mb-3 rounded-sm border border-white/10 bg-[color-mix(in_srgb,var(--f-core-white)_6%,transparent)] p-2.5"
    >
      <p className="mb-2 text-xs text-zinc-300">
        {t(rows.length === 1 ? 'prompts.importacao.lido.um' : 'prompts.importacao.lido.varios', { total: rows.length })} {t('prompts.importacao.nadaGravado')}
      </p>
      <ul className="mb-2 flex max-h-64 flex-col gap-1.5 overflow-y-auto">
        {rows.map((row, index) => (
          <li key={`${row.fileName}:${index}`} className="rounded-sm bg-zinc-800/60 p-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-32 flex-1 wrap-break-word font-medium text-zinc-100">
                {row.parsed?.name ?? row.fileName}
              </span>
              {row.status === 'invalid' ? (
                <span className="flex items-center gap-1 text-[11px] text-theme-error">
                  <CircleAlert size={11} /> {STATUS_LABELS.invalid}
                </span>
              ) : (
                // A caixa dá a largura: o seletor é `width: 100%` e, solto na linha, espremia o nome a zero.
                <div className="ml-auto w-40">
                  <FelixoSelect
                    value={actions[index]}
                    options={ACTIONS_BY_STATUS[row.status].map(
                      (action): FelixoSelectOption => ({ value: action, label: ACTION_LABELS[action] }),
                    )}
                    onChange={(value) => onActionChange(index, value as PromptImportAction)}
                    aria-label={t('prompts.importacao.oQue', { arquivo: row.fileName })}
                  />
                </div>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {row.fileName}
              {row.parsed && ` · ${AUTOMATION_SCOPE_LABELS[row.parsed.scope]}`}
              {row.status !== 'invalid' && ` · ${STATUS_LABELS[row.status]}`}
              {row.status === 'changed' && row.existing && t('prompts.importacao.atual', { nome: row.existing.name })}
            </p>
            {row.status === 'invalid' && row.message && (
              <p className="mt-0.5 text-[11px] text-theme-error">{row.message}</p>
            )}
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="felixo-btn rounded-sm px-2 py-1 text-xs text-zinc-300 hover:bg-white/10"
        >
          {t('conta.cancelar')}
        </button>
        <button
          type="button"
          data-felixo-prompt-import-confirm
          onClick={onConfirm}
          disabled={busy || toWrite === 0}
          className="felixo-btn rounded-sm felixo-primary-action px-2 py-1 text-xs font-medium text-white hover:bg-white/16 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? t('prompts.importacao.importando') : toWrite === 0 ? t('prompts.importacao.nada') : t('prompts.importacao.importar', { total: toWrite })}
        </button>
      </div>
    </section>
  )
}
