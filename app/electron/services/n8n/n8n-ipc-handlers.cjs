'use strict'

/**
 * @module n8n-ipc-handlers
 * Canais `n8n:*` da adição do n8n (ver `n8n-service.cjs`) e o que liga o serviço ao mundo: o
 * `docker` de verdade, a checagem de saúde por HTTP e o arquivo de configuração.
 *
 * A tela nunca manda comando nem argumento de Docker: só pede a ação e, onde vale, a confirmação.
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { writeFileAtomically } = require('../../core/atomic-write.cjs')
const { createCliEnv } = require('../cli-process-manager.cjs')
const { BROWSER_OPEN_CHANNEL } = require('../agent-browser-ipc-handlers.cjs')
const { createN8nService } = require('./n8n-service.cjs')

/** Perfil do navegador interno onde o login do editor do n8n fica guardado. */
const N8N_PROFILE_ID = 'n8n'
const HEALTH_TIMEOUT_MS = 5000

/** `<userData>/addons/n8n/config.json`: modo (`nenhum`, `local`, `remoto`) e a URL da instância por URL. Sem segredos. */
function createN8nConfigStore({ userData, fileSystem = fs }) {
  const arquivo = path.join(userData, 'addons', 'n8n', 'config.json')
  return {
    read() {
      try {
        const dados = JSON.parse(fileSystem.readFileSync(arquivo, 'utf8'))
        if (dados?.modo === 'remoto' && typeof dados.url === 'string') return { modo: 'remoto', url: dados.url }
        if (dados?.modo === 'local') return { modo: 'local' }
      } catch {
        // Sem arquivo (ou ilegível): ninguém instalou nem conectou ainda.
      }
      return { modo: 'nenhum' }
    },
    write(config) {
      fileSystem.mkdirSync(path.dirname(arquivo), { recursive: true })
      writeFileAtomically(fileSystem, arquivo, `${JSON.stringify(config, null, 2)}\n`)
    },
  }
}

/** `docker` sem shell, com o PATH das CLIs (no macOS o app aberto pelo Finder não vê `/usr/local/bin`). */
function runDockerCommand(args, { timeoutMs }) {
  return new Promise((resolve, reject) => {
    execFile('docker', args, { env: createCliEnv(), timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error?.code === 'ENOENT') return reject(error)
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

/** 200 em `/healthz`. Redirecionamento não conta: um n8n responde direto. */
async function fetchHealth(url) {
  const resposta = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) })
  return resposta.status === 200
}

/** Perfil "n8n" do navegador interno: o que a pessoa já tem com esse nome ou um novo. */
function garantirPerfil(profiles) {
  const existente = profiles.get(N8N_PROFILE_ID) ?? profiles.findByName('n8n')
  if (existente) return existente.id
  return profiles.save({ id: N8N_PROFILE_ID, name: 'n8n', color: 'rose' }).id
}

/**
 * @param {object} deps
 * @param {{ handle: (channel: string, handler: Function) => void }} deps.ipcMain
 * @param {() => import('electron').BrowserWindow | null | undefined} deps.getMainWindow
 * @param {{ get: Function, findByName: Function, save: Function }} deps.profiles - repositório de perfis do navegador.
 * @param {string} [deps.userData] - obrigatório sem `service`.
 * @param {ReturnType<typeof createN8nService>} [deps.service] - injetável para teste.
 */
function registerN8nIpcHandlers({ ipcMain, getMainWindow, profiles, userData, service }) {
  const n8n =
    service ??
    createN8nService({
      runDocker: runDockerCommand,
      fetchHealth,
      store: createN8nConfigStore({ userData }),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    })

  // Uma ação por vez: instalar leva minutos e um segundo clique criaria o contêiner duas vezes.
  let emAndamento = false
  const exclusivo = (acao) => async (_event, ...args) => {
    if (emAndamento) return { ok: false, message: 'Outra ação do n8n está em andamento. Espere terminar.' }
    emAndamento = true
    try {
      return await acao(...args)
    } catch (error) {
      return { ok: false, message: `Falha inesperada no n8n: ${String(error?.message ?? error).slice(0, 200)}` }
    } finally {
      emAndamento = false
    }
  }

  ipcMain.handle('n8n:status', async () => {
    try {
      return { ok: true, status: await n8n.status(), busy: emAndamento }
    } catch (error) {
      return { ok: false, message: `Não foi possível ler o estado do n8n: ${String(error?.message ?? error).slice(0, 200)}` }
    }
  })
  ipcMain.handle('n8n:install', exclusivo((request) => n8n.install({ confirmed: request?.confirmed === true })))
  ipcMain.handle('n8n:start', exclusivo(() => n8n.start()))
  ipcMain.handle('n8n:stop', exclusivo(() => n8n.stop()))
  ipcMain.handle('n8n:set-autostart', exclusivo((ligado) => n8n.setAutostart(ligado === true)))
  ipcMain.handle('n8n:uninstall', exclusivo(() => n8n.uninstall()))
  ipcMain.handle('n8n:delete-data', exclusivo((request) => n8n.deleteData({ confirmed: request?.confirmed === true })))
  ipcMain.handle('n8n:connect-url', exclusivo((url) => n8n.connectUrl(url)))
  ipcMain.handle('n8n:disconnect', exclusivo(() => n8n.disconnect()))
  ipcMain.handle('n8n:open-editor', () => {
    const janela = getMainWindow()
    if (!janela || janela.isDestroyed()) return { ok: false, message: 'A janela do canvas não está aberta.' }
    try {
      const profileId = garantirPerfil(profiles)
      // O mesmo evento do `felixo browser open --embedded`: o canvas cria o bloco Página Web.
      janela.webContents.send(BROWSER_OPEN_CHANNEL, { url: n8n.editorUrl(), profileId })
      return { ok: true }
    } catch (error) {
      return { ok: false, message: `Não foi possível abrir o editor do n8n: ${String(error?.message ?? error).slice(0, 200)}` }
    }
  })

  return { service: n8n }
}

module.exports = { createN8nConfigStore, fetchHealth, registerN8nIpcHandlers, runDockerCommand, N8N_PROFILE_ID }
