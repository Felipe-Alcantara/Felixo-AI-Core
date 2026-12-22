'use strict'

/**
 * Janelas de verdade para provar o encaixe no macOS: este arquivo é o outro programa, um Electron à parte que
 * cria janelas e conta, do lado dele, onde cada uma está. Um pedido JSON por linha, como o laboratório do Windows.
 */

const { app, BrowserWindow, screen } = require('electron')
const { execFileSync } = require('node:child_process')

const windows = new Map()
const numberOf = (win) => Number(win.getMediaSourceId().split(':')[1])

/** Perguntas e gestos feitos por fora, num `osascript` novo a cada vez. */
const SCRIPT = `ObjC.import('ApplicationServices')
ObjC.import('CoreGraphics')
ObjC.import('AppKit')
ObjC.bindFunction('AXUIElementCreateApplication', ['id', ['int']])
ObjC.bindFunction('AXUIElementCopyAttributeValue', ['int', ['id', 'id', 'id*']])
ObjC.bindFunction('AXUIElementSetAttributeValue', ['int', ['id', 'id', 'id']])
const onScreen = () =>
  ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, 0))).filter((w) => w.kCGWindowLayer === 0)
function run(argv) {
  const [what, pid, value] = [argv[0], Number(argv[1]), argv[2]]
  if (what === 'stack') return JSON.stringify(onScreen().map((w) => w.kCGWindowNumber))
  // A maior janela de outro Electron (ou do Felixo empacotado): o app que o smoke abriu.
  if (what === 'appWindow') {
    const found = onScreen()
      .filter((w) => /electron|felixo/i.test(w.kCGWindowOwnerName) && w.kCGWindowOwnerPID !== pid)
      .sort((a, b) => b.kCGWindowBounds.Width * b.kCGWindowBounds.Height - a.kCGWindowBounds.Width * a.kCGWindowBounds.Height)[0]
    if (!found) return 'null'
    const { X, Y, Width, Height } = found.kCGWindowBounds
    return JSON.stringify({ number: found.kCGWindowNumber, pid: found.kCGWindowOwnerPID, x: X, y: Y, width: Width, height: Height })
  }
  if (what === 'frontmost') return JSON.stringify($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier)
  if (what === 'chord') {
    // ⌘+⌥+⇧ mais a tecla (código virtual do macOS).
    for (const down of [true, false]) {
      const event = $.CGEventCreateKeyboardEvent($(), Number(value), down)
      $.CGEventSetFlags(event, 0x100000 | 0x80000 | 0x20000)
      $.CGEventPost(0, event)
      delay(0.1)
    }
    return 'true'
  }
  // Minimiza ou restaura a janela do app, como o botão dela.
  const windows = Ref()
  $.AXUIElementCopyAttributeValue($.AXUIElementCreateApplication(pid), 'AXWindows', windows)
  for (let i = 0; i < windows[0].count; i++) $.AXUIElementSetAttributeValue(windows[0].objectAtIndex(i), 'AXMinimized', $.NSNumber.numberWithBool(value === 'min'))
  return 'true'
}`
const ask = (...args) => JSON.parse(execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT, ...args.map(String)], { encoding: 'utf8', timeout: 20_000 }))

const commands = {
  async create({ title, x, y, width, height }) {
    const win = new BrowserWindow({ x, y, width, height, title })
    await win.loadURL(`data:text/html,<title>${title}</title><body>${title}`)
    const number = numberOf(win)
    windows.set(number, win)
    return number
  },
  state({ number }) {
    const win = windows.get(number)
    return { ...win.getBounds(), iconic: win.isMinimized(), focused: win.isFocused() }
  },
  move({ number, x, y, width, height }) {
    windows.get(number).setBounds({ x, y, width, height })
    return true
  },
  minimize({ number }) {
    windows.get(number).minimize()
    return true
  },
  front({ number }) {
    app.focus({ steal: true })
    windows.get(number).focus()
    return true
  },
  moveAbove({ number, above }) {
    windows.get(number).moveAbove(`window:${above}:0`)
    return true
  },
  close({ number }) {
    windows.get(number).destroy()
    windows.delete(number)
    return true
  },
  /** Os números das janelas comuns à vista, da frente para o fundo. */
  stack: () => ask('stack'),
  appWindow: () => ask('appWindow', process.pid),
  appMinimize: ({ pid, minimized }) => ask('ax', pid, minimized ? 'min' : 'restore'),
  frontmost: () => ask('frontmost'),
  chord: ({ key }) => ask('chord', 0, key),
  /** Altura da barra de título de uma janela comum: separa a moldura do conteúdo. */
  titlebar() {
    const probe = new BrowserWindow({ x: 50, y: 80, width: 300, height: 200, show: false })
    const height = probe.getBounds().height - probe.getContentBounds().height
    probe.destroy()
    return { height, scale: screen.getPrimaryDisplay().scaleFactor }
  },
  screenshot({ path: file }) {
    execFileSync('/usr/sbin/screencapture', ['-x', file])
    return true
  },
  /** Programa travado: o processo dono da janela fica sem responder. */
  hang({ ms }) {
    setTimeout(() => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms), 50)
    return true
  },
}

let buffer = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  const lines = (buffer + chunk).split('\n')
  buffer = lines.pop()
  for (const line of lines) {
    const { id, cmd, ...fields } = JSON.parse(line)
    app
      .whenReady()
      .then(() => commands[cmd](fields))
      .then((result) => process.stdout.write(`${JSON.stringify({ id, result })}\n`))
      .catch((error) => process.stderr.write(`${cmd}: ${error.message}\n`))
  }
})
process.stdin.on('end', () => app.exit(0))
app.on('window-all-closed', () => {})
