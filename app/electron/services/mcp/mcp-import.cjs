'use strict'

/**
 * Traz para o registro os MCPs que a pessoa já cadastrou nas CLIs e nas contas.
 * Só lê: nada é apagado nem alterado na origem (decisão do Felipe, 30/11/2026).
 * Valor de segredo nunca sai daqui: a interface recebe só os nomes.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { CLIS, configPath, destinationOf, digest, readConfig } = require('./cli-configs.cjs')
const { SECRET_NAME_PATTERN } = require('./mcp-registry.cjs')

const NOMES = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }
// `pass`, `pwd`, `pat`, `creds` e `private` só valem como palavra do nome (DB_PASS, GITHUB_PAT), para não pegar PATH, PYTHONPATH nem PATCH_LEVEL.
const PARECE_SEGREDO = /key|token|secret|passw|senha|auth|cookie|credential|(?:^|[^a-z0-9])(?:pass|private|(?:pwd|pat|creds?)(?![a-z0-9]))/i
const REFERENCIA = /\$\{[^}]+\}|^\$[A-Za-z_]/
// O servidor local oficial da ElevenLabs (PyPI e Docker) foi arquivado em 20/08/2026.
// Só pelos lançadores dele: um pacote npm de terceiro com o mesmo nome é outra coisa.
const LANCADOR_APOSENTADO = /^(uvx?|pipx|py|python[\d.]*|docker|elevenlabs[-_]mcp)(\.exe)?$/i
const PACOTE_APOSENTADO = /(^|[\\/])elevenlabs[-_]mcp(\.exe)?($|[=@:])|^mcp\/elevenlabs($|[@:])/i

// O servidor antigo do GitHub no npm foi descontinuado e ainda pede token pessoal.
const GITHUB_ANTIGO = /^@modelcontextprotocol\/server-github(@|$)/

/** O login do sistema de cada CLI e a pasta de cada conta criada no app. */
function listPlaces({ home = os.homedir(), env = {}, platformName = process.platform, accounts = [] } = {}) {
  const sistema = CLIS.map((cli) => ({ cli, rotulo: `${NOMES[cli]} (login do sistema)`, arquivo: configPath(cli, { env, home, platformName }) }))
  const contas = accounts
    .filter((account) => CLIS.includes(account.providerId) && account.profileDir)
    .map((account) => ({
      cli: account.providerId,
      rotulo: `${NOMES[account.providerId]} (conta ${account.label})`,
      // A conta isola a pasta inteira de cada CLI; no Gemini, a pasta pessoal.
      arquivo:
        account.providerId === 'claude'
          ? path.join(account.profileDir, '.claude.json')
          : account.providerId === 'codex'
            ? path.join(account.profileDir, 'config.toml')
            : path.join(account.profileDir, '.gemini', 'settings.json'),
    }))
  return [...sistema, ...contas]
}

/** A entrada de qualquer CLI numa forma só, com os segredos separados. */
function normalizar(cli, entry) {
  const url = entry?.url ?? entry?.httpUrl
  const stdio = typeof url !== 'string'
  const item = {
    transporte: stdio ? 'stdio' : 'http',
    comando: stdio ? entry?.command : undefined,
    args: Array.isArray(entry?.args) ? entry.args.filter((arg) => typeof arg === 'string') : [],
    url: stdio ? undefined : url,
    publicos: {},
    segredos: {},
    impedimento: null,
  }
  if (entry?.type === 'sse') item.impedimento = 'Usa o transporte SSE, que o app ainda não entrega.'
  else if (stdio && typeof item.comando !== 'string') item.impedimento = 'Não tem comando nem endereço.'
  else if (stdio && LANCADOR_APOSENTADO.test(item.comando.split(/[\\/]/).pop()) && [item.comando, ...item.args].some((parte) => PACOTE_APOSENTADO.test(parte))) {
    item.impedimento = 'A ElevenLabs aposentou este servidor local. No lugar dele, instale “ElevenLabs” pelo catálogo, sem chave.'
  } else if (stdio && item.args.some((parte) => GITHUB_ANTIGO.test(parte))) {
    item.impedimento = 'Este servidor do GitHub foi descontinuado. No lugar dele, instale “GitHub” pelo catálogo, sem criar token.'
  }

  const valores = stdio ? entry?.env : { ...entry?.headers, ...entry?.http_headers }
  for (const [nome, valor] of Object.entries(valores ?? {})) {
    if (typeof valor !== 'string') continue
    const cabe = SECRET_NAME_PATTERN.test(nome)
    if (cabe && REFERENCIA.test(valor)) item.segredos[nome] = ''
    // Cabeçalho quase sempre autentica; no ambiente, vale o nome.
    else if (cabe && (!stdio || PARECE_SEGREDO.test(nome))) item.segredos[nome] = valor
    else item.publicos[nome] = valor
  }
  if (cli === 'codex') {
    // O valor mora numa variável de ambiente da pessoa: só o nome vem.
    const referidos = stdio ? (entry.env_vars ?? []) : [...Object.keys(entry.env_http_headers ?? {}), ...(entry.bearer_token_env_var ? ['Authorization'] : [])]
    for (const nome of referidos) if (typeof nome === 'string' && SECRET_NAME_PATTERN.test(nome)) item.segredos[nome] ??= ''
  }
  return item
}

/** O endereço ou o programa, sem o que possa ser chave (consulta da URL, argumentos). */
function destinoVisivel(item) {
  if (item.transporte === 'http') {
    try {
      const url = new URL(item.url)
      return `${url.protocol}//${url.host}${url.pathname}${url.search ? '?…' : ''}`
    } catch {
      return 'endereço ilegível'
    }
  }
  const programa = String(item.comando ?? '').split(/[\\/]/).pop()
  const alvo = item.args.find((arg) => !arg.startsWith('-') && !arg.includes('=') && arg.length < 80 && !PARECE_SEGREDO.test(arg))
  return alvo ? `${programa} ${alvo}` : programa
}

function paraId(nome) {
  const base = nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return base.slice(0, 36).replace(/-+$/, '') || 'mcp'
}

function createMcpImport({ registry, places, fileSystem = fs } = {}) {
  function ler() {
    const grupos = new Map()
    const falhas = []
    let lidos = 0
    for (const lugar of places()) {
      let servidores
      try {
        servidores = readConfig(lugar.cli, fileSystem.readFileSync(lugar.arquivo, 'utf8')).servidores
      } catch (error) {
        if (error.code !== 'ENOENT') falhas.push(lugar.rotulo)
        continue
      }
      lidos += 1
      for (const [nome, entry] of Object.entries(servidores)) {
        const destino = destinationOf(entry) ?? `sem:${lugar.cli}:${nome}`
        const grupo = grupos.get(destino) ?? { destino, ocorrencias: [] }
        grupo.ocorrencias.push({ nome, rotulo: lugar.rotulo, item: normalizar(lugar.cli, entry) })
        grupos.set(destino, grupo)
      }
    }
    return { grupos: [...grupos.values()], falhas, lidos }
  }

  const maisComum = (lista, chaveDe) => {
    const contagem = new Map()
    for (const item of lista) contagem.set(chaveDe(item), (contagem.get(chaveDe(item)) ?? 0) + 1)
    return lista.reduce((melhor, item) => (contagem.get(chaveDe(item)) > contagem.get(chaveDe(melhor)) ? item : melhor))
  }

  function montar() {
    const { grupos, falhas, lidos } = ler()
    const cadastrados = registry.list()
    const noRegistro = new Set(cadastrados.map((server) => destinationOf({ url: server.url, command: server.comando, args: server.args })))
    const usados = new Set(cadastrados.map((server) => server.id))
    const candidatos = grupos.map((grupo) => {
      const escolhida = maisComum(grupo.ocorrencias, (o) => digest(o.item))
      const nome = maisComum(grupo.ocorrencias, (o) => o.nome).nome
      const jaCadastrado = noRegistro.has(grupo.destino)
      let id = paraId(nome)
      for (let n = 2; !jaCadastrado && usados.has(id); n += 1) id = `${paraId(nome)}-${n}`
      usados.add(id)
      // O valor que faltar na versão escolhida pode estar em outra.
      const segredos = { ...escolhida.item.segredos }
      for (const { item } of grupo.ocorrencias) {
        for (const [chave, valor] of Object.entries(item.segredos)) if (segredos[chave] === '') segredos[chave] = valor
      }
      return {
        item: { ...escolhida.item, segredos },
        publico: {
          chave: digest(grupo.destino),
          id,
          nome,
          transporte: escolhida.item.transporte,
          destino: destinoVisivel(escolhida.item),
          locais: [...new Set(grupo.ocorrencias.map((o) => o.rotulo))],
          variantes: new Set(grupo.ocorrencias.map((o) => digest(o.item))).size,
          segredos: Object.keys(segredos),
          semValor: Object.keys(segredos).filter((chave) => segredos[chave] === ''),
          jaCadastrado,
          impedimento: escolhida.item.impedimento,
        },
      }
    })
    return { candidatos, falhas, lidos }
  }

  function scan() {
    const { candidatos, falhas, lidos } = montar()
    return { candidatos: candidatos.map((c) => c.publico).sort((a, b) => a.id.localeCompare(b.id)), falhas, lidos }
  }

  async function importar(chave) {
    const achado = montar().candidatos.find((c) => c.publico.chave === chave)
    if (!achado) throw new Error('Este MCP não foi encontrado nas configurações; procure de novo.')
    const { item, publico } = achado
    if (publico.jaCadastrado) throw new Error('Este MCP já está cadastrado.')
    if (publico.impedimento) throw new Error(publico.impedimento)
    const base = { id: publico.id, nome: publico.nome, transporte: item.transporte, origem: 'importado', segredos: publico.segredos }
    const definicao =
      item.transporte === 'stdio'
        ? { ...base, comando: item.comando, args: item.args, env: item.publicos }
        : { ...base, url: item.url, cabecalhos: item.publicos }
    const valores = Object.fromEntries(Object.entries(item.segredos).filter(([, valor]) => valor !== '' && valor.length <= 4096 && !/[\r\n]/.test(valor)))
    return registry.save(definicao, valores)
  }

  return { scan, importar }
}

module.exports = { createMcpImport, listPlaces }
