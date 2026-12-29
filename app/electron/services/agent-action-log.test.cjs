'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { acaoDaSessao, gravarAcao } = require('./agent-action-log.cjs')
const { criarRepositorioDeRevisoes } = require('./agent-review-store.cjs')

const agora = () => new Date('2026-12-29T12:00:00.000Z')

function cenario() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-acoes-'))
  const pasta = path.join(base, 'agent-actions')
  const linhas = () => fs.readFileSync(path.join(pasta, '2026-12.jsonl'), 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l))
  return { base, pasta, linhas }
}

test('a decisão da revisão grava agente, entrada, saída, checador e aprovação', () => {
  const { base, pasta, linhas } = cenario()
  const arquivo = path.join(base, 'resultado.md')
  fs.writeFileSync(arquivo, '# resultado')
  const revisoes = criarRepositorioDeRevisoes({
    pasta: path.join(base, 'revisoes'), agora, registrar: (acao) => gravarAcao(pasta, acao, { agora }),
  })
  const enviar = () => revisoes.enviar({ arquivo, produtor: 'canvas:produtor', papel: 'Produtor 1' }).revisao.id

  const recusada = enviar()
  revisoes.recusar(recusada, 'faltou teste', 'canvas:checador')
  const aprovada = enviar()
  revisoes.aprovar(aprovada, null)
  // Decisão barrada não é ação: nada a registrar.
  assert.equal(revisoes.aprovar(aprovada, null).ok, false)

  const comum = {
    v: 1, em: '2026-12-29T12:00:00.000Z', agente: { terminal: 'canvas:produtor', nome: null, papel: 'Produtor 1' },
    acao: 'revisao', entrada: 'resultado.md', custoUsd: null,
  }
  assert.deepEqual(linhas(), [
    { ...comum, ref: recusada, saida: null, checador: 'canvas:checador', aprovacao: { estado: 'recusada', motivo: 'faltou teste' } },
    { ...comum, ref: aprovada, saida: 'liberado.md', checador: 'pessoa', aprovacao: { estado: 'aprovada', motivo: null } },
  ])
})

test('a sessão de terminal grava o que recebeu, o que entregou e o custo, sem segredo', () => {
  const { pasta, linhas } = cenario()
  const segredo = `ghp_${'a1B2c3D4e5'.repeat(4)}`
  gravarAcao(pasta, acaoDaSessao({
    id: 's1', terminal: 'canvas:a', agent: 'claude', project: 'meu-projeto', prompts: ['Revisar PR'],
    result: `fix: tira ${segredo}`, costUsd: 0.42,
  }), { agora })

  const [linha] = linhas()
  assert.equal(linha.ref, 's1')
  assert.deepEqual(linha.agente, { terminal: 'canvas:a', nome: 'claude', papel: null })
  assert.equal(linha.entrada, 'meu-projeto · Revisar PR')
  assert.match(linha.saida, /^fix: tira /)
  assert.equal(linha.saida.includes(segredo), false)
  assert.equal(linha.custoUsd, 0.42)
  assert.deepEqual(linha.aprovacao, { estado: 'nao_exigida', motivo: null })
})

test('não conseguir gravar não derruba quem registrou', (t) => {
  const { base } = cenario()
  const ocupado = path.join(base, 'arquivo')
  fs.writeFileSync(ocupado, '')
  const aviso = t.mock.method(console, 'error', () => {})
  gravarAcao(ocupado, { acao: 'sessao' }, { agora })
  assert.equal(aviso.mock.callCount(), 1)
})
