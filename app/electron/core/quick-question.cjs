'use strict'

const fs = require('node:fs')
const path = require('node:path')

/**
 * Pergunta rápida pelo processo principal: o argumento que a abre de fora do app
 * (atalho criado no próprio sistema, o caminho que funciona no Wayland) e a pasta
 * onde a CLI roda, para ela não nascer dentro de um projeto nem na pasta da pessoa.
 */
const QUICK_QUESTION_ARG = '--pergunta'
const QUICK_QUESTION_FOLDER = 'pergunta-rapida'

/**
 * `felixo-ai-core --pergunta` pede a caixa. A forma sem traços também vale: no
 * Windows empacotado o Chromium pode consumir switches desconhecidos (main.cjs).
 */
function wantsQuickQuestion(argv) {
  return Array.isArray(argv) && argv.some((arg) => arg === QUICK_QUESTION_ARG || arg === 'pergunta')
}

/** Garante e devolve `<userData>/pergunta-rapida`. */
function ensureQuickQuestionFolder(userDataPath, fsApi = fs) {
  const folder = path.join(userDataPath, QUICK_QUESTION_FOLDER)
  fsApi.mkdirSync(folder, { recursive: true })
  return folder
}

module.exports = { QUICK_QUESTION_ARG, QUICK_QUESTION_FOLDER, wantsQuickQuestion, ensureQuickQuestionFolder }
