// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotionDatabaseField, type NotionChoice } from './NotionDatabaseField'

// O jsdom não tem scrollIntoView, que o seletor usa ao abrir.
Element.prototype.scrollIntoView ??= () => {}

afterEach(() => {
  cleanup()
  delete (window as { felixo?: unknown }).felixo
})

const conexao = { id: 'c1', label: 'Conta de teste', hasToken: true }
const database = (id: string, name: string) => ({ id, name, databaseId: `db-${id}` })

/** O diálogo de abertura em miniatura: guarda o valor e a escolha que o campo informa. */
function Abertura({ onChoice }: { onChoice: (choice: NotionChoice) => void }) {
  const [value, setValue] = useState('')
  return (
    <NotionDatabaseField
      id="campo"
      label="Database do Notion"
      value={value}
      onChange={(next, choice) => {
        setValue(next)
        onChoice(choice)
      }}
    />
  )
}

async function escolher(campo: string, opcao: string) {
  await act(async () => fireEvent.click(screen.getByRole('combobox', { name: campo })))
  await act(async () => fireEvent.click(screen.getByRole('option', { name: opcao })))
}

describe('NotionDatabaseField', () => {
  it('escolher de novo o que já estava escolhido não perde a escolha', async () => {
    window.felixo = {
      notion: {
        listConnections: vi.fn(async () => ({ ok: true, connections: [conexao] })),
        listDatabases: vi.fn(async () => ({ ok: true, databases: [database('a', 'Entradas'), database('b', 'Outro')] })),
      },
    } as unknown as typeof window.felixo
    let choice: NotionChoice = null
    render(<Abertura onChoice={(next) => (choice = next)} />)
    await act(async () => {})
    const escolhido = () => choice?.description ?? ''
    expect(escolhido()).toContain('Entradas')

    await escolher('Database do Notion: database', 'Entradas')
    expect(escolhido()).toContain('Entradas')
    await escolher('Database do Notion: conexão', 'Conta de teste')
    expect(escolhido()).toContain('Entradas')

    await escolher('Database do Notion: database', 'Outro')
    expect(escolhido()).toContain('Outro')
  })
})
