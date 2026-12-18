'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { instalarSkillsDoN8n, listarSkillsDoN8n, removerSkillsDoN8n, N8N_SKILLS_COMMIT, N8N_SKILLS_VERSAO } = require('./n8n-skills.cjs')

const blobSha = (texto) => crypto.createHash('sha1').update(`blob ${Buffer.byteLength(texto)}\0`).update(texto).digest('hex')
const skill = (nome, descricao) => `---\nname: ${nome}\ndescription: ${descricao}\n---\n\n# ${nome}\n`

/** GitHub falso: a árvore do commit fixado e os arquivos crus; `adulterar` troca um conteúdo. */
function githubFalso({ arquivos, adulterar = {}, caminhoMalicioso = false } = {}) {
  const pedidos = []
  const arvore = Object.entries(arquivos).map(([caminho, texto]) => ({ path: caminho, type: 'blob', sha: blobSha(texto), size: Buffer.byteLength(texto) }))
  if (caminhoMalicioso) arvore.push({ path: 'skills/../../fora.txt', type: 'blob', sha: blobSha('x'), size: 1 })
  const fetchImpl = async (url) => {
    pedidos.push(url)
    if (url.includes('/git/trees/')) return { ok: true, status: 200, json: async () => ({ tree: [{ path: 'README.md', type: 'blob', sha: 'x', size: 1 }, ...arvore] }) }
    const caminho = url.split(`/${N8N_SKILLS_COMMIT}/`)[1]
    const texto = adulterar[caminho] ?? arquivos[caminho]
    if (texto === undefined) return { ok: false, status: 404 }
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(texto).buffer }
  }
  return { fetchImpl, pedidos }
}

const ARQUIVOS = {
  LICENSE: 'Apache License 2.0',
  'skills/using-n8n-skills-official/SKILL.md': skill('using-n8n-skills-official', 'Use when working with n8n workflows.'),
  'skills/n8n-expressions-official/SKILL.md': skill('n8n-expressions-official', 'Expressions in n8n nodes.'),
  'skills/n8n-expressions-official/references/datas.md': '# Datas',
}

function comPasta(run) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-n8n-skills-'))
  return Promise.resolve(run(path.join(pasta, 'n8n-oficial'))).finally(() => fs.rmSync(pasta, { recursive: true, force: true }))
}

test('instala só a pasta skills/ do commit fixado, com a licença e a versão, conferindo cada arquivo', () =>
  comPasta(async (destino) => {
    const github = githubFalso({ arquivos: ARQUIVOS })
    const r = await instalarSkillsDoN8n({ destino, fetchImpl: github.fetchImpl })
    assert.equal(r.ok, true, r.message)
    assert.ok(github.pedidos.every((url) => url.includes(N8N_SKILLS_COMMIT)))
    assert.equal(fs.readFileSync(path.join(destino, 'skills', 'n8n-expressions-official', 'references', 'datas.md'), 'utf8'), '# Datas')
    assert.equal(fs.existsSync(path.join(destino, 'README.md')), false)
    assert.equal(fs.readFileSync(path.join(destino, 'LICENSE'), 'utf8'), 'Apache License 2.0')
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(destino, 'VERSAO.json'), 'utf8')), {
      repositorio: 'n8n-io/skills',
      versao: N8N_SKILLS_VERSAO,
      commit: N8N_SKILLS_COMMIT,
      licenca: 'Apache-2.0',
    })

    const lista = listarSkillsDoN8n(destino)
    assert.deepEqual(lista.map((item) => item.id), ['n8n-n8n-expressions-official', 'n8n-using-n8n-skills-official'])
    assert.equal(lista[1].description, 'Use when working with n8n workflows.')
    assert.equal(lista[1].path, path.join(destino, 'skills', 'using-n8n-skills-official', 'SKILL.md'))
    assert.deepEqual(lista[1].mcp, ['n8n', 'n8n-edicao'])
    assert.equal(lista[1].origin, `n8n-io/skills ${N8N_SKILLS_VERSAO}`)

    // Já instalada na mesma versão: não baixa de novo.
    const pedidosAntes = github.pedidos.length
    assert.equal((await instalarSkillsDoN8n({ destino, fetchImpl: github.fetchImpl })).ok, true)
    assert.equal(github.pedidos.length, pedidosAntes)
  }))

test('arquivo que não confere com a árvore do commit: nada é instalado', () =>
  comPasta(async (destino) => {
    const github = githubFalso({ arquivos: ARQUIVOS, adulterar: { 'skills/n8n-expressions-official/SKILL.md': 'conteudo trocado' } })
    const r = await instalarSkillsDoN8n({ destino, fetchImpl: github.fetchImpl })
    assert.equal(r.ok, false)
    assert.equal(fs.existsSync(destino), false)
    assert.deepEqual(listarSkillsDoN8n(destino), [])
  }))

test('caminho que sairia da pasta é recusado', () =>
  comPasta(async (destino) => {
    const r = await instalarSkillsDoN8n({ destino, fetchImpl: githubFalso({ arquivos: ARQUIVOS, caminhoMalicioso: true }).fetchImpl })
    assert.equal(r.ok, false)
    assert.equal(fs.existsSync(path.join(path.dirname(destino), 'fora.txt')), false)
  }))

test('remover apaga a pasta; sem instalação, a lista é vazia', () =>
  comPasta(async (destino) => {
    await instalarSkillsDoN8n({ destino, fetchImpl: githubFalso({ arquivos: ARQUIVOS }).fetchImpl })
    await removerSkillsDoN8n(destino)
    assert.equal(fs.existsSync(destino), false)
    assert.deepEqual(listarSkillsDoN8n(destino), [])
  }))
