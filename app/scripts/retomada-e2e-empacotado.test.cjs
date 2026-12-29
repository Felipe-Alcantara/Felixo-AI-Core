'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { codificarPasta, configuracaoClaude, configuracaoCodex, escreverConversa, escreverConversaCodex, listarConversas, listarConversasCodex, montarCenario, prepararClaude } = require('./retomada-e2e-empacotado.cjs')
const { listAgentSessions } = require('../electron/services/agent-session-discovery.cjs')

test('codificarPasta troca tudo que não é letra ou dígito por hífen', () => {
  assert.equal(codificarPasta('/tmp/a b/c.d'), '-tmp-a-b-c-d')
  assert.equal(codificarPasta('C:\\Temp\\x'), 'C--Temp-x')
})

test('configuracaoClaude marca onboarding e confiança de cada pasta', () => {
  const c = configuracaoClaude(['/a', '/b'])
  assert.equal(c.hasCompletedOnboarding, true)
  assert.deepEqual(Object.keys(c.projects), ['/a', '/b'])
  assert.equal(c.projects['/a'].hasTrustDialogAccepted, true)
  // Com "\\" a CLI do Windows não acha a pasta, para na tela de confiança e o E2E não vê o desfecho.
  assert.deepEqual(Object.keys(configuracaoClaude(['C:\\Temp\\p']).projects), ['C:/Temp/p'])
})

test('escreverConversa grava jsonl datado de dias atrás', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ret-e2e-'))
  const arquivo = escreverConversa({ configDir: dir, cwd: '/x/y', sessionId: 'abc', titulo: 't', diasAtras: 3 })
  assert.deepEqual(listarConversas(dir, '/x/y'), ['abc.jsonl'])
  assert.ok(Date.now() - fs.statSync(arquivo).mtimeMs > 2.9 * 86_400_000)
  assert.equal(JSON.parse(fs.readFileSync(arquivo, 'utf8').trim()).sessionId, 'abc')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('configuracaoCodex usa provedor local sem conta e confia cada pasta uma vez só', () => {
  const toml = configuracaoCodex(['C:\\x\\p', 'C:\\x\\p'])
  assert.match(toml, /^model_provider = "e2e-sem-conta"$/m)
  assert.match(toml, /^base_url = "http:\/\/127\.0\.0\.1:/m)
  // Sem isto o Codex deixa um processo rodando depois do teste e baixa os plugins.
  assert.match(toml, /^\[features\]\ndaemon_auto_start = false\nplugins = false$/m)
  // Tabela repetida é TOML inválido; a barra invertida do Windows vai escapada.
  assert.equal(toml.split('[projects."C:\\\\x\\\\p"]').length, 2)
})

test('escreverConversaCodex grava um rollout que o app reconhece como conversa do Codex', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-e2e-'))
  const arquivo = escreverConversaCodex({ codexHome: home, cwd: home, sessionId: 'abcdef12', titulo: 't', diasAtras: 3 })
  assert.equal(listarConversasCodex(home).length, 1)
  const { folder } = await listAgentSessions({ command: 'codex', cwd: home, env: { CODEX_HOME: home } })
  assert.deepEqual(folder.map((c) => c.sessionId), ['abcdef12'])
  assert.match(path.basename(arquivo), /^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-abcdef12\.jsonl$/)
  const meta = JSON.parse(fs.readFileSync(arquivo, 'utf8').split('\n')[0])
  assert.deepEqual([meta.type, meta.payload.id, meta.payload.cwd], ['session_meta', 'abcdef12', home])
  fs.rmSync(home, { recursive: true, force: true })
})

test('prepararClaude: com o secret não mexe no ambiente; sem ele (ou vazio, como no CI) usa credencial de mentira', () => {
  const comSecret = { CLAUDE_CODE_OAUTH_TOKEN: 'token-de-teste', ANTHROPIC_API_KEY: 'k' }
  assert.equal(prepararClaude(comSecret), 'token do secret')
  assert.deepEqual(comSecret, { CLAUDE_CODE_OAUTH_TOKEN: 'token-de-teste', ANTHROPIC_API_KEY: 'k' })
  for (const env of [{ ANTHROPIC_API_KEY: 'k' }, { CLAUDE_CODE_OAUTH_TOKEN: '' }]) {
    assert.equal(prepararClaude(env), 'de mentira, sem conta')
    // A chave que estava no ambiente sai, e o endereço é local: nada chega à Anthropic.
    assert.deepEqual(env, { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', ANTHROPIC_AUTH_TOKEN: 'e2e-sem-conta', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
  }
})

test('montarCenario com conta do Codex soma um bloco de retomada preso a ela', () => {
  const ids = { ausente: 'a', disco: 'd', movido: 'm', conta: 'c', gemini: 'g', 'codex-conta': 'xc' }
  const nos = montarCenario({ projeto: '/p', movido: '/m', ids, contaCodex: 'conta-1' })
  const retoma = nos[7].data
  assert.equal(nos.length, 8)
  assert.equal(new Set(nos.map((n) => `${n.position.x},${n.position.y}`)).size, 8)
  assert.equal(retoma.providerId, 'codex')
  assert.deepEqual([retoma.accountId, retoma.agentSession.accountId, retoma.agentSession.sessionId], ['conta-1', 'conta-1', 'xc'])
})

test('montarCenario cria os sete cartões; o movido nasceu em outra pasta', () => {
  const ids = { ausente: 'a', disco: 'd', movido: 'm', conta: 'c', gemini: 'g', 'codex-ausente': 'xa', 'codex-disco': 'xd' }
  const nos = montarCenario({ projeto: '/p', movido: '/m', ids })
  assert.equal(nos.length, 7)
  for (const chave of ['codex-ausente', 'codex-disco']) {
    const { data } = nos.find((n) => n.id === `e2e-${chave}`)
    assert.deepEqual([data.command, data.agentSession.provider, data.agentSession.sessionId], ['codex', 'codex', ids[chave]])
  }
  assert.equal(new Set(nos.map((n) => `${n.position.x},${n.position.y}`)).size, 7)
  const movido = nos.find((n) => n.id === 'e2e-movido')
  assert.equal(movido.data.cwd, '/m')
  assert.equal(movido.data.agentSession.cwd, '/p')
  assert.equal(nos.find((n) => n.id === 'e2e-gemini').data.agentSession.provider, 'gemini')
  // Conta removida: a conversa nasceu nela, senão o bloco para em "outra conta" sem tentar abrir.
  const conta = nos.find((n) => n.id === 'e2e-conta')
  assert.equal(conta.data.agentSession.accountId, conta.data.accountId)
})
