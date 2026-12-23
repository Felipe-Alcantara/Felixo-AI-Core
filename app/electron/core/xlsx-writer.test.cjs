require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const test = require('node:test')
const zlib = require('node:zlib')
const { JSDOM } = require('jsdom')
const { MAX_CELL_CHARS, buildXlsx, columnName, sheetName } = require('./xlsx-writer.cjs')

/** Lê o zip pelo diretório central, conferindo cabeçalho local, tamanhos e CRC de cada parte. */
function unzip(buffer) {
  const end = buffer.length - 22
  assert.equal(buffer.readUInt32LE(end), 0x06054b50)
  let at = buffer.readUInt32LE(end + 16)
  const parts = {}
  for (let index = 0; index < buffer.readUInt16LE(end + 10); index += 1) {
    assert.equal(buffer.readUInt32LE(at), 0x02014b50)
    const nameLength = buffer.readUInt16LE(at + 28)
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength)
    const local = buffer.readUInt32LE(at + 42)
    assert.equal(buffer.readUInt32LE(local), 0x04034b50)
    assert.deepEqual(buffer.subarray(local + 4, local + 30), buffer.subarray(at + 6, at + 32))
    const start = local + 30 + nameLength
    const data = zlib.inflateRawSync(buffer.subarray(start, start + buffer.readUInt32LE(at + 20)))
    assert.equal(data.length, buffer.readUInt32LE(at + 24), name)
    assert.equal(zlib.crc32(data), buffer.readUInt32LE(at + 16), name)
    parts[name] = data.toString('utf8')
    at += 46 + nameLength
  }
  assert.equal(at, end)
  return parts
}

const parse = (xml) => new JSDOM(xml, { contentType: 'application/xml' }).window.document

/** A planilha de volta: `[[texto ou número]]`, célula ausente como `undefined`. */
function readSheet(parts) {
  return [...parse(parts['xl/worksheets/sheet1.xml']).getElementsByTagName('row')].map((row) => {
    const values = {}
    for (const cell of row.getElementsByTagName('c')) {
      const inline = cell.getAttribute('t') === 'inlineStr'
      values[cell.getAttribute('r').replace(/\d+$/, '')] = inline ? cell.textContent : Number(cell.textContent)
    }
    return values
  })
}

test('o zip tem as partes do OOXML, CRC certo e XML bem formado', () => {
  const { buffer, truncatedCells } = buildXlsx({ sheetName: 'Tarefas', headers: ['Nome', 'Horas'], rows: [['a', 1]] })
  const parts = unzip(buffer)

  assert.equal(truncatedCells, 0)
  assert.deepEqual(Object.keys(parts), [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/worksheets/sheet1.xml',
  ])
  for (const xml of Object.values(parts)) parse(xml)
  assert.equal(parse(parts['xl/workbook.xml']).getElementsByTagName('sheet')[0].getAttribute('name'), 'Tarefas')
  assert.match(parts['xl/worksheets/sheet1.xml'], /<pane ySplit="1"[^>]*state="frozen"/)
  // Cabeçalho no estilo 1 (negrito); o corpo, no padrão.
  assert.match(parts['xl/worksheets/sheet1.xml'], /<c r="A1" s="1"/)
  assert.match(parts['xl/worksheets/sheet1.xml'], /<c r="A2" t="inlineStr">/)
  assert.match(parts['xl/styles.xml'], /<font><b\/>/)
})

test('texto volta igual, número é número e "=..." não vira fórmula', () => {
  const rows = [
    ['vírgula, "aspas" <tag> & | ção 🚀', 12.5],
    ['linha 1\r\nlinha 2', -3],
    ['=SOMA(A1)', 0],
    ['', '007'],
    ['  com espaços  ', '_x0041_'],
  ]
  const sheet = unzip(buildXlsx({ headers: ['Texto', 'Valor'], rows }).buffer)['xl/worksheets/sheet1.xml']
  const read = readSheet({ 'xl/worksheets/sheet1.xml': sheet })

  assert.deepEqual(read.slice(1), [
    { A: 'vírgula, "aspas" <tag> & | ção 🚀', B: 12.5 },
    { A: 'linha 1\nlinha 2', B: -3 },
    { A: '=SOMA(A1)', B: 0 },
    { B: '007' },
    { A: '  com espaços  ', B: '_x005F_x0041_' },
  ])
  assert.doesNotMatch(sheet, /<f>/)
})

test('tira o que o XML não aceita e corta no teto do Excel, contando as células cortadas', () => {
  const dirty = `a${String.fromCharCode(0, 7, 0x1f, 0xfffe)}b${String.fromCharCode(0xd800)}c\t🚀`
  const long = 'x'.repeat(MAX_CELL_CHARS - 1) + '🚀'
  const exact = 'y'.repeat(MAX_CELL_CHARS)
  const { buffer, truncatedCells } = buildXlsx({ headers: ['a', 'b', 'c'], rows: [[dirty, long, exact]] })
  const [, row] = readSheet(unzip(buffer))

  assert.equal(row.A, 'abc\t🚀')
  // O emoji não cabia inteiro: sai, em vez de deixar metade dele.
  assert.equal(row.B, 'x'.repeat(MAX_CELL_CHARS - 1))
  assert.equal(row.C, exact)
  assert.equal(truncatedCells, 1)
})

test('nome de aba: sem caractere proibido, até 31, com reserva quando não sobra nada', () => {
  assert.equal(sheetName('a[b]:c*d?e/f\\g', 'Planilha'), 'a b c d e f g')
  assert.equal(sheetName("'aspas'", 'Planilha'), 'aspas')
  assert.equal(sheetName('n'.repeat(40), 'Planilha'), 'n'.repeat(31))
  assert.equal(sheetName(' []:* ', 'Planilha'), 'Planilha')
  assert.equal(sheetName('History', 'Planilha'), 'Planilha')
  assert.equal(sheetName(undefined, 'Planilha'), 'Planilha')
})

test('colunas depois de Z', () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA'])
})
