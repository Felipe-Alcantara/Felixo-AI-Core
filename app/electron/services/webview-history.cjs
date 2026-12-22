'use strict'

/**
 * Histórico do bloco "Página Web" na troca de janela.
 *
 * Um `<webview>` não muda de documento: o antigo sai e outro nasce na janela de
 * destino (ver `SuperficieDestacavel`). Antes de sair, o histórico do guest fica
 * guardado aqui, com o estado de cada página (rolagem e formulário), e o guest
 * novo o recebe no lugar de abrir o endereço do zero.
 *
 * Nada disto vai para o renderer nem para o disco: o estado da página tem o que
 * a pessoa digitou.
 */

/** O guest novo nasce logo depois; passado isto, o guardado é descartado. */
const VALIDADE_MS = 10_000
/** Depois do primeiro uso só vale para o remonte imediato: mais tarde seria estado velho. */
const REMONTE_MS = 2_000

const endereco = (url) => {
  try {
    return new URL(url).href
  } catch {
    return ''
  }
}

function createWebviewHistoryCarrier({ fromId, fromPartition, now = Date.now }) {
  let guardados = []

  /** Chamado com o guest antigo ainda vivo. */
  function guardar(guestId) {
    const guest = typeof guestId === 'number' ? fromId(guestId) : null
    if (guest?.getType() !== 'webview') return false
    const entries = guest.navigationHistory.getAllEntries()
    const index = guest.navigationHistory.getActiveIndex()
    const url = endereco(entries[index]?.url)
    if (!url) return false
    // Só o mais novo de cada endereço e perfil.
    guardados = guardados.filter((item) => item.url !== url || item.session !== guest.session)
    guardados.push({ url, session: guest.session, entries, index, em: now() })
    return true
  }

  const vigente = (item) => now() - item.em < VALIDADE_MS

  /**
   * Do mesmo endereço e da mesma sessão (perfil). Não sai no primeiro uso: o bloco
   * pode montar o `<webview>` duas vezes seguidas (StrictMode), e só o último fica.
   * O primeiro uso encurta a validade para `REMONTE_MS`.
   */
  function achar(src, partition) {
    guardados = guardados.filter(vigente)
    if (!guardados.length) return null
    const url = endereco(src)
    const session = fromPartition(partition)
    const achado = guardados.find((item) => item.url === url && item.session === session)
    if (!achado) return null
    achado.em = Math.min(achado.em, now() - VALIDADE_MS + REMONTE_MS)
    return achado
  }

  /**
   * Instalar DEPOIS do endurecimento do attach (`registerWebviewLifecycle`): ele
   * troca um `src` vazio por `about:blank`, e o histórico só entra em um guest
   * que não carregou nada.
   */
  function attach(browserWindow) {
    let aguardando = []
    browserWindow.webContents.on('will-attach-webview', (_event, _webPreferences, params) => {
      const guardado = achar(params.src, params.partition)
      if (!guardado) return
      aguardando.push({ ...guardado, src: params.src })
      params.src = ''
    })
    browserWindow.webContents.on('did-attach-webview', (_event, guest) => {
      // Quem nasceu com endereço já está carregando (e ainda sem URL): só o que ficou vazio espera histórico.
      if (guest.isLoadingMainFrame()) return
      aguardando = aguardando.filter(vigente)
      const posicao = aguardando.findIndex((item) => item.session === guest.session)
      if (posicao < 0) return
      const [{ entries, index, src }] = aguardando.splice(posicao, 1)
      try {
        // A falha de carga aparece no bloco pelo `did-fail-load`; a mensagem tem a URL inteira.
        guest.navigationHistory.restore({ entries, index }).catch(() => {})
      } catch {
        // Sem histórico, mas nunca um bloco em branco.
        guest.loadURL(src).catch(() => {})
      }
    })
  }

  return { attach, guardar }
}

/** Uma só para o app: a janela que entrega o histórico não é a que o recebe. */
const webviewHistory = createWebviewHistoryCarrier({
  fromId: (id) => require('electron').webContents.fromId(id),
  fromPartition: (partition) => require('electron').session.fromPartition(partition),
})

/**
 * Síncrono de propósito (`sendSync`): a resposta só sai com o histórico lido, e
 * o renderer tira o `<webview>` logo em seguida.
 */
function registerWebviewHistoryIpcHandlers(ipcMain, historico = webviewHistory) {
  ipcMain.on('webview-history:keep', (event, guestId) => {
    let guardado = false
    try {
      guardado = historico.guardar(guestId)
    } finally {
      // Sem resposta o renderer ficaria parado esperando.
      event.returnValue = guardado
    }
  })
}

module.exports = {
  REMONTE_MS,
  VALIDADE_MS,
  createWebviewHistoryCarrier,
  registerWebviewHistoryIpcHandlers,
  webviewHistory,
}
