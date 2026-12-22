'use strict'

/**
 * @module services/system-recipes/service
 * Aplica e desfaz as receitas e guarda o registro em
 * `userData/sistema/registro.jsonl`: antes, depois, quem pediu, quando e como
 * terminou. A linha com o valor anterior é gravada ANTES de mexer no sistema,
 * para o desfazer existir mesmo se o app cair no meio.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const { createRecipes, validarParametros } = require('./recipes.cjs')
const { appText } = require('../../core/app-locale.cjs')

const ID_MUDANCA = /^s-[0-9a-f]{8}$/

function createSystemRecipeService({
  userData,
  recipes = createRecipes(),
  agora = () => new Date(),
  criarId = () => `s-${crypto.randomBytes(4).toString('hex')}`,
}) {
  const arquivo = path.join(userData, 'sistema', 'registro.jsonl')

  function anotar(linha) {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true })
    fs.appendFileSync(arquivo, `${JSON.stringify(linha)}\n`)
  }

  /** As mudanças, da mais nova à mais antiga. Cada linha completa a de mesmo id. */
  function historico() {
    let texto
    try {
      texto = fs.readFileSync(arquivo, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
    const mudancas = new Map()
    for (const linha of texto.split('\n')) {
      try {
        const item = JSON.parse(linha)
        mudancas.set(item.id, { ...mudancas.get(item.id), ...item })
      } catch {
        // Linha vazia ou cortada por uma queda: as outras continuam valendo.
      }
    }
    return [...mudancas.values()].reverse()
  }

  function receita(id) {
    const achada = recipes.find((item) => item.id === id)
    if (!achada) throw new Error(appText(`Não existe a receita "${id}" neste computador (veja "felixo sistema listar").`, `There's no recipe "${id}" on this computer (see "felixo sistema listar").`))
    return achada
  }

  /** O que a mudança faria agora, sem mexer em nada. */
  async function planejar(id, params) {
    const item = receita(id)
    if (item.nivel !== 'ajuste') throw new Error(`"${id}" só consulta: use "felixo sistema ler ${id}".`)
    const validos = validarParametros(item, params)
    const antes = await item.ler(validos)
    const depois = item.destino(validos, antes)
    return { receita: item, params: validos, antes, depois, de: item.texto(antes), para: item.texto(depois), titulo: item.titulo(antes) }
  }

  /** Grava um estado e confere lendo de volta. */
  async function trocar(item, params, estado, esperado) {
    try {
      await item.escrever(estado)
    } catch (error) {
      if (!error.cmd) throw error
      // Erro de comando traz a linha inteira: quem clicou precisa de uma frase.
      console.error('[felixo] ajuste recusado pelo sistema:', error.stderr || error.message)
      throw new Error(appText('O computador não aceitou a mudança.', 'The computer didn\'t accept the change.'), { cause: error })
    }
    if (item.texto(await item.ler(params)) !== esperado) throw new Error(appText('O computador não aceitou a mudança.', 'The computer didn\'t accept the change.'))
  }

  async function aplicar(id, params, { origem = '' } = {}) {
    const plano = await planejar(id, params)
    const texto = `${plano.titulo}: ${plano.para}`
    if (plano.de === plano.para) return { mudancaId: null, texto }

    const mudancaId = criarId()
    const { titulo, antes, de, para } = plano
    anotar({ id: mudancaId, receita: id, titulo, params: plano.params, antes, de, para, origem, em: agora().toISOString() })
    try {
      await trocar(plano.receita, plano.params, plano.depois, para)
    } catch (error) {
      // Pode ter gravado pela metade: tenta voltar antes de avisar.
      await plano.receita.escrever(antes).catch(() => {})
      anotar({ id: mudancaId, ok: false, mensagem: error.message })
      throw error
    }
    anotar({ id: mudancaId, ok: true })
    return { mudancaId, texto }
  }

  function mudancaParaDesfazer(id) {
    const mudanca = ID_MUDANCA.test(id) ? historico().find((item) => item.id === id) : null
    if (!mudanca?.receita) throw new Error(appText('Essa mudança não está no registro (veja "felixo sistema historico").', 'This change isn\'t in the record (see "felixo sistema historico").'))
    if (mudanca.desfeito) throw new Error(appText('Essa mudança já foi desfeita.', 'This change has already been undone.'))
    return mudanca
  }

  async function desfazer(id) {
    const mudanca = mudancaParaDesfazer(id)
    const item = receita(mudanca.receita)
    await trocar(item, validarParametros(item, mudanca.params), mudanca.antes, mudanca.de)
    anotar({ id, desfeito: agora().toISOString() })
    return { mudancaId: id, texto: `${mudanca.titulo}: ${mudanca.de}` }
  }

  return {
    listar: () => recipes,
    receita,
    planejar,
    aplicar,
    desfazer,
    mudancaParaDesfazer,
    historico,
  }
}

module.exports = { ID_MUDANCA, createSystemRecipeService }
