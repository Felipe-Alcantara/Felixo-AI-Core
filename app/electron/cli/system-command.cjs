'use strict'

/**
 * `felixo sistema`: o agente consulta e PROPÕE ajustes do computador. Mudar e
 * desfazer só acontecem no app, depois do clique da pessoa; este comando espera
 * a resposta. O que se pode fazer é a lista fechada de `services/system-recipes`.
 */

const { getAppPaths } = require('../core/app-paths.cjs')
const { createSystemRecipeService } = require('../services/system-recipes/service.cjs')

const USO = 'Use: felixo sistema listar|ler|propor|desfazer|historico (veja "felixo --help").'

function describeRecipe(receita) {
  const parametros = Object.entries(receita.parametros)
    .map(([nome, aceitos]) => `--${nome}=${Array.isArray(aceitos) ? aceitos.join('|') : '"..."'}`)
    .join(' ')
  return `${receita.id}  ${receita.rotulo}${parametros ? `  (propor ${receita.id} ${parametros})` : ''}`
}

function describeChange(mudanca) {
  const estado = mudanca.desfeito ? 'desfeita' : mudanca.ok === false ? 'falhou' : mudanca.ok ? 'aplicada' : 'não terminou'
  return `${mudanca.id}  ${estado}  ${mudanca.titulo}: ${mudanca.de} → ${mudanca.para}  (${mudanca.em})`
}

async function executarSistema({ verbo, argumento, opcoes }, dependencias) {
  const {
    criarServico = () => createSystemRecipeService({ userData: getAppPaths().userData }),
    criarPedidos,
    diretorioAtual,
    aguardar,
  } = dependencias
  const { json, ...params } = opcoes
  const responder = (dados, texto) => ({ saida: json === true ? JSON.stringify(dados, null, 2) : texto, codigo: 0 })

  try {
    const servico = criarServico()
    if (verbo === 'listar') {
      const receitas = servico.listar()
      return responder(
        { receitas: receitas.map(({ id, rotulo, nivel, parametros }) => ({ id, rotulo, nivel, parametros })) },
        receitas.map(describeRecipe).join('\n'),
      )
    }
    if (verbo === 'ler') {
      const receita = servico.receita(argumento)
      const texto = await receita.mostrar()
      return responder({ receita: receita.id, texto }, texto)
    }
    if (verbo === 'historico') {
      const mudancas = servico.historico()
      return responder({ mudancas }, mudancas.map(describeChange).join('\n') || 'Nenhum ajuste feito pelo app.')
    }

    let pedido
    if (verbo === 'propor') {
      // Recusa aqui, com o motivo, o que não está na lista ou tem valor errado.
      const plano = await servico.planejar(argumento, params)
      if (plano.de === plano.para) return responder({ mudou: false }, `Já está assim (${plano.titulo}: ${plano.para}). Nada a mudar.`)
      pedido = criarPedidos().pedir('sistema-aplicar', { receita: argumento, params: plano.params, origem: diretorioAtual() }, { retomarResposta: true })
    } else if (verbo === 'desfazer') {
      servico.mudancaParaDesfazer(argumento)
      pedido = criarPedidos().pedir('sistema-desfazer', { mudancaId: argumento, origem: diretorioAtual() }, { retomarResposta: true })
    } else {
      return { saida: '', erro: USO, codigo: 2 }
    }

    const resolvido = await aguardar(pedido.id)
    if (!resolvido) {
      return {
        saida: `Ninguém respondeu ainda e nada mudou. O pedido ${pedido.id} continua no painel de aprovações: rode o mesmo comando de novo para continuar esperando, ou confira com "felixo canvas ver-pedido ${pedido.id}".`,
        codigo: 1,
      }
    }
    if (resolvido.estado !== 'aceito') {
      return { saida: '', erro: `Recusado, nada mudou: ${resolvido.resultado?.message ?? 'motivo não informado'}`, codigo: 3 }
    }
    const { texto, mudancaId } = resolvido.resultado
    const desfazer = verbo === 'propor' && mudancaId ? ` Para desfazer: felixo sistema desfazer ${mudancaId}` : ''
    return responder(resolvido.resultado, `Feito. ${texto}.${desfazer}`)
  } catch (error) {
    return { saida: '', erro: error instanceof Error ? error.message : 'Não foi possível concluir.', codigo: 2 }
  }
}

module.exports = { executarSistema }
