'use strict'

/**
 * @module agent-session-follow
 * A conversa em uso muda dentro do Claude (`/resume`, `/clear`) sem o app participar. Quem sabe a de agora é a
 * status line, que grava o ID por terminal. Sem segui-la, reabrir o app retomava a conversa com que o bloco nasceu,
 * em geral vazia (relatado em 23/12/2026, na atualização para a 0.1.724).
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { isSafeSessionId } = require('./agent-session-discovery.cjs')
const { statuslineFileId } = require('./agent-usage-session-capture.cjs')
const { findSessionFile } = require('./claude-conversation-transcript.cjs')

/**
 * A CLI consegue retomar esta conversa no lugar da anterior? Precisa já estar gravada (depois de um `/clear` ela só
 * nasce na primeira mensagem) e na mesma pasta de projeto: o `--resume` procura só na do bloco.
 */
function podeSeguir({ de, para, configDir, homeDir }) {
  if (!isSafeSessionId(para) || para === de) return false
  const projetos = path.join(configDir || path.join(homeDir || os.homedir(), '.claude'), 'projects')
  const nova = findSessionFile(projetos, para)
  if (!nova) return false
  const antiga = findSessionFile(projetos, de)
  return !antiga || path.dirname(antiga) === path.dirname(nova)
}

/**
 * Na abertura, antes de as capturas antigas serem apagadas: acerta o bloco que ficou com a conversa anterior, por uma
 * queda ou por ter sido gravado antes de o app seguir a troca. Devolve quantos acertou.
 *
 * @param {{ sessionsDir: string, nodes: Array<object>, saveNode: (node: object) => void, configDirOf?: (accountId: string | null) => string | undefined }} options
 */
function acertarConversasNaAbertura({ sessionsDir, nodes, saveNode, configDirOf = () => undefined }) {
  let acertadas = 0
  for (const node of nodes) {
    const de = node.type === 'terminal' ? node.data?.agentSession : null
    if (de?.provider !== 'claude') continue
    try {
      const arquivo = path.join(sessionsDir, `${statuslineFileId(`canvas:${node.id}`)}.json`)
      const captura = JSON.parse(fs.readFileSync(arquivo, 'utf8'))
      const quando = Date.parse(captura.measuredAt)
      if (!(quando > de.capturedAt)) continue
      if (!podeSeguir({ de: de.sessionId, para: captura.agentSessionId, configDir: configDirOf(de.accountId ?? null) })) continue
      saveNode({ ...node, data: { ...node.data, agentSession: { ...de, sessionId: captura.agentSessionId, capturedAt: quando } } })
      acertadas += 1
    } catch {
      // Sem captura, ou ilegível: o bloco fica com a conversa que tinha.
    }
  }
  return acertadas
}

module.exports = { acertarConversasNaAbertura, podeSeguir }
