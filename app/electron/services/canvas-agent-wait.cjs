'use strict'

/**
 * @module canvas-agent-wait
 * As condições de `felixo canvas esperar`. Puro: quem lê a sessão, a tela e o relógio é
 * `agent-canvas-read-ipc-handlers.cjs`.
 */

const vm = require('node:vm')

const CONDICOES_DE_ESPERA = ['ocioso', 'saiu', 'texto']
const PADRAO_MAX = 200
/** Teto do Bash do Claude Code: espera maior que isto ninguém fica para ouvir. */
const ESPERA_MAX_MS = 10 * 60 * 1000
const TETO_DA_REGEX_MS = 100

/** A regex vem de um agente e roda no processo principal: o teto de tempo barra o retrocesso catastrófico. */
function casa(padrao, texto) {
  return vm.runInNewContext('new RegExp(padrao, "m").test(texto)', { padrao, texto }, { timeout: TETO_DA_REGEX_MS })
}

/**
 * @param {{
 *   pedido: { condicao: string, padrao?: string, ociosidadeMs: number, timeoutMs: number, pedidoEm: string },
 *   status: { lastOutputAt: number|null, encerrada: boolean, exitCode: number|null } | null,
 *   tela: string|null,
 *   agora: number,
 * }} options `tela` é `null` quando não há o que olhar de novo.
 * @returns {null | { ok: true, atingida: boolean, motivo: string } | { ok: false, message: string }}
 *   `null` = continuar esperando.
 */
function avaliarEspera({ pedido, status, tela, agora }) {
  const atingida = (motivo) => ({ ok: true, atingida: true, motivo })
  const encerrada = status?.encerrada === true
  const fim = `o processo terminou (código ${status?.exitCode ?? 'desconhecido'})`
  let pendente = 'o processo continua rodando'

  if (pedido.condicao === 'saiu') {
    if (!status) return atingida('não há processo aberto neste terminal')
    if (encerrada) return atingida(fim)
  } else if (pedido.condicao === 'ocioso') {
    pendente = 'o terminal continua imprimindo'
    if (!status) pendente = 'o terminal ainda não tem processo'
    else if (encerrada) return atingida(fim)
    else if (status.lastOutputAt === null) pendente = 'o terminal ainda não imprimiu nada'
    // shortcut: silêncio na saída é o único sinal no processo principal; trocar pelo estado que a CLI anuncia (OSC 7501) quando o main o ler.
    else if (agora - status.lastOutputAt >= pedido.ociosidadeMs) {
      return atingida(`sem saída há ${Math.floor((agora - status.lastOutputAt) / 1000)} s`)
    }
  } else {
    pendente = 'o texto ainda não apareceu na tela'
    if (tela !== null) {
      try {
        if (casa(pedido.padrao, tela)) return atingida('o texto apareceu na tela')
      } catch {
        return { ok: false, message: 'Não consegui aplicar a expressão regular (lenta demais ou inválida). Use um texto mais simples.' }
      }
    }
    if (encerrada) return { ok: false, message: 'O processo terminou sem o texto aparecer na tela.' }
  }

  // Comparado assim, um prazo ilegível (arquivo gravado à mão) vence em vez de esperar para sempre.
  const noPrazo = agora < Date.parse(pedido.pedidoEm) + pedido.timeoutMs
  return noPrazo ? null : { ok: true, atingida: false, motivo: pendente }
}

module.exports = { CONDICOES_DE_ESPERA, ESPERA_MAX_MS, PADRAO_MAX, avaliarEspera }
