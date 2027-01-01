'use strict'

/**
 * @module agent-request-credential
 * Quem deixou um pedido na fila, de um jeito que outro agente não consegue imitar.
 *
 * O app põe no ambiente de cada terminal um crachá (`FELIXO_AGENT_PASS`): o tipo do agente e uma
 * chave que só vale para aquele terminal e aquele tipo. O comando `felixo` assina o pedido com ela;
 * a chave nunca vai para o arquivo, que qualquer agente lê. Módulo puro: roda no comando e no app.
 *
 * shortcut: não segura um programa escrito para ler a memória ou o ambiente de outro processo da
 * mesma pessoa; trocar quando houver um canal com o sistema dizendo quem está do outro lado.
 */

const { createHmac, timingSafeEqual } = require('node:crypto')

/** Sem KEY, TOKEN nem SECRET no nome: há CLI que tira essas variáveis do ambiente dos comandos que roda. */
const CRACHA_ENV = 'FELIXO_AGENT_PASS'

/** O que o comando do Codex recebe no lugar do crachá: ele está no ambiente do processo (`agent-pass-process.cjs`). */
const CRACHA_NO_PROCESSO = 'do-processo'

const hmac = (chave, texto) => createHmac('sha256', chave).update(texto).digest('hex')

/**
 * A chave de um terminal sai do segredo do app: vale depois de reiniciar, sem guardar uma por terminal.
 * Até a 0.1.754, o Codex do macOS e do Linux gravava o crachá dele em arquivo: o `2` invalida esses, e só esses.
 */
function chaveDoTerminal(segredo, terminalId, agente) {
  const refeita = agente === 'codex' && process.platform !== 'win32'
  return hmac(segredo, JSON.stringify(refeita ? [terminalId, agente, 2] : [terminalId, agente]))
}

function montarCracha(segredo, terminalId, agente) {
  return `${agente}.${chaveDoTerminal(segredo, terminalId, agente)}`
}

/** @returns {{ terminalId: string, agente: string, chave: string } | null} */
function lerCredencial(env) {
  const terminalId = env.FELIXO_TERMINAL_ID
  const partes = /^([a-z]+)\.([0-9a-f]{64})$/.exec(env[CRACHA_ENV] ?? '')
  return terminalId && partes ? { terminalId, agente: partes[1], chave: partes[2] } : null
}

/** O pedido com o `autor` assinado: a assinatura cobre tudo o que está no arquivo, menos ela mesma. */
function assinarPedido(pedido, { terminalId, agente, chave }) {
  const autor = { terminalId, agente }
  return { ...pedido, autor: { ...autor, assinatura: hmac(chave, JSON.stringify({ ...pedido, autor })) } }
}

/** O autor de um pedido ainda pendente, ou `null` se a assinatura não confere. */
function conferirAutor(pedido, segredo) {
  const { assinatura, ...autor } = pedido?.autor ?? {}
  if (typeof assinatura !== 'string' || typeof autor.terminalId !== 'string' || typeof autor.agente !== 'string') return null
  const esperada = Buffer.from(hmac(chaveDoTerminal(segredo, autor.terminalId, autor.agente), JSON.stringify({ ...pedido, autor })))
  const recebida = Buffer.from(assinatura)
  return esperada.length === recebida.length && timingSafeEqual(esperada, recebida) ? autor : null
}

module.exports = { CRACHA_ENV, CRACHA_NO_PROCESSO, assinarPedido, conferirAutor, lerCredencial, montarCracha }
