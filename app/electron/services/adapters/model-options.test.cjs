'use strict'
require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  createClaudeOptionArgs,
  createCodexConfigOptionArgs,
  createCodexExecOptionArgs,
  createGeminiFullAccessArgs,
  describeSpawnAccess,
} = require('./model-options.cjs')
const { GOOGLE_SEM_CONFIRMACAO } = require('../claude-google-connectors.cjs')

const contexto = (model) => ({ model })

test('sem fastMode nenhum service_tier é enviado (vale o config.toml da pessoa)', () => {
  const model = { providerModel: 'gpt-5.6-sol', reasoningEffort: 'high' }
  for (const criar of [createCodexExecOptionArgs, createCodexConfigOptionArgs]) {
    assert.equal(criar(contexto(model)).some((arg) => arg.includes('service_tier')), false)
  }
  assert.equal(
    createCodexExecOptionArgs(contexto({ ...model, fastMode: false })).some((arg) => arg.includes('service_tier')),
    false,
  )
})

test('fastMode passa service_tier="priority" nos dois caminhos (exec e app-server)', () => {
  const model = { providerModel: 'gpt-5.6-sol', reasoningEffort: 'high', fastMode: true }
  const exec = createCodexExecOptionArgs(contexto(model))
  const appServer = createCodexConfigOptionArgs(contexto(model))
  for (const args of [exec, appServer]) {
    const i = args.indexOf('service_tier="priority"')
    assert.ok(i > 0, `faltou service_tier em ${JSON.stringify(args)}`)
    assert.equal(args[i - 1], '--config')
  }
})

test('só o valor booleano true liga o fast (string/número não ligam por descuido de tipo)', () => {
  for (const fastMode of ['true', 1, 'priority', {}, null]) {
    const args = createCodexExecOptionArgs(contexto({ providerModel: 'gpt-5.6-sol', fastMode }))
    assert.equal(args.some((arg) => arg.includes('service_tier')), false)
  }
})

test('fast convive com modelo e esforço sem desalinhar os pares --config', () => {
  const args = createCodexExecOptionArgs(contexto({ providerModel: 'gpt-5.6-luna', reasoningEffort: 'low', fastMode: true }))
  // O caminho exec pode abrir com argumentos de full access antes do modelo;
  // o que importa aqui é a parte de modelo/esforço/tier estar íntegra.
  assert.deepEqual(args.slice(args.indexOf('--model')), [
    '--model', 'gpt-5.6-luna',
    '--config', 'model_reasoning_effort="low"',
    '--config', 'service_tier="priority"',
  ])
})

test('o registro da sessão diz o acesso que de fato saiu nos argumentos', () => {
  assert.equal(describeSpawnAccess(['--permission-mode', 'bypassPermissions']), 'total')
  assert.equal(describeSpawnAccess(['--config', 'sandbox_mode="danger-full-access"']), 'total')
  assert.equal(describeSpawnAccess(['--acp'], { confirmSensitiveActions: true }), 'pede confirmação')
  // Sem escolha e sem flag de acesso total: quem reduziu foi a variável FELIXO_*.
  assert.equal(describeSpawnAccess(['--acp']), 'reduzido')
  assert.equal(describeSpawnAccess([], { coordinatorOnly: true, confirmSensitiveActions: true }), 'só coordena')
})

test('acesso reduzido: cada CLI recebe o sandbox ou o modo do nível escolhido', () => {
  const pede = { confirmSensitiveActions: true, codexFullAccess: 'off', geminiFullAccess: 'off', model: {} }
  const projeto = { ...pede, accessLevel: 'project', claudePermissionMode: 'acceptEdits' }
  const leitura = { ...pede, accessLevel: 'read', claudePermissionMode: 'plan' }
  const codex = (sandbox, approval) => ['--config', `sandbox_mode="${sandbox}"`, '--config', `approval_policy="${approval}"`]

  assert.deepEqual(createClaudeOptionArgs(projeto), [GOOGLE_SEM_CONFIRMACAO, '--permission-mode', 'acceptEdits'])
  assert.deepEqual(createClaudeOptionArgs(leitura), [
    '--tools', 'Read,Glob,Grep', '--strict-mcp-config', GOOGLE_SEM_CONFIRMACAO, '--permission-mode', 'plan',
  ])
  assert.deepEqual(createCodexExecOptionArgs(projeto), codex('workspace-write', 'never'))
  assert.deepEqual(createCodexExecOptionArgs(leitura), codex('read-only', 'never'))
  assert.deepEqual(createCodexConfigOptionArgs(projeto), codex('workspace-write', 'on-request'))
  assert.deepEqual(createCodexConfigOptionArgs(leitura), codex('read-only', 'never'))
  assert.deepEqual(createGeminiFullAccessArgs(projeto), [])
  assert.deepEqual(createGeminiFullAccessArgs(leitura), [])
  assert.equal(describeSpawnAccess([], projeto), 'edita no projeto')
  assert.equal(describeSpawnAccess([], leitura), 'só leitura')
})

test('turno automático do orquestrador nasce sem acesso total e sem ferramentas', () => {
  const context = { coordinatorOnly: true, claudePermissionMode: 'bypassPermissions', model: {} }

  assert.deepEqual(createClaudeOptionArgs(context), [
    '--tools', '', '--strict-mcp-config', GOOGLE_SEM_CONFIRMACAO, '--permission-mode', 'default',
  ])
  for (const args of [createCodexExecOptionArgs(context), createCodexConfigOptionArgs(context)]) {
    assert.deepEqual(args, [
      '--config', 'sandbox_mode="read-only"',
      '--config', 'approval_policy="on-request"',
      '--config', 'features.shell_tool=false',
    ])
  }
  assert.deepEqual(createGeminiFullAccessArgs(context), [])
})
