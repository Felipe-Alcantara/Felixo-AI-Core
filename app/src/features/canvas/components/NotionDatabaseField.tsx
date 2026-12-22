import { useEffect, useState } from 'react'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import type { NotionConnection, NotionDatabase } from '../../shared/types/notion'
import { keepIfListed } from '../services/notion-tasks-selection'
import { decodeNotionChoice, describeNotionDatabase, encodeNotionChoice } from '../services/preset-launch'

export type NotionChoice = { description: string; connectionId: string } | null

type Props = {
  id: string
  label: string
  /** `conexão::database` (`encodeNotionChoice`). */
  value: string
  onChange: (value: string, choice: NotionChoice) => void
}

/**
 * Entrada `notion` do diálogo de abertura: as mesmas conexões e databases do
 * painel Tarefas Notion. Sem conexão, diz onde configurar em vez de abrir o
 * agente sem credencial.
 */
export function NotionDatabaseField({ id, label, value, onChange }: Props) {
  const [connections, setConnections] = useState<NotionConnection[]>()
  // A lista guarda de qual conexão veio: trocar de conexão não pode casar com o database da anterior.
  const [loaded, setLoaded] = useState<{ connectionId: string; databases: NotionDatabase[] }>()
  const [error, setError] = useState<string>()
  const { connectionId, dataSourceId } = decodeNotionChoice(value)

  useEffect(() => {
    let alive = true
    void (async () => {
      const result = await window.felixo?.notion?.listConnections()
      if (!alive) return
      if (!result?.ok) {
        setError(result?.message || 'Não foi possível carregar as conexões do Notion.')
        setConnections([])
        return
      }
      setConnections((result.connections ?? []).filter((connection) => connection.hasToken))
    })()
    return () => {
      alive = false
    }
  }, [])

  const chosenConnection = connections ? keepIfListed(connectionId, connections) : ''
  useEffect(() => {
    if (!chosenConnection) return
    let alive = true
    void (async () => {
      const result = await window.felixo?.notion?.listDatabases({ connectionId: chosenConnection })
      if (!alive) return
      if (!result?.ok) {
        setError(result?.message || 'Não foi possível listar os databases dessa conexão.')
        setLoaded({ connectionId: chosenConnection, databases: [] })
        return
      }
      setError(undefined)
      setLoaded({ connectionId: chosenConnection, databases: result.databases ?? [] })
    })()
    return () => {
      alive = false
    }
  }, [chosenConnection])

  const databases = loaded?.connectionId === chosenConnection ? loaded.databases : undefined
  // Lista nova: a escolha gravada só vale se ainda existe; senão a primeira, como no painel.
  const chosenDatabase = databases ? keepIfListed(dataSourceId, databases) : ''
  useEffect(() => {
    const connection = connections?.find((item) => item.id === chosenConnection)
    const database = databases?.find((item) => item.id === chosenDatabase)
    const next = encodeNotionChoice(chosenConnection, chosenDatabase)
    if (!connection || !database) return
    onChange(next, {
      connectionId: connection.id,
      description: describeNotionDatabase({ connectionLabel: connection.label, name: database.name, databaseId: database.databaseId, dataSourceId: database.id }),
    })
    // Só quando a escolha efetiva muda: `onChange` é uma função nova a cada render do diálogo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosenConnection, chosenDatabase, connections, databases])

  if (connections && connections.length === 0) {
    return (
      <p id={id} role="alert" className="text-xs text-theme-error">
        {error ?? 'Nenhuma conexão do Notion com token. Configure uma no painel Tarefas Notion e abra de novo.'}
      </p>
    )
  }
  return (
    <div className="space-y-2">
      <FelixoSelect
        id={id}
        value={chosenConnection}
        // Escolher de novo o mesmo não muda o efeito abaixo: avisar aqui apagaria a escolha para sempre.
        onChange={(next) => next !== chosenConnection && onChange(encodeNotionChoice(next, ''), null)}
        options={(connections ?? []).map((connection) => ({ value: connection.id, label: connection.label }))}
        menuLabel={`${label}: conexão`}
        aria-label={`${label}: conexão`}
        disabled={!connections}
      />
      <FelixoSelect
        value={chosenDatabase}
        onChange={(next) => next !== chosenDatabase && onChange(encodeNotionChoice(chosenConnection, next), null)}
        options={(databases ?? []).map((database) => ({ value: database.id, label: database.name }))}
        menuLabel={`${label}: database`}
        aria-label={`${label}: database`}
        disabled={!databases || databases.length === 0}
      />
      {!connections || (chosenConnection && !databases) ? <p className="text-[11px] text-zinc-400">Carregando do Notion…</p> : null}
      {databases && databases.length === 0 && <p className="text-xs text-theme-error">{error ?? 'Essa conexão não tem database compartilhado com a integração.'}</p>}
    </div>
  )
}
