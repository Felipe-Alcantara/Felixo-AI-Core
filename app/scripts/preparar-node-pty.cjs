'use strict'

/**
 * `pretest`: deixa o node-pty pronto para o Node que vai rodar os testes.
 *
 * Só recompila quando o binário nativo não carrega (ele é N-API: o mesmo serve a
 * vários Node e ao Electron). E nunca por um `node_modules` ligado, como o de um
 * worktree: ali o npm trata o pacote como link e roda também o `prepare` dele
 * (`tsc -b`), que regrava o `lib` publicado para todos que usam a pasta.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const APP_ROOT = path.resolve(__dirname, '..')

/** Carrega os binários que o app usa nesta plataforma; lança se faltar algum. */
function carregarNativo() {
  // `require('node-pty')` não prova: no Windows ele só carrega o binário ao abrir a PTY.
  const { loadNativeModule } = require('node-pty/lib/utils')
  const nomes = process.platform === 'win32' ? ['conpty', 'conpty_console_list'] : ['pty']
  nomes.forEach((nome) => loadNativeModule(nome))
}

function recompilar() {
  const opcoes = { cwd: APP_ROOT, shell: true, stdio: 'inherit' }
  return spawnSync('npm rebuild node-pty', opcoes).status ?? 1
}

/** Devolve o código de saída do `pretest`. */
function prepararNodePty({
  appRoot = APP_ROOT,
  carregar = carregarNativo,
  rebuild = recompilar,
  avisar = console.error,
} = {}) {
  try {
    carregar()
    return 0
  } catch (erro) {
    const nodeModules = path.join(appRoot, 'node_modules')
    if (!fs.lstatSync(nodeModules, { throwIfNoEntry: false })?.isSymbolicLink()) return rebuild()
    avisar(
      `[test] o node-pty não carrega (${erro.message})\n` +
        '[test] app/node_modules é um link: recompilar daqui regravaria o pacote de outro checkout.\n' +
        '[test] rode `npm run rebuild:node` no checkout dono do node_modules.',
    )
    return 1
  }
}

if (require.main === module) process.exitCode = prepararNodePty()

module.exports = { carregarNativo, prepararNodePty }
