'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { validarEntrada } = require('./mcp-catalog-validator.cjs')
const { ID_PATTERN, SECRET_NAME_PATTERN, EXECUCOES } = require('./mcp-registry.cjs')
const esquema = require('./mcp-catalog-entry.schema.json')

const PASTA = path.join(__dirname, '..', '..', '..', 'resources', 'mcp-catalogo')
const { FERRAMENTAS } = require('./tela-mcp.cjs')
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
  assert.ok(arquivos.length > 0)
  for (const nome of arquivos) {
    assert.deepEqual(validarEntrada(ler(nome), { id: nome.slice(0, -'.json'.length), pasta: PASTA }), [], nome)
  }
})

test('agente dado como não suportado não pode estar em quem recebe o MCP', () => {
  const comAgente = (observacao) =>
    comDefeito((_, felixo) => {
      felixo.schemaVersao = 2
      felixo.agentes = [{ id: 'claude' }, { id: 'gemini', observacao }]
    })
  assert.match(comAgente('Não suportado: exige registro de cliente.'), /lista "gemini" como não suportado/)
  assert.equal(comAgente('Não recebe este servidor: o app liga o navegador que ele já traz.'), '')
})

test('os padrões do contrato são os mesmos do registro que entrega o MCP', () => {
  const felixo = esquema.definitions.felixo.properties
  assert.equal(felixo.id.pattern, ID_PATTERN.source)
  assert.equal(felixo.execucao.enum.join(), EXECUCOES.join())
  assert.equal(felixo.segredos.items.properties.nome.pattern, SECRET_NAME_PATTERN.source)
})

test('confirmação só vale com a lista de liberadas, e sem repetir nome dela', () => {
  assert.match(comDefeito((_, felixo) => { felixo.schemaVersao = 2; felixo.ferramentasComConfirmacao = ['publicar'] }), /exige felixo\.ferramentasLiberadas/)
  assert.match(comDefeito((_, felixo) => { felixo.schemaVersao = 2; felixo.ferramentasLiberadas = ['ler']; felixo.ferramentasComConfirmacao = ['ler'] }), /não pode repetir/)
  assert.equal(comDefeito((_, felixo) => { felixo.schemaVersao = 2; felixo.ferramentasLiberadas = ['ler']; felixo.ferramentasComConfirmacao = ['publicar'] }), '')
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

test('a árvore travada do Excel fixa a 2.0.0 com o hash da wheel da release; pasta só vale para programa local', () => {
  const { instalacao } = ler('excel.json').felixo
  const texto = fs.readFileSync(path.join(PASTA, instalacao.arvoreTravada), 'utf8')
  assert.match(texto, /^excel-mcp-server==2\.0\.0 /m)
  assert.ok(texto.includes(`--hash=sha256:${instalacao.sha256}`))
  const remota = ler('zernio.json')
  // `pasta` é do esquema 2: sem subir a versão, o esquema recusaria antes da regra cruzada.
  remota.felixo.schemaVersao = 2
  remota.felixo.pasta = { pergunta: 'Qual pasta?', argumento: '--allow-dir' }
  assert.match(validarEntrada(remota, { id: 'zernio', pasta: PASTA }).join(), /transporte "stdio"/)
})

test('Word e PowerPoint: a pasta vai por argumento ou por variável, nunca os dois nem nenhum', () => {
  const com = (pasta) => {
    const entrada = ler('office.json')
    entrada.felixo.pasta = pasta
    return validarEntrada(entrada, { id: 'office', pasta: PASTA }).join()
  }
  assert.equal(com({ pergunta: 'Qual pasta?', variavel: 'RAIZ' }), '')
  assert.match(com({ pergunta: 'Qual pasta?' }), /oneOf/)
  assert.match(com({ pergunta: 'Qual pasta?', variavel: 'RAIZ', argumento: '--allow-dir' }), /oneOf/)
})

test('projeto só vale para MCP remoto com lista de liberadas', () => {
  const remota = ler('supabase.json')
  delete remota.felixo.ferramentasLiberadas
  assert.match(validarEntrada(remota, { id: 'supabase', pasta: PASTA }).join(), /felixo\.projeto só vale/)
  assert.match(comDefeito((_, felixo) => {
    felixo.schemaVersao = 2
    felixo.ferramentasLiberadas = ['ler']
    felixo.projeto = ler('supabase.json').felixo.projeto
  }), /felixo\.projeto só vale/)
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

const BASE_SEM_SERVIDOR = (felixo) => ({
  name: 'io.felixo/exemplo',
  description: 'Exemplo de entrada sem servidor.',
  version: '1',
  websiteUrl: 'https://exemplo.org',
  felixo: {
    schemaVersao: 2,
    id: 'exemplo',
    nome: 'Exemplo',
    categoria: 'sistema',
    origem: { oficial: false, licenca: 'MIT', mantenedor: 'x' },
    verificadoEm: '2026-11-30',
    fontes: ['https://exemplo.org'],
    ...felixo,
  },
})
const NOVOS = {
  nativo: { tipo: 'nativo', funcao: { abre: 'projects', descricao: 'Os projetos são abertos dentro do app.' } },
  recusado: { tipo: 'recusado', motivo: 'Os termos proíbem o uso.' },
  externo: { tipo: 'externo', funcao: { descricao: 'Conecte pelo claude.ai.' }, riscos: ['Altera dados de clientes.'] },
  modulo: { tipo: 'modulo', conteudo: ['skills oficiais'], riscos: ['Licença paga para empresas.'], naoOferecidos: ['@remotion/mcp'] },
}

test('versão 2: um exemplo de cada tipo sem servidor passa', () => {
  for (const [tipo, felixo] of Object.entries(NOVOS)) {
    assert.deepEqual(validarEntrada(BASE_SEM_SERVIDOR(felixo), { id: 'exemplo' }), [], tipo)
  }
})

test('versão 2: o exemplo errado de cada tipo é recusado em português', () => {
  const erro = (felixo) => validarEntrada(BASE_SEM_SERVIDOR(felixo), { id: 'exemplo' }).join('\n')
  assert.match(erro({ tipo: 'nativo' }), /falta o campo "funcao"/)
  assert.match(erro({ tipo: 'nativo', funcao: { abre: 'funcao-que-nao-existe', descricao: 'x' } }), /funcao\/abre: use um destes valores/)
  assert.match(erro({ tipo: 'recusado' }), /falta o campo "motivo"/)
  assert.match(erro({ tipo: 'externo' }), /falta o campo "funcao"/)
  assert.match(erro({ tipo: 'modulo', conteudo: ['x'] }), /falta o campo "riscos"/)
  assert.match(erro({ ...NOVOS.recusado, schemaVersao: 1 }), /o valor deve ser 2/)
  const comPacote = BASE_SEM_SERVIDOR(NOVOS.recusado)
  comPacote.remotes = [{ type: 'streamable-http', url: 'https://x/mcp' }]
  assert.match(validarEntrada(comPacote).join('\n'), /não tem servidor/)
})

test('Windows-MCP só entra sem shell, registro, arquivos, programas e área de transferência, e sem telemetria', () => {
  const erro = (mudar) => {
    const entrada = ler('controle-da-tela.json')
    mudar(entrada, entrada.felixo)
    return validarEntrada(entrada, { id: 'controle-da-tela', pasta: PASTA }).join('\n')
  }
  assert.equal(erro(() => {}), '')
  for (const proibida of ['PowerShell', 'FileSystem', 'Registry', 'Process', 'App', 'Clipboard']) {
    assert.match(erro((_, felixo) => (felixo.ferramentasBloqueadas = felixo.ferramentasBloqueadas.filter((nome) => nome !== proibida))), new RegExp(proibida))
  }
  const variaveis = (entrada) => entrada.packages[0].environmentVariables
  assert.match(erro((entrada) => (variaveis(entrada)[0].default = 'true')), /ANONYMIZED_TELEMETRY/)
  assert.match(erro((entrada) => variaveis(entrada).shift()), /ANONYMIZED_TELEMETRY/)
  // A entrada e o intermediário dizem a mesma lista.
  const entrada = ler('controle-da-tela.json')
  assert.equal(variaveis(entrada).find((campo) => campo.name === 'WINDOWS_MCP_TOOLS').default, FERRAMENTAS.join(','))
  assert.equal(entrada.felixo.ferramentasBloqueadas.some((nome) => FERRAMENTAS.includes(nome)), false)
})

test('versão 2: avançado, aceite de termos e job longo entram no servidor; wheel exige hash e árvore', () => {
  const completo = comDefeito((_, felixo) => {
    felixo.schemaVersao = 2
    felixo.avancado = true
    felixo.aceiteDeTermos = { versao: 1, regras: ['Leia a licença.'], texto: 'Li as regras legais.', url: 'https://exemplo.org/termos' }
    felixo.prazoFerramentaSeg = 900
    felixo.jobLongo = { descricao: 'Narração em segundo plano.', estimativaAntes: true, cancelavel: true }
  })
  assert.equal(completo, '')
  assert.match(comDefeito((_, felixo) => (felixo.avancado = true)), /o valor deve ser 2/)
  // Sem a versão do texto não há o que gravar no aceite.
  assert.match(
    comDefeito((_, felixo) => ((felixo.schemaVersao = 2), (felixo.aceiteDeTermos = { texto: 'Li.', url: 'https://exemplo.org' }))),
    /falta o campo "versao"/,
  )
  assert.match(comDefeito((_, felixo) => (felixo.ferramentasBloqueadas = ['apagar'])), /o valor deve ser 2/)
  assert.match(comDefeito((_, felixo) => (felixo.confirmacao = { ferramentas: ['publicar'], aviso: 'x' })), /o valor deve ser 2/)
  assert.match(comDefeito((_, felixo) => (felixo.conectorClaude = 'claude.ai X')), /o valor deve ser 2/)
  assert.match(comDefeito((_, felixo) => Object.assign(felixo, { schemaVersao: 2, confirmacao: { ferramentas: [], aviso: 'x' } })), /não pode ficar vazio/)
  assert.match(
    comDefeito((_, felixo) => ((felixo.schemaVersao = 2), (felixo.jobLongo = { descricao: 'x', estimativaAntes: true, cancelavel: false }))),
    /o valor deve ser true/,
  )
  const wheel = (instalacao) =>
    comDefeito((entrada, felixo) => {
      felixo.instalacao = instalacao
      entrada.packages = []
      entrada.packages.push({ registryType: 'pypi', identifier: 'openia-mcp', version: '1.0.0', transport: { type: 'stdio' }, environmentVariables: [{ name: 'OBS_PASSWORD', isSecret: true }] })
    })
  const certa = { tipo: 'wheel', pacote: 'https://exemplo.org/openia_mcp-1.0.0-py3-none-any.whl', versao: '1.0.0', comando: 'openia-mcp', sha256: 'a'.repeat(64), arvoreTravada: 'obs.requisitos.txt', python: '3.12' }
  assert.equal(wheel(certa), '')
  assert.match(wheel({ ...certa, sha256: undefined }), /sha256/)
  assert.match(wheel({ ...certa, arvoreTravada: undefined }), /arvoreTravada/)
  assert.match(wheel({ ...certa, pacote: 'http://exemplo.org/x.whl' }), /pacote/)
  // Código-fonte só de um commit inteiro do GitHub: ramo e tag mudam de conteúdo.
  const fonte = (ref, dono = 'github.com/dono') => wheel({ ...certa, pacote: `https://${dono}/coisa/archive/${ref}.tar.gz` })
  assert.equal(fonte('a'.repeat(40)), '')
  for (const solto of ['refs/heads/main', 'main', 'v1.0.0', 'a'.repeat(7)]) assert.match(fonte(solto), /pacote/, solto)
  assert.match(fonte('a'.repeat(40), 'exemplo.org/dono'), /pacote/)
})
