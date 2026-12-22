'use strict'

/**
 * @module meus-dominios
 * A lista de domínios .br que a pessoa acompanha, com os avisos de vencimento a
 * 60, 30 e 7 dias (e depois de vencido).
 *
 * A política do Registro.br proíbe consulta em massa: cada domínio é consultado
 * no máximo uma vez por dia, e a lista tem teto. O aviso sai da data guardada,
 * então continua valendo sem internet.
 */

const nodeFs = require('node:fs')
const { writeFileAtomically } = require('../../core/atomic-write.cjs')
const { consultarDominio, validarNome } = require('./registro-br-rdap.cjs')

const DIA = 24 * 60 * 60 * 1000
const MAXIMO = 20

/** Dias de calendário até a data do Registro.br (a mesma que o painel dele mostra). */
function diasAte(venceEm, agora) {
  const hoje = new Date(agora)
  return Math.round((Date.parse(venceEm.slice(0, 10)) - Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / DIA)
}

/** O aviso pendente de um domínio, ou `null`. Cada marco avisa de novo, mesmo com o anterior já visto. */
function avisoDe(item, agora) {
  if (!item.venceEm) return null
  const dias = diasAte(item.venceEm, agora)
  const marco = dias < 0 ? 0 : [7, 30, 60].find((limite) => dias <= limite)
  if (marco === undefined) return null
  const chave = `${item.venceEm.slice(0, 10)}:${marco}`
  return item.vistoMarco === chave ? null : { dominio: item.dominio, venceEm: item.venceEm, dias, chave }
}

function createMeusDominios({ filePath, consultar = consultarDominio, agora = Date.now, fs = nodeFs }) {
  // Cada ação lê, consulta e regrava o arquivo: em paralelo, uma apagaria a outra.
  let fila = Promise.resolve()
  const emFila = (acao) => {
    const feito = fila.then(acao)
    fila = feito.catch(() => {})
    return feito
  }

  function ler() {
    let texto
    try {
      texto = fs.readFileSync(filePath, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
    // Arquivo estragado lança: tratar como vazio apagaria a lista na próxima gravação.
    let dominios
    try {
      dominios = JSON.parse(texto)?.dominios
    } catch {
      // Cai na mesma mensagem de formato.
    }
    if (!Array.isArray(dominios)) {
      throw new Error('A lista de domínios está estragada (meus-dominios.json, na pasta de configuração do app).')
    }
    return dominios
  }

  const gravar = (dominios) => writeFileAtomically(fs, filePath, `${JSON.stringify({ dominios }, null, 2)}\n`)
  const responder = (dominios) => ({ ok: true, dominios, avisos: dominios.map((item) => avisoDe(item, agora())).filter(Boolean) })

  /** O que a lista guarda de uma consulta. Sem data (falha ou nome liberado), a data antiga fica. */
  const comConsulta = (item, resultado) => ({
    ...item,
    consultadoEm: agora(),
    falha: resultado.ok ? undefined : resultado.message,
    ...(resultado.ok ? { situacao: resultado.situacao, zona: resultado.zona ?? null } : {}),
    ...(resultado.venceEm ? { venceEm: resultado.venceEm } : {}),
  })

  return {
    conferir: () =>
      emFila(async () => {
        const dominios = ler()
        let mudou = false
        for (const [indice, item] of dominios.entries()) {
          if (agora() - item.consultadoEm < DIA) continue
          dominios[indice] = comConsulta(item, await consultar(item.dominio))
          mudou = true
        }
        if (mudou) gravar(dominios)
        return responder(dominios)
      }),

    adicionar: (nome) =>
      emFila(async () => {
        const valido = validarNome(nome)
        if (!valido.ok) return valido
        const dominios = ler()
        if (dominios.length >= MAXIMO) return { ok: false, message: `A lista vai até ${MAXIMO} domínios.` }
        const resultado = await consultar(valido.dominio)
        if (!resultado.ok) return resultado
        if (resultado.situacao !== 'registrado') {
          return { ok: false, message: `${valido.dominio} não está registrado: confira o nome.` }
        }
        if (dominios.some((item) => item.dominio === resultado.dominio)) {
          return { ok: false, message: `${resultado.dominio} já está na lista.` }
        }
        const atualizados = [...dominios, comConsulta({ dominio: resultado.dominio }, resultado)]
        gravar(atualizados)
        return responder(atualizados)
      }),

    remover: (dominio) =>
      emFila(() => {
        const dominios = ler().filter((item) => item.dominio !== dominio)
        gravar(dominios)
        return responder(dominios)
      }),

    marcarVisto: (dominio, chave) =>
      emFila(() => {
        const dominios = ler().map((item) => (item.dominio === dominio ? { ...item, vistoMarco: String(chave) } : item))
        gravar(dominios)
        return responder(dominios)
      }),
  }
}

module.exports = { avisoDe, createMeusDominios }
