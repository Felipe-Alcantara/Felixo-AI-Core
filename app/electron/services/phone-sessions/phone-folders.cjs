'use strict'

/**
 * @module phone-folders
 * Quais pastas o celular pode abrir: as sugeridas a partir dos projetos da pessoa e a conferência
 * do que ela adiciona. Cada pasta é um servidor do Claude no ar, então a pasta-mãe que agrupa
 * vários projetos vale mais que uma entrada por projeto.
 */

const fs = require('node:fs')
const { appText } = require('../../core/app-locale.cjs')

const pathOf = (platformName) => (platformName === 'win32' ? require('node:path').win32 : require('node:path').posix)

/** No Windows e no macOS o disco não diferencia a caixa: `Proj` e `proj` são a mesma pasta. */
function normalize(folder, platformName) {
  const resolved = pathOf(platformName).resolve(folder)
  return platformName === 'linux' ? resolved : resolved.toLowerCase()
}

/** Pasta que existe agora. Disco de rede fora do ar faz o `stat` lançar, e não dizer que ela não existe. */
function isDirectory(folder, fileSystem = fs) {
  try {
    return fileSystem.statSync(folder).isDirectory()
  } catch {
    return false
  }
}

const sameFolder = (a, b, platformName = process.platform) => normalize(a, platformName) === normalize(b, platformName)

/** `folder` é a própria pasta ou uma acima dela. */
function contains(folder, inner, platformName) {
  const outer = normalize(folder, platformName)
  const target = normalize(inner, platformName)
  const { sep } = pathOf(platformName)
  return target === outer || target.startsWith(outer.endsWith(sep) ? outer : outer + sep)
}

function countProjects(folder, projects, platformName = process.platform) {
  return projects.filter((project) => contains(folder, project, platformName)).length
}

/**
 * @param {string[]} projects Pastas dos projetos da pessoa.
 * @returns {Array<{ path: string, projects: number }>} Da que cobre mais projetos para a que cobre menos.
 */
function suggestPhoneFolders(projects, { homeDir, platformName = process.platform }) {
  const { dirname } = pathOf(platformName)
  // A confiança na pasta pessoal nunca é guardada pelo Claude, e quem a contém é aberto demais.
  const allowed = projects.filter((project) => !contains(project, homeDir, platformName))
  const siblings = (project) => allowed.filter((other) => sameFolder(dirname(other), dirname(project), platformName)).length
  const isRoot = (folder) => dirname(folder) === folder

  const suggestions = []
  const add = (folder) => {
    if (suggestions.some((item) => contains(item, folder, platformName))) return
    suggestions.push(folder)
  }
  const parents = allowed
    .filter((project) => siblings(project) > 1)
    .map((project) => dirname(project))
    .filter((parent) => !isRoot(parent) && !contains(parent, homeDir, platformName))
  // A mais curta primeiro: a que contém as outras entra e elas não repetem.
  for (const folder of [...parents, ...allowed].sort((a, b) => a.length - b.length)) add(folder)
  return suggestions
    .map((path) => ({ path, projects: countProjects(path, allowed, platformName) }))
    .sort((a, b) => b.projects - a.projects)
}

/** Por que esta pasta não pode ser adicionada; `null` quando pode. */
function folderProblem(folder, { homeDir, platformName = process.platform, fileSystem = fs }) {
  if (sameFolder(folder, homeDir, platformName)) {
    return appText(
      'O Claude não guarda a confiança na pasta pessoal. Escolha uma pasta dentro dela.',
      "Claude doesn't remember trust for your home folder. Choose a folder inside it.",
    )
  }
  if (!pathOf(platformName).isAbsolute(folder) || !isDirectory(folder, fileSystem)) {
    return appText('Esta pasta não existe mais.', 'This folder no longer exists.')
  }
  return null
}

module.exports = { countProjects, folderProblem, isDirectory, sameFolder, suggestPhoneFolders }
