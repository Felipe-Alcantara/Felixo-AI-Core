/**
 * Preload do `node.cmd` do app no Windows (`node -r`): entrega o console às CLIs
 * em JavaScript numa máquina sem Node.
 *
 * O Electron rodando como Node é um executável GUI e o descritor 0 dele não é o
 * console: `process.stdin.isTTY` fica `undefined` e a CLI (o Gemini) cai no modo
 * sem tela. Aqui `process.stdin` passa a ler `CONIN$`. Vale para o JavaScript do
 * processo e dos que ele relançar com `process.execArgv`; um filho nativo continua
 * herdando o descritor 0 (por isso o Codex tem o atalho nativo).
 *
 * `managed-cli-runtime.cjs` copia este arquivo para `clis\runtime-bin`.
 */

const fs = require('node:fs')
const tty = require('node:tty')
const { isMainThread } = require('node:worker_threads')

try {
  // Só com a saída no console e a entrada num dispositivo de caractere: pipe e arquivo ficam como estão.
  // shortcut: `< NUL` também é dispositivo de caractere e passa a ler o teclado; separar quando o Node souber distinguir.
  if (process.platform === 'win32' && isMainThread && !tty.isatty(0) && tty.isatty(1) && fs.fstatSync(0).isCharacterDevice()) {
    let stream
    Object.defineProperty(process, 'stdin', {
      configurable: true,
      enumerable: true,
      get() {
        if (!stream) {
          const fd = fs.openSync('\\\\.\\CONIN$', 'r+')
          stream = new tty.ReadStream(fd)
          stream.fd = fd
          // Como o `process.stdin` do Node: `pause()` para a leitura, senão o pai come as teclas do filho.
          stream.on('pause', () => process.nextTick(() => {
            if (stream._handle?.reading && !stream.readableLength) {
              stream._handle.reading = false
              stream._handle.readStop()
            }
          }))
        }
        return stream
      },
    })
    // O aviso de redimensionamento também não chega nesse caso; reler o tamanho o dispara.
    setInterval(() => process.stdout._refreshSize?.(), 300).unref()
  }
} catch {
  // Sem console para abrir: a CLI segue como antes.
}
