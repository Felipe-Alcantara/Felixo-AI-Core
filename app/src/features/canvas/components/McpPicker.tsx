import { useI18n } from '../../i18n/useI18n'
import { useMcpServers } from '../hooks/useMcpServers'

type Props = {
  selected: string[]
  onToggle: (mcpId: string) => void
}

/**
 * Quais MCPs este agente recebe. Os marcados "em todo agente" aparecem ligados
 * e fixos. Sem MCP cadastrado e sem escolha guardada, não ocupa espaço.
 */
export function McpPicker({ selected, onToggle }: Props) {
  const { t } = useI18n()
  const { servers, error } = useMcpServers()
  const known = new Set(servers.map((server) => server.id))
  const missing = selected.filter((id) => !known.has(id))

  if (servers.length === 0 && selected.length === 0 && !error) return null

  return (
    <fieldset className="mb-3">
      <legend className="felixo-field-label">{t('blocos.mcp.doAgente')}</legend>
      <div className="mt-1 max-h-40 space-y-1 overflow-auto rounded-sm border border-white/10 p-2">
        {servers.map((server) => (
          <label key={server.id} className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              checked={server.emTodoAgente || selected.includes(server.id)}
              disabled={server.emTodoAgente}
              onChange={() => onToggle(server.id)}
              className="mt-0.5"
            />
            <span>
              {server.nome}
              {server.emTodoAgente && <span className="text-zinc-500"> · {t('blocos.mcp.todoAgente')}</span>}
            </span>
          </label>
        ))}
        {missing.map((id) => (
          <label key={id} className="flex items-start gap-2 text-xs text-zinc-500">
            <input type="checkbox" checked onChange={() => onToggle(id)} className="mt-0.5" />
            <span>{id} · {t('blocos.mcp.naoCadastrado')}</span>
          </label>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-zinc-500">
        No login do sistema, o Codex e o Gemini também leem os MCPs gravados na configuração da CLI (os marcados em “Também gravar nas CLIs do sistema” e os que você mesmo pôs lá).
      </p>
      {error && (
        <p role="alert" className="mt-1 text-[11px] text-red-300">
          {error}
        </p>
      )}
    </fieldset>
  )
}
