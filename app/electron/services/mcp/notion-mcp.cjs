'use strict'

/**
 * @module notion-mcp
 * As regras do Notion que o catálogo genérico não tem, para as entradas `notion` (servidor oficial
 * local, com chave de integração), `notion-oauth` (servidor oficial remoto, login no navegador) e
 * `felixo-notion` (Felixo Notion MCP, em Python, com chave): um Notion só por agente, a chave do bloco
 * Tarefas reaproveitada sem passar pela tela e, no `notion`, o teste que diz qual workspace respondeu e
 * quantas páginas a chave enxerga.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { appText } = require('../../core/app-locale.cjs')

const NOTION_IDS = ['notion', 'notion-oauth', 'felixo-notion']
const ID_COM_CHAVE = 'notion'
const ID_FELIXO = 'felixo-notion'
// Nome próprio: `NOTION_TOKEN` é o que o terminal de uma task já usa na CLI `notion-tasks`.
const SEGREDO = 'NOTION_MCP_TOKEN'
const CONECTOR = 'claude.ai Notion'

const ehNotion = (server) => NOTION_IDS.some((id) => server.origem === `catalogo:${id}`)

/** Nomes que, na configuração da pessoa, já significam este servidor. */
const nomesNaConfig = (server) => (ehNotion(server) ? [server.id, ID_COM_CHAVE] : [server.id])

/**
 * O servidor oficial só lê `NOTION_TOKEN`: um `-r` passa a chave do nome próprio para ele, dentro do
 * processo dele, e tira o que o terminal poderia usar para trocar a chave ou o destino dela.
 */
function instalarChave(launch, pasta) {
  const arquivo = path.join(pasta, 'felixo-notion-chave.cjs')
  fs.writeFileSync(arquivo, [
    `process.env.NOTION_TOKEN = process.env.${SEGREDO} || ''`,
    '// BASE_URL mandaria a chave para outro endereço (projetos web a definem).',
    'delete process.env.BASE_URL',
    'delete process.env.OPENAPI_MCP_HEADERS',
    '',
  ].join('\n'))
  return { ...launch, args: ['-r', arquivo, ...launch.args] }
}

/**
 * O mesmo para o Felixo Notion MCP: o agente abre este arquivo no Python da instalação, com `-I`
 * para o PYTHONPATH e o PYTHONHOME do terminal não trocarem o código que recebe a chave.
 */
function instalarChaveNoPython(launch, pasta) {
  const arquivo = path.join(pasta, 'felixo-notion-chave.py')
  fs.writeFileSync(arquivo, [
    'import os',
    'import sys',
    '',
    `os.environ["NOTION_TOKEN"] = os.environ.pop("${SEGREDO}", "")`,
    'from felixo_notion_mcp.api.cli.unificada import main',
    '',
    'sys.exit(main())',
    '',
  ].join('\n'))
  // O Python mora ao lado do programa que o pacote instalou.
  const python = path.join(path.dirname(launch.comando), `python${path.extname(launch.comando)}`)
  return { ...launch, comando: python, args: ['-I', arquivo, ...launch.args] }
}

/**
 * O database de tarefas do Felixo Notion MCP, do link que a pessoa colou. Não é segredo: vai na
 * definição, e ela o troca em "Meus MCPs". Reinstalar sem colar de novo mantém o que já estava.
 */
function ambienteDoNotion(params, registry) {
  const link = String(params.bancoNotion ?? '').trim()
  // O `?v=` do link é a visualização: o id do database é o fim do caminho.
  const id = link
    ? /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.exec(link.split(/[?#]/)[0].replace(/\/+$/, ''))?.[0]
    : registry.list().find((server) => server.id === ID_FELIXO)?.env?.NOTION_DATABASE_ID
  if (link && !id) throw new Error(appText('Esse link não é de um database do Notion. Abra o database no Notion, copie o link e cole aqui.', 'That link is not a Notion database. Open the database in Notion, copy the link and paste it here.'))
  return id ? { NOTION_DATABASE_ID: id } : {}
}

/** A chave da conexão escolhida entra como o segredo do MCP; a tela só manda o id dela. */
function completarSegredos(params, segredos, store) {
  if (![ID_COM_CHAVE, ID_FELIXO].includes(params?.id) || !params.conexaoNotion) return segredos
  if (params.podeEscrever !== true) {
    throw new Error('A chave do bloco Tarefas também escreve. Marque que os agentes podem escrever no Notion, ou cole uma chave só de leitura.')
  }
  const token = store?.getCredential(String(params.conexaoNotion))?.token
  if (!token) throw new Error('Não achei a chave dessa conexão do Notion. Confira a conexão no bloco Tarefas Notion.')
  return { ...segredos, [SEGREDO]: token }
}

/**
 * O Notion que esta conta do Claude já carrega: o conector do claude.ai (`'conector'`), um servidor
 * `notion` cadastrado pela pessoa (`'proprio'`) ou nenhum (`null`).
 */
function notionDoClaude({ env = {}, cwd, fileSystem = fs } = {}) {
  const casa = env.USERPROFILE || env.HOME || os.homedir()
  const ler = (...partes) => {
    try {
      return JSON.parse(fileSystem.readFileSync(path.join(...partes), 'utf8'))
    } catch {
      return null
    }
  }
  const conta = ler(env.CLAUDE_CONFIG_DIR || casa, '.claude.json')
  const projeto = cwd ? (conta?.projects?.[cwd] ?? conta?.projects?.[cwd.replaceAll('\\', '/')]) : null
  if (conta?.mcpServers?.[ID_COM_CHAVE] || projeto?.mcpServers?.[ID_COM_CHAVE]) return 'proprio'

  // shortcut: a lista do Claude é de conectores que já ligaram um dia; quem desconectou no site segue
  // contando até desligar em /mcp. Consultar `claude mcp list` se isso aparecer.
  if (!conta?.claudeAiMcpEverConnected?.includes(CONECTOR)) return null
  // Com chave da API o Claude Code não carrega conectores.
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ENABLE_CLAUDEAI_MCP_SERVERS === 'false') return null
  if (projeto?.disabledMcpServers?.includes(CONECTOR)) return null
  const ajustes = [
    ler(env.CLAUDE_CONFIG_DIR || path.join(casa, '.claude'), 'settings.json'),
    ...(cwd ? [ler(cwd, '.claude', 'settings.json'), ler(cwd, '.claude', 'settings.local.json')] : []),
  ]
  const recusado = ajustes.some(
    (item) => item?.disableClaudeAiConnectors === true || item?.deniedMcpServers?.some((negado) => negado?.serverName === CONECTOR),
  )
  return recusado ? null : 'conector'
}

/** O servidor devolve a recusa da API do Notion como texto comum, sem `isError`: o JSON é que diz. */
function lerResposta(texto, objeto) {
  let dados = null
  try {
    dados = JSON.parse(texto)
  } catch {
    // Cai na mensagem genérica.
  }
  if (dados?.object === objeto) return { dados }
  if (dados?.status === 401) {
    return { erro: 'O Notion recusou a chave: ela está errada ou a integração foi revogada. Confira em notion.so/profile/integrations.' }
  }
  return { erro: dados?.message ? `O Notion recusou o teste: ${dados.message}` : 'O Notion não respondeu como esperado.' }
}

function lerQuemSou(texto) {
  const { dados, erro } = lerResposta(texto, 'user')
  return erro ? { ok: false, message: erro } : { ok: true, message: '', workspace: dados.bot?.workspace_name }
}

function lerBusca(texto, workspace) {
  const { dados, erro } = lerResposta(texto, 'list')
  if (erro) return { ok: false, message: erro }
  const onde = workspace ? ` ao workspace "${workspace}"` : ''
  const total = dados.results?.length ?? 0
  if (!total) {
    return { ok: false, message: `A chave funciona${workspace ? ` (workspace "${workspace}")` : ''}, mas não enxerga nenhuma página. No Notion, abra cada página que o agente deve ver → ⋯ → Conexões → adicione a integração.` }
  }
  const quantas = dados.has_more ? `mais de ${total}` : total
  return { ok: true, message: `Conectado${onde}: a chave enxerga ${quantas} ${total === 1 ? 'página ou database' : 'páginas e databases'}.` }
}

module.exports = {
  NOTION_IDS,
  ID_COM_CHAVE,
  ID_FELIXO,
  SEGREDO,
  ambienteDoNotion,
  completarSegredos,
  ehNotion,
  instalarChave,
  instalarChaveNoPython,
  lerBusca,
  lerQuemSou,
  nomesNaConfig,
  notionDoClaude,
}
