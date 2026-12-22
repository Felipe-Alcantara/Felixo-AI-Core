/**
 * Decide whether closing the last window should terminate Electron.
 *
 * It does, on every platform: closing the window on macOS must not leave the app
 * and its agents running in the Dock. The warning about live agents comes before
 * the window closes (`close-guard.cjs`); on Windows and Linux the tray hides the
 * window instead, so it never gets here.
 *
 * No `--release-smoke` quem encerra é o próprio smoke (`app.exit`): a janela
 * oculta da CSP fecha antes do PTY, e sair ali derrubava o resto do smoke no
 * Windows e no Linux.
 *
 * Antes de a janela principal existir também não: a migração do
 * `localStorage` para a origem `app://` (`renderer-origin-migration.cjs`) abre
 * e fecha janelas ocultas no início, e o app saía antes de abrir (medido no
 * pacote: código 0, com o marcador da migração gravado).
 *
 * @param {object} [options]
 * @param {boolean} [options.isReleaseSmoke]
 * @param {boolean} [options.mainWindowCreated] - Sem o valor, conta como criada.
 * @returns {boolean}
 */
function shouldQuitWhenAllWindowsClosed({ isReleaseSmoke = false, mainWindowCreated = true } = {}) {
  return !isReleaseSmoke && mainWindowCreated
}

module.exports = { shouldQuitWhenAllWindowsClosed }
