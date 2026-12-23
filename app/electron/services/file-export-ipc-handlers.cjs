const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const fs = require('fs/promises')
const path = require('path')
const { appText } = require('../core/app-locale.cjs')
const { buildXlsx } = require('../core/xlsx-writer.cjs')

// Tetos da tabela que vem da tela: acima do que o bloco Tarefas Notion carrega (20.000 linhas).
const MAX_XLSX_ROWS = 100_000
const MAX_XLSX_COLUMNS = 500
const MAX_XLSX_CHARS = 50_000_000

/**
 * @param {Function|object} getMainWindow
 * @param {{ saveDialog?: Pick<import('electron').Dialog, 'showSaveDialog'>, folderDialog?: Pick<import('electron').Dialog, 'showOpenDialog'> }} [options] - só a automação troca os diálogos nativos
 */
function registerFileExportIpcHandlers(getMainWindow, { saveDialog = dialog, folderDialog = dialog } = {}) {
  // O "Salvar como" dos dois formatos: nada é gravado sem a pessoa escolher o destino no diálogo.
  async function saveWithDialog(params, filters, write) {
    const defaultPath = textDefaultPath(params, () => app.getPath('downloads'))
    const win =
      BrowserWindow.getFocusedWindow() ??
      (typeof getMainWindow === 'function' ? getMainWindow() : getMainWindow)
    const dialogOptions = {
      defaultPath,
      filters,
    }
    const result = win && !win.isDestroyed()
      ? await saveDialog.showSaveDialog(win, dialogOptions)
      : await saveDialog.showSaveDialog(dialogOptions)

    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true }
    }

    try {
      const extra = await write(result.filePath)

      return { ok: true, filePath: result.filePath, ...extra }
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : 'Falha ao salvar arquivo exportado.',
      }
    }
  }

  ipcMain.handle('files:save-text', async (_event, params) => {
    const content = typeof params?.content === 'string' ? params.content : null

    if (content === null) {
      return { ok: false, message: 'Conteudo invalido para exportacao.' }
    }

    return saveWithDialog(params, normalizeFilters(params?.filters), (filePath) =>
      fs.writeFile(filePath, content, 'utf8'),
    )
  })

  // Planilha .xlsx montada aqui a partir de cabeçalhos e linhas (o bloco Tarefas Notion).
  ipcMain.handle('files:save-xlsx', async (_event, params) => {
    if (!isValidTable(params)) {
      return { ok: false, message: appText('Tabela inválida ou grande demais para exportar.', 'Invalid or oversized table to export.') }
    }

    return saveWithDialog(params, [{ name: 'Excel', extensions: ['xlsx'] }], async (filePath) => {
      const { buffer, truncatedCells } = buildXlsx({
        sheetName: typeof params.sheetName === 'string' ? params.sheetName : '',
        fallbackSheetName: appText('Planilha', 'Sheet'),
        headers: params.headers,
        rows: params.rows,
      })
      await fs.writeFile(filePath, buffer)
      return { truncatedCells }
    })
  })

  // Vários arquivos de texto numa pasta que a pessoa escolhe (um .md por prompt).
  ipcMain.handle('files:save-text-folder', async (_event, params) => {
    const files = normalizeFolderFiles(params?.files)
    if (!files) {
      return { ok: false, message: 'Arquivos invalidos para exportacao.' }
    }

    const win =
      BrowserWindow.getFocusedWindow() ??
      (typeof getMainWindow === 'function' ? getMainWindow() : getMainWindow)
    const dialogOptions = {
      title: 'Escolha a pasta para salvar os arquivos',
      properties: ['openDirectory', 'createDirectory'],
    }
    const result = win && !win.isDestroyed()
      ? await folderDialog.showOpenDialog(win, dialogOptions)
      : await folderDialog.showOpenDialog(dialogOptions)

    if (result.canceled || !result.filePaths?.[0]) {
      return { ok: false, canceled: true }
    }

    try {
      return await writeTextFilesToFolder(result.filePaths[0], files)
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : 'Falha ao salvar arquivos exportados.',
      }
    }
  })
}

/**
 * O nome que o "Salvar como" sugere. Sem pasta, o Windows e o macOS abrem em
 * Documentos; quem pede `inDownloads` (a exportação da conversa) começa em
 * Downloads, como todo download do app.
 *
 * @param {{ defaultPath?: unknown, inDownloads?: unknown } | undefined} params
 * @param {() => string} getDownloadsDir
 */
function textDefaultPath(params, getDownloadsDir) {
  const name =
    typeof params?.defaultPath === 'string' && params.defaultPath.trim()
      ? params.defaultPath.trim()
      : 'felixo-export.txt'
  return params?.inDownloads === true ? path.join(getDownloadsDir(), path.basename(name)) : name
}

function normalizeFolderFiles(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return null
  }

  const files = value.map((file) =>
    typeof file?.name === 'string' && typeof file?.content === 'string'
      ? { name: file.name, content: file.content }
      : null,
  )

  return files.every(Boolean) ? files : null
}

// Nunca sobrescreve: se o nome ja existe na pasta, grava `nome-2.ext`, `nome-3.ext`...
// O nome vem do renderer, entao so o ultimo trecho conta (sem `..` nem separador).
async function writeTextFilesToFolder(folderPath, files) {
  const saved = []

  for (const file of files) {
    const baseName = path
      .basename(file.name.replace(/\\/g, '/'))
      .replace(/[<>:"|?*\u0000-\u001f]/g, '-')
      .replace(/^\.+/, '')
      .trim() || 'felixo-export.md'
    const extension = path.extname(baseName)
    const stem = baseName.slice(0, baseName.length - extension.length)

    for (let attempt = 1; ; attempt += 1) {
      const fileName = attempt === 1 ? baseName : `${stem}-${attempt}${extension}`
      try {
        await fs.writeFile(path.join(folderPath, fileName), file.content, {
          encoding: 'utf8',
          flag: 'wx',
        })
        saved.push(fileName)
        break
      } catch (error) {
        if (error?.code !== 'EEXIST') {
          throw error
        }
      }
    }
  }

  return { ok: true, folderPath, fileNames: saved }
}

/** Cabeçalhos em texto, linhas do mesmo tamanho com texto ou número, dentro dos tetos. */
function isValidTable(params) {
  const { headers, rows } = params ?? {}
  if (!Array.isArray(headers) || headers.length === 0 || headers.length > MAX_XLSX_COLUMNS) return false
  if (!headers.every((header) => typeof header === 'string')) return false
  if (!Array.isArray(rows) || rows.length > MAX_XLSX_ROWS) return false

  let size = 0
  return [headers, ...rows].every(
    (row) =>
      Array.isArray(row) &&
      row.length === headers.length &&
      row.every((cell) => {
        if (typeof cell !== 'string' && !Number.isFinite(cell)) return false
        size += String(cell).length + 1
        return size <= MAX_XLSX_CHARS
      }),
  )
}

function normalizeFilters(value) {
  if (!Array.isArray(value)) {
    return [{ name: 'Texto', extensions: ['txt'] }]
  }

  const filters = value
    .map((filter) => {
      const name =
        typeof filter?.name === 'string' && filter.name.trim()
          ? filter.name.trim()
          : null
      const extensions = Array.isArray(filter?.extensions)
        ? filter.extensions
            .filter((extension) => typeof extension === 'string')
            .map((extension) => extension.trim().replace(/^\./, ''))
            .filter(Boolean)
        : []

      if (!name || extensions.length === 0) {
        return null
      }

      return { name, extensions }
    })
    .filter(Boolean)

  return filters.length > 0 ? filters : [{ name: 'Texto', extensions: ['txt'] }]
}

module.exports = {
  MAX_XLSX_ROWS,
  registerFileExportIpcHandlers,
  textDefaultPath,
  writeTextFilesToFolder,
}
