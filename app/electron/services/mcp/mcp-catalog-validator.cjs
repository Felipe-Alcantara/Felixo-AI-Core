'use strict'

const fs = require('node:fs')
const path = require('node:path')
const Ajv = require('ajv')

// Cópia sem alterações de
// https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json
// (projeto modelcontextprotocol/registry, licença MIT).
const esquemaOficial = require('./server-2025-12-11.schema.json')
const esquemaFelixo = require('./mcp-catalog-entry.schema.json')

// `strict` e `format` desligados porque o schema oficial usa `example` e
// `format: uri`, que o ajv não conhece sozinho.
const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false })
const validarOficial = ajv.compile(esquemaOficial)
const validarFelixo = ajv.compile(esquemaFelixo)

const COM_LATEST = /[@:]latest(?![\w.-])/i
// O Windows-MCP inteiro é acesso total ao computador: o que repete o shell ou lê segredo não passa.
const NUNCA_NA_TELA = ['PowerShell', 'FileSystem', 'Registry', 'Process', 'App', 'Clipboard']

/**
 * Confere uma entrada do catálogo de MCPs: o `server.json` contra o schema
 * oficial, o bloco `felixo` contra o contrato e as regras que cruzam os dois.
 * Devolve a lista de erros em português; lista vazia é entrada válida.
 *
 * @param {unknown} entrada
 * @param {object} [opcoes]
 * @param {string} [opcoes.id] nome do arquivo sem `.json`, que o `id` deve repetir.
 * @param {string} [opcoes.pasta] pasta do catálogo, para conferir a árvore travada.
 * @returns {string[]}
 */
function validarEntrada(entrada, { id, pasta } = {}) {
  const erros = []
  if (!validarOficial(entrada)) erros.push(...descrever(validarOficial.errors, 'server.json '))
  const contratoOk = validarFelixo(entrada)
  if (!contratoOk) erros.push(...descrever(validarFelixo.errors, ''))
  // As regras cruzadas leem campos que só existem com o formato certo.
  if (erros.length === 0) erros.push(...regrasCruzadas(entrada, { id, pasta }))
  else erros.push(...avisosSemFormato(entrada, { id }))
  return [...new Set(erros)]
}

// Estas duas valem mesmo com outros erros: não dependem do resto do formato.
function avisosSemFormato(entrada, { id }) {
  const felixo = entrada?.felixo
  const erros = []
  if (id && typeof felixo?.id === 'string' && felixo.id !== id) erros.push(erroDeId(felixo.id, id))
  for (const texto of textosDeInstalacao(entrada)) {
    if (COM_LATEST.test(texto)) erros.push(erroDeLatest(texto))
  }
  return erros
}

function regrasCruzadas(entrada, { id, pasta }) {
  const { felixo } = entrada
  const instalacao = felixo.instalacao
  const pacotes = entrada.packages ?? []
  const remotos = entrada.remotes ?? []
  const erros = avisosSemFormato(entrada, { id })

  if (!entrada.repository?.url && !entrada.websiteUrl) {
    erros.push('A origem precisa aparecer: informe repository.url ou websiteUrl.')
  }

  // Nativa, recusada, módulo e externa não instalam servidor: pacote ou endereço ali é engano.
  if (felixo.tipo && felixo.tipo !== 'servidor') {
    if (felixo.instalacao || pacotes.length || remotos.length) {
      erros.push(`Entrada do tipo "${felixo.tipo}" não tem servidor: tire instalacao, packages e remotes.`)
    }
    return erros
  }

  // Sem a lista de liberadas não há trava onde pendurar a pergunta; repetida, o Codex a receberia sem perguntar.
  const confirmadas = felixo.ferramentasComConfirmacao ?? []
  if (confirmadas.length > 0 && !felixo.ferramentasLiberadas) erros.push('felixo.ferramentasComConfirmacao exige felixo.ferramentasLiberadas.')
  if (confirmadas.some((tool) => felixo.ferramentasLiberadas?.includes(tool))) {
    erros.push('felixo.ferramentasComConfirmacao não pode repetir felixo.ferramentasLiberadas.')
  }

  // Quem está em `agentes` recebe o MCP: dado como não suportado, o agente fica fora da lista.
  for (const agente of felixo.agentes ?? []) {
    if (/^\s*não (é )?(suportad[oa]|funciona)/i.test(agente.observacao ?? '')) {
      erros.push(`felixo.agentes lista "${agente.id}" como não suportado: tire da lista.`)
    }
  }

  // O código do projeto vai na url; a lista de liberadas é de onde sai o que só o Claude recebe.
  if (felixo.projeto && (felixo.transporte !== 'http' || !felixo.ferramentasLiberadas)) {
    erros.push('felixo.projeto só vale para transporte "http" com felixo.ferramentasLiberadas.')
  }

  // A pasta liberada vai nos argumentos do programa: só existe em quem roda aqui.
  if (felixo.pasta && felixo.transporte !== 'stdio') erros.push('felixo.pasta só vale para transporte "stdio".')

  const guiados = new Set((felixo.segredos ?? []).map((segredo) => segredo.nome))
  const declarados = [
    ...pacotes.flatMap((pacote) => [...(pacote.environmentVariables ?? []), ...(pacote.transport?.headers ?? [])]),
    ...remotos.flatMap((remoto) => remoto.headers ?? []),
  ]
  for (const campo of declarados) {
    if (campo.isSecret && !guiados.has(campo.name)) {
      erros.push(`O segredo "${campo.name}" está no server.json e falta em felixo.segredos, com comoObter.`)
    }
  }
  if (instalacao.pacote === 'windows-mcp') {
    const livres = NUNCA_NA_TELA.filter((ferramenta) => !felixo.ferramentasBloqueadas?.includes(ferramenta))
    if (livres.length) erros.push(`O Windows-MCP só entra com estas ferramentas bloqueadas: ${livres.join(', ')}.`)
    const telemetria = declarados.find((campo) => campo.name === 'ANONYMIZED_TELEMETRY')
    if ((telemetria?.value ?? telemetria?.default) !== 'false') {
      erros.push('O Windows-MCP só entra com ANONYMIZED_TELEMETRY "false".')
    }
  }
  if (felixo.autorizacao.tipo === 'chave' && guiados.size === 0) {
    erros.push('A autorização "chave" precisa de ao menos um item em felixo.segredos.')
  }
  // O tipo de conta escolhido na tela vira o ambiente do login e de todos os agentes.
  if (felixo.autorizacao.tipo === 'codigo' && !felixo.variantes?.every((variante) => variante.env)) {
    erros.push('A autorização "codigo" precisa de felixo.variantes, cada uma com env.')
  }

  if (instalacao.tipo === 'remoto') {
    if (felixo.transporte !== 'http' || felixo.execucao !== 'remoto') {
      erros.push('Instalação "remoto" exige transporte "http" e execução "remoto".')
    }
    if (remotos.length === 0) erros.push('Instalação "remoto" exige remotes com a url no server.json.')
  } else if (instalacao.tipo !== 'binario' && instalacao.tipo !== 'wheel') {
    const declarado = pacotes.some(
      (pacote) =>
        pacote.registryType === instalacao.tipo &&
        pacote.identifier === instalacao.pacote &&
        pacote.version === instalacao.versao,
    )
    if (!declarado) {
      erros.push(`felixo.instalacao não bate com nenhum item de packages (tipo, pacote e versão).`)
    }
  }

  if (pasta && instalacao.arvoreTravada && !fs.existsSync(path.join(pasta, instalacao.arvoreTravada))) {
    erros.push(`A árvore travada "${instalacao.arvoreTravada}" não está na pasta do catálogo.`)
  }
  return erros
}

function textosDeInstalacao(entrada) {
  const instalacao = entrada?.felixo?.instalacao
  const blocos = [instalacao, ...Object.values(instalacao?.porSistema ?? {})]
  const pacotes = Array.isArray(entrada?.packages) ? entrada.packages : []
  return [
    ...blocos.flatMap((bloco) => [bloco?.pacote, bloco?.comando, ...(Array.isArray(bloco?.args) ? bloco.args : [])]),
    ...pacotes.map((pacote) => pacote?.identifier),
  ].filter((texto) => typeof texto === 'string')
}

function erroDeId(declarado, arquivo) {
  return `O id "${declarado}" precisa ser igual ao nome do arquivo ("${arquivo}").`
}

function erroDeLatest(texto) {
  return `"${texto}" usa latest: fixe a versão.`
}

// O ajv fala inglês; a pessoa que escreve a entrada lê português.
function descrever(erros, origem) {
  return erros
    .filter((erro) => erro.keyword !== 'if')
    .map((erro) => {
      const onde = `${origem}${erro.instancePath || '(raiz)'}`
      const { params } = erro
      if (erro.keyword === 'required') return `${onde}: falta o campo "${params.missingProperty}".`
      if (erro.keyword === 'additionalProperties') return `${onde}: campo desconhecido "${params.additionalProperty}".`
      if (erro.keyword === 'enum') return `${onde}: use um destes valores: ${params.allowedValues.join(', ')}.`
      if (erro.keyword === 'const') return `${onde}: o valor deve ser ${params.allowedValue}.`
      if (erro.keyword === 'type') return `${onde}: o tipo deve ser ${params.type}.`
      if (erro.schemaPath.includes('versaoFixa')) return `${onde}: use uma versão fixa (nunca latest nem faixa).`
      if (erro.keyword === 'pattern') return `${onde}: o formato não é aceito (esperado ${params.pattern}).`
      if (erro.keyword === 'minLength' || erro.keyword === 'minItems') return `${onde}: não pode ficar vazio.`
      return `${onde}: não atende à regra "${erro.keyword}".`
    })
}

module.exports = { validarEntrada }
