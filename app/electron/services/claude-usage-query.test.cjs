'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { getRateLimitDetails } = require('./agent-usage-backoff.cjs')
const { classifyFailureReason } = require('./agent-usage-model.cjs')
const {
  CLAUDE_USAGE_ARGS,
  createClaudeUsageQuery,
  parseClaudeUsageText,
} = require('./claude-usage-query.cjs')

const NOW = Date.parse('2026-11-27T12:00:00.000Z')

// Saída real do `claude -p /usage` da 2.1.332, sem os nomes de skills e plugins.
const SEM_JANELA_DE_5H = `You are currently using your subscription to power your Claude Code usage

Current week (all models): 46% used · resets Dec 2, 2am (America/Sao_Paulo)
Current week (Fable): 18% used · resets Dec 2, 2am (America/Sao_Paulo)

What's contributing to your usage?
Approximate · sessions on this machine only · shares overlap

Last 24h · 674 requests · 9 sessions
  90%  Start fresh when you switch tasks · run /clear`

const SESSAO_ZERADA = `You are currently using your subscription to power your Claude Code usage

Current session: 0% used
Current week (all models): 0% used · resets Dec 2, 11am (America/Sao_Paulo)`

// O que a CLI responde numa conta sem login: só os contadores da própria chamada.
const SEM_LOGIN = `Total cost:            $0.0000
Total duration (API):  0s
Usage:                 0 input, 0 output, 0 cache read, 0 cache write`

const resposta = (result, extra = {}) => ({
  ok: true,
  stdout: `${JSON.stringify({ type: 'result', is_error: false, num_turns: 0, result, ...extra })}\n`,
  stderr: '',
})

const consultar = (retorno, opcoes) =>
  createClaudeUsageQuery({ now: () => NOW, runCommand: async () => retorno })(opcoes)

test('só a janela semanal: a coleta vale e não inventa a de 5 horas', async () => {
  const result = await consultar(resposta(SEM_JANELA_DE_5H))

  assert.equal(result.ok, true)
  assert.deepEqual(result.metrics, [{
    key: 'rate_limits.seven_day',
    label: 'Janela de 7 dias',
    used: 46,
    limit: 100,
    remaining: 54,
    unit: '%',
    precision: 'percentage',
    resetAt: '2026-12-02T05:00:00.000Z',
  }])
  assert.equal(result.details.usage.currentSession, undefined)
  assert.equal(result.details.usage.currentWeek.resetText, 'resets Dec 2, 2am (America/Sao_Paulo)')
  assert.ok(result.details.usage.lines.includes('Current week (Fable): 18% used · resets Dec 2, 2am (America/Sao_Paulo)'))
  assert.equal(result.measuredAt, '2026-11-27T12:00:00.000Z')
})

test('a 2.1.355 põe o dia da semana entre o uso e o reset: a janela continua lida', () => {
  const { metrics, details } = parseClaudeUsageText(
    [
      // Forma vista na CLI de verdade; os números são inventados.
      'Current week (all models): 46% used · day 3 of 7 · resets Dec 2, 2am (America/Sao_Paulo)',
      'Current session: 12% used · hour 2 of 5',
    ].join('\n'),
    { now: () => NOW },
  )

  assert.deepEqual(
    metrics.map(({ key, used, resetAt }) => ({ key, used, resetAt })),
    [
      { key: 'rate_limits.seven_day', used: 46, resetAt: '2026-12-02T05:00:00.000Z' },
      { key: 'rate_limits.five_hour', used: 12, resetAt: null },
    ],
  )
  assert.equal(details.usage.currentWeek.resetText, 'resets Dec 2, 2am (America/Sao_Paulo)')
})

test('janela de 5 horas sem uso vem sem reset e não herda o da semana', () => {
  const { metrics } = parseClaudeUsageText(SESSAO_ZERADA, { now: () => NOW })

  assert.deepEqual(
    metrics.map(({ key, used, resetAt }) => ({ key, used, resetAt })),
    [
      { key: 'rate_limits.five_hour', used: 0, resetAt: null },
      { key: 'rate_limits.seven_day', used: 0, resetAt: '2026-12-02T14:00:00.000Z' },
    ],
  )
})

test('reset só com horário é lido na janela de 5 horas', () => {
  const { metrics } = parseClaudeUsageText(
    'Current session: 12,5% used · resets 6:50pm (America/Sao_Paulo)',
    { now: () => NOW },
  )

  assert.equal(metrics[0].used, 12.5)
  assert.equal(metrics[0].resetAt, '2026-11-27T21:50:00.000Z')
})

// "day 6 of 7" saiu assim na 2.1.356 com a semana quase no fim; os números aqui são inventados.
test('o aviso de ritmo entre o número e o reset não esconde a janela semanal', () => {
  const { metrics } = parseClaudeUsageText(
    'Current week (all models): 93% used · day 6 of 7 · resets Dec 2, 2am (America/Sao_Paulo)',
    { now: () => NOW },
  )

  assert.deepEqual(
    metrics.map(({ key, used, resetAt }) => ({ key, used, resetAt })),
    [{ key: 'rate_limits.seven_day', used: 93, resetAt: '2026-12-02T05:00:00.000Z' }],
  )
})

// O que o pedido `get_usage` responde (forma medida na 2.1.356; os números são inventados).
const LIMITES = {
  rate_limits_available: true,
  rate_limits: {
    five_hour: null,
    seven_day: { utilization: 46, resets_at: '2026-12-02T05:00:00+00:00' },
    model_scoped: [{ display_name: 'Fable', utilization: 18, resets_at: '2026-12-02T05:00:00+00:00' }],
  },
}
const atendido = (response = LIMITES, subtype = 'success') => ({
  ok: true,
  stdout: `${JSON.stringify({ type: 'system', subtype: 'ui_invalidate' })}\n${JSON.stringify({ type: 'control_response', response: { subtype, request_id: 'felixo-limites', response } })}\n`,
  stderr: '',
})

test('pede os limites sem a análise do histórico local e não roda o /usage', async () => {
  const chamadas = []
  const runCommand = async (chamada) => (chamadas.push(chamada), atendido())
  const result = await createClaudeUsageQuery({ now: () => NOW, runCommand })()

  assert.equal(chamadas.length, 1)
  assert.equal(chamadas[0].args.includes('/usage'), false)
  assert.equal(JSON.parse(chamadas[0].input).request.skip_behaviors, true)
  assert.deepEqual(result.metrics, [{
    key: 'rate_limits.seven_day',
    label: 'Janela de 7 dias',
    used: 46,
    limit: 100,
    remaining: 54,
    unit: '%',
    precision: 'percentage',
    resetAt: '2026-12-02T05:00:00.000Z',
  }])
  assert.deepEqual(result.details.usage.usageByModel, ['Fable: 18% da janela de 7 dias'])
})

test('CLI sem o pedido de limites cai no texto do /usage', async () => {
  const chamadas = []
  const runCommand = async (chamada) => {
    chamadas.push(chamada)
    return chamada.input ? atendido(undefined, 'error') : resposta(SEM_JANELA_DE_5H)
  }
  const result = await createClaudeUsageQuery({ now: () => NOW, runCommand })()

  assert.equal(result.ok, true)
  assert.deepEqual(chamadas.map((chamada) => chamada.args.includes('/usage')), [false, true])
})

test('pedido de limites sem número diz o motivo, sem rodar o /usage por cima', async () => {
  const semNumero = { rate_limits_available: true, rate_limits: null }
  for (const [response, motivo, mensagem] of [
    [semNumero, 'connect ECONNREFUSED 127.0.0.1:9', /Sem rede/],
    [LIMITES, 'Request failed with status code 429', /não conseguiu buscar/],
    [semNumero, null, /sem os limites desta vez/],
    [{ rate_limits_available: false, rate_limits: null }, null, /não informou os limites/],
  ]) {
    let chamadas = 0
    const runCommand = async ({ args }) => {
      chamadas += 1
      if (motivo) fs.writeFileSync(args[args.indexOf('--debug-file') + 1], `[ERROR] Failed to load usage data: ${motivo}\n`)
      return atendido(response)
    }
    const result = await createClaudeUsageQuery({ now: () => NOW, runCommand })()

    assert.equal(chamadas, 1)
    assert.equal(result.ok, false)
    assert.deepEqual(result.metrics, [])
    assert.match(result.message, mensagem)
  }
})

test('conta sem limites, erro da CLI, resposta do modelo e saída ilegível são falha', async () => {
  const casos = [
    [resposta(SEM_LOGIN), /não informou os limites/],
    [resposta(SESSAO_ZERADA, { is_error: true }), /não informou os limites/],
    [{ ...resposta(SESSAO_ZERADA), ok: false }, /não informou os limites/],
    [resposta(SESSAO_ZERADA, { num_turns: 1 }), /sem abrir uma conversa/],
    [{ ok: false, stdout: '', stderr: "error: unknown option '--safe-mode'" }, /não respondeu/],
    [{ ok: false, timedOut: true, stdout: '' }, /tempo limite/],
    [{ ok: false, cancelled: true, stdout: '' }, /cancelada/],
  ]

  for (const [retorno, mensagem] of casos) {
    const result = await consultar(retorno)
    assert.equal(result.ok, false)
    assert.deepEqual(result.metrics, [])
    assert.match(result.message, mensagem)
  }
})

// O que a 2.1.356 responde quando não consegue buscar o uso (429, 500, 401 ou sem
// rede): sai com sucesso e só não traz as janelas (medido contra servidor falso).
const SEM_BUSCA = 'You are currently using your subscription to power your Claude Code usage'

test('a mensagem separa busca sem resposta, formato novo e conta sem limites', async () => {
  const casos = [
    [resposta(SEM_BUSCA), /sem os limites desta vez/],
    [resposta(`${SEM_BUSCA}\n\nCurrent session: 42 percent used`), /não reconhece/],
    [resposta(SEM_LOGIN), /Confira se ela está conectada/],
  ]

  for (const [retorno, mensagem] of casos) {
    const result = await consultar(retorno)
    assert.equal(result.ok, false)
    assert.match(result.message, mensagem)
  }
})

// Linhas do log de depuração da 2.1.356 sem rede (proxy recusando, nome que não resolve, conexão cortada) e
// com o servidor recusando. Com a conta já medida antes, a CLI imprime as janelas do cache dela junto.
test('busca que falhou não vira medição: o motivo vem do log de depuração, apagado em seguida', async () => {
  const casos = [
    ['connect ECONNREFUSED 127.0.0.1:9', 'network-disabled', SEM_BUSCA],
    ['getaddrinfo ENOTFOUND api.anthropic.com', 'network-disabled', SESSAO_ZERADA],
    ['read ECONNRESET', 'network-disabled', SESSAO_ZERADA],
    // O servidor respondeu: não é rede.
    ['Request failed with status code 429', 'query-failed', SESSAO_ZERADA],
    ['Request failed with status code 401', 'query-failed', SEM_BUSCA],
    [null, 'query-failed', SEM_BUSCA],
  ]

  for (const [motivo, razao, saida] of casos) {
    let log
    const result = await createClaudeUsageQuery({
      now: () => NOW,
      runCommand: async ({ args }) => {
        assert.ok(args.includes('--debug-file'))
        log = args[args.indexOf('--debug-file') + 1]
        if (motivo) fs.writeFileSync(log, `2026-12-22T23:35:42.492Z [DEBUG] fetchUtilization\n2026-12-22T23:35:42.711Z [ERROR] Failed to load usage data: ${motivo}\n`)
        return resposta(saida)
      },
    })()

    assert.equal(result.ok, false)
    assert.deepEqual(result.metrics, [])
    assert.equal(classifyFailureReason({ authStatus: 'logged_in', text: result.message }), razao, result.message)
    assert.match(result.message, motivo === null ? /sem os limites desta vez/ : razao === 'network-disabled' ? /Sem rede/ : /não conseguiu buscar/)
    // O 429 precisa chegar ao agendador, que espaça a próxima consulta.
    assert.equal(getRateLimitDetails(result.message).rateLimited, motivo?.includes('429') === true)
    assert.equal(fs.existsSync(path.dirname(log)), false)
  }
})

test('aviso antes do JSON não atrapalha e segredo não sai nos detalhes', async () => {
  const retorno = resposta(`${SESSAO_ZERADA}\nAPI key: sk-ant-abcdefgh12345678`)
  retorno.stdout = `Aviso da CLI\n${retorno.stdout}`

  const result = await consultar(retorno)

  assert.equal(result.ok, true)
  assert.doesNotMatch(JSON.stringify(result), /abcdefgh12345678/)
})

// Com `"verbose": true` nas configurações da pessoa, a CLI devolve a lista de eventos.
test('lê a resposta quando a CLI devolve a lista de eventos', async () => {
  const eventos = [
    { type: 'system', subtype: 'init', cwd: '/tmp' },
    { type: 'result', is_error: false, num_turns: 0, result: SESSAO_ZERADA },
  ]
  const result = await consultar({ ok: true, stdout: `${JSON.stringify(eventos)}\n`, stderr: '' })

  assert.equal(result.ok, true)
  assert.equal(result.metrics.length, 2)
})

test('chama a CLI com o perfil da conta, sem histórico, e repassa o cancelamento', async () => {
  const chamadas = []
  const { signal } = new AbortController()
  await createClaudeUsageQuery({
    now: () => NOW,
    runCommand: async (chamada) => {
      chamadas.push(chamada)
      return resposta(SESSAO_ZERADA)
    },
  })({ env: { CLAUDE_CONFIG_DIR: '/tmp/claude-profile' }, timeoutMs: 1234, signal })

  assert.equal(chamadas[0].command, 'claude')
  assert.deepEqual(chamadas.at(-1).args.slice(0, -1), [...CLAUDE_USAGE_ARGS, '--debug-file'])
  assert.equal(chamadas[0].env.CLAUDE_CONFIG_DIR, '/tmp/claude-profile')
  assert.equal(chamadas[0].env.CLAUDE_CODE_SKIP_PROMPT_HISTORY, '1')
  assert.equal(chamadas[0].timeoutMs, 1234)
  assert.equal(chamadas[0].signal, signal)
})
