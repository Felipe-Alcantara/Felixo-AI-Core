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
const { createN8nPull } = require('./n8n-pull.cjs')
const { createN8nApiClient } = require('./n8n-api-client.cjs')
const { createN8nKeyStore } = require('./n8n-key-store.cjs')
const { createN8nExecutionsService, createN8nFailureWatch } = require('./n8n-executions-service.cjs')
const { createN8nMcp } = require('./n8n-mcp.cjs')
const { instalarSkillsDoN8n, removerSkillsDoN8n, N8N_SKILLS_PASTA } = require('./n8n-skills.cjs')
const { appText } = require('../../core/app-locale.cjs')

/** Perfil do navegador interno onde o login do editor do n8n fica guardado. */
const N8N_PROFILE_ID = 'n8n'
/** Main → tela: `{ baixadoMb, totalMb }` durante o download das imagens; `null` quando acaba. */
const N8N_PROGRESS_CHANNEL = 'n8n:progress'
/** Main → tela: as falhas recentes, enquanto há um bloco de execuções no canvas. */
const N8N_FAILURES_CHANNEL = 'n8n:failures'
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

/** A raiz do editor, ou a página de uma execução quando os dois ids são válidos. */
function enderecoNoEditor(base, request) {
  const valido = /^[A-Za-z0-9_-]{1,64}$/
  const { workflowId, executionId } = request ?? {}
  if (!valido.test(workflowId ?? '') || !valido.test(executionId ?? '')) return base
  return `${base}/workflow/${workflowId}/executions/${executionId}`
}

/**
 * @param {object} deps
 * @param {{ handle: (channel: string, handler: Function) => void }} deps.ipcMain
 * @param {() => import('electron').BrowserWindow | null | undefined} deps.getMainWindow
 * @param {{ get: Function, findByName: Function, save: Function }} deps.profiles - repositório de perfis do navegador.
 * @param {string} [deps.userData] - obrigatório sem `service`.
 * @param {object} [deps.safeStorage] - cifra a chave de API; obrigatório sem `keys`.
 * @param {ReturnType<typeof createN8nService>} [deps.service] - injetável para teste.
 * @param {ReturnType<typeof createN8nKeyStore>} [deps.keys] - injetável para teste.
 * @param {ReturnType<typeof createN8nExecutionsService>} [deps.executions] - injetável para teste.
 * @param {object} [deps.mcpRegistry] - registro central de MCP: onde o token do MCP do n8n fica.
 * @param {string} [deps.skillsDir] - pasta de skills do app; as oficiais do n8n vão para uma subpasta dela.
 * @param {ReturnType<typeof createN8nMcp>} [deps.n8nMcp] - injetável para teste.
 */
function registerN8nIpcHandlers({ ipcMain, getMainWindow, profiles, userData, safeStorage, service, keys, executions, mcpRegistry, n8nMcp, skillsDir }) {
  const n8n =
    service ??
    createN8nService({
      runDocker: runDockerCommand,
      puxarImagem: createN8nPull({ runDocker: runDockerCommand }),
      fetchHealth,
      store: createN8nConfigStore({ userData }),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    })

  const chaves = keys ?? createN8nKeyStore({ userData, safeStorage })
  const execucoes = executions ?? createN8nExecutionsService({ n8n, client: createN8nApiClient(), chaves })
  const pastaDasSkills = skillsDir ? path.join(skillsDir, N8N_SKILLS_PASTA) : null
  const skills = pastaDasSkills
    ? { instalar: () => instalarSkillsDoN8n({ destino: pastaDasSkills }), remover: () => removerSkillsDoN8n(pastaDasSkills) }
    : null
  const mcp = n8nMcp ?? (mcpRegistry ? createN8nMcp({ registry: mcpRegistry, n8n, skills }) : null)
  /** Sem os dados (ou sem a instância remota), a chave e o token do MCP guardados não servem mais. */
  const esquecendoChave = async (promessa) => {
    const resultado = await promessa
    if (resultado.ok) {
      await chaves.apagar()
      await mcp?.remover()
    }
    return resultado
  }

  // Uma ação por vez: instalar leva minutos e um segundo clique criaria o contêiner duas vezes.
  let emAndamento = false
  const exclusivo = (acao) => async (_event, ...args) => {
    if (emAndamento) return { ok: false, message: appText('Outra ação do n8n está em andamento. Espere terminar.', 'Another n8n action is in progress. Wait for it to finish.') }
    emAndamento = true
    try {
      return await acao(...args)
    } catch (error) {
      return { ok: false, message: appText(`Falha inesperada no n8n: ${String(error?.message ?? error).slice(0, 200)}`, `Unexpected n8n failure: ${String(error?.message ?? error).slice(0, 200)}`) }
    } finally {
      emAndamento = false
    }
  }

  const avisarProgresso = (progresso) => {
    const janela = getMainWindow()
    if (janela && !janela.isDestroyed()) janela.webContents.send(N8N_PROGRESS_CHANNEL, progresso)
  }
  /** Roda uma ação que baixa imagens e limpa a barra da tela no fim, tenha dado certo ou não. */
  const comProgresso = async (acao) => {
    try {
      return await acao(avisarProgresso)
    } finally {
      avisarProgresso(null)
    }
  }

  ipcMain.handle('n8n:status', async () => {
    try {
      const status = await n8n.status()
      return { ok: true, status: { ...status, temChave: chaves.ler(status.url) !== null, mcp: (await mcp?.status()) ?? null }, busy: emAndamento }
    } catch (error) {
      return { ok: false, message: appText(`Não foi possível ler o estado do n8n: ${String(error?.message ?? error).slice(0, 200)}`, `Couldn't read the n8n status: ${String(error?.message ?? error).slice(0, 200)}`) }
    }
  })
  ipcMain.handle('n8n:install', exclusivo((request) =>
    comProgresso((aoProgredir) => n8n.install({ confirmed: request?.confirmed === true }, aoProgredir))))
  ipcMain.handle('n8n:enable-runners', exclusivo(async (request) => {
    const resultado = await comProgresso((aoProgredir) =>
      n8n.enableExternalRunners({ confirmed: request?.confirmed === true }, aoProgredir))
    // Com os nós Code à parte, o cadastro de edição do MCP passa a existir (se já há token).
    if (resultado.ok) await mcp?.sincronizar()
    return resultado
  }))
  ipcMain.handle('n8n:update', exclusivo(async (request) => {
    const resultado = await comProgresso((aoProgredir) =>
      n8n.update({ confirmed: request?.confirmed === true }, aoProgredir))
    // Mesmo quando o n8n demora a responder os contêineres já podem ser os novos: a trava do MCP é relida.
    if (!resultado.needsConfirmation) await mcp?.sincronizar()
    return resultado
  }))
  ipcMain.handle('n8n:start', exclusivo(() => n8n.start()))
  ipcMain.handle('n8n:stop', exclusivo(() => n8n.stop()))
  ipcMain.handle('n8n:set-autostart', exclusivo((ligado) => n8n.setAutostart(ligado === true)))
  // Desinstalar mantém os dados, mas o MCP aponta para um n8n que não existe mais: sai com o token.
  ipcMain.handle('n8n:uninstall', exclusivo(async () => {
    const resultado = await n8n.uninstall()
    if (resultado.ok) await mcp?.remover()
    return resultado
  }))
  ipcMain.handle('n8n:delete-data', exclusivo((request) => esquecendoChave(n8n.deleteData({ confirmed: request?.confirmed === true }))))
  ipcMain.handle('n8n:connect-url', exclusivo((url) => n8n.connectUrl(url)))
  ipcMain.handle('n8n:disconnect', exclusivo(() => esquecendoChave(n8n.disconnect())))

  const protegido = (acao) => async (_event, request) => {
    try {
      return await acao(request)
    } catch (error) {
      return { ok: false, message: appText(`Falha inesperada no n8n: ${String(error?.message ?? error).slice(0, 200)}`, `Unexpected n8n failure: ${String(error?.message ?? error).slice(0, 200)}`) }
    }
  }
  const vigia = createN8nFailureWatch({
    // Sem janela (app no Dock do macOS) não há quem avisar.
    consultar: async () => (getMainWindow?.()?.isDestroyed() === false ? execucoes.falhas() : null),
    avisar: (falhas) => getMainWindow?.()?.webContents.send(N8N_FAILURES_CHANNEL, falhas),
  })
  ipcMain.handle('n8n:watch-failures', protegido((ligado) => {
    vigia.ligar(ligado === true)
    return { ok: true }
  }))
  ipcMain.handle('n8n:executions', protegido((request) => execucoes.listar({ workflowId: request?.workflowId })))
  ipcMain.handle('n8n:execution-retry', protegido((request) => execucoes.repetir(request)))
  ipcMain.handle('n8n:execution-stop', protegido((request) => execucoes.parar(request)))
  ipcMain.handle('n8n:set-api-key', protegido((chave) => execucoes.salvarChave(chave)))
  ipcMain.handle('n8n:set-mcp-token', protegido(async (token) => mcp?.salvarToken(token) ?? { ok: false, message: appText('O registro de MCP não está disponível.', 'The MCP registry isn\'t available.') }))
  ipcMain.handle('n8n:clear-mcp-token', protegido(async () => {
    await mcp?.remover()
    return { ok: true, message: appText('Token do MCP removido; os agentes deixam de receber o n8n.', 'MCP token removed; agents no longer receive n8n.') }
  }))
  ipcMain.handle('n8n:clear-api-key', protegido(async () => {
    await chaves.apagar()
    return { ok: true, message: appText('Chave removida deste computador.', 'Key removed from this computer.') }
  }))

  ipcMain.handle('n8n:open-editor', (_event, request) => {
    const janela = getMainWindow()
    if (!janela || janela.isDestroyed()) return { ok: false, message: appText('A janela do canvas não está aberta.', 'The canvas window isn\'t open.') }
    try {
      const profileId = garantirPerfil(profiles)
      // O mesmo evento do `felixo browser open --embedded`; `reuse` navega o bloco do n8n que já existe.
      janela.webContents.send(BROWSER_OPEN_CHANNEL, { url: enderecoNoEditor(n8n.editorUrl(), request), profileId, reuse: true })
      return { ok: true }
    } catch (error) {
      return { ok: false, message: appText(`Não foi possível abrir o editor do n8n: ${String(error?.message ?? error).slice(0, 200)}`, `Couldn't open the n8n editor: ${String(error?.message ?? error).slice(0, 200)}`) }
    }
  })

  return { service: n8n }
}

module.exports = { createN8nConfigStore, fetchHealth, registerN8nIpcHandlers, runDockerCommand, N8N_PROFILE_ID }
