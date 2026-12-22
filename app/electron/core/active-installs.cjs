/**
 * @module active-installs
 * Instalações de CLI em andamento, para o botão Cancelar e a saída do app conseguirem
 * interrompê-las. Quem instala recebe o `signal` e encerra a própria árvore de processos.
 */

// Poucos segundos: cobre o kill da árvore e a volta da versão anterior sem prender o fechamento.
const QUIT_TIMEOUT_MS = 8000

/** @type {Map<AbortController, { key: string, result: Promise<unknown> }>} */
const active = new Map()

/**
 * Roda uma instalação que pode ser interrompida de fora.
 *
 * @template T
 * @param {string} key - O que se cancela junto (`cancelInstalls`).
 * @param {(signal: AbortSignal) => Promise<T> | T} install
 * @returns {Promise<T>}
 */
function trackInstall(key, install) {
  const controller = new AbortController()
  const result = (async () => install(controller.signal))().finally(() => active.delete(controller))
  active.set(controller, { key, result })
  return result
}

/** @returns {boolean} Havia instalação com essa chave em andamento. */
function cancelInstalls(key) {
  const found = [...active].filter(([, entry]) => entry.key === key)
  for (const [controller] of found) controller.abort()
  return found.length > 0
}

/** Cancela tudo e espera as árvores de processos morrerem, com teto. */
async function abortActiveInstalls({ timeoutMs = QUIT_TIMEOUT_MS } = {}) {
  const entries = [...active]
  // Saem do registro já: passado o teto, a saída não pode ficar presa de novo.
  active.clear()
  for (const [controller] of entries) controller.abort()

  let timer
  await Promise.race([
    Promise.allSettled(entries.map(([, entry]) => entry.result)),
    new Promise((resolve) => {
      timer = setTimeout(resolve, timeoutMs)
    }),
  ])
  clearTimeout(timer)
}

/**
 * Para o `will-quit` (depois da confirmação de fechar, que ainda pode desistir):
 * havendo instalação, segura a saída até ela parar e então pede para sair de novo.
 *
 * @returns {boolean} Segurou a saída.
 */
function holdQuitForInstalls(event, app, options) {
  if (active.size === 0) return false
  event.preventDefault()
  void abortActiveInstalls(options).finally(() => app.quit())
  return true
}

module.exports = {
  abortActiveInstalls,
  cancelInstalls,
  holdQuitForInstalls,
  trackInstall,
}
