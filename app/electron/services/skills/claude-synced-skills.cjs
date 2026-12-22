'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { isClaudeRemoteControlAvailable } = require('../cli-account-profiles.cjs')

const lerJson = (arquivo) => JSON.parse(fs.readFileSync(arquivo, 'utf8'))

/**
 * Skills da Anthropic que o Claude de um terminal já recebe da conta claude.ai:
 * a CLI as baixa para `<config>/skills/synced/<id>_<accountUuid>/`. Na dúvida (sem
 * login claude.ai, sync desligado, arquivo ausente ou ilegível) a resposta é vazia,
 * e o manifesto continua com a URL do catálogo.
 *
 * @param {Record<string, string | undefined>} env - ambiente do terminal.
 * @param {string} homeDir - home de onde sai o Login do sistema.
 * @returns {Set<string>} nomes das skills (`docx`, `pptx`...).
 */
function lerSkillsDaConta(env, homeDir) {
  try {
    const configDir = env.CLAUDE_CONFIG_DIR || path.join(homeDir, '.claude')
    const raiz = path.join(configDir, 'skills', 'synced')
    // Primeiro a pasta: sem ela, nada mais é lido. Só diretórios, porque a CLI deixa
    // ao lado um arquivo `.bucket-<id>_<accountUuid>` vazio.
    const pastas = fs
      .readdirSync(raiz, { withFileTypes: true })
      .filter((entrada) => entrada.isDirectory())
      .map((entrada) => entrada.name)
    // A mesma condição do Remote Control: sem login claude.ai a cópia em disco não vale.
    if (!isClaudeRemoteControlAvailable(env, { homeDir })) return new Set()
    const settings = path.join(configDir, 'settings.json')
    if (fs.existsSync(settings) && lerJson(settings).syncClaudeAiSkills === false) return new Set()
    // Com CLAUDE_CONFIG_DIR o `.claude.json` fica dentro dela; sem, na home.
    const { accountUuid } = lerJson(path.join(env.CLAUDE_CONFIG_DIR || homeDir, '.claude.json')).oauthAccount
    // Fica uma pasta por conta que já entrou ali: só vale a logada agora. Havendo
    // mais de uma dela, só conta a skill presente em todas.
    const [primeira = [], ...outras] = pastas
      .filter((pasta) => pasta.endsWith(`_${accountUuid}`))
      .map((pasta) =>
        lerJson(path.join(raiz, pasta, 'manifest.json'))
          .skills.filter(
            (skill) =>
              skill.source === 'anthropic' && fs.existsSync(path.join(raiz, pasta, skill.name, 'SKILL.md')),
          )
          .map((skill) => skill.name),
      )
    return new Set(primeira.filter((nome) => outras.every((outra) => outra.includes(nome))))
  } catch {
    return new Set()
  }
}

/**
 * Marca, nas skills do catálogo restritas ao Claude, as contas que já as têm
 * (`nativeInAccounts`; `''` é o Login do sistema). A lista continua completa: quem
 * omite é a montagem do terminal, que sabe a conta dele.
 *
 * @param {Array<{source: string, agents?: string[], path: string}>} skills
 * @param {Array<{accountId: string, env: Record<string, string | undefined>}>} contas
 */
function marcarSkillsDaConta(skills, contas, { homeDir = os.homedir() } = {}) {
  const daConta = contas.map(({ accountId, env }) => ({ accountId, nomes: lerSkillsDaConta(env, homeDir) }))
  return skills.map((skill) => {
    if (skill.source !== 'community' || !skill.agents?.includes('claude')) return skill
    const nome = skill.path.split('/').pop()
    const nativeInAccounts = daConta.filter((conta) => conta.nomes.has(nome)).map((conta) => conta.accountId)
    return nativeInAccounts.length > 0 ? { ...skill, nativeInAccounts } : skill
  })
}

module.exports = { marcarSkillsDaConta }
