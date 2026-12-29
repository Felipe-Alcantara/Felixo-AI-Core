'use strict'

/**
 * @module agent-action-log
 * Registro de ações de agente: um JSON por linha em `userData/agent-actions/AAAA-MM.jsonl`.
 *
 * O formato não depende de onde o agente roda. Hoje gravam nele a decisão da revisão produtor ×
 * checador (`felixo revisao`) e o fim de cada sessão de terminal do canvas. Só metadados: nunca o
 * texto digitado nem o caminho completo de uma pasta. Campos em `docs/guias/GUIA-DESENVOLVEDOR.md`.
 *
 * Só node:fs: o comando `felixo` roda em Node puro, sem Electron.
 */

const fs = require('node:fs')
const path = require('node:path')
const { redactSecrets } = require('./secret-redaction.cjs')

const VERSAO_DO_FORMATO = 1

/**
 * Acrescenta uma linha ao arquivo do mês. Uma falha ao gravar nunca impede a ação registrada.
 * shortcut: nada apaga os meses antigos; podar quando a pasta passar de alguns MB.
 */
function gravarAcao(pasta, acao, { agora = () => new Date() } = {}) {
  const em = agora().toISOString()
  const linha = {
    v: VERSAO_DO_FORMATO,
    em,
    ref: acao.ref ?? null,
    agente: {
      terminal: acao.agente?.terminal ?? null,
      nome: acao.agente?.nome ?? null,
      papel: acao.agente?.papel ?? null,
    },
    acao: acao.acao,
    entrada: acao.entrada ?? null,
    saida: acao.saida ?? null,
    checador: acao.checador ?? null,
    aprovacao: acao.aprovacao ?? { estado: 'nao_exigida', motivo: null },
    custoUsd: acao.custoUsd ?? null,
  }
  // Campo a campo: mascarar a linha pronta poderia quebrar o JSON.
  const texto = JSON.stringify(linha, (_chave, valor) => (typeof valor === 'string' ? redactSecrets(valor) : valor))
  try {
    fs.mkdirSync(pasta, { recursive: true })
    fs.appendFileSync(path.join(pasta, `${em.slice(0, 7)}.jsonl`), `${texto}\n`, { encoding: 'utf8', mode: 0o600 })
  } catch (error) {
    console.error('[felixo] falha ao gravar o registro de ações:', error instanceof Error ? error.message : error)
  }
}

/** A sessão de terminal que terminou (`onEnd` do agent-session-log-repository) no formato do registro. */
function acaoDaSessao(sessao) {
  return {
    ref: sessao.id,
    agente: { terminal: sessao.terminal, nome: sessao.agent },
    acao: 'sessao',
    entrada: [sessao.project, ...sessao.prompts].filter(Boolean).join(' · ') || null,
    saida: sessao.result,
    custoUsd: sessao.costUsd,
  }
}

module.exports = { acaoDaSessao, gravarAcao }
