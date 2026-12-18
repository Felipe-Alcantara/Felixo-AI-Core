/**
 * @module agent-models/agent-model-claude-init
 * Os modelos do Claude Code com a versão real de cada apelido, sem gastar uso.
 *
 * Abre a CLI no protocolo stream-json (o do Agent SDK), manda só o
 * `initialize` e encerra: nenhuma mensagem vai ao modelo. A resposta traz, por
 * apelido, `resolvedModel` (ex.: `opus` → `claude-opus-5-5`), o nome de
 * exibição, os esforços e o fast — o que o `/model` em texto não diz.
 *
 * O `initialize` é do protocolo do SDK, não um comando documentado da CLI:
 * quem chama cai no `/model` se esta consulta falhar.
 */

const { spawn } = require('node:child_process')
const { resolveNativeClaude } = require('../cloud-session/cloud-session-executable.cjs')
const { parseClaudeInitialize } = require('./agent-model-parsers.cjs')

const CLAUDE_INIT_ARGS = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose']
/** A CLI carrega plugins e MCPs antes de responder: medido ~13 s na 2.1.351. */
const DEFAULT_TIMEOUT_MS = 45_000
const REQUEST_ID = 'felixo-models'

/**
 * @param {{
 *   env: Record<string, string>,
 *   timeoutMs?: number,
 *   spawnImpl?: typeof spawn,
 *   resolveNativeClaude?: typeof resolveNativeClaude,
 *   platformName?: string,
 * }} options
 * @returns {Promise<ReturnType<typeof parseClaudeInitialize>>}
 */
function consultarClaudeInitialize({ env, timeoutMs = DEFAULT_TIMEOUT_MS, spawnImpl = spawn, resolveNativeClaude: resolver = resolveNativeClaude, platformName = process.platform }) {
  return new Promise((resolve, reject) => {
    let comando = 'claude'
    if (platformName === 'win32') {
      // Pelo atalho do npm o protocolo passaria pelo cmd.exe: sem o .exe, quem chama usa o /model.
      const nativo = resolver({ platformName, env })
      if (!nativo || nativo.viaShell) {
        reject(new Error('claude.exe não encontrado para a consulta de modelos'))
        return
      }
      comando = nativo.command
    }

    let filho
    try {
      filho = spawnImpl(comando, CLAUDE_INIT_ARGS, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    } catch (error) {
      reject(error)
      return
    }

    let terminou = false
    let buffer = ''
    const encerrar = (acao) => {
      if (terminou) return
      terminou = true
      clearTimeout(prazo)
      try {
        filho.stdin.end()
        filho.kill()
      } catch {
        // Já saiu.
      }
      acao()
    }
    // Sem `unref`: o prazo é o que garante que a consulta termina, mesmo se nada mais segurar o processo.
    const prazo = setTimeout(() => encerrar(() => reject(new Error('claude não respondeu ao initialize a tempo'))), timeoutMs)

    filho.on('error', (error) => encerrar(() => reject(error)))
    filho.on('close', (codigo) => encerrar(() => reject(new Error(`claude encerrou antes de responder (código ${codigo})`))))
    filho.stderr?.on('data', () => {})
    filho.stdout.on('data', (pedaco) => {
      buffer += pedaco
      const linhas = buffer.split('\n')
      buffer = linhas.pop()
      for (const linha of linhas) {
        let mensagem
        try {
          mensagem = JSON.parse(linha)
        } catch {
          continue
        }
        const resposta = mensagem?.type === 'control_response' ? mensagem.response : null
        if (resposta?.request_id !== REQUEST_ID) continue
        if (resposta.subtype === 'error') return encerrar(() => reject(new Error(String(resposta.error ?? 'initialize recusado').slice(0, 200))))
        return encerrar(() => resolve(parseClaudeInitialize(resposta.response)))
      }
    })

    filho.stdin.on('error', () => {})
    filho.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: REQUEST_ID, request: { subtype: 'initialize' } })}\n`)
  })
}

module.exports = { consultarClaudeInitialize, CLAUDE_INIT_ARGS }
