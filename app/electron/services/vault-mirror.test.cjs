'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createVaultMirror, resumoDoCofre } = require('./vault-mirror.cjs')

function cofreFalso({ modo = 'nativo', falhar = false } = {}) {
  const dados = new Map()
  const chave = (area, nome) => `${area}/${nome}`
  return {
    dados,
    status: () => ({ modo }),
    get: (area, nome) => dados.get(chave(area, nome)) ?? null,
    set: (area, nome, valor) => {
      if (falhar) throw Object.assign(new Error(`não gravou ${valor}`), { code: 'VAULT_INDISPONIVEL' })
      dados.set(chave(area, nome), valor)
    },
    delete: (area, nome) => dados.delete(chave(area, nome)),
  }
}

test('copia o que há de novo e apaga só o que a própria área tinha e tirou', () => {
  const vault = cofreFalso()
  vault.dados.set('mcp/de-outro-perfil', 'X')
  const espelho = createVaultMirror({ vault })

  espelho.apply('mcp', {}, { a: '1', b: '2' })
  espelho.apply('mcp', { a: '1', b: '2' }, { a: '1-novo' })

  assert.deepEqual([...vault.dados], [['mcp/de-outro-perfil', 'X'], ['mcp/a', '1-novo']])
})

test('sem o chaveiro do sistema não copia nada (a reserva só criaria mais um arquivo com o segredo)', () => {
  const vault = cofreFalso({ modo: 'reserva' })
  createVaultMirror({ vault }).apply('speech', {}, { chave: '1' })
  assert.equal(vault.dados.size, 0)
})

test('falha do cofre não sobe nem leva o segredo para o log', () => {
  const linhas = []
  const espelho = createVaultMirror({ vault: cofreFalso({ falhar: true }), log: (linha) => linhas.push(linha) })
  assert.doesNotThrow(() => espelho.apply('speech', {}, { chave: 'SEGREDO-123' }))
  assert.deepEqual(linhas, ['cofre (speech): cópia falhou (VAULT_INDISPONIVEL)'])
})

test('resumo para a tela: sem a cópia ligada nem toca no cofre', () => {
  assert.deepEqual(resumoDoCofre(null), { copia: false })
})

test('resumo para a tela: modo e contagem por área, nunca nomes nem valores', () => {
  const vault = {
    status: () => ({ modo: 'nativo', disponivel: true, backend: 'wincred', motivo: null, areas: { notion: 2, mcp: null } }),
    list: () => assert.fail('o resumo não lista nomes'),
    get: () => assert.fail('o resumo não lê valores'),
  }
  assert.deepEqual(resumoDoCofre(vault), { copia: true, modo: 'nativo', disponivel: true, areas: { notion: 2, mcp: null } })
})

test('resumo para a tela: cofre que falha vira indisponível, com o código e sem a mensagem', () => {
  const vault = {
    status: () => {
      throw Object.assign(new Error('chaveiro travado em C:\\Users\\alguem'), { code: 'VAULT_INDISPONIVEL' })
    },
  }
  assert.deepEqual(resumoDoCofre(vault), { copia: true, modo: null, disponivel: false, areas: null, erro: 'VAULT_INDISPONIVEL' })
})
