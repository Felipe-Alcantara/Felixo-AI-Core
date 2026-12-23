#!/usr/bin/env python3
"""Ajudante do encaixe no X11 (EWMH), só com a libX11 e a biblioteca padrão.

Um pedido JSON por linha, uma resposta por linha. Quem decide o que fazer é o
`core.cjs`; aqui só se pergunta ao gerenciador de janelas e se pede a ele.
Títulos de janela não vão para log.
"""

import ctypes
import json
import sys
from ctypes import POINTER, byref, c_char_p, c_int, c_long, c_ubyte, c_uint, c_ulong, c_void_p

NORMAL_STATE, ICONIC_STATE = 1, 3
STATIC_GRAVITY = 10
P_MIN_SIZE, P_MAX_SIZE = 1 << 4, 1 << 5
# x, y, largura e altura presentes, pedido vindo de um painel de controle.
MOVERESIZE_FLAGS = STATIC_GRAVITY | (0xF << 8) | (2 << 12)
ROOT_MASK = (1 << 19) | (1 << 20)
TO_RESTORE = ('_NET_WM_STATE_MAXIMIZED_VERT', '_NET_WM_STATE_MAXIMIZED_HORZ', '_NET_WM_STATE_FULLSCREEN')


class ClientMessage(ctypes.Structure):
    _fields_ = [('type', c_int), ('serial', c_ulong), ('send_event', c_int), ('display', c_void_p),
                ('window', c_ulong), ('message_type', c_ulong), ('format', c_int), ('data', c_long * 5)]


class Event(ctypes.Union):
    _fields_ = [('type', c_int), ('client', ClientMessage), ('pad', c_long * 24)]


class SizeHints(ctypes.Structure):
    _fields_ = [('flags', c_long)] + [(name, c_int) for name in (
        'x', 'y', 'width', 'height', 'min_width', 'min_height', 'max_width', 'max_height', 'width_inc',
        'height_inc', 'min_aspect_x', 'min_aspect_y', 'max_aspect_x', 'max_aspect_y', 'base_width',
        'base_height', 'win_gravity')]


x11 = ctypes.CDLL('libX11.so.6')


def declare(name, restype, *argtypes):
    function = getattr(x11, name)
    function.restype, function.argtypes = restype, argtypes
    return function


open_display = declare('XOpenDisplay', c_void_p, c_char_p)
default_root = declare('XDefaultRootWindow', c_ulong, c_void_p)
default_screen = declare('XDefaultScreen', c_int, c_void_p)
intern_atom = declare('XInternAtom', c_ulong, c_void_p, c_char_p, c_int)
get_property = declare('XGetWindowProperty', c_int, c_void_p, c_ulong, c_ulong, c_long, c_long, c_int, c_ulong,
                       POINTER(c_ulong), POINTER(c_int), POINTER(c_ulong), POINTER(c_ulong), POINTER(POINTER(c_ubyte)))
free = declare('XFree', c_int, c_void_p)
get_geometry = declare('XGetGeometry', c_int, c_void_p, c_ulong, POINTER(c_ulong), POINTER(c_int), POINTER(c_int),
                       POINTER(c_uint), POINTER(c_uint), POINTER(c_uint), POINTER(c_uint))
translate = declare('XTranslateCoordinates', c_int, c_void_p, c_ulong, c_ulong, c_int, c_int,
                    POINTER(c_int), POINTER(c_int), POINTER(c_ulong))
get_hints = declare('XGetWMNormalHints', c_int, c_void_p, c_ulong, POINTER(SizeHints), POINTER(c_long))
send_event = declare('XSendEvent', c_int, c_void_p, c_ulong, c_int, c_long, POINTER(Event))
map_window = declare('XMapWindow', c_int, c_void_p, c_ulong)
raise_window = declare('XRaiseWindow', c_int, c_void_p, c_ulong)
iconify = declare('XIconifyWindow', c_int, c_void_p, c_ulong, c_int)
sync = declare('XSync', c_int, c_void_p, c_int)

# Sem isto, pedir algo de uma janela que acabou de fechar encerra o processo.
ErrorHandler = ctypes.CFUNCTYPE(c_int, c_void_p, c_void_p)
ignore_errors = ErrorHandler(lambda _display, _event: 0)
x11.XSetErrorHandler(ignore_errors)

display = open_display(None)
root = default_root(display) if display else 0
atoms = {}


def atom(name):
    if name not in atoms:
        atoms[name] = intern_atom(display, name.encode(), 0)
    return atoms[name]


def prop(window, name):
    """A propriedade como lista de números (formato 32) ou bytes (formato 8); None se não existe."""
    kind, size, count, rest = c_ulong(), c_int(), c_ulong(), c_ulong()
    data = POINTER(c_ubyte)()
    status = get_property(display, window, atom(name), 0, 1 << 16, 0, 0, byref(kind), byref(size),
                          byref(count), byref(rest), byref(data))
    if status != 0 or not kind.value:
        return None
    try:
        if size.value == 32:
            return list(ctypes.cast(data, POINTER(c_ulong))[:count.value])
        return ctypes.string_at(data, count.value)
    finally:
        free(data)


def text(window):
    for name, encoding in (('_NET_WM_NAME', 'utf-8'), ('WM_NAME', 'latin-1')):
        value = prop(window, name)
        if isinstance(value, bytes) and value:
            return value.decode(encoding, 'replace')
    return ''


def client_rect(window):
    parent, x, y = c_ulong(), c_int(), c_int()
    width, height, border, depth = c_uint(), c_uint(), c_uint(), c_uint()
    if not get_geometry(display, window, byref(parent), byref(x), byref(y), byref(width), byref(height),
                        byref(border), byref(depth)):
        raise ValueError('closed')
    child = c_ulong()
    translate(display, window, root, 0, 0, byref(x), byref(y), byref(child))
    return [x.value, y.value, width.value, height.value]


def margins(window):
    """Quanto a borda visível passa da área do programa: a moldura do gerenciador menos a sombra do GTK."""
    frame = prop(window, '_NET_FRAME_EXTENTS') or [0, 0, 0, 0]
    shadow = prop(window, '_GTK_FRAME_EXTENTS') or [0, 0, 0, 0]
    return [frame[i] - shadow[i] for i in range(4)]  # esquerda, direita, cima, baixo


def states(window):
    return set(prop(window, '_NET_WM_STATE') or [])


def minimized(window):
    icccm = prop(window, 'WM_STATE') or [NORMAL_STATE]
    return atom('_NET_WM_STATE_HIDDEN') in states(window) or icccm[0] == ICONIC_STATE


def resizable(window):
    hints, supplied = SizeHints(), c_long()
    if not get_hints(display, window, byref(hints), byref(supplied)):
        return True
    fixed = hints.flags & P_MIN_SIZE and hints.flags & P_MAX_SIZE
    return not (fixed and hints.min_width == hints.max_width and hints.min_height == hints.max_height)


def describe(window, active, stacking):
    client = client_rect(window)
    left, right, top, bottom = margins(window)
    state = states(window)
    kinds = prop(window, '_NET_WM_WINDOW_TYPE') or []
    wm_class = prop(window, 'WM_CLASS')
    names = wm_class.decode('latin-1').split('\0') if isinstance(wm_class, bytes) else []
    pid = prop(window, '_NET_WM_PID') or [0]
    return {
        'id': str(window),
        'title': text(window),
        'app': (names[1] if len(names) > 1 else '') or (names[0] if names else ''),
        'pid': pid[0],
        'x': client[0] - left,
        'y': client[1] - top,
        'width': client[2] + left + right,
        'height': client[3] + top + bottom,
        'resizable': resizable(window),
        'minimized': minimized(window),
        'focused': window == active,
        'workspace': str((prop(window, '_NET_WM_DESKTOP') or [0])[0]),
        'z': stacking.index(window) if window in stacking else 0,
        'listed': (not kinds or atom('_NET_WM_WINDOW_TYPE_NORMAL') in kinds)
        and atom('_NET_WM_STATE_SKIP_TASKBAR') not in state,
        'client': client,
        'states': [name for name in TO_RESTORE if atom(name) in state],
    }


def windows():
    active = (prop(root, '_NET_ACTIVE_WINDOW') or [0])[0]
    stacking = prop(root, '_NET_CLIENT_LIST_STACKING') or []
    found = []
    for window in prop(root, '_NET_CLIENT_LIST') or []:
        try:
            found.append(describe(window, active, stacking))
        except ValueError:
            pass  # fechou entre a lista e a pergunta
    return found


def message(window, name, *data):
    event = Event()
    event.client.type = 33  # ClientMessage
    event.client.window = window
    event.client.message_type = atom(name)
    event.client.format = 32
    for index, value in enumerate(data):
        event.client.data[index] = value
    send_event(display, root, 0, ROOT_MASK, byref(event))


def change_states(window, action, names):
    for name in names:
        message(window, '_NET_WM_STATE', action, atom(name), 0, 2)


def place(window, client, desktop):
    active = (prop(root, '_NET_ACTIVE_WINDOW') or [0])[0]
    keep_focus = active and active != window and minimized(window)
    change_states(window, 0, TO_RESTORE)
    if desktop is not None:  # a encaixada vem para a área de trabalho do Felixo
        message(window, '_NET_WM_DESKTOP', int(desktop), 2)
    map_window(display, window)  # mapear uma janela minimizada a restaura
    message(window, '_NET_MOVERESIZE_WINDOW', MOVERESIZE_FLAGS, *client)
    # Há gerenciador que dá o foco a quem volta de minimizada: o teclado fica onde estava.
    if keep_focus:
        message(active, '_NET_ACTIVE_WINDOW', 2, 0, 0)


def handle(request):
    cmd = request.get('cmd')
    if cmd == 'availability':
        if not display:
            return {'available': False, 'reason': 'Não foi possível falar com o servidor gráfico (X11).'}
        if prop(root, '_NET_CLIENT_LIST') is None:
            return {'available': False,
                    'reason': 'O gerenciador de janelas não informa a lista de janelas (EWMH): sem ela não dá para encaixar.'}
        return {'available': True}
    if cmd == 'windows':
        return windows()
    original = request.get('window')
    window = int(original['id'] if original else request['id'])
    client_rect(window)  # 'closed' se já não existe
    if cmd == 'move':
        rect = request['rect']
        left, right, top, bottom = margins(window)
        place(window, [round(rect['x']) + left, round(rect['y']) + top,
                       max(1, round(rect['width']) - left - right), max(1, round(rect['height']) - top - bottom)],
              request.get('workspace'))
    elif cmd == 'hide':
        iconify(display, window, default_screen(display))
    elif cmd == 'restore':
        place(window, original['client'], original['workspace'])
        change_states(window, 1, original['states'])
        if original['minimized']:
            iconify(display, window, default_screen(display))
    elif cmd == 'raise':
        message(window, '_NET_RESTACK_WINDOW', 2, 0, 0)
        raise_window(display, window)
    elif cmd == 'focus':
        map_window(display, window)
        message(window, '_NET_ACTIVE_WINDOW', 2, 0, 0)
    else:
        raise ValueError('unknown command')
    return None


def main():
    for line in sys.stdin:
        request = json.loads(line)
        try:
            answer = {'seq': request.get('seq'), 'ok': True, 'result': handle(request)}
        except Exception as error:  # noqa: BLE001 - um pedido ruim não derruba o ajudante
            answer = {'seq': request.get('seq'), 'ok': False, 'error': str(error)}
        if display:
            sync(display, 0)
        sys.stdout.write(json.dumps(answer) + '\n')
        sys.stdout.flush()


if __name__ == '__main__':
    main()
