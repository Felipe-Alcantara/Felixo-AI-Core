'use strict'

const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const { createEncryptedFile } = require('../core/encrypted-file.cjs')
const { conferirAutor, montarCracha } = require('./agent-request-credential.cjs')

const CHANGED_CHANNEL = 'agent-permissions:changed'
const ARQUIVO = path.join('config', 'agent-permissions.bin')

/** `outro` é o terminal comum (shell) e qualquer programa que o app não conhece. */
const AGENTES = Object.freeze(['claude', 'codex', 'gemini', 'antigravity', 'opencode', 'hermes', 'openia', 'outro'])
const COMANDOS = { claude: 'claude', codex: 'codex', gemini: 'gemini', agy: 'antigravity', antigravity: 'antigravity', opencode: 'opencode', hermes: 'hermes', openia: 'openia' }

/**
 * O que a pessoa pode liberar. Fica de fora, e pergunta sempre: instalar script de página, criar ou
 * remover rotina, ajuste do sistema, pull/push/commit em lote do Fetch All, passar do teto de custo e
 * campo de senha, de pagamento ou quadro interno. "Liberar tudo" grava esta lista, não um curinga: um
 * tipo de pedido que nascer numa versão futura volta a perguntar.
 */
const ACOES_LIBERAVEIS = Object.freeze([
  'canvas-escrever',
  'canvas-enviar',
  'abrir-agentes',
  'abrir-pagina',
  'pagina-inspecionar',
  'pagina-agir',
  'github-comando',
])
/** Só uma conta do GitHub, liberada pelo cartão: `github-comando:<login>`. */
const ACAO_COM_CONTA = /^github-comando:[a-z0-9_-]{1,100}$/

function agenteDoComando(command) {
  const nome = String(command ?? '').split(/[\\/]/).pop().replace(/\.(?:cmd|exe|bat|ps1)$/i, '').toLowerCase()
  return Object.hasOwn(COMANDOS, nome) ? COMANDOS[nome] : 'outro'
}

const acaoDe = (acao, conta) => (conta ? `${acao}:${conta.toLowerCase()}` : acao)
const acaoValida = (acao) => ACOES_LIBERAVEIS.includes(acao) || ACAO_COM_CONTA.test(acao)
const temTudo = (acoes) => ACOES_LIBERAVEIS.every((acao) => acoes.includes(acao))

/**
 * Aceite que o painel mandou sozinho (`automatico: true`), sem clique, de um pedido que não está liberado agora:
 * o arquivo mudou depois de listado ou a pessoa desfez a permissão. Quem decide é o main, não o renderer.
 */
const aceiteSemPermissao = (permissoes, pedido, params) => params?.automatico === true && !permissoes.liberado(pedido)
const SEM_PERMISSAO = 'Este agente não está liberado para isto: o pedido espera a sua resposta.'

/** Sem o serviço (testes de um consumidor isolado): tudo pergunta. */
const SEM_PERMISSOES = Object.freeze({ anotar: () => ({}), liberado: () => false, liberarPedido: () => false, aoMudar: () => {} })

/**
 * O que cada tipo de agente faz dentro do app sem perguntar, escolhido pela pessoa nas Configurações
 * ou no botão "Sempre permitir" de um cartão. Vale para todo terminal daquele tipo e sobrevive a
 * reiniciar o app e o agente.
 *
 * O arquivo é cifrado pelo sistema (`encrypted-file.cjs`) e guarda também o segredo dos crachás: um
 * agente que edite ou apague o arquivo não se libera, só faz tudo voltar a perguntar. Mudar passa
 * pelo IPC, que só atende a janela principal (`ipc-sender-guard.cjs`).
 *
 * @param {{ userData: string, safeStorage: object, getMainWindow?: () => object | null, ipcMain?: { handle: Function }, fileSystem?: object, platform?: string }} options
 */
function createAgentPermissions({ userData, safeStorage, getMainWindow, ipcMain, ...arquivoOptions }) {
  const filePath = path.join(userData, ARQUIVO)
  const arquivo = createEncryptedFile({ safeStorage, filePath, ...arquivoOptions })
  const ouvintes = new Set()
  /** Nasce perguntando tudo: é o que vale enquanto o arquivo não abre, e para quem nunca mexeu. */
  let dados = { segredo: randomBytes(32).toString('hex'), liberado: {}, antes: {} }
  /**
   * Assina os crachás dos blocos abertos antes de o arquivo abrir, que seguem valendo depois dele.
   * shortcut: só na memória desta abertura; guardar no arquivo se agentes mantidos vivos numa atualização precisarem.
   */
  const segredoDaAbertura = dados.segredo
  /** `false`: o sistema não cifrou, e a escolha vale só até fechar o app. */
  let persistente = true
  /** `aguardando`: o chaveiro ainda não respondeu. `falhou`: o arquivo existe e não abriu. Nos dois, o que ele guarda não é conhecido. */
  let leitura = 'feita'
  /** O que a pessoa escolheu em `aguardando`: entra por cima do que estava guardado. */
  const escolhidasNaEspera = []

  async function gravar() {
    try {
      await arquivo.emFila(() => arquivo.gravar(JSON.stringify(dados), { mode: 0o600 }))
      persistente = true
      leitura = 'feita'
    } catch {
      persistente = false
    }
  }

  /** Sem o arquivo tudo pergunta: melhor do que uma permissão desfeita voltar na próxima abertura. */
  function apagar() {
    try {
      fs.unlinkSync(filePath)
    } catch {
      // Já não existe.
    }
  }

  /** As ações de cada agente que ainda valem, do que veio do arquivo. */
  function lerAcoes(porAgente) {
    const lidas = {}
    for (const agente of AGENTES) {
      const acoes = Array.isArray(porAgente?.[agente]) ? porAgente[agente].filter((acao) => typeof acao === 'string' && acaoValida(acao)) : []
      if (acoes.length > 0) lidas[agente] = acoes
    }
    return lidas
  }

  async function carregar() {
    leitura = 'aguardando'
    try {
      const lido = JSON.parse(await arquivo.carregar())
      if (!/^[0-9a-f]{64}$/.test(lido?.segredo)) throw new Error('Arquivo de permissões sem segredo.')
      dados = { segredo: lido.segredo, liberado: lerAcoes(lido.liberado), antes: lerAcoes(lido.antes) }
      leitura = 'feita'
      escolhidasNaEspera.forEach(aplicar)
      avisar()
      if (escolhidasNaEspera.length > 0) await gravar()
    } catch (error) {
      // Ilegível (chaveiro travado, arquivo mexido) não é regravado: pode abrir da próxima vez.
      if (error?.code === 'ENOENT') {
        leitura = 'feita'
        await gravar()
      } else {
        leitura = 'falhou'
        persistente = false
        avisar()
      }
    }
  }

  function listar() {
    return {
      acoes: ACOES_LIBERAVEIS,
      // `antes`: a escolha que "Liberar tudo" cobriu, e que desligar a chave devolve.
      agentes: AGENTES.map((agente) => ({ agente, liberadas: dados.liberado[agente] ?? [], antes: dados.antes[agente] ?? [] })),
      persistente,
      aguardando: leitura === 'aguardando',
    }
  }

  function avisar() {
    for (const ouvinte of ouvintes) {
      try {
        ouvinte()
      } catch {
        // Um consumidor que falha não impede os outros de reler a fila.
      }
    }
    const window = getMainWindow?.()
    if (window && !window.isDestroyed?.()) window.webContents.send(CHANGED_CHANNEL, listar())
  }

  function aplicar({ agente, acoes, liberar }) {
    const escolha = dados.liberado[agente] ?? []
    const atuais = new Set(escolha)
    for (const acao of acoes) {
      if (liberar) atuais.add(acao)
      else atuais.delete(acao)
    }
    // "Liberar tudo" guarda a escolha que cobriu; qualquer outra mudança é uma decisão nova, e não há o que devolver.
    const antes = !(liberar && temTudo(acoes)) ? [] : temTudo(escolha) ? (dados.antes[agente] ?? []) : escolha
    const trocar = (porAgente, lista) => {
      const { [agente]: _sai, ...outros } = porAgente
      return lista.length > 0 ? { ...outros, [agente]: lista } : outros
    }
    dados = { ...dados, liberado: trocar(dados.liberado, [...atuais]), antes: trocar(dados.antes, antes) }
  }

  async function definir({ agente, acoes, liberar } = {}) {
    if (!AGENTES.includes(agente) || !Array.isArray(acoes) || !acoes.every((acao) => typeof acao === 'string' && acaoValida(acao)) || typeof liberar !== 'boolean') {
      throw new Error('Permissão desconhecida.')
    }
    aplicar({ agente, acoes, liberar })
    avisar()
    // Gravar antes de ler passaria por cima do que está guardado; quem grava é `carregar`.
    if (leitura === 'aguardando') {
      escolhidasNaEspera.push({ agente, acoes, liberar })
      return listar()
    }
    await gravar()
    // Só o arquivo que já foi lido: o que não abriu guarda escolhas que a pessoa nem viu aqui.
    if (!persistente && !liberar && leitura === 'feita') apagar()
    return listar()
  }

  const agenteDe = (pedido) => {
    const autor = conferirAutor(pedido, dados.segredo) ?? conferirAutor(pedido, segredoDaAbertura)
    return autor && AGENTES.includes(autor.agente) ? autor.agente : null
  }

  function liberado(pedido, conta) {
    const acoes = dados.liberado[agenteDe(pedido) ?? ''] ?? []
    return acoes.includes(pedido.acao) || Boolean(conta && acoes.includes(acaoDe(pedido.acao, conta)))
  }

  const api = {
    carregar,
    listar,
    definir,
    liberado,
    /** Valor de `FELIXO_AGENT_PASS` do terminal que vai nascer. */
    crachaPara: (terminalId, command) => montarCracha(dados.segredo, terminalId, agenteDoComando(command)),
    /** O que o cartão precisa: quem pediu (só quando dá para conferir e a ação é liberável) e se já está liberado. */
    anotar(pedido, conta) {
      const agente = ACOES_LIBERAVEIS.includes(pedido.acao) ? agenteDe(pedido) : null
      return agente ? { agente, liberado: liberado(pedido, conta) } : {}
    },
    /** "Sempre permitir" de um cartão: a ação e o agente saem do pedido gravado, não do renderer. */
    async liberarPedido(pedido, conta) {
      const agente = agenteDe(pedido)
      if (!agente || !ACOES_LIBERAVEIS.includes(pedido.acao)) return false
      await definir({ agente, acoes: [acaoDe(pedido.acao, conta)], liberar: true })
      return true
    },
    aoMudar: (ouvinte) => ouvintes.add(ouvinte),
  }

  const atender = (run) => async (_event, params) => {
    try {
      return { ok: true, permissoes: await run(params) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Falha ao mudar as permissões.' }
    }
  }
  ipcMain?.handle('agent-permissions:list', atender(listar))
  ipcMain?.handle('agent-permissions:set', atender(definir))

  return api
}

module.exports = { ACOES_LIBERAVEIS, AGENTES, CHANGED_CHANNEL, SEM_PERMISSAO, SEM_PERMISSOES, aceiteSemPermissao, agenteDoComando, createAgentPermissions }
