'use strict'

/**
 * Login por código do `@softeria/ms-365-mcp-server` sem a pessoa abrir terminal:
 * o próprio servidor, com `--login`, escreve o endereço e o código, espera a
 * confirmação no site da Microsoft e grava o acesso cifrado. O app nunca vê o
 * token; o código só vai para a tela, nunca para argumento ou log.
 */

// O código da Microsoft vale 15 minutos.
const PRAZO_MS = 16 * 60_000
// Só endereço da Microsoft vira link na tela.
const ENDERECO = /https:\/\/(?:[a-z0-9-]+\.)*(?:microsoft\.com|microsoftonline\.com|live\.com)\/[^\s"']*/i
const CODIGO = /\bcode\s+([A-Z0-9-]{6,})\b/

const FALHAS = [
  [/expired/i, 'O código venceu. Entre de novo para receber outro.'],
  [/AADSTS(65001|90094|90008)|admin.{0,20}(consent|approv)/i, 'A organização não deixa você aprovar este aplicativo. Peça ao administrador para aprovar o aplicativo da Softeria com as permissões listadas acima.'],
  [/declined|access_denied|AADSTS65004/i, 'O acesso foi recusado na tela da Microsoft.'],
  [/ENOTFOUND|ECONNRE|ETIMEDOUT|network|fetch failed/i, 'Não foi possível falar com a Microsoft. Confira a internet (ou o proxy).'],
]

/**
 * @param {object} options
 * @param {object} options.server o que foi preparado: `{ comando, args, env }`.
 * @param {(codigo: { url: string | null, codigo: string | null, mensagem: string }) => void} options.onCodigo
 * @returns {Promise<{ ok: boolean, message: string, conta?: string, cancelled?: boolean }>}
 */
async function entrarComCodigo({ server, onCodigo, signal, runCommand, spawn, env = process.env, platformName = process.platform }) {
  let saida = ''
  let anunciado = false
  const escutar = (comando, args, opcoes) => {
    const filho = spawn(comando, args, opcoes)
    filho.stdout?.on('data', (trecho) => {
      if (anunciado) return
      saida += trecho
      // A mensagem chega inteira quando há um endereço e o fim da linha dele.
      if (!/https:\/\/\S+[^\n]*\n/.test(saida)) return
      anunciado = true
      onCodigo({ url: saida.match(ENDERECO)?.[0] ?? null, codigo: saida.match(CODIGO)?.[1] ?? null, mensagem: saida.trim().slice(0, 500) })
    })
    return filho
  }

  const resultado = await runCommand({
    command: server.comando,
    args: [...server.args, '--login'],
    env: { ...env, ...server.env },
    timeoutMs: PRAZO_MS,
    signal,
    spawn: escutar,
    platformName,
    failureMessage: 'O login não terminou.',
  })
  if (resultado.cancelled) return { ok: false, cancelled: true, message: 'Login cancelado.' }
  if (resultado.timedOut) return { ok: false, message: FALHAS[0][1] }

  const final = ultimaResposta(resultado.stdout)
  const conta = final?.userData?.userPrincipalName
  if (resultado.ok && final?.success && conta) return { ok: true, conta, message: `Conectado como ${conta}.` }

  const motivo = String(final?.message || resultado.stderr || resultado.message || '').trim()
  const conhecida = FALHAS.find(([padrao]) => padrao.test(motivo))
  return { ok: false, message: conhecida?.[1] ?? `Não foi possível entrar: ${motivo.split('\n').pop().slice(0, 300)}` }
}

/** A última linha em JSON é o veredito do `--login`. */
function ultimaResposta(saida = '') {
  for (const linha of saida.split('\n').reverse()) {
    if (!linha.startsWith('{')) continue
    try {
      return JSON.parse(linha)
    } catch {
      return null
    }
  }
  return null
}

module.exports = { entrarComCodigo }
