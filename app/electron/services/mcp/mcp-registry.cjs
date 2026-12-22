'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomically } = require('../../core/atomic-write.cjs')
const { cifraDisponivel, createEncryptedFile } = require('../../core/encrypted-file.cjs')

const STORE_FILE = 'servers.json'
const SECRETS_FILE = 'secrets.bin'
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/
const SECRET_NAME_PATTERN = /^[A-Za-z0-9_-]{1,80}$/
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,80}$/
const EXECUCOES = ['por-agente', 'compartilhado', 'remoto']
// `origem` do Chrome DevTools instalado pelo catálogo: o Codex e o Gemini o tratam à parte.
const CHROME_DEVTOOLS = 'catalogo:chrome-devtools'

/**
 * Registro central de servidores MCP: "instalar uma vez" no app. As definicoes
 * (sem segredo) ficam em `<userData>/mcp/servers.json`; os valores secretos
 * (variaveis de ambiente do stdio ou cabecalhos do HTTP que a definicao lista
 * em `segredos`) ficam cifrados por `safeStorage`, no padrao do cofre do
 * Notion. O renderer so recebe os NOMES dos segredos ja guardados; o valor so
 * sai por `resolve`, no processo principal, na hora de abrir um terminal.
 */
function createMcpRegistry({ userData, safeStorage, fileSystem = fs, onChange = () => {}, mirror = null, nodeExecutable = null } = {}) {
  if (typeof userData !== 'string' || !userData.trim()) {
    throw new Error('createMcpRegistry requer userData.')
  }

  const dir = path.join(userData, 'mcp')
  const storePath = path.join(dir, STORE_FILE)
  const secretsPath = path.join(dir, SECRETS_FILE)
  const cofre = createEncryptedFile({ safeStorage, fileSystem, filePath: secretsPath })

  function readDefinitions() {
    try {
      const parsed = JSON.parse(fileSystem.readFileSync(storePath, 'utf8'))
      // Cadastro sem o campo é de antes da opção, quando todo MCP ia para as CLIs: continua indo.
      return Array.isArray(parsed?.servidores)
        ? parsed.servidores.map((server) => ({
            ...server,
            ...(nodeExecutable && rodaNoNodeDoApp(server) ? { comando: nodeExecutable } : {}),
            gravarNasClis: server.gravarNasClis !== false,
          }))
        : []
    } catch {
      return []
    }
  }

  function writeDefinitions(servidores) {
    writeFileAtomically(fileSystem, storePath, `${JSON.stringify({ servidores }, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    })
  }

  // Ilegivel conta como "sem segredo": nunca serve de base para uma gravacao
  // (save confere o cofre antes de reescrever).
  function readSecrets() {
    if (!safeStorage) return {}
    try {
      const parsed = JSON.parse(cofre.ler())
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return {}
    }
  }

  /**
   * Lê o cofre para GRAVAR: arquivo ausente é o mapa vazio; ilegível recusa.
   * Tratar o ilegível como vazio regravaria só o segredo novo e apagaria os
   * dos outros servidores.
   */
  async function loadSecretsForWrite() {
    if (!safeStorage) return {}
    try {
      const parsed = JSON.parse(await cofre.carregar())
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch (error) {
      if (error?.code === 'ENOENT') return {}
      // Cai na recusa abaixo.
    }
    throw createVaultUnreadableError()
  }

  function createVaultUnreadableError() {
    return new Error(
      `O arquivo de segredos do MCP (${SECRETS_FILE}) está ilegível — por exemplo, depois de trocar o chaveiro do sistema. Nada foi gravado para não apagar os segredos dos outros servidores; restaure o arquivo ou o chaveiro e tente de novo.`,
    )
  }

  /** Há segredos guardados e o cofre não os abre agora: diferente de não haver segredo. */
  function vaultUnreadable() {
    if (!safeStorage || !fileSystem.existsSync(secretsPath)) return false
    try {
      JSON.parse(cofre.ler())
      return false
    } catch {
      return true
    }
  }

  async function writeSecrets(secrets) {
    // `basic_text` é o nome atual do armazenamento sem chaveiro: o backend vem antes.
    const backend = safeStorage?.getSelectedStorageBackend?.()
    if (backend === 'basic' || backend === 'basic_text') {
      throw new Error('O chaveiro do sistema está indisponível (backend basic). Desbloqueie-o para guardar segredos de MCP.')
    }
    if (!(await cifraDisponivel(safeStorage))) {
      throw new Error('O sistema não oferece armazenamento cifrado para os segredos do MCP.')
    }
    const anteriores = mirror ? comoMapa(readSecrets()) : {}
    await cofre.gravar(JSON.stringify(secrets), { mode: 0o600 })
    await mirror?.(anteriores, comoMapa(secrets))
  }

  /** `{ servidor: { nome: valor } }` achatado em `servidor/nome`, como o cofre do sistema guarda (vault-mirror.cjs). */
  function comoMapa(secrets) {
    return Object.fromEntries(
      Object.entries(secrets).flatMap(([id, valores]) => Object.entries(valores ?? {}).map(([nome, valor]) => [`${id}/${nome}`, valor])),
    )
  }

  function toPublic(server, secrets) {
    return { ...server, segredosConfigurados: server.segredos.filter((name) => hasValue(secrets[server.id]?.[name])) }
  }

  function list() {
    const secrets = readSecrets()
    return readDefinitions().map((server) => toPublic(server, secrets))
  }

  /**
   * Cria ou atualiza. `valoresSegredos` traz so o que mudou: nome ausente
   * mantem o valor guardado; string vazia remove.
   */
  function save(input = {}, valoresSegredos = {}) {
    return cofre.emFila(() => salvar(input, valoresSegredos))
  }

  async function salvar(input, valoresSegredos) {
    const server = normalize(input)
    // Sem o cofre em memória, os segredos guardados deste servidor pareceriam não existir.
    await cofre.carregar().catch(() => {})
    const secrets = readSecrets()
    const mine = { ...(secrets[server.id] ?? {}) }

    for (const [name, value] of Object.entries(valoresSegredos ?? {})) {
      if (!server.segredos.includes(name)) throw new Error(`"${name}" não está na lista de segredos do servidor.`)
      if (typeof value !== 'string' || /[\r\n]/.test(value) || value.length > 4096) {
        throw new Error(`Valor inválido para o segredo "${name}".`)
      }
      if (value === '') delete mine[name]
      else mine[name] = value
    }
    for (const name of Object.keys(mine)) {
      if (!server.segredos.includes(name)) delete mine[name]
    }

    if (Object.keys(mine).length > 0 || secrets[server.id]) {
      await writeSecrets({ ...(await loadSecretsForWrite()), [server.id]: mine })
    }
    const definitions = readDefinitions()
    const anterior = definitions.find((existing) => existing.id === server.id)
    // A tela genérica de MCP não conhece a trava: editar por ela não pode soltá-la.
    if (!Array.isArray(input.ferramentasForaDaSessao)) server.ferramentasForaDaSessao = anterior?.ferramentasForaDaSessao ?? []
    if (input.confirmacao === undefined && anterior?.confirmacao) server.confirmacao = anterior.confirmacao
    if (input.ferramentasLivres === undefined && anterior?.ferramentasLivres) server.ferramentasLivres = anterior.ferramentasLivres
    if (input.conectorClaude === undefined && anterior?.conectorClaude) server.conectorClaude = anterior.conectorClaude
    if (!Array.isArray(input.agentesSemSuporte) && anterior?.agentesSemSuporte) server.agentesSemSuporte = anterior.agentesSemSuporte
    if (typeof input.confirmarSempre !== 'boolean' && anterior?.confirmarSempre) server.confirmarSempre = true
    if (input.prazoFerramentaSeg === undefined && anterior?.prazoFerramentaSeg) server.prazoFerramentaSeg = anterior.prazoFerramentaSeg
    if (!Array.isArray(input.ferramentasLiberadas)) server.ferramentasLiberadas = anterior?.ferramentasLiberadas ?? []
    if (!Array.isArray(input.ferramentasComConfirmacao)) server.ferramentasComConfirmacao = anterior?.ferramentasComConfirmacao ?? []
    // Cliente OAuth fixo do catálogo: a tela genérica não o conhece, e ele só vale para o mesmo endereço.
    if (input.oauth === undefined && anterior?.oauth && anterior.url === server.url) server.oauth = anterior.oauth
    // MCP novo nasce fora das CLIs (o segredo ficaria em texto nos arquivos delas); sem dizer nada, vale o que já estava.
    server.gravarNasClis =
      typeof input.gravarNasClis === 'boolean'
        ? input.gravarNasClis
        : (anterior?.gravarNasClis ?? false)
    if (input.exigeConfirmacao === undefined && anterior?.exigeConfirmacao) server.exigeConfirmacao = true
    if (input.aceite === undefined && anterior?.aceite) server.aceite = anterior.aceite
    // Quem pediu aceite de regras só chega ao agente que o escolhe.
    if (server.aceite) server.emTodoAgente = false
    // A trava e a confirmação só existem na sessão que o app abre; na configuração da CLI ninguém as aplicaria.
    if (server.ferramentasForaDaSessao.length > 0 || server.confirmacao || server.exigeConfirmacao || server.ferramentasLiberadas.length > 0) server.gravarNasClis = false
    const others = definitions.filter((existing) => existing.id !== server.id)
    writeDefinitions([...others, server].sort((a, b) => a.id.localeCompare(b.id)))
    onChange()
    return toPublic(server, { [server.id]: mine })
  }

  function remove(id) {
    return cofre.emFila(() => remover(id))
  }

  async function remover(id) {
    const servidores = readDefinitions()
    if (!servidores.some((server) => server.id === id)) return false
    await cofre.carregar().catch(() => {})
    const secrets = readSecrets()
    if (secrets[id]) {
      delete secrets[id]
      await writeSecrets(secrets)
    }
    writeDefinitions(servidores.filter((server) => server.id !== id))
    onChange()
    return true
  }

  /**
   * So para o processo principal: devolve os servidores pedidos com os
   * segredos ja misturados em `env` (stdio) ou `cabecalhos` (http), mais a
   * lista de nomes secretos para quem precisa tratar esses valores a parte.
   * Id desconhecido (removido depois de o agente ser configurado) e ignorado.
   */
  function resolve(ids) {
    const wanted = new Set(Array.isArray(ids) ? ids : [])
    const secrets = readSecrets()
    return readDefinitions()
      .filter((server) => wanted.has(server.id) || server.emTodoAgente)
      .map((server) => {
        const values = secrets[server.id] ?? {}
        const secretValues = Object.fromEntries(server.segredos.filter((name) => hasValue(values[name])).map((name) => [name, values[name]]))
        return { ...server, secretValues }
      })
  }

  // Decifra o que já existe e, com a cópia ligada (vault-mirror.cjs), leva ao cofre do sistema.
  const pronto = cofre.emFila(async () => {
    if (!safeStorage) return
    await cofre.carregar()
    const guardados = mirror ? comoMapa(readSecrets()) : {}
    if (Object.keys(guardados).length > 0) await mirror({}, guardados)
  }).catch(() => {})

  /** Onde ficam os atalhos que o app grava para as CLIs (ver `comandoParaOGemini`). */
  return { list, save, remove, resolve, vaultUnreadable, pronto, pastaDeAtalhos: path.join(dir, 'bin') }
}

/** Pacote npm do catálogo (`mcp-installers.cjs`): roda no exe do app, que muda de caminho quando a instalação muda de pasta. */
function rodaNoNodeDoApp(server) {
  return /^(catalogo|registro):/.test(server.origem) && server.env?.ELECTRON_RUN_AS_NODE === '1'
}

function hasValue(value) {
  return typeof value === 'string' && value !== ''
}

function normalize(input) {
  const id = typeof input.id === 'string' ? input.id.trim() : ''
  if (!ID_PATTERN.test(id)) throw new Error('Id de MCP inválido: use letras minúsculas, números e hífen (ate 40).')

  const nome = typeof input.nome === 'string' && input.nome.trim() ? input.nome.trim().slice(0, 80) : id
  const transporte = input.transporte
  if (transporte !== 'stdio' && transporte !== 'http') throw new Error('Transporte de MCP deve ser "stdio" ou "http".')

  const segredos = [...new Set(Array.isArray(input.segredos) ? input.segredos : [])]
  if (!segredos.every((name) => typeof name === 'string' && SECRET_NAME_PATTERN.test(name))) {
    throw new Error('Nome de segredo inválido.')
  }

  const server = {
    id,
    nome,
    origem: typeof input.origem === 'string' && input.origem.trim() ? input.origem.trim().slice(0, 120) : 'manual',
    transporte,
    segredos,
    execucao: EXECUCOES.includes(input.execucao) ? input.execucao : transporte === 'http' ? 'remoto' : 'por-agente',
    ferramentasQueAgemFora: stringList(input.ferramentasQueAgemFora),
    // Ferramentas que o agente não recebe (trava por preset: quem pode publicar usa outro cadastro).
    ferramentasForaDaSessao: toolList(input.ferramentasForaDaSessao),
    // Ferramentas que só rodam com o sim da pessoa (no Claude; nas outras CLIs saem da sessão).
    ...(input.confirmacao ? { confirmacao: confirmacaoValida(input.confirmacao) } : {}),
    // Lista fechada: só estas rodam sem o sim; o que não está aqui nem na confirmação não roda.
    ...(Array.isArray(input.ferramentasLivres) ? { ferramentasLivres: toolList(input.ferramentasLivres) } : {}),
    // Conector da conta do claude.ai que já cobre este MCP: o Claude que o tem não recebe outra cópia.
    ...(typeof input.conectorClaude === 'string' && input.conectorClaude ? { conectorClaude: input.conectorClaude.slice(0, 80) } : {}),
    // Segundos que uma ferramenta pode levar; só o Codex precisa (o padrão dele é 60 s).
    ...(Number.isInteger(input.prazoFerramentaSeg) && input.prazoFerramentaSeg > 0 && input.prazoFerramentaSeg <= 3600
      ? { prazoFerramentaSeg: input.prazoFerramentaSeg }
      : {}),
    // Preenchida, o agente só recebe estas: a que o servidor ganhar depois também fica de fora.
    ferramentasLiberadas: toolList(input.ferramentasLiberadas),
    // Só o Claude as recebe, e perguntando antes de cada chamada.
    ferramentasComConfirmacao: toolList(input.ferramentasComConfirmacao),
    versao: typeof input.versao === 'string' ? input.versao.trim().slice(0, 40) : '',
    // Entregue a todo terminal de agente que recebe MCP, inclusive de conta criada depois.
    emTodoAgente: input.emTodoAgente === true,
    // Ferramentas que agem fora só em sessão que pede confirmação (ver `mcp-injection.cjs`).
    ...(input.exigeConfirmacao === true ? { exigeConfirmacao: true } : {}),
    // Versão e data das regras que a pessoa aceitou ao instalar.
    ...(Number.isInteger(input.aceite?.versao) ? { aceite: { versao: input.aceite.versao, em: String(input.aceite.em).slice(0, 40) } } : {}),
    ...(Number.isInteger(input.prazoFerramentaSeg) && input.prazoFerramentaSeg > 0 ? { prazoFerramentaSeg: input.prazoFerramentaSeg } : {}),
    ...saudeDe(input.saude),
  }

  // Agentes que não conseguem usar este servidor (ex.: não fazem o login dele) não o recebem.
  const semSuporte = stringList(input.agentesSemSuporte)
  if (semSuporte.length > 0) server.agentesSemSuporte = semSuporte
  if (input.confirmarSempre === true) server.confirmarSempre = true

  if (transporte === 'stdio') {
    const comando = typeof input.comando === 'string' ? input.comando.trim() : ''
    if (!comando) throw new Error('MCP stdio requer um comando.')
    return { ...server, comando, args: stringList(input.args), env: stringMap(input.env, segredos) }
  }

  let url
  try {
    url = new URL(input.url)
  } catch {
    throw new Error('MCP http requer uma url válida.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('MCP http requer url http ou https.')
  if (url.username || url.password) throw new Error('Não ponha credenciais na url: use um cabeçalho secreto.')
  const remoto = { ...server, url: url.href, cabecalhos: stringMap(input.cabecalhos, segredos) }
  const { clientId, callbackPort } = input.oauth ?? {}
  if (typeof clientId === 'string' && clientId.trim() && Number.isInteger(callbackPort) && callbackPort >= 1024 && callbackPort <= 65535) {
    remoto.oauth = { clientId: clientId.trim().slice(0, 200), callbackPort }
  }
  // Compartilhado com comando: o app sobe o processo e o mantém no ar (ver `saude.cjs`).
  const comando = typeof input.comando === 'string' ? input.comando.trim() : ''
  if (server.execucao !== 'compartilhado' || !comando) return remoto
  if (!ehEnderecoLocal(url.href)) throw new Error('O app só mantém no ar um MCP de endereço local (127.0.0.1 ou localhost).')
  return { ...remoto, comando, args: stringList(input.args), env: stringMap(input.env, segredos) }
}

function ehEnderecoLocal(value) {
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname)
  } catch {
    return false
  }
}

// O que a saúde confere além do `initialize`: uma leitura (`ferramenta`) ou um
// endereço que também precisa responder (`dependencia`).
function saudeDe(saude) {
  if (saude?.tipo === 'notion') return { saude: { tipo: 'notion' } }
  const texto = typeof saude?.ajuda === 'string' ? saude.ajuda.trim().slice(0, 300) : ''
  const textoEn = typeof saude?.ajudaEn === 'string' ? saude.ajudaEn.trim().slice(0, 300) : ''
  const ajuda = texto ? { ajuda: texto, ...(textoEn && { ajudaEn: textoEn }) } : {}
  if (saude?.tipo === 'ferramenta' && TOOL_NAME_PATTERN.test(saude.ferramenta ?? '')) {
    // A leitura do catálogo pode pedir argumentos e ter cota por mês (Context7): sem eles o Testar falharia.
    const { argumentos, cotaMensal } = saude
    return {
      saude: {
        tipo: 'ferramenta',
        ferramenta: saude.ferramenta,
        ...(argumentos && typeof argumentos === 'object' && !Array.isArray(argumentos) ? { argumentos } : {}),
        ...(/^https:\/\/[^\s@]+$/i.test(cotaMensal ?? '') ? { cotaMensal } : {}),
        ...ajuda,
      },
    }
  }
  if (saude?.tipo !== 'dependencia' || !/^https?:\/\/[^\s@]+$/i.test(saude.url ?? '')) return {}
  return { saude: { tipo: 'dependencia', url: saude.url, ...ajuda } }
}

function toolList(value) {
  const lista = [...new Set(stringList(value))]
  if (!lista.every((name) => TOOL_NAME_PATTERN.test(name))) throw new Error('Nome de ferramenta inválido na trava do MCP.')
  return lista
}

function confirmacaoValida(value) {
  const ferramentas = toolList(value.ferramentas)
  const aviso = typeof value.aviso === 'string' ? value.aviso.trim().slice(0, 600) : ''
  if (ferramentas.length === 0 || !aviso) throw new Error('A confirmação do MCP precisa de ferramentas e de um aviso.')
  return { ferramentas, padroes: stringMap(value.padroes, []), aviso }
}

function stringList(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []
}

// Valor secreto nunca entra na definicao: o nome so existe em `segredos`.
function stringMap(value, segredos) {
  const entries = Object.entries(value && typeof value === 'object' ? value : {})
  return Object.fromEntries(entries.filter(([key, item]) => typeof item === 'string' && !segredos.includes(key)))
}

/** Variável de ambiente por onde o segredo chega à CLI sem passar por arquivo nem argv. */
function secretVariable(server, name) {
  return `FELIXO_MCP_${server.id.toUpperCase().replace(/-/g, '_')}_${name.toUpperCase().replace(/-/g, '_')}`
}

module.exports = { CHROME_DEVTOOLS, createMcpRegistry, ehEnderecoLocal, secretVariable, ID_PATTERN, SECRET_NAME_PATTERN, EXECUCOES }
