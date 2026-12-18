'use strict'

/**
 * @module n8n-skills
 * Skills oficiais do n8n (`n8n-io/skills`, Apache-2.0) para os agentes que recebem o MCP do n8n.
 *
 * Só a pasta `skills/`, baixada no commit fixado e conferida arquivo a arquivo pelo hash do git.
 * O plugin oficial NÃO é instalado: no Claude ele traz um servidor MCP próprio, sem a trava por
 * preset do app, e no Codex liga hooks que rodam scripts a cada sessão. Os agentes recebem a lista
 * (nome, descrição e caminho), como as outras skills do app, e leem o arquivo quando precisam.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const REPOSITORIO = 'n8n-io/skills'
/** Versão 1.3.0 (package.json e manifestos dos plugins) no main de 12/12/2026. Trocar é tarefa própria. */
const N8N_SKILLS_VERSAO = '1.3.0'
const N8N_SKILLS_COMMIT = '626f50fdf2934116eea2c5469339e03d2d524e83'
/** Os agentes que recebem estas skills: só quem tem um dos cadastros do MCP do n8n. */
const MCPS = ['n8n', 'n8n-edicao']
const MAX_ARQUIVOS = 300
const MAX_BYTES = 4 * 1024 * 1024
const TIMEOUT_MS = 20000
const VERSAO_ARQUIVO = 'VERSAO.json'
/** Subpasta da pasta de skills do app onde ficam as do n8n. */
const N8N_SKILLS_PASTA = 'n8n-oficial'

const blobSha = (bytes) => crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')

/** Caminho relativo seguro (sem `..`, sem absoluto, só caracteres comuns). */
function relativoSeguro(caminho) {
  const partes = caminho.split('/')
  return partes.every((parte) => parte && parte !== '.' && parte !== '..' && /^[A-Za-z0-9._ -]+$/.test(parte))
}

function lerVersao(destino) {
  try {
    return JSON.parse(fs.readFileSync(path.join(destino, VERSAO_ARQUIVO), 'utf8'))
  } catch {
    return null
  }
}

/**
 * Baixa e instala em `destino` (substitui uma versão anterior inteira). Já instalada na mesma
 * versão, não baixa de novo.
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
async function instalarSkillsDoN8n({ destino, fetchImpl = (...args) => fetch(...args) }) {
  if (lerVersao(destino)?.commit === N8N_SKILLS_COMMIT) return { ok: true }
  const pedir = (url) => fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/vnd.github+json' } })
  const temporario = `${destino}.baixando-${crypto.randomBytes(3).toString('hex')}`
  try {
    const arvore = await pedir(`https://api.github.com/repos/${REPOSITORIO}/git/trees/${N8N_SKILLS_COMMIT}?recursive=1`)
    if (!arvore.ok) return { ok: false, message: `O GitHub respondeu ${arvore.status} ao listar as skills do n8n.` }
    const itens = ((await arvore.json())?.tree ?? []).filter(
      (item) => item.type === 'blob' && (item.path === 'LICENSE' || item.path.startsWith('skills/')),
    )
    if (!itens.some((item) => item.path.startsWith('skills/'))) return { ok: false, message: 'O commit fixado não tem a pasta skills/.' }
    if (itens.length > MAX_ARQUIVOS) return { ok: false, message: 'As skills do n8n têm arquivos demais.' }
    if (!itens.every((item) => relativoSeguro(item.path))) return { ok: false, message: 'As skills do n8n têm um caminho inválido.' }

    let total = 0
    for (const item of itens) {
      const resposta = await pedir(`https://raw.githubusercontent.com/${REPOSITORIO}/${N8N_SKILLS_COMMIT}/${item.path}`)
      if (!resposta.ok) return { ok: false, message: `Não foi possível baixar ${item.path} (${resposta.status}).` }
      const bytes = Buffer.from(await resposta.arrayBuffer())
      total += bytes.length
      if (total > MAX_BYTES) return { ok: false, message: 'As skills do n8n passaram do tamanho esperado.' }
      // O conteúdo tem de ser exatamente o do commit fixado.
      if (blobSha(bytes) !== item.sha) return { ok: false, message: `${item.path} não confere com o commit fixado.` }
      const alvo = path.join(temporario, ...item.path.split('/'))
      fs.mkdirSync(path.dirname(alvo), { recursive: true })
      fs.writeFileSync(alvo, bytes)
    }
    fs.writeFileSync(
      path.join(temporario, VERSAO_ARQUIVO),
      `${JSON.stringify({ repositorio: REPOSITORIO, versao: N8N_SKILLS_VERSAO, commit: N8N_SKILLS_COMMIT, licenca: 'Apache-2.0' }, null, 2)}\n`,
    )
    await fs.promises.rm(destino, { recursive: true, force: true })
    fs.renameSync(temporario, destino)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: `Não foi possível baixar as skills do n8n: ${String(error?.message ?? error).slice(0, 200)}` }
  } finally {
    await fs.promises.rm(temporario, { recursive: true, force: true }).catch(() => {})
  }
}

/** `name` e `description` do frontmatter de um SKILL.md. */
function frontmatter(texto) {
  const bloco = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texto)?.[1] ?? ''
  const campo = (nome) => new RegExp(`^${nome}:\\s*(.+)$`, 'm').exec(bloco)?.[1]?.trim().replace(/^["']|["']$/g, '') ?? ''
  return { name: campo('name'), description: campo('description') }
}

/** As skills instaladas, no formato do catálogo de skills do app. Sem instalação, lista vazia. */
function listarSkillsDoN8n(destino) {
  const versao = lerVersao(destino)
  if (!versao) return []
  const pasta = path.join(destino, 'skills')
  let nomes = []
  try {
    nomes = fs.readdirSync(pasta).sort()
  } catch {
    return []
  }
  return nomes.flatMap((nome) => {
    const arquivo = path.join(pasta, nome, 'SKILL.md')
    try {
      const { name, description } = frontmatter(fs.readFileSync(arquivo, 'utf8'))
      return [{ id: `n8n-${nome}`, name: name || nome, description, path: arquivo, source: 'community', origin: `${REPOSITORIO} ${versao.versao}`, mcp: MCPS }]
    } catch {
      return []
    }
  })
}

async function removerSkillsDoN8n(destino) {
  await fs.promises.rm(destino, { recursive: true, force: true })
}

module.exports = { instalarSkillsDoN8n, listarSkillsDoN8n, removerSkillsDoN8n, N8N_SKILLS_COMMIT, N8N_SKILLS_PASTA, N8N_SKILLS_VERSAO }
