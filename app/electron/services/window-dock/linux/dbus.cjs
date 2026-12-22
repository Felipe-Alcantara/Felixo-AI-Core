'use strict'

/**
 * @module window-dock/linux/dbus
 * O pouco de D-Bus que o encaixe precisa: entrar no barramento da sessão, chamar
 * um método e atender chamadas. Só os tipos usados (s, o, g, u, i, b, y). Sem
 * dependência: o Node não traz D-Bus e `gdbus`/`qdbus` não recebem chamadas.
 */

const net = require('node:net')

const CALL = 1
const RETURN = 2
const ERROR = 3
const FIELDS = { path: 1, iface: 2, member: 3, errorName: 4, replySerial: 5, destination: 6, sender: 7, signature: 8 }
const FIELD_TYPE = { path: 'o', iface: 's', member: 's', errorName: 's', replySerial: 'u', destination: 's', sender: 's', signature: 'g' }
const ALIGN = { y: 1, g: 1, b: 4, u: 4, i: 4, s: 4, o: 4 }

const pad = (length, align) => (align - (length % align)) % align

function writer() {
  const parts = []
  let length = 0
  const push = (buffer) => {
    parts.push(buffer)
    length += buffer.length
  }
  const align = (n) => push(Buffer.alloc(pad(length, n)))
  const value = (type, data) => {
    align(ALIGN[type])
    if (type === 'y') return push(Buffer.from([data]))
    if (type === 'u' || type === 'b' || type === 'i') {
      const buffer = Buffer.alloc(4)
      if (type === 'i') buffer.writeInt32LE(data)
      else buffer.writeUInt32LE(Number(data))
      return push(buffer)
    }
    const text = Buffer.from(String(data), 'utf8')
    if (type === 'g') push(Buffer.from([text.length]))
    else value('u', text.length)
    push(text)
    return push(Buffer.alloc(1))
  }
  return { align, value, push, size: () => length, buffer: () => Buffer.concat(parts) }
}

function encodeMessage({ type, serial, signature = '', body = [], flags = 0, ...fields }) {
  const content = writer()
  ;[...signature].forEach((code, index) => content.value(code, body[index]))
  const payload = content.buffer()

  const header = writer()
  for (const byte of ['l'.charCodeAt(0), type, flags, 1]) header.value('y', byte)
  header.value('u', payload.length)
  header.value('u', serial)
  const sizeAt = header.size()
  header.value('u', 0)
  header.align(8)
  const start = header.size()
  for (const [name, data] of Object.entries({ ...fields, ...(signature ? { signature } : {}) })) {
    if (data === undefined) continue
    header.align(8)
    header.value('y', FIELDS[name])
    header.value('g', FIELD_TYPE[name])
    header.value(FIELD_TYPE[name], data)
  }
  const fieldsLength = header.size() - start
  header.align(8)
  const out = header.buffer()
  out.writeUInt32LE(fieldsLength, sizeAt)
  return Buffer.concat([out, payload])
}

/** Lê uma mensagem do começo do buffer; `null` enquanto ela não chegou inteira. */
function decodeMessage(buffer) {
  if (buffer.length < 16) return null
  const little = buffer[0] === 'l'.charCodeAt(0)
  const u32 = (at) => (little ? buffer.readUInt32LE(at) : buffer.readUInt32BE(at))
  const bodyLength = u32(4)
  const fieldsEnd = 16 + u32(12)
  const bodyStart = fieldsEnd + pad(fieldsEnd, 8)
  const total = bodyStart + bodyLength
  if (buffer.length < total) return null

  let at = 16
  const read = (type) => {
    at += pad(at, ALIGN[type])
    if (type === 'y') return buffer[at++]
    if (type === 'u' || type === 'b' || type === 'i') {
      const data = type === 'i' ? (little ? buffer.readInt32LE(at) : buffer.readInt32BE(at)) : u32(at)
      at += 4
      return type === 'b' ? Boolean(data) : data
    }
    let length
    if (type === 'g') length = buffer[at++]
    else length = read('u')
    const text = buffer.toString('utf8', at, at + length)
    at += length + 1
    return text
  }

  const message = { type: buffer[1], serial: u32(8), body: [], size: total }
  const names = Object.fromEntries(Object.entries(FIELDS).map(([name, code]) => [code, name]))
  while (at < fieldsEnd) {
    at += pad(at, 8)
    if (at >= fieldsEnd) break
    const code = read('y')
    const type = read('g')
    if (!ALIGN[type]) break
    const data = read(type)
    if (names[code]) message[names[code]] = data
  }
  at = bodyStart
  for (const type of message.signature ?? '') {
    // Tipo composto (dicionário, lista): ninguém aqui lê, então para no que entende.
    if (!ALIGN[type]) break
    message.body.push(read(type))
  }
  return message
}

function socketPath(address) {
  for (const entry of String(address ?? '').split(';')) {
    const [transport, rest = ''] = entry.split(/:(.*)/s)
    if (transport !== 'unix') continue
    const keys = Object.fromEntries(rest.split(',').map((item) => item.split('=')))
    if (keys.path) return decodeURIComponent(keys.path)
    if (keys.abstract) return `\0${decodeURIComponent(keys.abstract)}`
  }
  throw new Error('Sem barramento D-Bus de sessão.')
}

function connectSessionBus({ address = process.env.DBUS_SESSION_BUS_ADDRESS, uid = process.getuid?.() ?? 0, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ path: socketPath(address) })
    const pending = new Map()
    let onCall = () => {}
    let onClose = () => {}
    let serial = 0
    let buffer = Buffer.alloc(0)
    let authenticated = false

    const send = (message) => {
      const id = ++serial
      socket.write(encodeMessage({ ...message, serial: id }))
      return id
    }
    const call = ({ destination, path, iface, member, signature = '', body = [] }) =>
      new Promise((done, fail) => {
        const id = send({ type: CALL, destination, path, iface, member, signature, body })
        const timer = setTimeout(() => {
          pending.delete(id)
          fail(new Error(`D-Bus sem resposta: ${member}`))
        }, timeoutMs)
        pending.set(id, { done, fail, timer })
      })
    const bus = {
      call,
      reply: (request, signature = '', body = []) => send({ type: RETURN, destination: request.sender, replySerial: request.serial, signature, body }),
      replyError: (request, text) =>
        send({ type: ERROR, destination: request.sender, replySerial: request.serial, errorName: 'org.freedesktop.DBus.Error.Failed', signature: 's', body: [text] }),
      onCall: (handler) => (onCall = handler),
      onClose: (handler) => (onClose = handler),
      close: () => socket.end(),
    }

    function receive() {
      for (;;) {
        const message = decodeMessage(buffer)
        if (!message) return
        buffer = buffer.subarray(message.size)
        if (message.type === CALL) onCall(message)
        if (message.type !== RETURN && message.type !== ERROR) continue
        const request = pending.get(message.replySerial)
        if (!request) continue
        pending.delete(message.replySerial)
        clearTimeout(request.timer)
        if (message.type === RETURN) request.done(message.body)
        else request.fail(new Error(`${message.errorName}: ${message.body[0] ?? ''}`))
      }
    }

    socket.on('connect', () => socket.write(`\0AUTH EXTERNAL ${Buffer.from(String(uid)).toString('hex')}\r\n`))
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk])
      if (authenticated) return receive()
      const end = buffer.indexOf('\r\n')
      if (end < 0) return undefined
      const line = buffer.toString('ascii', 0, end)
      buffer = buffer.subarray(end + 2)
      if (!line.startsWith('OK')) return socket.destroy(new Error('O D-Bus recusou a conexão.'))
      authenticated = true
      socket.write('BEGIN\r\n')
      call({ destination: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus', member: 'Hello' }).then(
        ([name]) => resolve(Object.assign(bus, { name })),
        reject,
      )
      return undefined
    })
    socket.on('error', reject)
    socket.on('close', () => {
      for (const { fail, timer } of pending.values()) {
        clearTimeout(timer)
        fail(new Error('O D-Bus fechou.'))
      }
      pending.clear()
      reject(new Error('O D-Bus fechou.'))
      onClose()
    })
  })
}

module.exports = { connectSessionBus, decodeMessage, encodeMessage, socketPath }
