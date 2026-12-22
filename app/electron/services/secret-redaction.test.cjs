'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { redactSecrets, redactWrappedSecrets } = require('./secret-redaction.cjs')

// Segredos falsos, mais longos que as linhas dos exemplos.
const PAT = `github_pat_${'CANARIO0123456789abcdefghij'.repeat(4)}`
const OPACO = 'CANARIO0123456789abcdefghij'.repeat(3)

/** Quebra como a CLI: a primeira linha enche a margem, as outras ganham recuo. */
function partir(texto, largura, recuo = '  ') {
  const linhas = [texto.slice(0, largura)]
  for (let inicio = largura; inicio < texto.length; inicio += largura - recuo.length) {
    linhas.push(recuo + texto.slice(inicio, inicio + largura - recuo.length))
  }
  return linhas.join('\n')
}

test('segredo partido pela quebra da CLI é mascarado, com e sem recuo', () => {
  for (const recuo of ['  ', '     ', '']) {
    for (const largura of [40, 60, 100]) {
      const texto = partir(`● O token novo é ${PAT} e vale por trinta dias.`, largura, recuo)
      const saida = redactWrappedSecrets(`antes\n${texto}\ndepois`)
      const junto = saida.replace(/\s+/g, '')
      assert.doesNotMatch(junto, /CANARIO|abcdefghij|0123456789/, `${largura} colunas, recuo "${recuo}"`)
      assert.match(saida, /^antes\n● O token novo é \[oculto\]/)
      assert.match(junto, /valeportrintadias\.depois$/)
    }
  }
})

test('o valor opaco de um rótulo não deixa a cauda na linha seguinte', () => {
  const texto = partir(`  OPENAI_API_KEY=${OPACO}`, 60)
  assert.match(redactSecrets(texto), /abcdefghij/, 'linha a linha a cauda passava')
  assert.equal(redactWrappedSecrets(`${texto}\n  feito`), '  OPENAI_API_KEY=[oculto]\n  feito')
})

test('o segredo que começa no início da linha, depois de uma palavra que encheu a de cima', () => {
  const cheia = 'x'.repeat(40)
  const saida = redactWrappedSecrets(`${cheia}\n  ${PAT.slice(0, 38)}\n  ${PAT.slice(38, 60)}\nfim`)
  assert.equal(saida, `${cheia}\n  [oculto]\nfim`)
})

test('a quebra antes do @ de uma URL com senha também é emendada', () => {
  const saida = redactWrappedSecrets('git clone https://felixo:CANARIOsenha0123456789\n  @example.com/repo.git')
  assert.equal(saida, 'git clone https://[oculto]@example.com/repo.git')
})

test('texto sem segredo não muda, mesmo com linhas longas e recuo', () => {
  const textos = [
    partir(`● Veja https://example.com/${'segmento/'.repeat(30)}fim agora.`, 60),
    partir('uma frase comum e comprida que a CLI quebra em várias linhas, sem nada a esconder.', 40),
    `${'0123456789abcdef'.repeat(4)}\n${'fedcba9876543210'.repeat(4)}\n  caminho/para/o/arquivo.ts`,
    'Passos do guia (o nome do campo termina a linha): veja o resumo abaixo:\n  depois',
    '',
  ]
  for (const texto of textos) assert.equal(redactWrappedSecrets(texto), texto)
})

test('segredo inteiro numa linha sai igual ao de redactSecrets', () => {
  const texto = `${'palavra '.repeat(8)}fim\n  ${PAT} e segue o texto\n${'z'.repeat(40)}\n  ${PAT}`
  assert.equal(redactWrappedSecrets(texto), redactSecrets(texto))
})

test('1 MB de linhas cheias sem espaço não congela o processo', () => {
  const texto = `${'eyJ-'.repeat(15)}\n`.repeat(17_000)
  const inicio = Date.now()
  redactWrappedSecrets(texto)
  assert.ok(Date.now() - inicio < 10_000, `levou ${Date.now() - inicio} ms`)
})
