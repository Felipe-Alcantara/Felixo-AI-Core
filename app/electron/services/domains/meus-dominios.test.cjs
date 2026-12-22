'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { avisoDe, createMeusDominios } = require('./meus-dominios.cjs')

const DIA = 24 * 60 * 60 * 1000
// Meio-dia: o dia de calendário é o mesmo em qualquer fuso do CI.
const HOJE = Date.parse('2027-03-13T12:00:00Z')
const registrado = (dominio, venceEm = '2027-04-12T02:54:57Z') => ({ ok: true, dominio, situacao: 'registrado', zona: 'Registro.br', venceEm })

function montar(consultar = async (dominio) => registrado(dominio)) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-dominios-'))
  const filePath = path.join(pasta, 'meus-dominios.json')
  const relogio = { agora: HOJE }
  const chamadas = []
  const servico = createMeusDominios({
    filePath,
    agora: () => relogio.agora,
    consultar: async (dominio) => {
      chamadas.push(dominio)
      return consultar(dominio)
    },
  })
  return { servico, filePath, relogio, chamadas }
}

test('avisa aos 60, 30 e 7 dias e depois de vencido; antes disso, nada', () => {
  const item = { dominio: 'exemplo.com.br', venceEm: '2027-04-12T02:54:57Z' }
  const em = (dia) => avisoDe(item, Date.parse(`${dia}T12:00:00Z`))
  assert.equal(em('2027-02-10'), null)
  assert.deepEqual([em('2027-02-11').dias, em('2027-02-11').chave], [60, '2027-04-12:60'])
  assert.deepEqual([em('2027-03-13').dias, em('2027-03-13').chave], [30, '2027-04-12:30'])
  assert.equal(em('2027-04-05').chave, '2027-04-12:7')
  assert.equal(em('2027-04-12').chave, '2027-04-12:7')
  assert.deepEqual([em('2027-04-13').dias, em('2027-04-13').chave], [-1, '2027-04-12:0'])
  assert.equal(avisoDe({ ...item, vistoMarco: '2027-04-12:30' }, HOJE), null)
})

test('adicionar avisa na hora quem vence em 30 dias, e visto some até o marco seguinte', async () => {
  const { servico, relogio } = montar()
  const resposta = await servico.adicionar('https://exemplo.com.br/')
  assert.deepEqual(resposta.avisos.map((aviso) => [aviso.dominio, aviso.dias]), [['exemplo.com.br', 30]])

  assert.deepEqual((await servico.marcarVisto('exemplo.com.br', resposta.avisos[0].chave)).avisos, [])
  relogio.agora += 23 * DIA
  assert.equal((await servico.conferir()).avisos[0].dias, 7)
})

test('consulta cada domínio no máximo uma vez por dia, mesmo quando falha, e mantém a data antiga', async () => {
  let online = true
  const { servico, relogio, chamadas } = montar(async (dominio) => (online ? registrado(dominio) : { ok: false, message: 'sem internet' }))
  await servico.adicionar('exemplo.com.br')
  await servico.conferir()
  assert.equal(chamadas.length, 1)

  online = false
  relogio.agora += DIA
  const resposta = await servico.conferir()
  await servico.conferir()
  assert.equal(chamadas.length, 2)
  assert.deepEqual([resposta.dominios[0].venceEm, resposta.dominios[0].falha, resposta.avisos.length], ['2027-04-12T02:54:57Z', 'sem internet', 1])
})

test('recusa nome inválido, não registrado, repetido e além do teto', async () => {
  const { servico, chamadas } = montar(async (dominio) => (dominio.startsWith('livre') ? { ok: true, dominio, situacao: 'nao-registrado' } : registrado(dominio)))
  assert.match((await servico.adicionar('a'.repeat(27) + '.com.br')).message, /de 2 a 26/)
  assert.equal(chamadas.length, 0)
  assert.match((await servico.adicionar('livre.com.br')).message, /não está registrado/)
  await Promise.all(Array.from({ length: 20 }, (_, indice) => servico.adicionar(`nome${indice}.com.br`)))
  assert.equal((await servico.conferir()).dominios.length, 20, 'as 20 gravações em paralelo sobrevivem')
  assert.match((await servico.adicionar('maisum.com.br')).message, /até 20/)
  await servico.remover('nome0.com.br')
  assert.match((await servico.adicionar('nome1.com.br')).message, /já está na lista/)
})

test('arquivo estragado não é tratado como lista vazia nem regravado', async () => {
  const { servico, filePath } = montar()
  fs.writeFileSync(filePath, '{ estragado')
  await assert.rejects(servico.adicionar('exemplo.com.br'))
  await assert.rejects(servico.remover('exemplo.com.br'))
  assert.equal(fs.readFileSync(filePath, 'utf8'), '{ estragado')
})
