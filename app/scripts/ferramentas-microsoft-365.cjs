'use strict'

/**
 * Preenche, a partir do `dist/endpoints.json` da versão fixada do
 * `@softeria/ms-365-mcp-server`, o que a entrada `microsoft-365` do catálogo
 * não pode ter escrito à mão: as ferramentas que agem em nome da pessoa e as
 * permissões que o login só de leitura pede. Rode ao subir a versão:
 *
 *   node scripts/ferramentas-microsoft-365.cjs <pacote aberto>/dist/endpoints.json
 */

const fs = require('node:fs')
const path = require('node:path')

const ENTRADA = path.join(__dirname, '..', 'resources', 'mcp-catalogo', 'microsoft-365.json')

// Apaga, envia, compartilha, responde convite ou cria regra de e-mail (que pode encaminhar tudo).
const AGE = /(^|-)(delete|remove|send|reply|forward|share|cancel|accept|decline)(-|$)|mail-rule$|calendar-event$|calendar-permission$/
// "create-reply-draft" tem "reply" no nome, mas só deixa um rascunho.
const SO_RASCUNHO = /^create-.*draft/

const doPreset = (endpoint, presets) => endpoint.presets?.some((preset) => presets.includes(preset))
const soLe = (endpoint) => endpoint.method.toLowerCase() === 'get' || endpoint.readOnly === true

function derivar(endpoints, presets) {
  const escolhidos = endpoints.filter((endpoint) => doPreset(endpoint, presets))
  const agem = escolhidos
    .filter((endpoint) => !soLe(endpoint) && AGE.test(endpoint.toolName) && !SO_RASCUNHO.test(endpoint.toolName))
    .map((endpoint) => endpoint.toolName)
    .sort()
  // Como o servidor: de cada ferramenta vale o primeiro grupo de permissões (os outros são alternativas).
  const escopos = escolhidos.filter(soLe).flatMap(({ scopes = [] }) => (Array.isArray(scopes[0]) ? scopes[0] : scopes))
  return { ferramentas: agem, escopos: [...new Set(escopos)].sort() }
}

function atualizar(endpointsPath, entradaPath = ENTRADA) {
  const entrada = JSON.parse(fs.readFileSync(entradaPath, 'utf8'))
  const args = entrada.felixo.instalacao.args
  const presets = args[args.indexOf('--preset') + 1].split(',')
  const { ferramentas, escopos } = derivar(JSON.parse(fs.readFileSync(endpointsPath, 'utf8')), presets)
  if (ferramentas.length === 0) throw new Error('Nenhuma ferramenta que age: o formato do endpoints.json mudou?')
  entrada.felixo.ferramentasQueAgemFora = ferramentas
  // Além do "só leitura" do servidor, o app as tira da sessão nas três CLIs.
  entrada.felixo.ferramentasBloqueadas = ferramentas
  entrada.felixo.autorizacao.escopos = escopos
  fs.writeFileSync(entradaPath, `${JSON.stringify(entrada, null, 2)}\n`)
  return { ferramentas, escopos }
}

if (require.main === module) {
  const arquivo = process.argv[2]
  if (!arquivo) throw new Error('Informe o caminho do dist/endpoints.json do pacote.')
  const { ferramentas, escopos } = atualizar(arquivo)
  console.log(`${ferramentas.length} ferramentas que agem; permissões de leitura: ${escopos.join(', ')}.`)
}

module.exports = { derivar, atualizar }
