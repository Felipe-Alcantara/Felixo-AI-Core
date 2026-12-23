'use strict'

/**
 * @module xlsx-writer
 * Um .xlsx mínimo (OOXML, uma planilha) feito com o zlib do Node, sem dependência: primeira linha em negrito e
 * congelada, texto como inline string (um "=..." nunca vira fórmula) e número como número.
 */

const zlib = require('node:zlib')

/** Teto do Excel por célula. */
const MAX_CELL_CHARS = 32_767
const MAX_SHEET_NAME_CHARS = 31

// O que o XML 1.0 não aceita: controles (menos tab e quebra de linha), substituto sem par e não-caracteres.
const INVALID_XML = /(?![\t\n\r])[\p{Cc}\p{Cs}\p{Noncharacter_Code_Point}]/gu

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE_NS = 'http://schemas.openxmlformats.org/package/2006'

const STYLES =
  `<styleSheet xmlns="${MAIN_NS}">` +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  // O Excel exige os dois preenchimentos padrão, mesmo sem ninguém usar.
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>'

const cleanText = (value) => String(value).replace(/\r\n?/g, '\n').replace(INVALID_XML, '')

/** Corta em `limit` unidades sem partir um emoji no meio. */
function cut(text, limit) {
  if (text.length <= limit) return text
  return text.slice(0, limit).replace(/\p{Cs}$/u, '')
}

const escapeXml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Nome de aba que o Excel aceita: até 31 caracteres, sem []:*?/\ nem apóstrofo na ponta. */
function sheetName(name, fallback) {
  const clean = cleanText(name ?? '').replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim()
  const short = cut(clean, MAX_SHEET_NAME_CHARS).replace(/^'+|'+$/g, '').trim()
  // "History" é reservado pelo Excel.
  return short && short.toLowerCase() !== 'history' ? short : fallback
}

/** 0 → A, 25 → Z, 26 → AA. */
function columnName(index) {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  }
  return name
}

function zip(files) {
  const locals = []
  const directory = []
  let offset = 0
  for (const [path, content] of files) {
    const name = Buffer.from(path, 'utf8')
    const data = Buffer.from(content, 'utf8')
    const packed = zlib.deflateRawSync(data)
    // Campos comuns ao cabeçalho local e ao diretório: versão 2.0, deflate, data fixa de 01/01/1980.
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0)
    common.writeUInt16LE(8, 4)
    common.writeUInt16LE(0x21, 8)
    common.writeUInt32LE(zlib.crc32(data), 10)
    common.writeUInt32LE(packed.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(name.length, 22)

    const local = Buffer.alloc(4)
    local.writeUInt32LE(0x04034b50)
    locals.push(local, common, name, packed)

    const entry = Buffer.alloc(6)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(20, 4)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(offset, 10)
    directory.push(entry, common, tail, name)

    offset += local.length + common.length + name.length + packed.length
  }
  const central = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, central, end])
}

/**
 * @param {{ sheetName?: string, fallbackSheetName?: string, headers: string[], rows: Array<Array<string | number>> }} table
 * @returns {{ buffer: Buffer, truncatedCells: number }} `truncatedCells`: quantas passavam do teto do Excel
 */
function buildXlsx({ sheetName: name, fallbackSheetName = 'Planilha', headers, rows }) {
  let truncatedCells = 0

  const cell = (value, column, row, style) => {
    const ref = `${columnName(column)}${row}`
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`
    const full = cleanText(value)
    if (!full) return ''
    const text = cut(full, MAX_CELL_CHARS)
    if (text.length < full.length) truncatedCells += 1
    // O Excel lê "_x0041_" como escape; o sublinhado escapado mantém o texto literal.
    const literal = text.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
    return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(literal)}</t></is></c>`
  }

  const sheetRows = [headers, ...rows].map((values, index) => {
    const style = index === 0 ? ' s="1"' : ''
    return `<row r="${index + 1}">${values.map((value, column) => cell(value, column, index + 1, style)).join('')}</row>`
  })

  const worksheet =
    `<worksheet xmlns="${MAIN_NS}">` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
    `<sheetData>${sheetRows.join('')}</sheetData></worksheet>`

  const workbook =
    `<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><sheets>` +
    `<sheet name="${escapeXml(sheetName(name, fallbackSheetName))}" sheetId="1" r:id="rId1"/></sheets></workbook>`

  const contentType = (part, type) =>
    `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`
  const relationships = (entries) =>
    `<Relationships xmlns="${PACKAGE_NS}/relationships">${entries
      .map(([type, target], index) => `<Relationship Id="rId${index + 1}" Type="${REL_NS}/${type}" Target="${target}"/>`)
      .join('')}</Relationships>`

  const files = [
    [
      '[Content_Types].xml',
      `<Types xmlns="${PACKAGE_NS}/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        contentType('xl/workbook.xml', 'sheet.main') +
        contentType('xl/worksheets/sheet1.xml', 'worksheet') +
        contentType('xl/styles.xml', 'styles') +
        '</Types>',
    ],
    ['_rels/.rels', relationships([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', workbook],
    ['xl/_rels/workbook.xml.rels', relationships([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml']])],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', worksheet],
  ].map(([path, xml]) => [path, XML_HEADER + xml])

  return { buffer: zip(files), truncatedCells }
}

module.exports = { MAX_CELL_CHARS, buildXlsx, columnName, sheetName }
