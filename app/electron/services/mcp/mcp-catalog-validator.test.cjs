'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { validarEntrada } = require('./mcp-catalog-validator.cjs')
const { ID_PATTERN, SECRET_NAME_PATTERN, EXECUCOES } = require('./mcp-registry.cjs')
const esquema = require('./mcp-catalog-entry.schema.json')

const PASTA = path.join(__dirname, '..', '..', '..', 'resources', 'mcp-catalogo')
const arquivos = fs.readdirSync(PASTA).filter((nome) => nome.endsWith('.json'))

function ler(nome) {
  return JSON.parse(fs.readFileSync(path.join(PASTA, nome), 'utf8'))
}

/** Valida uma cópia do OBS depois de estragar uma parte. */
function comDefeito(estragar) {
  const entrada = ler('obs.json')
  estragar(entrada, entrada.felixo)
  return validarEntrada(entrada, { id: 'obs', pasta: PASTA }).join('\n')
}

test('toda entrada que acompanha o app passa no validador', () => {
  assert.deepEqual(arquivos.sort(), ['obs.json', 'zernio.json'])
  for (const nome of arquivos) {
    assert.deepEqual(validarEntrada(ler(nome), { id: nome.slice(0, -'.json'.length), pasta: PASTA }), [], nome)
  }
})

test('os padrões do contrato são os mesmos do registro que entrega o MCP', () => {
  const felixo = esquema.definitions.felixo.properties
  assert.equal(felixo.id.pattern, ID_PATTERN.source)
  assert.equal(felixo.execucao.enum.join(), EXECUCOES.join())
  assert.equal(felixo.segredos.items.properties.nome.pattern, SECRET_NAME_PATTERN.source)
})

test('recusa versão que não é fixa, em qualquer lugar onde ela aparece', () => {
  for (const versao of ['latest', 'LATEST', '^1.2.0', '~1.2', '>=1.0', '1.x', '*', '']) {
    assert.match(comDefeito((entrada) => (entrada.version = versao)), /\/version/, `version ${versao}`)
  }
  assert.match(comDefeito((entrada) => (entrada.packages[0].version = 'latest')), /\/packages\/0\/version/)
  assert.match(comDefeito((_, felixo) => (felixo.instalacao.versao = 'latest')), /\/felixo\/instalacao\/versao/)
  assert.match(comDefeito((_, felixo) => (felixo.instalacao.args = ['obs-mcp@latest'])), /latest/)
  assert.match(comDefeito((entrada) => (entrada.packages[0].identifier = 'ghcr.io/x/obs:latest')), /latest/)
})

test('recusa segredo sem comoObter', () => {
  assert.match(comDefeito((_, felixo) => delete felixo.segredos[0].comoObter), /comoObter/)
  assert.match(comDefeito((_, felixo) => (felixo.segredos[0].comoObter = '')), /comoObter/)
})

test('recusa segredo declarado no pacote e ausente do bloco felixo', () => {
  assert.match(comDefeito((_, felixo) => (felixo.segredos = [])), /OBS_PASSWORD.*comoObter/)
})

test('recusa entrada sem saúde, sem riscos ou sem desinstalação', () => {
  for (const campo of ['saude', 'riscos', 'desinstalacao']) {
    assert.match(comDefeito((_, felixo) => delete felixo[campo]), new RegExp(`falta o campo "${campo}"`))
  }
  assert.match(comDefeito((_, felixo) => (felixo.riscos = [])), /\/felixo\/riscos/)
  assert.match(comDefeito((_, felixo) => (felixo.desinstalacao = {})), /falta o campo "foraDoApp"/)
})

test('recusa id com sublinhado e id diferente do nome do arquivo', () => {
  assert.match(comDefeito((_, felixo) => (felixo.id = 'obs_studio')), /\/felixo\/id/)
  assert.match(comDefeito((_, felixo) => (felixo.id = 'outro')), /nome do arquivo/)
})

test('recusa campo desconhecido, para erro de digitação não passar calado', () => {
  assert.match(comDefeito((_, felixo) => (felixo.risco = ['x'])), /campo desconhecido "risco"/)
})

test('recusa server.json fora do schema oficial', () => {
  assert.match(comDefeito((entrada) => delete entrada.description), /server\.json.*description/)
  assert.match(comDefeito((entrada) => (entrada.name = 'semBarra')), /server\.json.*\/name/)
})

test('recusa o que foi instalado diferente do que o server.json declara', () => {
  assert.match(comDefeito((_, felixo) => (felixo.instalacao.versao = '0.1.0')), /packages/)
  assert.match(comDefeito((_, felixo) => (felixo.instalacao.pacote = 'obs-mcp-outro')), /packages/)
})

test('recusa árvore travada que sumiu e pacote Python sem trava', () => {
  assert.match(comDefeito((_, felixo) => (felixo.instalacao.arvoreTravada = 'nao-existe.txt')), /nao-existe\.txt/)
  assert.match(comDefeito((_, felixo) => (felixo.instalacao.arvoreTravada = '../../package.json')), /arvoreTravada/)
  assert.match(comDefeito((_, felixo) => delete felixo.instalacao.arvoreTravada), /arvoreTravada/)
  assert.match(comDefeito((_, felixo) => delete felixo.instalacao.python), /falta o campo "python"/)
  assert.match(comDefeito((_, felixo) => (felixo.instalacao.python = 'latest')), /instalacao\/python/)
})

test('a árvore travada do OBS fixa o mcp 1.x e traz hash de cada pacote', () => {
  const texto = fs.readFileSync(path.join(PASTA, ler('obs.json').felixo.instalacao.arvoreTravada), 'utf8')
  const blocos = texto.split(/\n(?=[a-z0-9])/).filter((bloco) => /^[a-z0-9][^\n]*==/.test(bloco))
  assert.ok(blocos.length > 10)
  for (const bloco of blocos) assert.match(bloco, /--hash=sha256:[a-f0-9]{64}/, bloco.split('\n')[0])
  assert.match(texto, /^mcp==1\./m)
  assert.match(texto, /^obs-mcp==0\.2\.0/m)
})

test('login por QR exige passos e quem está com o celular; OAuth exige escopos e passos', () => {
  const qr = comDefeito((_, felixo) => (felixo.autorizacao = { tipo: 'qr' }))
  assert.match(qr, /falta o campo "passos"/)
  assert.match(qr, /falta o campo "quemPrecisaDoCelular"/)
  assert.equal(
    comDefeito((_, felixo) => (felixo.autorizacao = { tipo: 'qr', passos: ['Escanear'], quemPrecisaDoCelular: 'o dono' })),
    '',
  )
  const oauth = comDefeito((_, felixo) => (felixo.autorizacao = { tipo: 'oauth' }))
  assert.match(oauth, /falta o campo "escopos"/)
  assert.match(oauth, /falta o campo "passos"/)
})

test('autorização por chave exige o segredo que a pessoa vai preencher', () => {
  const erros = comDefeito((entrada, felixo) => {
    entrada.packages[0].environmentVariables = []
    felixo.segredos = []
  })
  assert.match(erros, /autorização "chave"/)
})

test('servidor remoto precisa de url no server.json', () => {
  const entrada = ler('zernio.json')
  delete entrada.remotes
  assert.match(validarEntrada(entrada, { id: 'zernio' }).join('\n'), /remotes/)
})

test('entrada que não é objeto vira erro, sem lançar', () => {
  for (const lixo of [null, 'texto', [], 3]) assert.ok(validarEntrada(lixo).length > 0)
})
