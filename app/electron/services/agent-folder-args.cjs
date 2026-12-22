'use strict'

// Confere, no processo principal e na hora do spawn, as pastas liberadas que o agente vai receber
// (`--add-dir` / `--include-directories`): a pasta pode ter sumido, virado atalho para o sistema ou
// para a rede desde a escolha (e os argumentos são reaproveitados ao reiniciar e retomar).

const nodeFs = require('node:fs')

const FOLDER_FLAG = /^--(?:add-dir|include-directories)=(.*)$/s
// Mesma lista do renderer (src/features/canvas/services/agent-folders.ts).
const SYSTEM_FOLDERS =
  /^(?:[a-z]:\/(?:windows|program files(?: \(x86\))?|programdata)\/|\/(?:etc|bin|sbin|usr|var|system|library|boot|proc|dev)\/)/i

const slashes = (folder) => folder.trim().replace(/\\/g, '/').replace(/\/+$/, '')

/** A mesma grafia de regra que o renderer usa no "só ler" do Claude. */
function claudeDenyEdit(folder) {
  const pattern = slashes(folder).replace(/[[\]]/g, '?')
  const drive = /^([a-z]):\/(.*)$/i.exec(pattern)
  return `--disallowedTools=Edit(${drive ? `//${drive[1].toLowerCase()}/${drive[2]}` : `/${pattern}`}/**)`
}

/** Motivo para não liberar a pasta, ou o caminho real dela. */
function checkFolder(folder, fs) {
  const network = { reason: 'é uma pasta de rede' }
  // Antes de tocar no disco: abrir um caminho de rede pode pendurar o app.
  if (slashes(folder).startsWith('//')) return network
  let real
  try {
    real = fs.realpathSync.native(folder)
    if (!fs.statSync(real).isDirectory()) return { reason: 'não é uma pasta' }
  } catch {
    return { reason: 'não existe ou não pode ser lida' }
  }
  // No macOS, /etc é um atalho para /private/etc.
  const target = slashes(real).replace(/^\/private(?=\/etc(?:\/|$))/, '')
  if (target.startsWith('//')) return network
  if (!target || /^[a-z]:$/i.test(target)) return { reason: 'é a raiz do disco' }
  if (SYSTEM_FOLDERS.test(`${target}/`)) return { reason: 'é uma pasta do sistema' }
  return { real }
}

/**
 * Tira dos argumentos as pastas que não passam na conferência. Quando a pasta é um atalho
 * em "só ler" no Claude, a proibição de editar vale também para o destino dele.
 *
 * @returns {{ args: string[], rejected: Array<{ folder: string, reason: string }> }}
 */
function checkAgentFolderArgs(args, fs = nodeFs) {
  const kept = []
  const extraDenies = []
  const rejected = []
  for (const arg of args) {
    const folder = FOLDER_FLAG.exec(String(arg))?.[1]
    if (folder === undefined) {
      kept.push(arg)
      continue
    }
    const { real, reason } = checkFolder(folder, fs)
    if (reason) {
      rejected.push({ folder, reason })
      continue
    }
    kept.push(arg)
    const deny = claudeDenyEdit(folder)
    if (args.includes(deny) && claudeDenyEdit(real).toLowerCase() !== deny.toLowerCase()) {
      extraDenies.push(claudeDenyEdit(real))
    }
  }
  return { args: [...kept, ...extraDenies], rejected }
}

module.exports = { checkAgentFolderArgs }
