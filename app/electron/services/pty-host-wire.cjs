'use strict'

/**
 * @module pty-host-wire
 * O que o pty-host (`pty-host-server.cjs`) e o cliente dele
 * (`pty-host-client.cjs`) precisam concordar: endereço local, token, prova de
 * que o outro lado conhece o token e o formato das mensagens (um JSON por
 * linha). Nunca TCP: quem escreve neste canal digita em todos os agentes.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

/**
 * Sobe quando as mensagens mudam. O aperto de mão (`challenge`, `hello`,
 * `ready`) e o `shutdown` não mudam nunca: com eles um app de qualquer versão
 * ainda consegue reconhecer um serviço velho e, se a pessoa quiser, encerrá-lo.
 */
const PROTOCOL_VERSION = 1
/** Versão mais antiga, de cada lado, com que este código ainda se entende. */
const MIN_CLIENT_VERSION = 1
const MIN_SERVER_VERSION = 1
const MAX_MESSAGE_CHARS = 16 * 1024 * 1024
const MAX_UNAUTHENTICATED_CHARS = 1024

/**
 * Um endereço por pasta de dados: desenvolvimento, app instalado e perfis
 * isolados não se enxergam. Fora do Windows o caminho fica curto de propósito
 * (o socket Unix aceita cerca de 100 bytes).
 */
function hostAddress(dataDir, { platform = process.platform, env = process.env, tmpdir = os.tmpdir() } = {}) {
  const id = crypto.createHash('sha256').update(path.resolve(dataDir)).digest('hex').slice(0, 16)
  if (platform === 'win32') return `\\\\.\\pipe\\felixo-pty-${id}`
  return path.join(env.XDG_RUNTIME_DIR || tmpdir, `felixo-pty-${process.getuid?.() ?? 0}-${id}`, 'host.sock')
}

function readOrCreateToken(tokenFile) {
  try {
    fs.writeFileSync(tokenFile, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  return readToken(tokenFile)
}

/** O token que já existe; um arquivo aberto a outras pessoas volta a ser só do dono. */
function readToken(tokenFile) {
  if (process.platform !== 'win32') {
    const stat = fs.lstatSync(tokenFile)
    if (!stat.isFile() || stat.uid !== process.getuid()) throw new Error('O token do serviço de terminais não é deste usuário.')
    if (stat.mode & 0o077) fs.chmodSync(tokenFile, 0o600)
  }
  const token = fs.readFileSync(tokenFile, 'utf8').trim()
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error('Token do serviço de terminais inválido.')
  return token
}

/** A pasta do socket só pode ser nossa: em /tmp outro usuário poderia criá-la antes. */
function assertPrivateDir(dir) {
  const stat = fs.lstatSync(dir)
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) {
    throw Object.assign(new Error('A pasta do serviço de terminais não é privada deste usuário.'), { code: 'PTY_HOST_UNSAFE' })
  }
}

/** Prova de posse do token: ele nunca atravessa o canal, nem para um pipe falso. */
function proof(token, role, nonce) {
  return crypto.createHmac('sha256', token).update(`${role}:${nonce}`).digest('hex')
}

function sameProof(received, expected) {
  const a = Buffer.from(String(received))
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function send(socket, message) {
  if (!socket.destroyed && socket.writable) socket.write(`${JSON.stringify(message)}\n`)
}

/**
 * Entrega uma mensagem por linha. Linha grande demais ou que não é um objeto
 * JSON derruba a conexão.
 *
 * @param {import('node:net').Socket} socket
 * @param {(message: any) => void} onMessage
 * @param {() => number} limit Tamanho máximo aceito agora (muda após autenticar).
 */
function readMessages(socket, onMessage, limit = () => MAX_MESSAGE_CHARS) {
  // Pedaços separados até a quebra de linha: concatenar a cada chegada custaria
  // o quadrado do tamanho num colar grande.
  let parts = []
  let size = 0
  socket.setEncoding('utf8')
  socket.on('data', (chunk) => {
    let from = 0
    for (let end = chunk.indexOf('\n'); end !== -1; end = chunk.indexOf('\n', from)) {
      parts.push(chunk.slice(from, end))
      const line = parts.join('')
      parts = []
      size = 0
      from = end + 1
      let message = null
      try {
        if (line.length <= limit()) message = JSON.parse(line)
      } catch {
        // Cai na recusa abaixo.
      }
      if (!message || typeof message !== 'object') return socket.destroy()
      onMessage(message)
      if (socket.destroyed) return
    }
    parts.push(chunk.slice(from))
    size += chunk.length - from
    if (size > limit()) socket.destroy()
  })
}

module.exports = {
  MAX_MESSAGE_CHARS,
  MAX_UNAUTHENTICATED_CHARS,
  MIN_CLIENT_VERSION,
  MIN_SERVER_VERSION,
  PROTOCOL_VERSION,
  assertPrivateDir,
  hostAddress,
  proof,
  readMessages,
  readOrCreateToken,
  readToken,
  sameProof,
  send,
}
