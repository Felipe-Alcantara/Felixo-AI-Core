'use strict'

/**
 * @module cli-update-guard
 * Atualiza uma CLI sem deixar a pessoa sem ela: a versão que abre fica guardada
 * enquanto o npm trabalha e volta se, no fim, a CLI não abrir mais.
 *
 * O npm desfaz a própria troca quando sai com erro, mas não quando termina com
 * código 0 sem o binário da plataforma, nem quando é encerrado no meio (prazo,
 * desligamento). Reinstalar a versão anterior dependeria da rede, que costuma ser
 * a causa da falha, e de um cache que o app zera acima de 200 MB. Por isso a
 * guarda é local, com links físicos: os 500 MB do Codex ficam guardados na hora,
 * sem ocupar disco a mais e com a CLI aberta (medido no Windows em 22/12/2026).
 */

const fsp = require('node:fs/promises')
const path = require('node:path')

/**
 * @template {{ ok: boolean, message: string, output: string }} T
 * @param {object} options
 * @param {() => boolean} options.canOpen - A CLI está inteira no disco agora?
 * @param {string} options.packageDir - Pasta do pacote no `node_modules` global.
 * @param {string} options.binDir - Pasta dos atalhos que o npm cria.
 * @param {string} options.command - Nome do atalho, sem extensão.
 * @param {string} options.backupRoot - Pasta só desta guarda; é apagada no fim.
 * @param {() => Promise<T>} options.update
 * @returns {Promise<T & { restored?: boolean }>} `restored`: a atualização falhou e a versão anterior voltou a abrir.
 */
async function updateKeepingPrevious({ canOpen, packageDir, binDir, command, backupRoot, update }) {
  // Já não abria: não há o que guardar. Sem permissão de escrita (global do sistema
  // no Linux) o npm também não consegue mexer nela.
  if (!canOpen() || !(await isWritable(path.dirname(packageDir)))) return update()

  try {
    let saved
    try {
      saved = await savePrevious({ packageDir, binDir, command, backupRoot })
    } catch (error) {
      return {
        ok: false,
        message: 'O app não conseguiu guardar a versão atual antes de atualizar, então não mexeu nela. Veja se há espaço livre no disco.',
        output: String(error?.message ?? error),
      }
    }

    const result = await update().catch((error) => ({
      ok: false,
      message: String(error?.message ?? error),
      output: '',
    }))
    if (canOpen()) return result

    let restoreError = ''
    try {
      await saved.restore()
    } catch (error) {
      restoreError = `A versão anterior não voltou: ${error?.message ?? error}`
    }
    return {
      ...result,
      ok: false,
      message: result.ok ? 'O npm terminou, mas a CLI ficou sem o atalho ou sem o programa.' : result.message,
      output: [result.output, restoreError].filter(Boolean).join('\n'),
      restored: canOpen(),
    }
  } finally {
    // Melhor esforço: o que ficar preso sai na próxima atualização.
    await fsp.rm(backupRoot, { recursive: true, force: true }).catch(() => {})
  }
}

async function savePrevious({ packageDir, binDir, command, backupRoot }) {
  await fsp.mkdir(backupRoot, { recursive: true })
  // Pasta nova a cada vez: a sobra de uma rodada interrompida pode estar presa.
  const folder = await fsp.mkdtemp(path.join(backupRoot, 'anterior-'))
  const savedPackage = path.join(folder, 'pacote')
  await linkTree(packageDir, savedPackage)

  const shims = (await fsp.readdir(binDir)).filter((name) => name === command || name.startsWith(`${command}.`))
  for (const name of shims) await copyEntry(path.join(binDir, name), path.join(folder, name))

  return {
    restore: async () => {
      // O que não sair (arquivo preso) é sobrescrito pela cópia abaixo.
      await fsp.rm(packageDir, { recursive: true, force: true }).catch(() => {})
      await linkTree(savedPackage, packageDir)
      for (const name of shims) {
        await fsp.rm(path.join(binDir, name), { force: true })
        await copyEntry(path.join(folder, name), path.join(binDir, name))
      }
    },
  }
}

/** Replica a árvore com links físicos; onde não dá (outro disco, sistema sem suporte), copia. */
async function linkTree(source, target) {
  await fsp.mkdir(target, { recursive: true })
  for (const entry of await fsp.readdir(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name)
    const to = path.join(target, entry.name)
    if (entry.isDirectory()) await linkTree(from, to)
    else if (entry.isFile()) await fsp.link(from, to).catch(() => copyEntry(from, to))
    else await copyEntry(from, to)
  }
}

/** Atalho do npm no POSIX é link simbólico relativo: vai como está, sem resolver o destino. */
function copyEntry(from, to) {
  return fsp.cp(from, to, { verbatimSymlinks: true })
}

async function isWritable(directory) {
  try {
    await fsp.access(directory, fsp.constants.W_OK)
    return true
  } catch {
    return false
  }
}

module.exports = { updateKeepingPrevious }
