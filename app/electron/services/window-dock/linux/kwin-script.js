// Roda dentro do KWin (não no Node), carregado por `drivers/kde.cjs`, que troca
// o marcador abaixo pelo nome que o Felixo pegou no barramento. O script pergunta
// "Proximo" e a resposta é o pedido; é o único jeito de um script do KWin ouvir.
/* global workspace, callDBus */
var SERVICE = '__SERVICE__'

function all() {
  return workspace.windowList ? workspace.windowList() : workspace.clientList()
}
function idOf(w) {
  return String(w.internalId).replace(/[{}]/g, '')
}
function find(id) {
  var list = all()
  for (var i = 0; i < list.length; i++) if (idOf(list[i]) === id) return list[i]
  throw new Error('closed')
}
function active() {
  return workspace.activeWindow !== undefined ? workspace.activeWindow : workspace.activeClient
}
function rect(g) {
  return { x: Math.round(g.x), y: Math.round(g.y), width: Math.round(g.width), height: Math.round(g.height) }
}
// Áreas de trabalho: no KWin 6 é uma lista, no 5 um número.
function desktopOf(w) {
  if (w.desktops === undefined) return String(w.desktop)
  return w.desktops.length ? String(w.desktops[0].id) : ''
}
function describe(w) {
  var frame = rect(w.frameGeometry)
  var surface = rect(w.clientGeometry || w.frameGeometry)
  var current = active()
  var stack = workspace.stackingOrder
  return {
    id: idOf(w),
    title: String(w.caption),
    app: String(w.resourceClass),
    pid: w.pid,
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
    surface: { x: surface.x, y: surface.y },
    resizable: w.resizeable !== false,
    minimized: Boolean(w.minimized),
    focused: Boolean(current) && idOf(current) === idOf(w),
    z: stack ? stack.map(idOf).indexOf(idOf(w)) : undefined,
    workspace: desktopOf(w),
    listed: Boolean(w.normalWindow) && !w.skipTaskbar,
    fullscreen: Boolean(w.fullScreen),
    maximizeMode: w.maximizeMode || 0,
  }
}
function put(w, g) {
  var next = Object.assign({}, w.frameGeometry)
  next.x = g.x
  next.y = g.y
  next.width = g.width
  next.height = g.height
  w.frameGeometry = next
}

var commands = {
  windows: function () {
    return all().map(describe)
  },
  move: function (request) {
    var w = find(request.id)
    if (w.fullScreen) w.fullScreen = false
    if (w.setMaximize) w.setMaximize(false, false)
    w.minimized = false
    if (request.host) {
      var host = find(request.host)
      if (w.desktops === undefined) w.desktop = host.desktop
      else if (desktopOf(w) !== desktopOf(host)) w.desktops = host.desktops
    }
    put(w, request.rect)
  },
  hide: function (request) {
    find(request.id).minimized = true
  },
  restore: function (request) {
    var original = request.original
    var w = find(original.id)
    w.minimized = false
    if (w.desktops === undefined) w.desktop = Number(original.workspace)
    else {
      var desktop = workspace.desktops.filter(function (d) {
        return String(d.id) === original.workspace
      })
      if (desktop.length) w.desktops = desktop
    }
    put(w, original)
    if (original.maximizeMode && w.setMaximize) w.setMaximize(Boolean(original.maximizeMode & 1), Boolean(original.maximizeMode & 2))
    if (original.fullscreen) w.fullScreen = true
    if (original.minimized) w.minimized = true
  },
  raise: function (request) {
    var w = find(request.id)
    if (workspace.raiseWindow) return workspace.raiseWindow(w)
    // KWin 5: passar por "sempre acima" deixa a janela no topo das comuns.
    var above = w.keepAbove
    w.keepAbove = true
    w.keepAbove = above
  },
  focus: function (request) {
    var w = find(request.id)
    w.minimized = false
    if (workspace.activeWindow !== undefined) workspace.activeWindow = w
    else workspace.activeClient = w
  },
}

function serve(answer) {
  callDBus(SERVICE, '/io/github/felixo/Janelas', 'io.github.felixo.Janelas', 'Proximo', answer, function (text) {
    var request = JSON.parse(text)
    var reply = {}
    if (request.cmd) {
      try {
        reply = { seq: request.seq, ok: true, result: commands[request.cmd](request) }
      } catch (error) {
        reply = { seq: request.seq, ok: false, error: String(error.message || error) }
      }
    }
    serve(JSON.stringify(reply))
  })
}
serve('{}')
