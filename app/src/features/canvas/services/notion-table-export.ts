// Exportação da tabela do bloco Tarefas Notion: monta o que está na tela (mesmas
// colunas, mesmos cabeçalhos, mesmo texto de célula) e escreve CSV e Markdown.
// O .xlsx é montado no processo principal (electron/core/xlsx-writer.cjs) a
// partir da mesma tabela. Tudo puro, para ter teste.

import { translate } from '../../i18n/i18n-store'
import type { NotionSchemaProperty, NotionTask } from '../../shared/types/notion'
import { formatShortDate } from './notion-date'
import { formatPropertyValue } from './notion-table-view'

export type ExportCell = string | number
export type ExportTable = { headers: string[]; rows: ExportCell[][] }

/** O estado da tarefa como a coluna Estado o escreve. */
export function statusText(task: NotionTask): string {
  return task.status || translate(task.completed ? 'notion.concluida' : 'notion.semEstado')
}

/**
 * A tabela como está na tela: `tasks` já filtradas e ordenadas, `columns` na
 * ordem escolhida. O "—" que a tela usa para vazio sai como célula vazia.
 */
export function buildExportTable(
  tasks: NotionTask[],
  schema: Record<string, NotionSchemaProperty>,
  columns: string[],
  taskMode: boolean,
): ExportTable {
  const fixed = taskMode
    ? [
        translate('notion.concluida'),
        translate('notion.coluna.tarefa'),
        translate('notion.coluna.estado'),
        translate('notion.coluna.prioridade'),
        translate('notion.coluna.prazo'),
      ]
    : [translate('notion.coluna.nome')]
  return {
    headers: [...fixed, ...columns],
    rows: tasks.map((task) => [
      ...(taskMode
        ? [formatPropertyValue(task.completed), task.title, statusText(task), task.priority, task.dueDate ? formatShortDate(task.dueDate) : '']
        : [task.title]),
      ...columns.map((name) => {
        const value = task.fields?.[name]
        const type = schema[name]?.type
        // Só propriedade número vai como número (o Excel soma); o resto é o texto da célula.
        return type === 'number' && typeof value === 'number' ? value : formatPropertyValue(value, type)
      }),
    ]),
  }
}

/** RFC 4180: vírgula, CRLF e aspas só onde precisa. O BOM faz o Excel ler os acentos. */
export function toCsv({ headers, rows }: ExportTable): string {
  const field = (value: ExportCell) => {
    const text = String(value)
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return String.fromCharCode(0xfeff) + [headers, ...rows].map((row) => `${row.map(field).join(',')}\r\n`).join('')
}

export function toMarkdown({ headers, rows }: ExportTable): string {
  const cell = (value: ExportCell) =>
    String(value).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r\n|\r|\n/g, '<br>')
  const line = (row: ExportCell[]) => `| ${row.map(cell).join(' | ')} |\n`
  return [headers, headers.map(() => '---'), ...rows].map(line).join('')
}

/** `<database ou visão> <data local>.<extensão>`, sem caractere que o Windows recusa em nome de arquivo. */
export function exportFileName(name: string, extension: string, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const clean = name.replace(/[<>:"/\\|?*\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '')
  const base = Array.from(clean).slice(0, 80).join('').replace(/[. ]+$/, '') || 'notion'
  return `${base} ${date}.${extension}`
}
