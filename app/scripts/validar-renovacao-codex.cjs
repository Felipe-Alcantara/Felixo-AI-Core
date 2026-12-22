'use strict'

/**
 * Renovação do token do Codex: a premissa de `codex-launch-gate.cjs`. Precisa do `codex` no PATH.
 *
 *   node scripts/validar-renovacao-codex.cjs [--saida resultado.json]
 *     Sem conta: credencial falsa num CODEX_HOME temporário e um servidor local no papel do endpoint
 *     de token (cada refresh token vale uma vez) e do backend; nada mais sai da máquina. Abre duas
 *     sessões do mesmo perfil com a vez do app e diz onde elas colidem.
 *
 *   node scripts/validar-renovacao-codex.cjs --perfil <CODEX_HOME de uma conta de TESTE>
 *     Mede a renovação de verdade, 3 vezes em série, sem gastar uso. Antes, faça o login da conta de
 *     teste numa pasta nova (`CODEX_HOME=<pasta> codex login`). Feche todo Codex desse perfil: um
 *     refresh concorrente pode deixar a conta sem login. Nunca a conta do dia a dia.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { createHash } = require('node:crypto')
const spawn = require('cross-spawn')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')
const { createAccountCliEnv } = require('../electron/services/cli-process-manager.cjs')
const { runCodexAppServerSession } = require('../electron/services/codex-app-server-client.cjs')
const {
  CODEX_LAUNCH_SPACING_MS,
  codexProfileKey,
  createCodexLaunchGate,
  openOnCodexTurn,
} = require('../electron/services/codex-launch-gate.cjs')

/** Acima disto a renovação real deixa o espaço da vez sem folga. */
const TETO_DA_RENOVACAO_MS = 2_000
const PRAZO_DA_SESSAO_MS = 45_000

const base64url = (objeto) => Buffer.from(JSON.stringify(objeto)).toString('base64url')

/** JWT sem assinatura válida: o Codex só lê o conteúdo. */
function jwtFalso(geracao, validadeSegundos) {
  return [
    base64url({ alg: 'RS256', typ: 'JWT' }),
    base64url({
      geracao,
      exp: Math.floor(Date.now() / 1000) + validadeSegundos,
      email: 'falsa@exemplo.invalid',
      'https://api.openai.com/auth': {
        chatgpt_plan_type: 'plus',
        chatgpt_account_id: 'conta-falsa',
        chatgpt_user_id: 'usuario-falso',
      },
    }),
    'assinatura',
  ].join('.')
}

/**
 * Endpoint de token com rotação (o reuso é recusado) e backend que só aceita o access token atual.
 * `recusaDepois` segura a recusa até o vencedor já ter recebido e gravado o token novo; `contas`
 * responde à lista de workspaces, que o `account/read` exige.
 */
function criarServidorFalso({ latenciaMs = 0, recusaDepois = false, validadeInicial = -3600, contas = false } = {}) {
  const tokens = [jwtFalso(0, validadeInicial)]
  const eventos = []
  const inicio = Date.now()
  const anotar = (tipo, extra) => eventos.push({ ms: Date.now() - inicio, tipo, ...extra })
  const responder = (resposta, status, corpo, depoisDeMs = 0) =>
    setTimeout(() => {
      resposta.writeHead(status, { 'content-type': 'application/json' })
      resposta.end(JSON.stringify(corpo))
    }, depoisDeMs)

  const server = http.createServer((pedido, resposta) => {
    let corpo = ''
    pedido.on('data', (parte) => (corpo += parte))
    pedido.on('end', () => {
      const geracao = tokens.length - 1
      if (pedido.url.startsWith('/oauth/token')) {
        const enviado = corpo.startsWith('{') ? JSON.parse(corpo).refresh_token : new URLSearchParams(corpo).get('refresh_token')
        if (enviado !== `rt-${geracao}`) {
          anotar('refresh-recusado')
          responder(resposta, 401, { error: { code: 'refresh_token_reused', message: 'refresh token was already used' } }, recusaDepois ? latenciaMs + 1_000 : 0)
          return
        }
        anotar('refresh-ok')
        const novo = jwtFalso(geracao + 1, 3600)
        tokens.push(novo)
        responder(resposta, 200, { id_token: novo, access_token: novo, refresh_token: `rt-${geracao + 1}` }, latenciaMs)
        return
      }
      const atual = geracao > 0 || validadeInicial > 0 ? pedido.headers.authorization === `Bearer ${tokens[geracao]}` : false
      anotar('backend', { caminho: pedido.url.split('?')[0], atual })
      if (!atual) {
        responder(resposta, 401, { error: { code: 'token_expired', message: 'token expired' } })
      } else if (contas && pedido.url.split('?')[0].endsWith('/accounts/check')) {
        const workspace = { id: 'conta-falsa', workspace_backend_origin: 'https://chatgpt.com', account_routing_override: 'NO_CONSTRAINT' }
        responder(resposta, 200, { accounts: [workspace], account_ordering: ['conta-falsa'], default_account_id: 'conta-falsa' })
      } else if (pedido.url.split('?')[0].endsWith('/responses')) {
        resposta.writeHead(200, { 'content-type': 'text/event-stream' })
        const item = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] }
        const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 }
        for (const evento of [
          { type: 'response.created', response: { id: 'r1' } },
          { type: 'response.output_item.done', item },
          { type: 'response.completed', response: { id: 'r1', usage } },
        ]) resposta.write(`event: ${evento.type}\ndata: ${JSON.stringify(evento)}\n\n`)
        resposta.end()
      } else {
        const janela = { used_percent: 1, limit_window_seconds: 18_000, reset_after_seconds: 100, reset_at: Math.floor(Date.now() / 1000) + 100 }
        responder(resposta, 200, { plan_type: 'plus', rate_limit: { allowed: true, limit_reached: false, primary_window: janela } })
      }
    })
  })
  return { server, tokens, eventos }
}

function criarPerfilFalso(acesso, ultimaRenovacao) {
  const perfil = apagarAoSair(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-codex-renovacao-')))
  fs.writeFileSync(
    path.join(perfil, 'auth.json'),
    JSON.stringify({
      auth_mode: 'chatgpt',
      OPENAI_API_KEY: null,
      tokens: { id_token: acesso, access_token: acesso, refresh_token: 'rt-0', account_id: 'conta-falsa' },
      last_refresh: ultimaRenovacao.toISOString(),
    }),
  )
  return perfil
}

/** Servidor, perfil e argumentos de um cenário; `fechar` derruba o servidor. */
async function prepararCenario(opcoes = {}) {
  const falso = criarServidorFalso(opcoes)
  await new Promise((resolve) => falso.server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${falso.server.address().port}`
  const vencida = (opcoes.validadeInicial ?? -3600) < 0
  const perfil = criarPerfilFalso(falso.tokens[0], new Date(Date.now() - (vencida ? 30 * 86_400_000 : 0)))
  return {
    ...falso,
    perfil,
    env: { CODEX_HOME: perfil, CODEX_REFRESH_TOKEN_URL_OVERRIDE: `${url}/oauth/token` },
    args: ['-c', `chatgpt_base_url=${url}/backend-api`, '-c', 'analytics.enabled=false', '-c', 'cli_auth_credentials_store=file'],
    argsDoTerminal: [
      '-c', 'model_provider=falso',
      '-c', 'model_providers.falso.name=falso',
      '-c', `model_providers.falso.base_url=${url}/backend-api/codex`,
      '-c', 'model_providers.falso.wire_api=responses',
      '-c', 'model_providers.falso.requires_openai_auth=true',
    ],
    fechar: () => {
      falso.server.closeAllConnections()
      falso.server.close()
    },
  }
}

/** A leitura do painel: o mesmo cliente do `app-server` que o app usa. */
async function sessaoDoPainel({ env, args, gate = null, method = 'account/rateLimits/read', params }) {
  const sessao = await runCodexAppServerSession({
    accountEnv: env,
    launchGate: gate,
    args,
    timeoutMs: PRAZO_DA_SESSAO_MS,
    requests: [{ method, params, required: true }],
  })
  return { ok: sessao.ok, motivo: sessao.ok ? '' : `${sessao.reason}: ${sessao.message}` }
}

/** A sessão de terminal: `codex exec`, que abre e renova como a tela interativa. */
function sessaoDoTerminal({ env, args, gate }) {
  return openOnCodexTurn(gate, env, () =>
    new Promise((resolve) => {
      const filho = spawn('codex', ['exec', '--skip-git-repo-check', ...args, 'oi'], {
        env: createAccountCliEnv({ providerId: 'codex', profileEnv: env }),
        cwd: env.CODEX_HOME,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      })
      let erro = ''
      filho.stderr.on('data', (parte) => (erro = (erro + parte).slice(-600)))
      const prazo = setTimeout(() => filho.kill(), PRAZO_DA_SESSAO_MS)
      filho.on('error', (falha) => resolve({ ok: false, motivo: falha.message }))
      filho.on('close', (codigo) => {
        clearTimeout(prazo)
        resolve({ ok: codigo === 0, motivo: codigo === 0 ? '' : `saída ${codigo}: ${erro.trim()}` })
      })
    }),
  )
}

async function cenarioDeDuasSessoes({ tipo, espacoMs, latenciaMs, recusaDepois }) {
  const cenario = await prepararCenario({ latenciaMs, recusaDepois })
  const gate = createCodexLaunchGate({ spacingMs: espacoMs })
  const abrir = () =>
    tipo === 'terminal'
      ? sessaoDoTerminal({ env: cenario.env, args: [...cenario.args, ...cenario.argsDoTerminal], gate })
      : sessaoDoPainel({ env: cenario.env, args: cenario.args, gate })
  const sessoes = await Promise.all([abrir(), abrir()])
  cenario.fechar()
  const contar = (filtro) => cenario.eventos.filter(filtro).length
  return {
    tipo,
    espacoMs,
    latenciaMs,
    recusa: recusaDepois ? 'depois de gravar' : 'na hora',
    refreshOk: contar((e) => e.tipo === 'refresh-ok'),
    recusados: contar((e) => e.tipo === 'refresh-recusado'),
    pedidosComTokenVelho: contar((e) => e.tipo === 'backend' && !e.atual),
    pedidosComTokenNovo: contar((e) => e.tipo === 'backend' && e.atual),
    sessoesOk: sessoes.filter((s) => s.ok).length,
    motivos: sessoes.map((s) => s.motivo).filter(Boolean),
    eventos: cenario.eventos,
  }
}

function marcaDaCredencial(perfil) {
  try {
    const { tokens } = JSON.parse(fs.readFileSync(path.join(perfil, 'auth.json'), 'utf8'))
    return createHash('sha256').update(String(tokens?.refresh_token)).digest('hex')
  } catch {
    return null
  }
}

/** Tempo de uma sessão sem renovar e de outra pedindo a renovação; a diferença é a renovação. */
async function medirRenovacao({ env, args = [], vezes = 3 }) {
  const medidas = []
  // A primeira abertura de todas é mais lenta e encurtaria a diferença: fica de fora.
  await sessaoDoPainel({ env, args, method: 'account/read', params: { refreshToken: false } })
  for (let vez = 0; vez < vezes; vez += 1) {
    const cronometrar = async (refreshToken) => {
      const inicio = Date.now()
      const sessao = await sessaoDoPainel({ env, args, method: 'account/read', params: { refreshToken } })
      return { ms: Date.now() - inicio, ...sessao }
    }
    const semRenovar = await cronometrar(false)
    const antes = marcaDaCredencial(env.CODEX_HOME)
    const renovando = await cronometrar(true)
    const depois = marcaDaCredencial(env.CODEX_HOME)
    medidas.push({
      semRenovarMs: semRenovar.ms,
      renovandoMs: renovando.ms,
      renovacaoMs: Math.max(0, renovando.ms - semRenovar.ms),
      renovou: Boolean(antes && depois && antes !== depois),
      falha: semRenovar.motivo || renovando.motivo,
    })
    // Login recusado não melhora insistindo.
    if (medidas.at(-1).falha) break
  }
  return medidas
}

/** O perfil do login do sistema é a conta do dia a dia: a medição se recusa a usá-lo. */
function ehPerfilDoDiaADia(perfil, env = process.env, casa = os.homedir()) {
  const chave = codexProfileKey({ CODEX_HOME: perfil })
  return [env.CODEX_HOME, path.join(casa, '.codex')]
    .filter(Boolean)
    .some((padrao) => codexProfileKey({ CODEX_HOME: padrao }) === chave)
}

function versaoDoCodex() {
  const saida = spawn.sync('codex', ['--version'], { env: createAccountCliEnv(), encoding: 'utf8' })
  return saida.stdout?.trim() || null
}

async function main(argv) {
  const opcao = (nome) => (argv.includes(nome) ? argv[argv.indexOf(nome) + 1] : null)
  const versao = versaoDoCodex()
  if (!versao) throw new Error('não achei o `codex` no PATH.')
  console.log(`${versao} em ${process.platform}`)

  const perfil = opcao('--perfil')
  if (argv.includes('--perfil')) {
    if (!perfil || !fs.existsSync(path.join(perfil, 'auth.json'))) throw new Error('--perfil precisa de uma pasta com auth.json (faça o login nela antes).')
    if (ehPerfilDoDiaADia(perfil)) throw new Error('esse é o perfil do login do sistema. Use uma conta de teste em outra pasta.')
    const medidas = await medirRenovacao({ env: { CODEX_HOME: path.resolve(perfil) } })
    console.table(medidas)
    if (medidas.some((m) => m.falha || !m.renovou)) throw new Error('a renovação não aconteceu em todas as medidas; nada a concluir.')
    const pior = Math.max(...medidas.map((m) => m.renovacaoMs))
    console.log(
      pior <= TETO_DA_RENOVACAO_MS
        ? `Pior renovação: ${pior} ms. O espaço de ${CODEX_LAUNCH_SPACING_MS} ms tem folga.`
        : `Pior renovação: ${pior} ms, acima de ${TETO_DA_RENOVACAO_MS} ms: aumente CODEX_LAUNCH_SPACING_MS.`,
    )
    return pior <= TETO_DA_RENOVACAO_MS ? 0 : 1
  }

  // Sem conta: qualquer saída que não seja o servidor local cai num proxy morto.
  for (const nome of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) process.env[nome] = 'http://127.0.0.1:9'
  process.env.NO_PROXY = '127.0.0.1,localhost'

  const cenarios = []
  for (const tipo of ['painel', 'terminal']) {
    for (const recusaDepois of [false, true]) cenarios.push({ tipo, espacoMs: 0, latenciaMs: 500, recusaDepois })
    for (const latenciaMs of [500, 1_500, 2_000, 3_000, 5_000]) {
      cenarios.push({ tipo, espacoMs: CODEX_LAUNCH_SPACING_MS, latenciaMs, recusaDepois: false })
    }
    cenarios.push({ tipo, espacoMs: CODEX_LAUNCH_SPACING_MS, latenciaMs: 5_000, recusaDepois: true })
  }
  const resultados = []
  for (const cenario of cenarios) resultados.push(await cenarioDeDuasSessoes(cenario))
  console.table(resultados.map((r) => ({ ...r, motivos: undefined, eventos: undefined })))
  for (const r of resultados) {
    if (r.motivos.length) console.log(`${r.tipo} espaço=${r.espacoMs} latência=${r.latenciaMs} recusa ${r.recusa}: ${r.motivos.join(' | ')}`)
  }

  // A régua da medição real, conferida contra uma renovação de duração conhecida.
  const regua = await prepararCenario({ latenciaMs: 1_500, validadeInicial: 3600, contas: true })
  const medidas = await medirRenovacao({ env: regua.env, args: regua.args })
  regua.fechar()
  console.log('Medição com renovação falsa de 1500 ms:')
  console.table(medidas)

  if (opcao('--saida')) fs.writeFileSync(opcao('--saida'), JSON.stringify({ versao, plataforma: process.platform, resultados, medidas, eventosDaRegua: regua.eventos }, null, 2))

  // Reprova quando a premissa da vez cai: com a renovação rápida, a segunda sessão não pode colidir nem falhar.
  const quebrou = resultados.filter((r) => r.espacoMs > 0 && r.latenciaMs <= 1_500 && (r.recusados > 0 || r.sessoesOk !== 2))
  console.log(quebrou.length ? `A vez NÃO protegeu ${quebrou.length} cenário(s) rápido(s).` : 'A vez protege a renovação rápida.')
  const reguaCerta = medidas.every((m) => m.renovou && !m.falha && Math.abs(m.renovacaoMs - 1_500) < 800)
  if (!reguaCerta) console.log('A medição NÃO acertou os 1500 ms falsos: não confie nela numa conta.')
  return quebrou.length || !reguaCerta ? 1 : 0
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (codigo) => process.exit(codigo),
    (erro) => {
      console.error(`Erro: ${erro.message}`)
      process.exit(2)
    },
  )
}

module.exports = { criarServidorFalso, ehPerfilDoDiaADia }
