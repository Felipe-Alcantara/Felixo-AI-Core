import { useEffect, useState } from 'react'

export type ChaveDoNotion = { conexaoNotion: string; podeEscrever: boolean }

type Conexao = { id: string; label: string; hasToken: boolean }

/**
 * Entrada `notion` do catálogo: reaproveitar a chave de uma conexão do bloco Tarefas Notion. A tela
 * manda só o id; a chave sai do cofre no processo principal (`electron/services/mcp/notion-mcp.cjs`).
 */
export function NotionChaveMcp({ value, disabled, onChange }: { value: ChaveDoNotion; disabled: boolean; onChange: (chave: ChaveDoNotion) => void }) {
  const [conexoes, setConexoes] = useState<Conexao[]>([])

  useEffect(() => {
    let vivo = true
    void window.felixo?.notion?.listConnections().then(
      (result) => {
        const comChave = result?.ok ? (result.connections ?? []).filter((item) => item.hasToken) : []
        if (!vivo || comChave.length === 0) return
        setConexoes(comChave)
        // Quem já tem conexão começa por ela: é o caminho sem login nem chave nova.
        onChange({ conexaoNotion: comChave[0].id, podeEscrever: false })
      },
      // Sem a lista, resta colar a chave.
      () => {},
    )
    return () => {
      vivo = false
    }
  }, [onChange])

  if (conexoes.length === 0) return null

  return (
    <div className="felixo-settings-notice mt-4">
      <label className="felixo-field-label" htmlFor="mcp-notion-chave">Chave que os agentes vão usar</label>
      <select
        id="mcp-notion-chave"
        value={value.conexaoNotion}
        disabled={disabled}
        onChange={(event) => onChange({ conexaoNotion: event.target.value, podeEscrever: false })}
        className="felixo-control w-full text-xs"
      >
        {conexoes.map((conexao) => (
          <option key={conexao.id} value={conexao.id}>
            Usar a conexão “{conexao.label}” que você já tem
          </option>
        ))}
        <option value="">Colar outra chave (de preferência só de leitura)</option>
      </select>
      {value.conexaoNotion && (
        <label className="mt-2 flex items-start gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={value.podeEscrever}
            disabled={disabled}
            onChange={(event) => onChange({ ...value, podeEscrever: event.target.checked })}
            className="mt-0.5"
          />
          <span>
            Os agentes podem escrever no Notion com essa chave. Ela é a do bloco Tarefas, que cria e edita. Para os agentes só lerem, cole uma chave só de leitura.
          </span>
        </label>
      )}
    </div>
  )
}
