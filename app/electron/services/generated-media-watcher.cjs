'use strict'

const fs = require('node:fs')
const path = require('node:path')

const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { idDoNo } = require('./canvas-agent-send.cjs')
const { mediaMimeTypeFromFileName } = require('./media-mime-types.cjs')

/** O arquivo precisa ficar este tempo sem mudar: um download pela metade não vira bloco. */
const SETTLE_MS = 1500
/** Id de bloco que pode virar nome de pasta: nada de separador, `.` ou `..`. */
const NODE_ID_PATTERN = /^[\w-][\w.-]*$/
/** Recibo que o `openia mcp` grava depois da imagem. */
const RECEIPT_PATTERN = /^openia-image-[\w.-]+\.json$/

/**
 * Pasta vigiada dos áudios, vídeos e imagens gerados por agentes: `<root>/<id do bloco>/arquivo`.
 * Cada terminal do canvas recebe a sua em FELIXO_MEDIA_DIR; o que aparecer ali e parar de
 * mudar é avisado uma vez, para virar um bloco temporário ao lado daquele agente. Imagem só entra
 * com o recibo do Openia, que traz modelo e custo; lido, o recibo é apagado.
 *
 * @param {object} deps
 * @param {string} deps.root
 * @param {(artifact: object) => void} deps.notify
 * @param {(folder: string, name: string) => Promise<object[]>} [deps.readReceipt]
 * @param {number} [deps.settleMs]
 */
function createGeneratedMediaWatcher({ root, notify, readReceipt = async () => [], settleMs = SETTLE_MS }) {
  /** Já avisados, ou que já estavam lá quando o app abriu. */
  const announced = new Set()
  /** caminho -> "tamanho:mtime" da última olhada. */
  const waiting = new Map()
  const reading = new Set()
  let timer = null
  let watcher = null

  /** A pasta do terminal `canvas:<id>`, já criada; `''` para o que não é bloco do canvas. */
  function folderFor(sessionId) {
    const nodeId = idDoNo(sessionId)
    if (!NODE_ID_PATTERN.test(nodeId)) return ''
    const folder = path.join(root, nodeId)
    try {
      fs.mkdirSync(folder, { recursive: true })
    } catch {
      return ''
    }
    return folder
  }

  function listFiles() {
    const found = []
    for (const folder of readEntries(root)) {
      if (!folder.isDirectory()) continue
      for (const item of readEntries(path.join(root, folder.name))) {
        // Só arquivo comum: um link simbólico levaria o bloco para fora da pasta.
        if (item.isFile() && mediaMimeTypeFromFileName(item.name)) {
          found.push({ filePath: path.join(root, folder.name, item.name), nodeId: folder.name, name: item.name })
        }
      }
    }
    return found
  }

  async function receive(folder, name, agentNodeId) {
    const receiptPath = path.join(folder, name)
    if (reading.has(receiptPath)) return
    reading.add(receiptPath)
    try {
      for (const artifact of await readReceipt(folder, name)) notify({ ...artifact, agentNodeId })
    } catch {
      // Recibo ilegível: a imagem continua na pasta, para o agente.
    } finally {
      await fs.promises.rm(receiptPath, { force: true }).catch(() => {})
      reading.delete(receiptPath)
    }
  }

  function scan() {
    timer = null
    for (const folder of readEntries(root)) {
      if (!folder.isDirectory()) continue
      const folderPath = path.join(root, folder.name)
      for (const item of readEntries(folderPath)) {
        if (item.isFile() && RECEIPT_PATTERN.test(item.name)) void receive(folderPath, item.name, folder.name)
      }
    }
    const files = listFiles()
    const present = new Set(files.map((file) => file.filePath))
    // Apagado (bloco removido): o mesmo nome pode voltar a aparecer.
    for (const filePath of announced) if (!present.has(filePath)) announced.delete(filePath)
    for (const filePath of waiting.keys()) if (!present.has(filePath)) waiting.delete(filePath)

    for (const { filePath, nodeId, name } of files) {
      if (announced.has(filePath)) continue
      try {
        const stats = fs.statSync(filePath)
        if (!stats.size) continue // a primeira escrita no arquivo acorda o vigia de novo
        const stamp = `${stats.size}:${stats.mtimeMs}`
        if (waiting.get(filePath) !== stamp) {
          waiting.set(filePath, stamp)
          schedule()
          continue
        }
        waiting.delete(filePath)
        announced.add(filePath)
        notify({
          kind: 'generated-media',
          path: fs.realpathSync(filePath),
          name,
          mimeType: mediaMimeTypeFromFileName(name),
          size: stats.size,
          agentNodeId: nodeId,
        })
      } catch {
        // Sumiu entre listar e ler: a próxima olhada resolve.
      }
    }
  }

  // Sem adiar o que já está marcado: um arquivo que não para de crescer não segura os outros.
  function schedule() {
    timer ??= setTimeout(scan, settleMs)
  }

  function start() {
    // Terminal que não gerou nada não deixa pasta para sempre; `rmdir` só apaga pasta vazia.
    for (const folder of readEntries(root)) {
      try {
        fs.rmdirSync(path.join(root, folder.name))
      } catch {
        // Tem arquivo dentro: fica.
      }
    }
    for (const file of listFiles()) announced.add(file.filePath)
    watcher = observeAgentRequests(root, schedule, { recursive: true })
    // No macOS o `fs.watch` volta antes de o FSEvents começar a avisar, e o que é escrito nesse
    // intervalo não gera evento: esta olhada pega.
    schedule()
  }

  function dispose() {
    watcher?.close()
    clearTimeout(timer)
    timer = null
  }

  return { root, folderFor, start, dispose }
}

function readEntries(directory) {
  try {
    return fs.readdirSync(directory, { withFileTypes: true })
  } catch {
    return []
  }
}

module.exports = { createGeneratedMediaWatcher }
