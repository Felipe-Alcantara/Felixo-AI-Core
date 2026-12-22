'use strict'
require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { marcarSkillsDaConta } = require('./claude-synced-skills.cjs')
const { listAvailableSkills } = require('./skills-catalog.cjs')

const CATALOGO = listAvailableSkills({ resolveBuiltinPath: (slug) => slug })

function gravar(arquivo, conteudo) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true })
  fs.writeFileSync(arquivo, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
}

/** O que a CLI deixa numa pasta de configuração depois de sincronizar as skills da conta. */
function sincronizar(configDir, conta, skills, { semArquivo = [] } = {}) {
  const pasta = path.join(configDir, 'skills', 'synced', `org_${conta}`)
  gravar(path.join(pasta, 'manifest.json'), { skills })
  // A CLI deixa ao lado um marcador vazio, com o mesmo final da pasta (medido no 2.1.355).
  gravar(path.join(configDir, 'skills', 'synced', `.bucket-org_${conta}`), '')
  for (const { name } of skills.filter((skill) => !semArquivo.includes(skill.name))) {
    gravar(path.join(pasta, name, 'SKILL.md'), '# skill')
  }
}

const daAnthropic = (...nomes) => nomes.map((name) => ({ name, source: 'anthropic' }))

/** `{ docx: ['id da conta'] }` só das skills marcadas. */
function marcadas(contas, homeDir) {
  return Object.fromEntries(
    marcarSkillsDaConta(CATALOGO, contas, { homeDir })
      .filter((skill) => skill.nativeInAccounts)
      .map((skill) => [skill.id.replace('community-anthropic-', ''), skill.nativeInAccounts]),
  )
}

test('marca as skills que a conta logada de cada pasta já sincronizou', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-conta-'))
  const perfil = path.join(home, 'perfil')
  // Login do sistema: `.claude.json` na home. Conta do app: dentro da pasta dela.
  gravar(path.join(home, '.claude.json'), { oauthAccount: { accountUuid: 'sistema' } })
  sincronizar(path.join(home, '.claude'), 'sistema', daAnthropic('docx', 'pptx', 'mcp-builder'))
  gravar(path.join(perfil, '.claude.json'), { oauthAccount: { accountUuid: 'perfil' } })
  sincronizar(perfil, 'perfil', daAnthropic('pptx'))

  const contas = [
    { accountId: '', env: {} },
    { accountId: 'a1', env: { CLAUDE_CONFIG_DIR: perfil } },
  ]
  // Só as restritas ao Claude entram: a `mcp-builder` vai para todo agente.
  assert.deepEqual(marcadas(contas, home), { docx: [''], pptx: ['', 'a1'] })
})

test('na dúvida a skill do catálogo continua listada', () => {
  const casos = {
    'sem pasta sincronizada': () => {},
    'cópia de outra conta': (dir) => sincronizar(dir, 'antiga', daAnthropic('docx')),
    'skill própria de mesmo nome': (dir) => sincronizar(dir, 'atual', [{ name: 'docx', source: 'user' }]),
    'manifesto sem o arquivo': (dir) => sincronizar(dir, 'atual', daAnthropic('docx'), { semArquivo: ['docx'] }),
    'manifesto ilegível': (dir) => gravar(path.join(dir, 'skills', 'synced', 'org_atual', 'manifest.json'), '{'),
    'sync desligado': (dir) => {
      sincronizar(dir, 'atual', daAnthropic('docx'))
      gravar(path.join(dir, 'settings.json'), { syncClaudeAiSkills: false })
    },
    'chave de API no lugar do login': (dir) => sincronizar(dir, 'atual', daAnthropic('docx')),
  }
  for (const [nome, preparar] of Object.entries(casos)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-duvida-'))
    gravar(path.join(dir, '.claude.json'), { oauthAccount: { accountUuid: 'atual' } })
    preparar(dir)
    const env = { CLAUDE_CONFIG_DIR: dir }
    if (nome === 'chave de API no lugar do login') env.ANTHROPIC_API_KEY = 'x'
    assert.deepEqual(marcadas([{ accountId: 'a1', env }], dir), {}, nome)
  }
})
