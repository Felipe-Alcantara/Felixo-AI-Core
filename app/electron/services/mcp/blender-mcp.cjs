'use strict'

/**
 * @module blender-mcp
 * O que o catálogo não faz pelo Blender: achar o Blender, instalar e ligar o add-on (sem a pessoa
 * procurar zip) e dizer se o Blender responde. O socket do add-on não tem senha, então tudo aqui
 * fala só com 127.0.0.1. Cada variante tem a sua porta: as duas podem conviver no mesmo Blender.
 */

const { execFile } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const { fetchToFile } = require('../../core/managed-uv.cjs')

const VARIANTES = {
  blender: { porta: 9876, minimo: [3, 0] },
  'blender-oficial': {
    porta: 9877,
    minimo: [5, 1],
    addon: {
      url: 'https://projects.blender.org/lab/blender_mcp/releases/download/v1.0.3/mcp-1.0.3.zip',
      sha256: 'a7a9da816192502e5a0a202a396444e266b47d8fc4f74ad4698048bd43040707',
    },
  },
}

// Roda dentro do Blender. Desliga outra cópia do mesmo add-on antes: duas registram as mesmas classes.
const LIGAR_COMUNIDADE = `
import os, shutil, sys
import addon_utils, bpy
pasta = bpy.utils.user_resource('SCRIPTS', path='addons', create=True)
destino = os.path.join(pasta, 'blender_mcp.py')
if os.path.exists(destino):
    shutil.copyfile(destino, destino + '.bak')
shutil.copyfile(sys.argv[sys.argv.index('--') + 1], destino)
# Num Blender novo a pasta não existia quando ele abriu, e o módulo não seria achado.
bpy.utils.refresh_script_paths()
ligados = [item.module for item in bpy.context.preferences.addons]
for mod in addon_utils.modules(refresh=True):
    if mod.__name__ != 'blender_mcp' and mod.__name__ in ligados:
        if addon_utils.module_bl_info(mod).get('name') in ('MCP for Blender', 'Blender MCP'):
            addon_utils.disable(mod.__name__, default_set=True)
if addon_utils.enable('blender_mcp', default_set=True) is None:
    raise RuntimeError('o Blender não conseguiu ligar o add-on')
bpy.ops.wm.save_userpref()
`

// O add-on oficial só inicia o servidor com o acesso à rede do Blender ligado (a tela avisa).
const AJUSTAR_OFICIAL = `
import sys
import bpy
modulo, porta = sys.argv[sys.argv.index('--') + 1:]
prefs = bpy.context.preferences
addon = prefs.addons.get(modulo)
if addon is None:
    raise RuntimeError('o Blender não ligou o add-on')
addon.preferences.port = int(porta)
prefs.system.use_online_access = True
bpy.ops.wm.save_userpref()
`

const SEM_BLENDER = 'O Blender não respondeu. Instale o add-on, abra o Blender (o add-on liga sozinho) e teste de novo.'
const FALTA_ADDON = 'O servidor abriu. Falta o Blender: conclua, use “Instalar o add-on no Blender” e abra o Blender.'
const NAO_ACHOU = 'Não achei o Blender neste computador. Instale em https://www.blender.org/download/ e tente de novo.'

/** Lugares onde o instalador do Blender, a Steam e os gerenciadores de pacote põem o programa. */
function candidatosDoBlender({ platformName = process.platform, env = process.env, home = os.homedir(), fsImpl = fs } = {}) {
  const windows = platformName === 'win32'
  const listar = (dir) => {
    try {
      return fsImpl.readdirSync(dir)
    } catch {
      return []
    }
  }
  const achados = []
  for (const dir of String(env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)) {
    achados.push(path.join(dir, windows ? 'blender.exe' : 'blender'))
  }
  if (windows) {
    // shortcut: não acha a Microsoft Store nem a Steam em outro disco; pedir o caminho quando alguém precisar.
    for (const raiz of [env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean)) {
      const base = path.join(raiz, 'Blender Foundation')
      achados.push(...listar(base).map((versao) => path.join(base, versao, 'blender.exe')))
      achados.push(path.join(raiz, 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe'))
    }
  } else if (platformName === 'darwin') {
    for (const apps of ['/Applications', path.join(home, 'Applications')]) {
      achados.push(...listar(apps).filter((nome) => /^Blender.*\.app$/.test(nome)).map((nome) => path.join(apps, nome, 'Contents', 'MacOS', 'Blender')))
    }
  } else {
    achados.push('/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender')
  }
  return [...new Set(achados)].filter((arquivo) => fsImpl.existsSync(arquivo))
}

/** A causa na saída do Blender: quando um script falha, as últimas linhas são o próprio script. */
function causaDaFalha(saida) {
  const linhas = saida.split('\n').map((linha) => linha.trim()).filter(Boolean)
  const erro = linhas.findLast((linha) => /^\w*(Error|Exception): (?!script failed)/.test(linha))
  return (erro?.replace(/^\w+(Error|Exception): /, '') ?? linhas.at(-1))?.slice(0, 300)
}

function executarBlender(programa, args) {
  return new Promise((resolve, reject) => {
    execFile(programa, args, { timeout: 180_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return resolve(String(stdout))
      reject(new Error(causaDaFalha(`${stdout}\n${stderr}`) ?? error.message))
    })
  })
}

/** Versão do Blender que está com o add-on ligado nesta porta, ou `null`. */
function versaoNoSocket(id, porta, { prazoMs = 4000 } = {}) {
  // Comunidade: JSON puro. Oficial: JSON terminado em nulo, e a única pergunta possível é um script (fixo).
  const oficial = id === 'blender-oficial'
  const pedido = oficial
    ? `${JSON.stringify({ type: 'execute', code: 'import bpy\nresult = {"blender_version": bpy.app.version_string}', strict_json: true })}\0`
    : JSON.stringify({ type: 'get_addon_info', params: {} })
  return new Promise((resolve) => {
    let resposta = ''
    const socket = net.connect({ host: '127.0.0.1', port: porta }, () => socket.write(pedido))
    const terminar = (versao) => {
      socket.destroy()
      resolve(versao)
    }
    socket.setTimeout(prazoMs, () => terminar(null))
    socket.on('error', () => terminar(null))
    socket.on('close', () => resolve(null))
    socket.on('data', (parte) => {
      resposta = `${resposta}${parte}`.slice(0, 100_000)
      try {
        const lida = JSON.parse(resposta.split('\0')[0])
        const versao = lida?.result?.blender_version
        terminar(typeof versao === 'string' ? versao.slice(0, 40) : null)
      } catch {
        // Resposta ainda incompleta.
      }
    })
  })
}

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('./mcp-registry.cjs').createMcpRegistry>} deps.registry
 */
function createBlenderMcp({
  registry,
  candidatos = candidatosDoBlender,
  executar = executarBlender,
  consultarSocket = versaoNoSocket,
  fetchImpl,
  platformName = process.platform,
}) {
  function variante(id) {
    if (!Object.hasOwn(VARIANTES, id)) throw new Error('Este MCP não é do Blender.')
    return VARIANTES[id]
  }

  /** O Blender mais novo que responder `--version`. */
  async function acharBlender() {
    let melhor = null
    for (const programa of candidatos()) {
      const saida = await executar(programa, ['--version']).catch(() => '')
      const lida = saida.match(/^Blender (\d+)\.(\d+)/m)
      if (!lida) continue
      const versao = [Number(lida[1]), Number(lida[2])]
      if (!melhor || versao[0] > melhor.versao[0] || (versao[0] === melhor.versao[0] && versao[1] > melhor.versao[1])) {
        melhor = { programa, versao }
      }
    }
    return melhor
  }

  async function instalarComunidade(blender, server) {
    // O add-on vem dentro do pacote que o catálogo instalou: servidor e add-on na mesma versão.
    const ambiente = path.dirname(path.dirname(server.comando))
    const pacotes = platformName === 'win32' ? ['Lib', 'site-packages'] : ['lib', 'python3.12', 'site-packages']
    const addon = path.join(ambiente, ...pacotes, 'blender_mcp', 'bundled', 'addon.py')
    if (!fs.existsSync(addon)) throw new Error('Não achei o add-on no MCP instalado. Desinstale e instale de novo.')
    await executar(blender.programa, ['--background', '--python-exit-code', '1', '--python-expr', LIGAR_COMUNIDADE, '--', addon])
  }

  async function instalarOficial(blender, { porta, addon }) {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-blender-addon-'))
    try {
      const zip = path.join(pasta, 'mcp.zip')
      const sha = await fetchToFile(addon.url, zip, { fetchImpl, signal: AbortSignal.timeout(120_000), what: 'o add-on' })
      if (sha !== addon.sha256) throw new Error('O add-on baixado não confere com a assinatura esperada (SHA-256). Nada foi instalado.')
      const repositorios = [...(await executar(blender.programa, ['--command', 'extension', 'repo-list'])).matchAll(/^([\w-]+):\s*$/gm)].map((achado) => achado[1])
      const repositorio = repositorios.includes('user_default') ? 'user_default' : repositorios[0]
      if (!repositorio) throw new Error('o Blender não tem repositório de extensões. Abra Preferências → Get Extensions e crie um.')
      await executar(blender.programa, ['--command', 'extension', 'install-file', '-r', repositorio, '-e', zip])
      await executar(blender.programa, ['--background', '--python-exit-code', '1', '--python-expr', AJUSTAR_OFICIAL, '--', `bl_ext.${repositorio}.mcp`, String(porta)])
    } finally {
      // Assíncrono de propósito: o `rmSync` do Node 25 não apaga em caminho com acento.
      await fs.promises.rm(pasta, { recursive: true, force: true })
    }
  }

  /** Instala e liga o add-on no Blender mais novo do computador. Devolve a frase para a tela. */
  async function instalarAddon(id) {
    const dados = variante(id)
    const server = registry.list().find((item) => item.id === id && item.origem === `catalogo:${id}`)
    if (!server) throw new Error('Instale o MCP do Blender pelo catálogo antes.')
    const blender = await acharBlender()
    if (!blender) throw new Error(NAO_ACHOU)
    const [maior, menor] = blender.versao
    const [minimoMaior, minimoMenor] = dados.minimo
    if (maior < minimoMaior || (maior === minimoMaior && menor < minimoMenor)) {
      throw new Error(`Esta versão pede o Blender ${dados.minimo.join('.')} ou mais novo, e o daqui é o ${maior}.${menor}. Atualize em https://www.blender.org/download/.`)
    }
    try {
      if (id === 'blender') await instalarComunidade(blender, server)
      else await instalarOficial(blender, dados)
    } catch (error) {
      throw new Error(`O add-on não foi instalado no Blender ${maior}.${menor}: ${error.message}`)
    }
    return `Add-on instalado no Blender ${maior}.${menor}. Abra o Blender (se já estiver aberto, feche e abra) e teste a conexão.`
  }

  async function conexao(id) {
    const versao = await consultarSocket(id, variante(id).porta)
    return versao ? { ok: true, message: `Conectado ao Blender ${versao}.` } : { ok: false, message: SEM_BLENDER }
  }

  /**
   * No teste do catálogo, antes de o add-on existir: o que dá para provar é que o servidor abre.
   * O oficial reprova a ferramenta sem o Blender; a comunidade responde com o erro em texto.
   */
  async function explicar(id, health) {
    if (!Object.hasOwn(VARIANTES, id) || health.cancelled) return health
    if (!health.ok && !health.message?.includes('Cannot connect to Blender')) return health
    const blender = await conexao(id)
    return blender.ok ? blender : { ok: true, message: FALTA_ADDON }
  }

  return { instalarAddon, conexao, explicar }
}

module.exports = { createBlenderMcp, candidatosDoBlender, causaDaFalha, versaoNoSocket, VARIANTES, SEM_BLENDER, FALTA_ADDON }
