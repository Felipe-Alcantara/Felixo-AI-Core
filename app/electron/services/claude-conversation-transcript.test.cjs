require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { readClaudeConversation, readConversationFile } = require('./claude-conversation-transcript.cjs')

// Formas de linha tiradas de uma conversa real do Claude Code, com o texto trocado.
const FIXTURE = path.join(__dirname, '../__fixtures__/claude-session.jsonl')
const SESSION = '11111111-2222-4333-8444-555555555555'

/** Uma pasta de configuração do Claude com a conversa dentro, como a de um perfil de conta. */
function configDirWith(t, sessions) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-conversa-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const project = path.join(root, 'projects', 'C--projeto')
  fs.mkdirSync(project, { recursive: true })
  for (const [id, content] of Object.entries(sessions)) fs.writeFileSync(path.join(project, `${id}.jsonl`), content)
  return root
}

const line = (text) => `${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`

test('monta a conversa: falas, ferramentas resumidas e nada do que a CLI injeta', async () => {
  const conversation = await readConversationFile(FIXTURE)
  assert.equal(conversation.truncated, false)
  assert.equal(
    conversation.text,
    [
      'Usuário:\nCorrija o botão de salvar.',
      '\nClaude:\nVou olhar o código.\n[ferramenta Bash: git status --short]',
      '\nUsuário:\nInclua o teste também.',
      '\nClaude:\n[ferramenta AskUserQuestion]',
      '\nUsuário:\nUser has answered your questions: "Qual cor?"="Verde"\n/revisar só o diff\nOlhe esta tela:\n[imagem]',
      '\nClaude:\nPronto, o botão salva.',
    ].join('\n'),
  )
})

test('o resumo da compactação entra quando é o que sobrou do começo', async (t) => {
  const summary = JSON.stringify({ type: 'user', isCompactSummary: true, message: { content: 'Até aqui: botão corrigido.' } })
  const root = configDirWith(t, { [SESSION]: `${summary}\n` })
  const conversation = await readConversationFile(path.join(root, 'projects', 'C--projeto', `${SESSION}.jsonl`))
  assert.match(conversation.text, /Até aqui: botão corrigido\./)
})

test('conversa grande demais perde o meio e diz isso', async (t) => {
  const root = configDirWith(t, { [SESSION]: line(`COMEÇO ${'a'.repeat(400)}`) + line(`${'b'.repeat(400)} FIM`) })
  const conversation = await readConversationFile(path.join(root, 'projects', 'C--projeto', `${SESSION}.jsonl`), {
    maxChars: 300,
  })
  assert.equal(conversation.truncated, true)
  assert.equal(conversation.text.length, 300)
  assert.match(conversation.text, /^Usuário:\nCOMEÇO/)
  assert.match(conversation.text, /trecho do meio do histórico omitido/)
  assert.ok(conversation.text.endsWith('FIM'))
})

test('acha a conversa na pasta da conta do terminal, pelo ID', async (t) => {
  const configDir = configDirWith(t, { [SESSION]: line('da conta com perfil') })
  const target = { ptySessionId: 'canvas:t1', agentSessionId: SESSION, configDir, spawnedAt: 0 }
  assert.equal((await readClaudeConversation(target)).text, 'Usuário:\nda conta com perfil')

  // Sem CLAUDE_CONFIG_DIR, vale o ~/.claude da casa do processo.
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-casa-'))
  t.after(() => fs.rmSync(homeDir, { recursive: true, force: true }))
  fs.cpSync(path.join(configDir, 'projects'), path.join(homeDir, '.claude', 'projects'), { recursive: true })
  const system = await readClaudeConversation({ ...target, configDir: undefined, homeDir })
  assert.equal(system.text, 'Usuário:\nda conta com perfil')
})

test('sem arquivo, sem ID, ID que é caminho ou sem texto aproveitável: null', async (t) => {
  const configDir = configDirWith(t, { [SESSION]: '{"type":"mode"}\nnão é JSON\n' })
  const target = { ptySessionId: 'canvas:t1', configDir, spawnedAt: 0 }
  for (const agentSessionId of [null, '99999999-9999-4999-8999-999999999999', '../../segredo', SESSION]) {
    assert.equal(await readClaudeConversation({ ...target, agentSessionId }), null)
  }
  assert.equal(await readClaudeConversation({ ...target, agentSessionId: SESSION, configDir: path.join(configDir, 'nada') }), null)
})

test('a status line manda na conversa atual, mas só a deste processo', async (t) => {
  const after = '22222222-2222-4333-8444-555555555555'
  const configDir = configDirWith(t, { [SESSION]: line('antes do /clear'), [after]: line('depois do /clear') })
  const statuslineSessionsDir = path.join(configDir, 'sessions')
  fs.mkdirSync(statuslineSessionsDir)
  fs.writeFileSync(
    path.join(statuslineSessionsDir, 'canvas_t1.json'),
    JSON.stringify({ agentSessionId: after, measuredAt: '2026-12-01T10:00:00.000Z' }),
  )
  const target = { ptySessionId: 'canvas:t1', agentSessionId: SESSION, configDir, statuslineSessionsDir }

  const current = await readClaudeConversation({ ...target, spawnedAt: Date.parse('2026-12-01T09:00:00.000Z') })
  assert.equal(current.text, 'Usuário:\ndepois do /clear')

  // Captura de antes do Reiniciar: não é deste processo.
  const stale = await readClaudeConversation({ ...target, spawnedAt: Date.parse('2026-12-01T11:00:00.000Z') })
  assert.equal(stale.text, 'Usuário:\nantes do /clear')
})
