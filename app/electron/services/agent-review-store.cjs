'use strict'

/**
 * @module agent-review-store
 * Pareamento produtor × checador: o resultado do produtor fica RETIDO até o
 * checador aprovar.
 *
 * A retenção é estrutural, não uma promessa de prompt: `enviar` copia o
 * arquivo para `entrega.md` e a cópia liberada (`liberado.md`) só passa a
 * existir dentro de `aprovar`. O produtor recebe o caminho liberado apenas
 * quando o checador aprova; a recusa grava o motivo no histórico e no
 * `recusas.md` do time (que sobrevive a reinício). O terminal que enviou não
 * decide a própria revisão. Depois do limite de recusas, só a pessoa libera
 * uma nova rodada (`liberarNovaRodada`, pelo painel do canvas).
 *
 * Só node:fs: o comando `felixo` roda em Node puro, sem Electron.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { appText } = require('../core/app-locale.cjs')

/** Recusas seguidas do mesmo arquivo antes de parar e chamar a pessoa. */
const LIMITE_DE_RECUSAS = 3
const TAMANHO_MAXIMO_BYTES = 1024 * 1024
const ID_VALIDO = /^rev-[a-z0-9]+$/
// shortcut: nada apaga revisões; depois disto o que não espera a pessoa só sai do painel, sem botão de dispensar.
const VALIDADE_NO_PAINEL_MS = 7 * 86_400_000

/**
 * @param {{ pasta: string, agora?: () => Date, registrar?: (acao: object) => void }} opcoes
 *   `registrar` recebe cada decisão no formato de agent-action-log.cjs.
 */
function criarRepositorioDeRevisoes({ pasta, agora = () => new Date(), registrar = () => {} }) {
  const pastaDe = (id) => path.join(pasta, id)
  const arquivoJson = (id) => path.join(pastaDe(id), 'review.json')

  function ler(id) {
    if (!ID_VALIDO.test(String(id))) return null
    try {
      return JSON.parse(fs.readFileSync(arquivoJson(id), 'utf8'))
    } catch {
      return null
    }
  }

  function salvar(revisao) {
    fs.writeFileSync(arquivoJson(revisao.id), JSON.stringify(revisao, null, 2), 'utf8')
  }

  function listar() {
    let nomes = []
    try {
      nomes = fs.readdirSync(pasta)
    } catch {
      return []
    }
    return nomes
      .map(ler)
      .filter(Boolean)
      // `sequencia` desempata revisões criadas no mesmo milissegundo (o CI rápido faz isso); as antigas não a têm.
      .sort((a, b) => a.criadaEm.localeCompare(b.criadaEm) || (a.sequencia ?? 0) - (b.sequencia ?? 0))
  }

  const pendentes = () => listar().filter((revisao) => revisao.estado === 'pendente')

  /** Resolve o id opcional: sem id, vale a única pendente. */
  function resolverId(id) {
    if (id) return { ok: true, revisao: ler(id) }
    const abertas = pendentes()
    if (abertas.length === 1) return { ok: true, revisao: abertas[0] }
    return {
      ok: false,
      message: abertas.length === 0
        ? 'Não há revisão pendente.'
        : `Há ${abertas.length} revisões pendentes; informe o id: ${abertas.map((r) => r.id).join(', ')}.`,
    }
  }

  /** A cadeia de recusas do mesmo arquivo: a última revisão dele decide a rodada. */
  function ultimaDoArquivo(arquivo) {
    return listar().filter((revisao) => revisao.arquivo === arquivo).pop() ?? null
  }

  /**
   * @param {{ arquivo: string, produtor?: string | null, papel?: string | null, reiniciar?: boolean }} dados
   *   `produtor` é o id do terminal que envia; fora de um terminal do app, nenhum.
   */
  function enviar({ arquivo, produtor = null, papel = null, reiniciar = false }) {
    const absoluto = path.resolve(arquivo)
    if (path.extname(absoluto).toLowerCase() !== '.md') {
      return { ok: false, message: 'Envie um arquivo .md com o resultado.' }
    }
    let stat
    try {
      stat = fs.statSync(absoluto)
    } catch {
      return { ok: false, message: `Arquivo não encontrado: ${absoluto}` }
    }
    if (!stat.isFile() || stat.size > TAMANHO_MAXIMO_BYTES) {
      return { ok: false, message: 'O resultado precisa ser um arquivo de até 1 MB.' }
    }

    const anterior = ultimaDoArquivo(absoluto)
    if (anterior?.estado === 'pendente') {
      return { ok: false, message: `Este arquivo já está em revisão (${anterior.id}).` }
    }
    if (anterior?.estado === 'escalada' && !reiniciar) {
      return {
        ok: false,
        message: `Este arquivo foi recusado ${LIMITE_DE_RECUSAS} vezes seguidas. Pare e avise a pessoa; só ela libera uma nova rodada, no painel de revisões do canvas.`,
      }
    }

    const rodada = anterior?.estado === 'recusada' ? anterior.rodada + 1 : 1
    const sequencia = Math.max(0, ...listar().map((revisao) => revisao.sequencia ?? 0)) + 1
    const id = `rev-${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`
    fs.mkdirSync(pastaDe(id), { recursive: true })
    fs.copyFileSync(absoluto, path.join(pastaDe(id), 'entrega.md'))
    const revisao = {
      id,
      arquivo: absoluto,
      produtor,
      papel,
      estado: 'pendente',
      rodada,
      criadaEm: agora().toISOString(),
      sequencia,
      historico: [{ em: agora().toISOString(), evento: 'enviada' }],
    }
    salvar(revisao)
    return { ok: true, revisao }
  }

  /** A revisão que `quem` (id do terminal) pode decidir agora. */
  // shortcut: o id vem do ambiente e o produtor consegue apagá-lo ou trocá-lo; barra o engano, não a fraude,
  // até o `felixo` ter um canal autenticado.
  function paraDecidir(id, quem) {
    const { ok, revisao, message } = resolverId(id)
    if (!ok) return { ok, message }
    if (!revisao) return { ok: false, message: appText('Revisão não encontrada.', 'Review not found.') }
    if (revisao.estado !== 'pendente') {
      return { ok: false, message: appText(`Esta revisão já está ${revisao.estado}.`, `This review is already ${revisao.estado}.`) }
    }
    if (quem && revisao.produtor === quem) {
      return {
        ok: false,
        message: `A revisão ${revisao.id} foi enviada por este mesmo terminal: quem produz não aprova nem recusa o próprio resultado. Espere o checador ou avise a pessoa.`,
      }
    }
    return { ok: true, revisao }
  }

  function registrarDecisao(revisao, quem) {
    registrar({
      ref: revisao.id,
      agente: { terminal: revisao.produtor, papel: revisao.papel },
      acao: 'revisao',
      entrada: path.basename(revisao.arquivo),
      saida: revisao.liberado ? path.basename(revisao.liberado) : null,
      // Fora de um terminal do app não há agente: quem decidiu foi a pessoa.
      checador: quem || 'pessoa',
      aprovacao: { estado: revisao.estado, motivo: revisao.motivo ?? null },
    })
  }

  function aprovar(id, quem) {
    const { ok, revisao, message } = paraDecidir(id, quem)
    if (!ok) return { ok, message }
    // O ponto de liberação: só aqui o resultado ganha um caminho "de saída".
    const liberado = path.join(pastaDe(revisao.id), 'liberado.md')
    fs.copyFileSync(path.join(pastaDe(revisao.id), 'entrega.md'), liberado)
    revisao.estado = 'aprovada'
    revisao.liberado = liberado
    revisao.historico.push({ em: agora().toISOString(), evento: 'aprovada' })
    salvar(revisao)
    registrarDecisao(revisao, quem)
    return { ok: true, revisao }
  }

  function recusar(id, motivo, quem) {
    const texto = String(motivo ?? '').trim()
    if (!texto) return { ok: false, message: 'Informe o motivo: --motivo "..."' }
    const { ok, revisao, message } = paraDecidir(id, quem)
    if (!ok) return { ok, message }
    revisao.estado = revisao.rodada >= LIMITE_DE_RECUSAS ? 'escalada' : 'recusada'
    revisao.motivo = texto
    revisao.historico.push({ em: agora().toISOString(), evento: revisao.estado, motivo: texto })
    salvar(revisao)
    registrarDecisao(revisao, quem)
    fs.appendFileSync(
      path.join(pasta, 'recusas.md'),
      `- ${agora().toISOString()} · ${revisao.arquivo} · rodada ${revisao.rodada}/${LIMITE_DE_RECUSAS} · ${revisao.id} · ${texto.replace(/\s+/g, ' ')}\n`,
      'utf8',
    )
    return { ok: true, revisao }
  }

  /** A pessoa destrava um arquivo escalado: o próximo envio volta à rodada 1. */
  function liberarNovaRodada(id) {
    const revisao = ler(id)
    if (revisao?.estado !== 'escalada') return { ok: false, message: appText('Esta revisão não está mais parada esperando você.', 'This review is no longer waiting for you.') }
    revisao.estado = 'reaberta'
    revisao.historico.push({ em: agora().toISOString(), evento: 'reaberta' })
    salvar(revisao)
    return { ok: true, revisao }
  }

  /** O que a pessoa precisa ver: a última revisão de cada arquivo que ainda não foi aprovada. */
  function emAberto() {
    const ultimas = new Map(listar().map((revisao) => [revisao.arquivo, revisao]))
    const corte = agora().getTime() - VALIDADE_NO_PAINEL_MS
    return [...ultimas.values()].filter((revisao) =>
      revisao.estado !== 'aprovada' &&
      (revisao.estado === 'escalada' || Date.parse(revisao.historico.at(-1).em) >= corte))
  }

  function lerEntrega(id) {
    const revisao = ler(id)
    if (!revisao) return null
    return fs.readFileSync(path.join(pastaDe(revisao.id), 'entrega.md'), 'utf8')
  }

  return { enviar, aprovar, recusar, liberarNovaRodada, emAberto, ler, lerEntrega, listar, pendentes }
}

module.exports = { LIMITE_DE_RECUSAS, criarRepositorioDeRevisoes }
