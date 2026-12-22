import { FelixoSelect } from '../../shared/components/FelixoSelect'
import type { WorktreeChoice } from '../hooks/useWorktreeChoice'

const ROTULO = 'mb-1 block text-xs font-medium text-zinc-400'

/** "Isolar numa worktree": aparece só quando o projeto escolhido é um repositório git. */
export function WorktreeFields({ prefixo, choice }: { prefixo: string; choice: WorktreeChoice }) {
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
          <span className="felixo-checkbox-label">Isolar numa worktree</span>
          <span className="felixo-checkbox-meta">Pasta e branch próprias: os outros só veem a mudança depois de juntar</span>
        </span>
      </label>
      {choice.enabled && (
        <div className="mb-3">
          <label htmlFor={`${prefixo}-worktree-name`} className={ROTULO}>
            Nome da branch
          </label>
          <input
            id={`${prefixo}-worktree-name`}
            value={choice.branchName}
            onChange={(event) => choice.setBranchName(event.target.value)}
            placeholder="Apelido (opcional)"
            className="felixo-control mb-2 w-full text-xs"
          />
          <label htmlFor={`${prefixo}-worktree-base`} className={ROTULO}>
            Criar a partir de
          </label>
          <FelixoSelect
            id={`${prefixo}-worktree-base`}
            value={choice.base}
            onChange={(value) => choice.setBase(value === 'default' ? 'default' : 'head')}
            options={[
              ...(info.currentBranch ? [{ value: 'head', label: `HEAD atual (${info.currentBranch})` }] : []),
              ...(info.defaultBranch ? [{ value: 'default', label: `Branch padrão (${info.defaultBranch})` }] : []),
            ]}
            menuLabel="Base da worktree"
            aria-label="Base da worktree"
            className="mb-2"
          />
          <p className="wrap-break-word text-[11px] leading-relaxed text-zinc-500">
            Cria {info.branch} em {info.path}. Dependências (como node_modules) precisam ser instaladas lá.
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
