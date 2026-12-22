import { FelixoSelect } from '../../shared/components/FelixoSelect'
import type { WorktreeChoice } from '../hooks/useWorktreeChoice'
import { useI18n } from '../../i18n/useI18n'

const ROTULO = 'mb-1 block text-xs font-medium text-zinc-400'

/** "Isolar numa worktree": aparece só quando o projeto escolhido é um repositório git. */
export function WorktreeFields({ prefixo, choice }: { prefixo: string; choice: WorktreeChoice }) {
  const { t } = useI18n()
  const { info } = choice
  if (!info) return null

  return (
    <>
      <label className="felixo-checkbox-field mb-3">
        <input
          type="checkbox"
          checked={choice.enabled}
          onChange={(event) => choice.setEnabled(event.target.checked)}
          className="felixo-checkbox"
        />
        <span className="felixo-checkbox-copy">
          <span className="felixo-checkbox-label">{t('agentes.worktree.isolar')}</span>
          <span className="felixo-checkbox-meta">{t('agentes.worktree.isolarDesc')}</span>
        </span>
      </label>
      {choice.enabled && (
        <div className="mb-3">
          <label htmlFor={`${prefixo}-worktree-name`} className={ROTULO}>
            {t('agentes.worktree.nomeBranch')}
          </label>
          <input
            id={`${prefixo}-worktree-name`}
            value={choice.branchName}
            onChange={(event) => choice.setBranchName(event.target.value)}
            placeholder={t('agentes.worktree.apelido')}
            className="felixo-control mb-2 w-full text-xs"
          />
          <label htmlFor={`${prefixo}-worktree-base`} className={ROTULO}>
            {t('agentes.worktree.criarDe')}
          </label>
          <FelixoSelect
            id={`${prefixo}-worktree-base`}
            value={choice.base}
            onChange={(value) => choice.setBase(value === 'default' ? 'default' : 'head')}
            options={[
              ...(info.currentBranch ? [{ value: 'head', label: t('agentes.worktree.head', { branch: info.currentBranch }) }] : []),
              ...(info.defaultBranch ? [{ value: 'default', label: t('agentes.worktree.padrao', { branch: info.defaultBranch }) }] : []),
            ]}
            menuLabel={t('agentes.worktree.base')}
            aria-label={t('agentes.worktree.base')}
            className="mb-2"
          />
          <p className="wrap-break-word text-[11px] leading-relaxed text-zinc-500">
            {t('agentes.worktree.cria', { branch: info.branch, caminho: info.path })}
          </p>
          {info.warning && (
            <p role="alert" className="mt-1 text-[11px] leading-relaxed text-(--color-warning)">
              {info.warning}
            </p>
          )}
        </div>
      )}
    </>
  )
}
