import { describe, expect, it } from 'vitest'
import type { NotionSchemaProperty, NotionTask } from '../../shared/types/notion'
import { buildExportTable, exportFileName, toCsv, toMarkdown } from './notion-table-export'

const BOM = String.fromCharCode(0xfeff)

const task = (patch: Partial<NotionTask>): NotionTask => ({
  id: 't',
  title: 'Task',
  completed: false,
  status: '',
  dueDate: '',
  priority: '',
  text: '',
  url: '',
  archived: false,
  createdAt: '',
  updatedAt: '',
  fields: {},
  ...patch,
})

const schema = {
  Nome: { id: 't', name: 'Nome', type: 'title' },
  Status: { id: 's', name: 'Status', type: 'status' },
  Horas: { id: 'h', name: 'Horas', type: 'number' },
  Tags: { id: 'g', name: 'Tags', type: 'multi_select' },
  Ligada: { id: 'r', name: 'Ligada', type: 'relation' },
} as unknown as Record<string, NotionSchemaProperty>

describe('tabela exportada do bloco Tarefas Notion', () => {
  it('traz os cabeçalhos e o texto de célula da tela, nas colunas escolhidas e na ordem delas', () => {
    const table = buildExportTable(
      [
        task({ title: 'Ação 🚀', status: 'Entrada', priority: 'Alta', dueDate: '2026-01-15', fields: { Horas: 2.5, Tags: ['a', 'b'], Ligada: ['x', 'y'] } }),
        task({ title: '=1+1', completed: true, fields: { Horas: null, Tags: [] } }),
      ],
      schema,
      ['Tags', 'Horas', 'Ligada'],
      true,
    )
    expect(table).toEqual({
      headers: ['Concluída', 'Tarefa', 'Estado', 'Prioridade', 'Prazo', 'Tags', 'Horas', 'Ligada'],
      rows: [
        ['Não', 'Ação 🚀', 'Entrada', 'Alta', '15/01/2026', 'a, b', 2.5, '2 relações'],
        ['Sim', '=1+1', 'Concluída', '', '', '', '', ''],
      ],
    })
  })

  it('sem papéis de tarefa, só o nome e as colunas escolhidas', () => {
    expect(buildExportTable([task({ title: 'Linha' })], schema, [], false)).toEqual({ headers: ['Nome'], rows: [['Linha']] })
  })

  it('CSV: BOM, vírgula, CRLF e aspas da RFC 4180, sem mexer no resto', () => {
    const csv = toCsv({
      headers: ['a,b', 'c'],
      rows: [['diz "oi"', 'linha 1\nlinha 2'], ['=SOMA(A1)', ''], [-3, 'ção 🚀 |']],
    })
    expect(csv).toBe(`${BOM}"a,b",c\r\n"diz ""oi""","linha 1\nlinha 2"\r\n=SOMA(A1),\r\n-3,ção 🚀 |\r\n`)
  })

  it('Markdown: escapa "|" e a barra, e a quebra de linha vira <br>', () => {
    expect(toMarkdown({ headers: ['a|b', 'n'], rows: [['x\r\ny\nz\\|', 7], ['', 'é 🚀']] })).toBe(
      '| a\\|b | n |\n| --- | --- |\n| x<br>y<br>z\\\\\\| | 7 |\n|  | é 🚀 |\n',
    )
  })

  it('nome do arquivo: nome da database ou da visão e a data local, sem o que o Windows recusa', () => {
    const at = new Date(2026, 0, 5, 23, 59)
    expect(exportFileName('Tarefas: Core/App? "v2" <x>|*.', 'csv', at)).toBe('Tarefas Core App v2 x 2026-01-05.csv')
    expect(exportFileName('  ..\u0007  ', 'md', at)).toBe('notion 2026-01-05.md')
    expect(exportFileName(`${'a'.repeat(79)}🚀bc`, 'xlsx', at)).toBe(`${'a'.repeat(79)}🚀 2026-01-05.xlsx`)
  })
})
