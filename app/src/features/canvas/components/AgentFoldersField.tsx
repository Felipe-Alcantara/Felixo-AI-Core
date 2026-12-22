import { useState } from 'react'
import { agentFolderRejection, AGENT_FOLDERS_MAX, type AgentFolder, type AgentFolderMode } from '../services/agent-folders'
import { useI18n } from '../../i18n/useI18n'
import type { MessageKey } from '../../i18n/messages.pt-BR'

/** O que "Só ler" garante muda de CLI para CLI. */
const READ_ONLY_NOTE: Record<string, MessageKey> = {
  claude: 'agentes.pastas.leitura.claude',
  codex:
    'agentes.pastas.leitura.codex',
  gemini: 'agentes.pastas.leitura.gemini',
}

type Props = {
  agentId: string
  folders: AgentFolder[]
  onChange: (folders: AgentFolder[]) => void
  yolo: boolean
}

/** "Pastas que este agente pode usar": cada uma só para ler ou para ler e alterar. */
export function AgentFoldersField({ agentId, folders, onChange, yolo }: Props) {
  const { t } = useI18n()
  const [error, setError] = useState('')

  async function add() {
    setError('')
    const result = await window.felixo?.fetchAll?.pickRoots({ title: t('agentes.pastas.escolher') })
    if (!result?.ok) return setError(result?.message ?? t('agentes.pastas.falhaSeletor'))
    const next = [...folders]
    for (const path of result.paths ?? []) {
      const motivo = agentFolderRejection(path, agentId)
      if (motivo) setError(motivo)
      else if (next.length < AGENT_FOLDERS_MAX && !next.some((f) => f.path === path)) next.push({ path, mode: 'leitura' })
    }
    onChange(next)
  }

  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between text-[12px] text-zinc-300">
        <span>{t('agentes.pastas.titulo')}</span>
        <button type="button" className="felixo-btn" onClick={() => void add()}>
          {t('agentes.pastas.adicionar')}
        </button>
      </div>
      {folders.map((folder) => (
        <div key={folder.path} className="mb-1 flex items-center gap-2 text-[11px] text-zinc-400">
          <span className="min-w-0 flex-1 truncate" title={folder.path}>
            {folder.path}
          </span>
          <select
            value={folder.mode}
            aria-label={t('agentes.pastas.acesso', { pasta: folder.path })}
            onChange={(event) =>
              onChange(folders.map((f) => (f === folder ? { ...f, mode: event.target.value as AgentFolderMode } : f)))
            }
          >
            <option value="leitura">{t('agentes.pastas.soLer')}</option>
            <option value="escrita">{t('agentes.pastas.lerAlterar')}</option>
          </select>
          <button type="button" aria-label={t('agentes.pastas.remover', { pasta: folder.path })} onClick={() => onChange(folders.filter((f) => f !== folder))}>
            ×
          </button>
        </div>
      ))}
      {error && <p className="text-[11px] text-red-400">{error}</p>}
      {folders.length > 0 && yolo && (
        <p className="text-[11px] text-amber-400">{t('agentes.pastas.yolo')}</p>
      )}
      {folders.some((f) => f.mode === 'leitura') && !yolo && (
        <p className={`text-[11px] ${agentId === 'gemini' ? 'text-amber-400' : 'text-zinc-500'}`}>{READ_ONLY_NOTE[agentId] && t(READ_ONLY_NOTE[agentId])}</p>
      )}
      {agentId === 'gemini' && folders.some((f) => f.path.includes(',')) && (
        <p className="text-[11px] text-amber-400">{t('agentes.pastas.virgula')}</p>
      )}
    </div>
  )
}
