'use strict'

/**
 * @module obs-mcp
 * O que o catálogo genérico não faz para o OBS (task 3fa91f95-497e-819c): ler a senha que o OBS
 * criou, no `config.json` do obs-websocket, com a permissão da pessoa, e dizer em português por que
 * não conectou. A senha fica no processo principal: vai do arquivo para o cofre, nunca para a tela.
 * O app só LÊ a configuração do OBS; quem liga o servidor WebSocket é a pessoa, pela tela do OBS.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const OBS_ID = 'obs'
const ORIGEM_OBS = 'catalogo:obs'
const SENHA = 'OBS_PASSWORD'
const PORTA_PADRAO = 4455
const PRAZO_MS = 5_000
const MENU = 'Ferramentas → Configurações do servidor WebSocket'

const MENSAGENS = {
  ausente: 'Não achei a configuração do WebSocket do OBS neste computador. Abra o OBS Studio uma vez (se não tiver, baixe em obsproject.com) e tente de novo. Se continuar, atualize o OBS ou cole a senha à mão.',
  ilegivel: `Não consegui ler a configuração do WebSocket do OBS. No OBS, abra ${MENU}, clique em OK e tente de novo.`,
  semSenha: `O WebSocket do OBS está sem senha. No OBS, abra ${MENU}, marque "Ativar autenticação", clique em OK e tente de novo.`,
  desligado: `O servidor WebSocket do OBS está desligado. No OBS, abra ${MENU}, marque "Ativar servidor WebSocket" e clique em OK.`,
  fechado: 'O OBS está fechado. Abra o OBS e teste de novo.',
  semResposta: `O OBS está fechado ou com o servidor WebSocket desligado. Abra o OBS e confira em ${MENU}.`,
  senha: 'O OBS recusou a senha: ela mudou ou está errada. Leia a senha do OBS de novo.',
  ocupado: 'O OBS não respondeu ao pedido. Espere ele terminar de abrir e teste de novo.',
  mcp2: 'O servidor do OBS não roda com o pacote "mcp" 2. Reinstale o OBS Studio pelo catálogo, que usa a versão travada.',
}

/** Onde o obs-websocket guarda a configuração. No Linux, também o OBS instalado por Flatpak. */
function caminhosDaConfig({ platformName = process.platform, env = process.env, home = os.homedir() } = {}) {
  const resto = ['obs-studio', 'plugin_config', 'obs-websocket', 'config.json']
  if (platformName === 'win32') return [path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), ...resto)]
  if (platformName === 'darwin') return [path.join(home, 'Library', 'Application Support', ...resto)]
  return [
    path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), ...resto),
    path.join(home, '.var', 'app', 'com.obsproject.Studio', 'config', ...resto),
  ]
}

function lerConfig(options) {
  const arquivo = caminhosDaConfig(options).find((item) => fs.existsSync(item))
  if (!arquivo) return { estado: 'ausente' }
  try {
    const texto = fs.readFileSync(arquivo, 'utf8')
    const dados = JSON.parse(texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto)
    const porta = Number(dados.server_port)
    return {
      estado: 'lido',
      ligado: dados.server_enabled === true,
      exigeSenha: dados.auth_required !== false,
      porta: Number.isInteger(porta) && porta > 0 && porta < 65536 ? porta : PORTA_PADRAO,
      senha: typeof dados.server_password === 'string' ? dados.server_password : '',
    }
  } catch {
    // Arquivo pela metade ou que não é o esperado: nada dele é repetido numa mensagem.
    return { estado: 'ilegivel' }
  }
}

const hash = (texto) => crypto.createHash('sha256').update(texto).digest('base64')

function parse(texto) {
  try {
    return JSON.parse(texto)
  } catch {
    return null
  }
}

/**
 * Conversa curta com o obs-websocket v5 deste computador: identifica, pede a versão e as cenas.
 * @returns {Promise<{ ok: true, versao: string, cenas: number } | { ok: false, motivo: 'fechado' | 'senha' | 'ocupado' }>}
 */
function consultarObs({ porta, senha = '', timeoutMs = PRAZO_MS }) {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${porta}`)
    const respostas = {}
    let abriu = false
    let prazo = null
    const fim = (resultado) => {
      clearTimeout(prazo)
      resolve(resultado)
      socket.close()
    }
    const falha = () => ({ ok: false, motivo: abriu ? 'ocupado' : 'fechado' })
    prazo = setTimeout(() => fim(falha()), timeoutMs)
    const enviar = (op, d) => socket.send(JSON.stringify({ op, d }))

    socket.addEventListener('open', () => (abriu = true))
    socket.addEventListener('error', () => {})
    socket.addEventListener('close', (evento) => fim(evento.code === 4009 ? { ok: false, motivo: 'senha' } : falha()))
    socket.addEventListener('message', (evento) => {
      const mensagem = parse(evento.data)
      const dados = mensagem?.d ?? {}
      if (mensagem?.op === 0) {
        const { challenge, salt } = dados.authentication ?? {}
        enviar(1, {
          rpcVersion: 1,
          eventSubscriptions: 0,
          ...(challenge ? { authentication: hash(hash(`${senha}${salt}`) + challenge) } : {}),
        })
      } else if (mensagem?.op === 2) {
        enviar(6, { requestType: 'GetVersion', requestId: 'versao' })
        enviar(6, { requestType: 'GetSceneList', requestId: 'cenas' })
      } else if (mensagem?.op === 7) {
        // Enquanto o OBS carrega, o pedido volta recusado.
        if (dados.requestStatus?.result !== true) return fim({ ok: false, motivo: 'ocupado' })
        respostas[dados.requestId] = dados.responseData ?? {}
        const { versao, cenas } = respostas
        if (versao && cenas) fim({ ok: true, versao: String(versao.obsVersion ?? ''), cenas: cenas.scenes?.length ?? 0 })
      }
    })
  })
}

function problemaDaSenha(config) {
  if (config.estado !== 'lido') return MENSAGENS[config.estado]
  return config.exigeSenha && config.senha ? null : MENSAGENS.semSenha
}

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('./mcp-registry.cjs').createMcpRegistry>} deps.registry
 */
function createObsMcp({ registry, ler = lerConfig, consultar = consultarObs }) {
  /** Versão e cenas quando conecta, a causa quando não. `permitido` deixa olhar o arquivo do OBS. */
  async function diagnosticar({ porta, senha, permitido }) {
    const obs = await consultar({ porta, senha })
    if (obs.ok) {
      return { ok: true, message: `Conectado ao OBS ${obs.versao}, ${obs.cenas} ${obs.cenas === 1 ? 'cena' : 'cenas'}.` }
    }
    if (obs.motivo !== 'fechado') return { ok: false, message: MENSAGENS[obs.motivo] }
    const config = permitido ? ler() : null
    if (config?.estado === 'lido') return { ok: false, message: config.ligado ? MENSAGENS.fechado : MENSAGENS.desligado }
    return { ok: false, message: MENSAGENS.semResposta }
  }

  /** No teste e na conclusão: com a permissão da pessoa, a senha e a porta vêm do arquivo do OBS. */
  function completar(id, segredos, permitido) {
    if (id !== OBS_ID || !permitido) return { segredos, ambiente: {}, permitido: false }
    const config = ler()
    const problema = problemaDaSenha(config)
    if (problema) throw new Error(problema)
    return { segredos: { ...segredos, [SENHA]: config.senha }, ambiente: { OBS_PORT: String(config.porta) }, permitido: true }
  }

  /** Troca o resultado cru do teste do MCP pela versão e as cenas, ou pela causa. */
  async function explicar(id, health, { segredos, ambiente, permitido }) {
    if (id !== OBS_ID || health.cancelled) return health
    if (health.message?.includes('mcp.server.fastmcp')) return { ok: false, message: MENSAGENS.mcp2 }
    const porta = Number(ambiente.OBS_PORT) || PORTA_PADRAO
    const obs = await diagnosticar({ porta, senha: segredos?.[SENHA], permitido })
    // O OBS responde e mesmo assim o teste falhou: o defeito é do servidor MCP, e a mensagem dele fica.
    return obs.ok && !health.ok ? health : obs
  }

  /** MCP do OBS já instalado: testa com a senha do cofre; `lerSenha` busca antes a atual no OBS. */
  async function conexao(lerSenha) {
    const instalado = registry.list().find((server) => server.id === OBS_ID && server.origem === ORIGEM_OBS)
    if (!instalado) throw new Error('Instale o OBS Studio pelo catálogo antes.')
    if (lerSenha) {
      const { segredos, ambiente } = completar(OBS_ID, {}, true)
      await registry.save({ ...instalado, env: { ...instalado.env, ...ambiente } }, segredos)
    }
    const atual = registry.resolve([OBS_ID]).find((server) => server.id === OBS_ID)
    return diagnosticar({ porta: Number(atual.env?.OBS_PORT) || PORTA_PADRAO, senha: atual.secretValues[SENHA], permitido: lerSenha })
  }

  return { completar, explicar, conexao }
}

module.exports = { createObsMcp, consultarObs, lerConfig, caminhosDaConfig, MENSAGENS }
