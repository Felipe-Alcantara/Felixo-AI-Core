'use strict'

/**
 * Cada MCP do registro com "Também gravar nas CLIs do sistema" vai para a
 * configuração de cada CLI no login do sistema, para existir num terminal comum.
 * Os segredos ficam em texto nesses arquivos, por isso a escolha é por MCP
 * (decisão do Felipe, 09/12/2026, no lugar do "gravar sempre" de 30/11): o que
 * já existia nasce ligado, o novo nasce desligado.
 *
 * O app só mexe no que ele mesmo escreveu: guarda a impressão digital de cada
 * entrada, nunca sobrescreve a de outra origem e, se a pessoa editar ou apagar a
 * dele, deixa como ela deixou.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { CLIS, composeConfig, configPath, destinationOf, digest, readConfig, toCliEntry } = require('./cli-configs.cjs')

function createCliSync({ registry, userData, home = os.homedir(), env = {}, platformName = process.platform, fileSystem = fs } = {}) {
  const manifestFile = path.join(userData, 'mcp', 'externos.json')
  let ultimo = {}

  const arquivoDe = (cli, ambiente = env) => configPath(cli, { env: ambiente, home, platformName })

  function lerTexto(arquivo) {
    try {
      return fileSystem.readFileSync(arquivo, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }

  function lerManifesto() {
    try {
      return JSON.parse(fileSystem.readFileSync(manifestFile, 'utf8'))
    } catch {
      return {}
    }
  }

  function guardarManifesto(manifesto) {
    fileSystem.mkdirSync(path.dirname(manifestFile), { recursive: true })
    fileSystem.writeFileSync(`${manifestFile}.novo`, JSON.stringify(manifesto, null, 2), { mode: 0o600 })
    fileSystem.renameSync(`${manifestFile}.novo`, manifestFile)
  }

  /** CLI que a pessoa nunca usou não ganha arquivo. */
  function presente(cli, arquivo) {
    return fileSystem.existsSync(cli === 'claude' ? arquivo : path.dirname(arquivo))
  }

  /**
   * Troca o arquivo de uma vez, e só se ele não mudou desde a leitura: a CLI
   * também escreve nele enquanto está aberta.
   */
  function reescrever(arquivo, transformar) {
    for (let tentativa = 0; tentativa < 3; tentativa += 1) {
      const antes = lerTexto(arquivo)
      const resultado = transformar(antes)
      if (resultado.texto === antes || resultado.texto === null) return resultado
      // Quem guarda a configuração como link (dotfiles) continua com o link.
      const alvo = antes === null ? arquivo : fileSystem.realpathSync(arquivo)
      const modo = antes === null ? 0o600 : fileSystem.statSync(alvo).mode
      const novo = `${alvo}.felixo-novo`
      fileSystem.mkdirSync(path.dirname(alvo), { recursive: true })
      let trocado = false
      try {
        fileSystem.writeFileSync(novo, resultado.texto, { mode: modo })
        if (lerTexto(arquivo) !== antes) continue
        fileSystem.renameSync(novo, alvo)
        trocado = true
        return resultado
      } finally {
        // O temporário leva senhas: não fica ao lado da configuração em saída nenhuma.
        if (!trocado && fileSystem.existsSync(novo)) fileSystem.unlinkSync(novo)
      }
    }
    throw new Error('o arquivo não parou de mudar')
  }

  /** O que fazer em uma CLI, a partir do conteúdo atual do arquivo dela. */
  function planejar(cli, arquivo, texto, servidores, registrados) {
    const status = {}
    const marcas = Object.fromEntries(Object.entries(registrados).filter(([, marca]) => marca.arquivo === arquivo))
    let atual = texto
    let lido
    try {
      lido = readConfig(cli, atual)
    } catch {
      for (const server of servidores) status[server.id] = 'ilegivel'
      return { texto: null, status, marcas: registrados }
    }
    if (lido.comentado) {
      for (const server of servidores) status[server.id] = 'tem-comentarios'
      return { texto: null, status, marcas: registrados }
    }

    const desejados = new Map(servidores.map((server) => [server.id, server]))
    for (const id of new Set([...desejados.keys(), ...Object.keys(marcas)])) {
      const server = desejados.get(id)
      const entrada = lido.servidores[id]
      const marca = marcas[id]
      const nossa = Boolean(marca && entrada && digest(entrada) === marca.digital)
      const semSegredo = server?.segredos.some((nome) => !server.secretValues[nome])
      const querida = server && !semSegredo ? toCliEntry(cli, server, path.join(userData, 'mcp', 'bin')) : null
      const desejado = querida && digest(querida)
      let escrever

      if (!querida) {
        if (nossa) escrever = null
        else delete marcas[id]
        if (server) status[id] = 'falta-segredo'
      } else if (nossa) {
        if (marca.desejado !== desejado) escrever = querida
        else status[id] = 'gravado'
      } else if (entrada) {
        status[id] = digest(entrada) === desejado ? 'ja-existe' : 'da-pessoa'
        delete marcas[id]
      } else if (marca?.desejado === desejado) {
        status[id] = 'removido-na-cli'
      } else if (Object.values(lido.servidores).some((outra) => destinationOf(outra) === destinationOf(querida))) {
        status[id] = 'ja-existe'
        delete marcas[id]
      } else {
        escrever = querida
      }

      if (escrever === undefined) continue
      try {
        atual = composeConfig(cli, atual, id, escrever)
        lido = readConfig(cli, atual)
        if (escrever) {
          marcas[id] = { arquivo, digital: digest(lido.servidores[id]), desejado }
          status[id] = 'gravado'
        } else {
          delete marcas[id]
        }
      } catch {
        if (server) status[id] = 'erro'
      }
    }
    return { texto: atual, status, marcas }
  }

  /** Leva o registro para as CLIs. Nunca lança: o resultado de cada MCP diz o que houve. */
  function sync() {
    const manifesto = lerManifesto()
    // Cofre ilegível: sem os segredos não há o que gravar nem o que decidir remover.
    if (registry.vaultUnreadable?.()) return ultimo
    let servidores
    try {
      // Quem foi desligado sai da lista: o planejamento tira dos arquivos a entrada que o app tinha escrito.
      servidores = registry.resolve(registry.list().map((server) => server.id)).filter((server) => server.gravarNasClis)
    } catch {
      return ultimo
    }
    const resultado = Object.fromEntries(servidores.map((server) => [server.id, {}]))
    let mudou = false

    for (const cli of CLIS) {
      const registrados = manifesto[cli] ?? {}
      if (servidores.length === 0 && Object.keys(registrados).length === 0) continue
      const arquivo = arquivoDe(cli)
      try {
        if (!presente(cli, arquivo)) {
          for (const server of servidores) resultado[server.id][cli] = 'sem-cli'
          continue
        }
        const daCli = servidores.filter((server) => !server.agentesSemSuporte?.includes(cli))
        const feito = reescrever(arquivo, (texto) => planejar(cli, arquivo, texto, daCli, registrados))
        for (const [id, estado] of Object.entries(feito.status)) resultado[id][cli] = estado
        manifesto[cli] = feito.marcas
        mudou = true
      } catch {
        for (const server of servidores) resultado[server.id][cli] = 'erro'
      }
    }
    if (mudou) {
      try {
        guardarManifesto(manifesto)
      } catch {
        // Sem a marca, a entrada passa a ser tratada como da pessoa: nada é apagado por engano.
      }
    }
    ultimo = resultado
    return resultado
  }

  /** Nomes que o app gravou, intactos, no arquivo que um terminal com este ambiente vai ler. */
  function owned(cli, ambiente = {}) {
    if (!CLIS.includes(cli)) return new Set()
    const arquivo = arquivoDe(cli, ambiente)
    const comparar = (valor) => (platformName === 'win32' ? path.resolve(valor).toLowerCase() : path.resolve(valor))
    if (comparar(arquivo) !== comparar(arquivoDe(cli))) return new Set()
    try {
      const { servidores } = readConfig(cli, lerTexto(arquivo))
      const marcas = lerManifesto()[cli] ?? {}
      return new Set(Object.keys(marcas).filter((id) => servidores[id] && digest(servidores[id]) === marcas[id].digital))
    } catch {
      return new Set()
    }
  }

  return { sync, owned, status: () => ultimo }
}

/**
 * Onde gravar. Só o app instalado, em uso normal, mexe nas configurações da
 * pessoa: desenvolvimento, automação e smoke de release não. Para testar,
 * `FELIXO_MCP_CLI_HOME` aponta uma pasta pessoal à parte.
 */
function cliSyncTarget({ env, isPackaged, devtoolsPort, isReleaseSmoke, home = os.homedir() }) {
  if (env.FELIXO_MCP_CLI_HOME) return { home: env.FELIXO_MCP_CLI_HOME, env: {} }
  if (!isPackaged || devtoolsPort > 0 || isReleaseSmoke) return null
  return { home, env }
}

module.exports = { cliSyncTarget, createCliSync }
