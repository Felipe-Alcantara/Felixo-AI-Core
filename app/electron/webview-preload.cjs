'use strict'

/**
 * Único preload dos blocos Página Web (fixado em `navigation-guard.cjs`). Serve
 * aos scripts de usuário (roda os de `document-start` antes do código da página
 * e abre a escrita de `GM_setValue`) e faz a consulta de permissão dizer
 * "perguntar" quando ninguém respondeu. Nenhuma ponte fica ao alcance do site.
 * Preload em sandbox não lê arquivos do app: o número do mundo repete
 * `MUNDO_ISOLADO_SCRIPTS` (há teste).
 */

const { contextBridge, ipcRenderer, webFrame } = require('electron')

const MUNDO_ISOLADO_SCRIPTS = 1158

contextBridge.exposeInIsolatedWorld(MUNDO_ISOLADO_SCRIPTS, 'felixoGM', {
  set: (id, chave, valor) => ipcRenderer.send('userscripts:set-value', { id, chave, valor }),
})

// O Electron só sabe "concedido" ou "negado": sem decisão, o site que olha antes
// de pedir (`Notification.permission`, `permissions.query`) lia "negado" e nunca
// pedia. Nada é concedido aqui: o pedido continua indo para a faixa do bloco.
// A função roda no mundo da página, então não pode usar nada de fora dela.
contextBridge.executeInMainWorld({
  func: (semResposta) => {
    const notificacao = window.Notification
    const lerEstado = notificacao && Object.getOwnPropertyDescriptor(notificacao, 'permission')?.get
    if (lerEstado) {
      Object.defineProperty(notificacao, 'permission', {
        configurable: true,
        enumerable: true,
        get: () => {
          const estado = lerEstado.call(notificacao)
          return estado === 'denied' && semResposta('notifications') ? 'default' : estado
        },
      })
    }
    const permissoes = navigator.permissions
    if (!permissoes?.query) return
    const consultar = permissoes.query.bind(permissoes)
    permissoes.query = (descritor) =>
      consultar(descritor).then((status) => {
        const ler = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(status), 'state')?.get
        if (ler) {
          Object.defineProperty(status, 'state', {
            configurable: true,
            get: () => {
              const estado = ler.call(status)
              return estado === 'denied' && semResposta(descritor.name) ? 'prompt' : estado
            },
          })
        }
        return status
      })
  },
  args: [(nome) => ipcRenderer.sendSync('webview-permissions:unanswered', nome) === true],
})

for (const { mundo, codigo } of ipcRenderer.sendSync('userscripts:document-start') ?? []) {
  if (mundo === 'isolado') void webFrame.executeJavaScriptInIsolatedWorld(MUNDO_ISOLADO_SCRIPTS, [{ code: codigo }])
  else void webFrame.executeJavaScript(codigo)
}
