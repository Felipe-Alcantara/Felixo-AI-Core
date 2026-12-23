const { appText } = require('../core/app-locale.cjs')
const fs = require('fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { readClipboardImage } = require('./clipboard-image.cjs')
const {
  IMAGE_MIME_EXTENSIONS,
  imageMimeTypeFromFileName,
  normalizeImageMimeType,
} = require('./image-mime-types.cjs')

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
const CONTEXT_PICK_MODES = new Set(['files', 'directory'])
const IMAGE_PICK_FILTERS = [
  {
    name: 'Imagens',
    extensions: [...new Set([...IMAGE_MIME_EXTENSIONS.values(), 'jpeg'])],
  },
]

function registerFileAttachmentIpcHandlers(appPaths, options = {}) {
  const { ipcMain = require('electron').ipcMain } = options
  const attachmentDir =
    options.attachmentDir ||
    path.join(appPaths.userData, 'clipboard-attachments')
  const generatedImageDir =
    options.generatedImageDir ||
    path.join(appPaths.userData, 'generated-images')
  // Pasta vigiada do que os agentes geram (generated-media-watcher.cjs).
  const generatedMediaDir = path.join(appPaths.userData, 'generated-media')
  const authorizedImageDirs = [generatedImageDir, generatedMediaDir]
  const authorizedImagePaths = options.authorizedImagePaths || new Set()

  ipcMain.handle('files:pick-context', async (_event, params) =>
    pickContextAttachments(params, {
      authorizedImagePaths,
      getMainWindow: options.getMainWindow,
      showOpenDialog: options.showOpenDialog,
    }),
  )

  ipcMain.handle('files:save-attachment', async (_event, params) =>
    saveAttachment(params, attachmentDir),
  )
  ipcMain.handle('files:read-image-attachment', async (_event, params) =>
    readImageAttachment(params, {
      attachmentDir,
      authorizedImagePaths,
      authorizedImageDirs,
    }),
  )
  ipcMain.handle('files:pick-image', async () =>
    pickImageArtifact({
      authorizedImagePaths,
      getMainWindow: options.getMainWindow,
      showOpenDialog: options.showOpenDialog,
    }),
  )
  ipcMain.handle('files:open-image', async (_event, params) =>
    openImageArtifact(params, {
      attachmentDir,
      authorizedImagePaths,
      authorizedImageDirs,
      openPath: options.openPath,
    }),
  )
  ipcMain.handle('files:save-image-copy', async (_event, params) =>
    saveImageCopy(params, {
      attachmentDir,
      authorizedImagePaths,
      authorizedImageDirs,
      getMainWindow: options.getMainWindow,
      showSaveDialog: options.showSaveDialog,
    }),
  )
  ipcMain.handle('files:duplicate-image', async (_event, params) =>
    duplicateImage(params, {
      generatedImageDir,
      attachmentDir,
      authorizedImagePaths,
      authorizedImageDirs,
    }),
  )
  ipcMain.handle('files:remove-generated-image', async (_event, params) =>
    removeGeneratedImage(params, generatedImageDir, generatedMediaDir),
  )
  ipcMain.handle('files:save-clipboard-image', async () =>
    saveClipboardImage(attachmentDir, options),
  )
}

/**
 * Opens the native picker for arbitrary files or one complete directory.
 * The renderer receives metadata and an absolute path, never file contents.
 * Image paths selected here are recorded in the main process before being
 * returned, which makes the later preview read an explicit user grant.
 *
 * @param {object} params
 * @param {'files'|'directory'} params.mode
 * @param {object} options
 * @param {Set<string>} options.authorizedImagePaths
 * @param {Function} [options.getMainWindow]
 * @param {Function} [options.showOpenDialog] - Injectable for tests.
 */
async function pickContextAttachments(params, options = {}) {
  const mode = params?.mode

  if (!CONTEXT_PICK_MODES.has(mode)) {
    return { ok: false, message: appText('Modo de selecao de contexto invalido.', 'Invalid context selection mode.') }
  }

  const dialogOptions = {
    title:
      mode === 'directory'
        ? appText('Adicionar pasta ao contexto', 'Add folder to context')
        : appText('Adicionar arquivos ao contexto', 'Add files to context'),
    properties:
      mode === 'directory'
        ? ['openDirectory']
        : ['openFile', 'multiSelections'],
  }

  try {
    const result = await showContextOpenDialog(dialogOptions, options)

    if (result?.canceled || !Array.isArray(result?.filePaths)) {
      return { ok: true, canceled: true, attachments: [] }
    }

    const attachments = []

    for (const filePath of [...new Set(result.filePaths)]) {
      const attachment = await describePickedContextPath(
        filePath,
        options.authorizedImagePaths,
      )

      if (attachment) {
        attachments.push(attachment)
      }
    }

    if (result.filePaths.length > 0 && attachments.length === 0) {
      return {
        ok: false,
        message: appText('Nao foi possivel acessar os caminhos selecionados.', 'Could not access the selected paths.'),
      }
    }

    return { ok: true, canceled: false, attachments }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : appText('Falha ao abrir o seletor de contexto.', 'Could not open the context picker.'),
    }
  }
}

async function showContextOpenDialog(dialogOptions, options = {}) {
  if (typeof options.showOpenDialog === 'function') {
    return options.showOpenDialog(dialogOptions)
  }

  const { BrowserWindow, dialog } = require('electron')
  const focusedWindow = BrowserWindow.getFocusedWindow()
  const configuredWindow =
    typeof options.getMainWindow === 'function'
      ? options.getMainWindow()
      : undefined
  const window = focusedWindow || configuredWindow

  if (window && !window.isDestroyed()) {
    return dialog.showOpenDialog(window, dialogOptions)
  }

  return dialog.showOpenDialog(dialogOptions)
}

/**
 * Let the person explicitly grant one external image to a canvas image node.
 * This is intentionally separate from generated-image storage: a picked path
 * is an in-memory grant and must be picked again after a restart.
 */
async function pickImageArtifact(options = {}) {
  try {
    const result = await showContextOpenDialog(
      {
        title: appText('Abrir imagem no canvas', 'Open image on the canvas'),
        properties: ['openFile'],
        filters: IMAGE_PICK_FILTERS,
      },
      options,
    )

    if (
      result?.canceled ||
      !Array.isArray(result?.filePaths) ||
      result.filePaths.length === 0
    ) {
      return { ok: true, canceled: true }
    }

    const artifact = await describePickedImagePath(
      result.filePaths[0],
      options.authorizedImagePaths,
    )

    if (!artifact) {
      return {
        ok: false,
        message: appText('Selecione um arquivo de imagem suportado e menor que 25 MB.', 'Select a supported image file smaller than 25 MB.'),
      }
    }

    return { ok: true, canceled: false, ...artifact }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : appText('Falha ao abrir o seletor de imagens.', 'Could not open the image picker.'),
    }
  }
}

async function describePickedImagePath(filePath, authorizedImagePaths) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return null
  }

  try {
    const resolvedPath = await fs.realpath(filePath)
    const stats = await fs.stat(resolvedPath)
    const type = imageMimeTypeFromFileName(resolvedPath)

    if (!stats.isFile() || !type || !IMAGE_MIME_EXTENSIONS.has(type)) {
      return null
    }
    if (stats.size > MAX_ATTACHMENT_BYTES) {
      return null
    }

    authorizedImagePaths?.add(resolvedPath)
    return {
      name: path.basename(resolvedPath) || resolvedPath,
      path: resolvedPath,
      type,
      mimeType: type,
      size: stats.size,
      temporary: false,
    }
  } catch {
    return null
  }
}

async function describePickedContextPath(filePath, authorizedImagePaths) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return null
  }

  try {
    const resolvedPath = await fs.realpath(filePath)
    const stats = await fs.stat(resolvedPath)
    const isDirectory = stats.isDirectory()

    if (!isDirectory && !stats.isFile()) {
      return null
    }

    const type = isDirectory
      ? 'inode/directory'
      : imageMimeTypeFromFileName(resolvedPath) || 'application/octet-stream'

    if (!isDirectory && IMAGE_MIME_EXTENSIONS.has(type)) {
      authorizedImagePaths?.add(resolvedPath)
    }

    return {
      id: randomUUID(),
      name: path.basename(resolvedPath) || resolvedPath,
      path: resolvedPath,
      type,
      size: isDirectory ? 0 : stats.size,
      isDirectory,
    }
  } catch {
    return null
  }
}

/**
 * Turns "there is an image in the clipboard" into "there is a file on disk" —
 * the only form a terminal can carry. Used when the renderer's paste event
 * came through without the bitmap, which is routine on Linux: several
 * screenshot tools publish a clipboard format Chromium never surfaces to the
 * page, while the native clipboard read still finds it.
 *
 * @param {string} attachmentDir
 * @param {object} [options] - Forwarded to {@link readClipboardImage} for tests.
 * @returns {Promise<object>} Same shape as `files:save-attachment`.
 */
async function saveClipboardImage(attachmentDir, options = {}) {
  const image = await readClipboardImage(options)

  return image.ok ? saveAttachment(image, attachmentDir) : image
}

async function saveAttachment(params, attachmentDir) {
  const mimeType = normalizeImageMimeType(params?.type)
  const buffer = toBuffer(params?.data)

  if (!mimeType || !mimeType.startsWith('image/')) {
    return { ok: false, message: appText('Tipo de anexo invalido.', 'Invalid attachment type.') }
  }

  if (!IMAGE_MIME_EXTENSIONS.has(mimeType)) {
    return { ok: false, message: appText('Formato de imagem nao suportado.', 'Unsupported image format.') }
  }

  if (!buffer || buffer.length === 0) {
    return { ok: false, message: appText('Imagem vazia ou invalida.', 'Empty or invalid image.') }
  }

  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      message: appText('Imagem maior que o limite de 25 MB.', 'Image larger than the 25 MB limit.'),
    }
  }

  try {
    await fs.mkdir(attachmentDir, { recursive: true })

    const fileName = createAttachmentFileName(params?.name, mimeType)
    const filePath = path.join(attachmentDir, fileName)

    await fs.writeFile(filePath, buffer, { flag: 'wx' })

    return {
      ok: true,
      filePath,
      fileName,
      type: mimeType,
      size: buffer.length,
    }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : appText('Falha ao salvar imagem anexada.', 'Could not save the attached image.'),
    }
  }
}

async function readImageAttachment(params, options = {}) {
  const filePath = typeof params?.path === 'string' ? params.path : ''
  const mimeType = resolveAttachmentMimeType(params)

  if (!filePath) {
    return { ok: false, message: appText('Caminho da imagem invalido.', 'Invalid image path.') }
  }

  if (!mimeType || !mimeType.startsWith('image/')) {
    return { ok: false, message: appText('Tipo de anexo invalido.', 'Invalid attachment type.') }
  }

  if (!IMAGE_MIME_EXTENSIONS.has(mimeType)) {
    return { ok: false, message: appText('Formato de imagem nao suportado.', 'Unsupported image format.') }
  }

  try {
    const authorizedPath = await resolveAuthorizedImagePath(filePath, options)
    const stats = await fs.stat(authorizedPath)

    if (!stats.isFile()) {
      return { ok: false, message: appText('Anexo nao e um arquivo.', 'The attachment is not a file.') }
    }

    if (stats.size > MAX_ATTACHMENT_BYTES) {
      return {
        ok: false,
        message: appText('Imagem maior que o limite de 25 MB.', 'Image larger than the 25 MB limit.'),
      }
    }

    const buffer = await fs.readFile(authorizedPath)

    return {
      ok: true,
      dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
      type: mimeType,
      size: buffer.length,
    }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : appText('Falha ao abrir imagem anexada.', 'Could not open the attached image.'),
    }
  }
}

async function resolveAuthorizedImagePath(filePath, options = {}) {
  const resolvedPath = await fs.realpath(filePath)
  const authorizedImagePaths = options.authorizedImagePaths

  if (authorizedImagePaths?.has(resolvedPath)) {
    return resolvedPath
  }

  const allowedDirectories = [
    ...(typeof options.attachmentDir === 'string' ? [options.attachmentDir] : []),
    ...(Array.isArray(options.authorizedImageDirs) ? options.authorizedImageDirs : []),
  ]

  for (const directory of allowedDirectories) {
    const resolvedDirectory = await fs.realpath(directory).catch(() => null)
    if (resolvedDirectory && isPathInside(resolvedDirectory, resolvedPath)) {
      return resolvedPath
    }
  }

  throw new Error(appText('Caminho da imagem nao autorizado.', 'Image path not authorized.'))
}

/**
 * Stores bytes produced by a trusted generation flow. The renderer receives
 * only a sanitized artifact reference; no provider response, header, URL or
 * key crosses this boundary. Only the main process calls this (the image
 * service wired in main.cjs): there is deliberately no IPC channel for the
 * renderer to write generated images.
 */
async function saveGeneratedImage(params, generatedImageDir) {
  const mimeType = normalizeImageMimeType(params?.type)
  const buffer = toBuffer(params?.data)

  if (!mimeType || !IMAGE_MIME_EXTENSIONS.has(mimeType)) {
    return { ok: false, message: appText('Formato de imagem gerada nao suportado.', 'Unsupported generated image format.') }
  }
  if (!buffer || buffer.length === 0) {
    return { ok: false, message: appText('Imagem gerada vazia ou invalida.', 'Empty or invalid generated image.') }
  }
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    return { ok: false, message: appText('Imagem maior que o limite de 25 MB.', 'Image larger than the 25 MB limit.') }
  }

  const fileName = createAttachmentFileName(params?.name || 'generated-image', mimeType)
  const filePath = path.join(generatedImageDir, fileName)
  const metadata = sanitizeGeneratedImageMetadata(params)

  try {
    await fs.mkdir(generatedImageDir, { recursive: true })
    await writeFileAtomically(filePath, buffer)
    const stats = await fs.stat(filePath)
    const artifact = {
      path: await fs.realpath(filePath),
      name: fileName,
      type: mimeType,
      mimeType,
      size: stats.size,
      kind: 'generated-image',
      ...metadata,
    }
    return { ok: true, artifact, ...artifact }
  } catch {
    await fs.rm(filePath, { force: true }).catch(() => {})
    return { ok: false, message: appText('Nao foi possivel salvar a imagem gerada.', 'Could not save the generated image.') }
  }
}

async function writeFileAtomically(filePath, buffer) {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temporaryPath, buffer, { flag: 'wx' })
    await fs.rename(temporaryPath, filePath)
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {})
  }
}

function sanitizeGeneratedImageMetadata(params = {}) {
  const metadata = {}
  const prompt = sanitizeMetadataString(params.prompt, 2_000)
  const model = sanitizeMetadataString(params.model, 200)
  const requestId = sanitizeMetadataString(params.requestId, 160)
  const createdAt =
    typeof params.createdAt === 'string' && !Number.isNaN(Date.parse(params.createdAt))
      ? new Date(params.createdAt).toISOString()
      : new Date().toISOString()
  const cost = Number(params.cost)

  if (prompt) metadata.prompt = prompt
  if (model) metadata.model = model
  if (requestId) metadata.requestId = requestId
  metadata.createdAt = createdAt
  if (Number.isFinite(cost) && cost >= 0 && cost <= 1_000_000) {
    metadata.cost = cost
  }
  metadata.temporary = params.temporary !== false
  return metadata
}

function sanitizeMetadataString(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

async function openImageArtifact(params, options = {}) {
  try {
    const filePath = await resolveAuthorizedImagePath(params?.path, options)
    const type = imageMimeTypeFromFileName(filePath)
    if (!type || !IMAGE_MIME_EXTENSIONS.has(type)) {
      return { ok: false, message: appText('Formato de imagem nao suportado.', 'Unsupported image format.') }
    }
    const openPath = options.openPath || (async (target) => {
      const { shell } = require('electron')
      return shell.openPath(target)
    })
    const errorMessage = await openPath(filePath)
    if (errorMessage) {
      return { ok: false, message: appText('Nao foi possivel abrir a imagem no sistema.', 'Could not open the image in the system.') }
    }
    return { ok: true }
  } catch {
    return { ok: false, message: appText('Imagem nao autorizada ou indisponivel.', 'Image not authorized or unavailable.') }
  }
}

async function saveImageCopy(params, options = {}) {
  try {
    const sourcePath = await resolveAuthorizedImagePath(params?.path, options)
    const result = await showImageSaveDialog(
      {
        defaultPath: path.basename(sourcePath),
        filters: IMAGE_PICK_FILTERS,
      },
      options,
    )
    if (result?.canceled || !result?.filePath) {
      return { ok: true, canceled: true }
    }

    await fs.copyFile(sourcePath, result.filePath)
    return { ok: true, filePath: result.filePath }
  } catch {
    return { ok: false, message: appText('Nao foi possivel salvar uma copia da imagem.', 'Could not save a copy of the image.') }
  }
}

async function showImageSaveDialog(dialogOptions, options = {}) {
  if (typeof options.showSaveDialog === 'function') {
    return options.showSaveDialog(dialogOptions)
  }

  const { BrowserWindow, dialog } = require('electron')
  const focusedWindow = BrowserWindow.getFocusedWindow()
  const configuredWindow =
    typeof options.getMainWindow === 'function' ? options.getMainWindow() : undefined
  const window = focusedWindow || configuredWindow

  if (window && !window.isDestroyed()) {
    return dialog.showSaveDialog(window, dialogOptions)
  }
  return dialog.showSaveDialog(dialogOptions)
}

async function duplicateImage(params, options = {}) {
  try {
    const sourcePath = await resolveAuthorizedImagePath(params?.path, options)
    const generatedImageDir = options.generatedImageDir
    if (typeof generatedImageDir !== 'string' || !generatedImageDir) {
      return { ok: false, message: appText('Diretorio de imagens geradas indisponivel.', 'Generated images folder unavailable.') }
    }

    const root = await fs.realpath(generatedImageDir)
    if (!isPathInside(root, sourcePath)) {
      return { ok: false, message: appText('Somente imagens geradas podem ser duplicadas.', 'Only generated images can be duplicated.') }
    }

    const type = imageMimeTypeFromFileName(sourcePath)
    if (!type || !IMAGE_MIME_EXTENSIONS.has(type)) {
      return { ok: false, message: appText('Formato de imagem nao suportado.', 'Unsupported image format.') }
    }

    await fs.mkdir(generatedImageDir, { recursive: true })
    const fileName = createAttachmentFileName(
      params?.name || path.basename(sourcePath),
      type,
    )
    const filePath = path.join(generatedImageDir, fileName)
    await fs.copyFile(sourcePath, filePath)
    const stats = await fs.stat(filePath)
    const metadata = sanitizeGeneratedImageMetadata(params)
    const artifact = {
      path: await fs.realpath(filePath),
      name: fileName,
      type,
      mimeType: type,
      size: stats.size,
      kind: 'generated-image',
      ...metadata,
    }
    return { ok: true, artifact, ...artifact }
  } catch {
    return { ok: false, message: appText('Nao foi possivel duplicar a imagem.', 'Could not duplicate the image.') }
  }
}

/** Apaga um arquivo temporário gerado (imagem, áudio ou vídeo); só de dentro das pastas do app. */
async function removeGeneratedImage(params, ...generatedDirs) {
  try {
    const filePath = await fs.realpath(params?.path)
    const roots = await Promise.all(generatedDirs.map((dir) => fs.realpath(dir).catch(() => null)))
    if (!roots.some((root) => root && root !== filePath && isPathInside(root, filePath))) {
      return { ok: false, message: appText('Imagem temporaria nao autorizada.', 'Temporary image not authorized.') }
    }
    await fs.rm(filePath, { force: true })
    return { ok: true, deleted: true }
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { ok: true, deleted: false }
    }
    return { ok: false, message: appText('Nao foi possivel remover a imagem temporaria.', 'Could not remove the temporary image.') }
  }
}

function isPathInside(rootPath, targetPath) {
  const relativePath = path.relative(rootPath, targetPath)

  return (
    relativePath === '' ||
    (!relativePath.startsWith(`..${path.sep}`) &&
      relativePath !== '..' &&
      !path.isAbsolute(relativePath))
  )
}

function resolveAttachmentMimeType(params) {
  // The path is the source of truth. Neither the renderer-controlled MIME
  // type nor the renderer-controlled display name can turn a .txt (or an
  // extensionless path) into an image read.
  return imageMimeTypeFromFileName(params?.path)
}

function toBuffer(value) {
  if (value instanceof ArrayBuffer) {
    return Buffer.from(value)
  }

  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  }

  return null
}

function createAttachmentFileName(originalName, mimeType) {
  const extension = IMAGE_MIME_EXTENSIONS.get(mimeType) || 'bin'
  const baseName = sanitizeBaseName(
    typeof originalName === 'string' ? path.parse(originalName).name : '',
  )
  const timestamp = new Date()
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '')
  const suffix = randomUUID().slice(0, 8)

  return `${baseName || 'clipboard-image'}-${timestamp}-${suffix}.${extension}`
}

function sanitizeBaseName(value) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

module.exports = {
  MAX_ATTACHMENT_BYTES,
  createAttachmentFileName,
  describePickedContextPath,
  duplicateImage,
  isPathInside,
  openImageArtifact,
  pickImageArtifact,
  pickContextAttachments,
  readImageAttachment,
  removeGeneratedImage,
  registerFileAttachmentIpcHandlers,
  resolveAuthorizedImagePath,
  sanitizeGeneratedImageMetadata,
  saveAttachment,
  saveClipboardImage,
  saveGeneratedImage,
  saveImageCopy,
}
