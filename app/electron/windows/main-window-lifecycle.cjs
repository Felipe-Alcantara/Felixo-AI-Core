'use strict'

/**
 * A janela principal do momento. Fechá-la encerra o app (`app-lifecycle.cjs`);
 * se o processo ainda estiver vivo sem ela, voltar a ele (`activate`, segunda
 * abertura, arquivo pelo Finder) abre outra por aqui, com as mesmas ligações.
 *
 * Uma `BrowserWindow` fechada continua sendo um objeto, e até ler o
 * `webContents` dela lança "Object has been destroyed". Por isso `current()`
 * nunca devolve uma janela destruída.
 *
 * O módulo não importa `electron`: a janela vem de `openWindow`.
 */
function createMainWindowLifecycle() {
  let mainWindow = null
  let openWindow = null

  const current = () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null)

  /** A janela viva, ou uma nova. Antes do `start` e depois do `stop` não abre nada. */
  function ensure() {
    if (!current() && openWindow) mainWindow = openWindow()
    return current()
  }

  return {
    current,
    ensure,
    /** Abre a primeira janela; daqui em diante `ensure` e `focus` podem abrir outra. */
    start(open) {
      openWindow = open
      return ensure()
    },
    /** O app está saindo: nenhuma janela nova. */
    stop() {
      openWindow = null
    },
    /** Traz a janela para a frente. A recém-aberta aparece sozinha no primeiro quadro (`revealWhenPainted`). */
    focus() {
      const existing = current()
      if (!existing) return ensure()
      if (existing.isMinimized()) existing.restore()
      existing.show()
      existing.focus()
      return existing
    },
    /** Já houve janela principal, mesmo que fechada? */
    wasCreated: () => mainWindow !== null,
  }
}

module.exports = { createMainWindowLifecycle }
