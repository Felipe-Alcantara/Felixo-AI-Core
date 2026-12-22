'use strict'

/**
 * @module services/routines-service
 * As rotinas que o app criou no agendador do sistema: a lista em disco, criar,
 * pausar, remover e executar. O que vale como rotina está em `core/routines.cjs`.
 *
 * A lista é gravada ANTES de registrar no sistema e apagada DEPOIS de tirar de
 * lá: o que o app criou nunca fica fora dela.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile, spawn } = require('node:child_process')

const {
  ID_ROTINA,
  PASTA_WINDOWS,
  PREFIXO_LINUX,
  PREFIXO_MAC,
  buildLaunchdPlist,
  buildSystemdUnits,
  buildTaskXml,
  describeRoutine,
  nextRoutineRun,
  normalizeRoutine,
} = require('../core/routines.cjs')
const { isInsideTemporaryDirectory } = require('../core/autostart.cjs')
const { buildAppImageRelaunchEnv, describeRunningAppImage } = require('../core/app-relaunch.cjs')
const { appText } = require('../core/app-locale.cjs')

const COMANDO_TIMEOUT_MS = 10 * 60 * 1000

function executarComando(arquivo, args) {
  return new Promise((resolve, reject) => {
    execFile(arquivo, args, { timeout: COMANDO_TIMEOUT_MS, windowsHide: true }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stderr }))
      else resolve({ stdout: String(stdout ?? '') })
    })
  })
}

const tentar = (promessa) => promessa.then(() => true, () => false)

/** Solta o programa: a rotina termina e ele continua. */
function lancarPrograma(arquivo, args, env) {
  return new Promise((resolve, reject) => {
    const filho = spawn(arquivo, args, { detached: true, stdio: 'ignore', env })
    filho.once('error', reject)
    filho.once('spawn', () => {
      filho.unref()
      resolve()
    })
  })
}

/** Caminho que a tarefa do sistema chama: no AppImage o `execPath` é uma montagem que some. */
function executavelDaRotina({ platform = process.platform, env = process.env, execPath = process.execPath } = {}) {
  return platform === 'linux' && env.APPIMAGE ? env.APPIMAGE : execPath
}

function createRoutineService({
  configDir,
  openPath,
  isPackaged,
  // Serviço das receitas de `felixo sistema`: a rotina de ajuste aplica por ele, com histórico e desfazer.
  ajustes,
  platform = process.platform,
  env = process.env,
  exe = executavelDaRotina({ platform, env }),
  homeDir = os.homedir(),
  tmpDir = os.tmpdir(),
  uid = process.getuid?.(),
  run = executarComando,
  lancar = lancarPrograma,
  isTemporary = isInsideTemporaryDirectory,
  now = () => Date.now(),
  newId = () => `r-${crypto.randomBytes(4).toString('hex')}`,
}) {
  const arquivo = path.join(configDir, 'rotinas.json')
  const pastaExecucoes = path.join(configDir, 'rotinas-execucoes')
  const execucao = (id) => path.join(pastaExecucoes, `${id}.json`)

  // Caminho absoluto: um `schtasks.exe` na pasta atual não pode tomar o lugar do sistema.
  const schtasks = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe')
  const tarefa = (id) => `\\${PASTA_WINDOWS}\\${id}`
  const plist = (id) => path.join(homeDir, 'Library', 'LaunchAgents', `${PREFIXO_MAC}${id}.plist`)
  const pastaSystemd = path.join(env.XDG_CONFIG_HOME || path.join(homeDir, '.config'), 'systemd', 'user')
  const unidade = (id, tipo) => path.join(pastaSystemd, `${PREFIXO_LINUX}${id}.${tipo}`)
  const apagar = (caminho) => {
    // `unlinkSync`, e não `rmSync`: no Node 25 o `rmSync` falha calado em caminho com acento.
    if (fs.existsSync(caminho)) fs.unlinkSync(caminho)
  }

  async function noSistema(id) {
    if (platform === 'win32') return tentar(run(schtasks, ['/Query', '/TN', tarefa(id)]))
    return fs.existsSync(platform === 'darwin' ? plist(id) : unidade(id, 'timer'))
  }

  async function instalar(rotina) {
    if (platform === 'win32') {
      const xml = path.join(tmpDir, `felixo-rotina-${rotina.id}.xml`)
      const userId = [env.USERDOMAIN, env.USERNAME].filter(Boolean).join('\\')
      const conteudo = buildTaskXml(rotina, { exe, userId, agora: now() })
      fs.writeFileSync(xml, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(conteudo, 'utf16le')]))
      try {
        await run(schtasks, ['/Create', '/TN', tarefa(rotina.id), '/XML', xml, '/F'])
      } finally {
        apagar(xml)
      }
    } else if (platform === 'darwin') {
      fs.mkdirSync(path.dirname(plist(rotina.id)), { recursive: true })
      fs.writeFileSync(plist(rotina.id), buildLaunchdPlist(rotina, { exe }))
      // "Ao entrar" só precisa do arquivo: carregar agora abriria o programa na hora de criar.
      if (rotina.quando !== 'ao-entrar') await run('launchctl', ['bootstrap', `gui/${uid}`, plist(rotina.id)])
    } else {
      const { service, timer } = buildSystemdUnits(rotina, { exe })
      fs.mkdirSync(pastaSystemd, { recursive: true })
      fs.writeFileSync(unidade(rotina.id, 'service'), service)
      fs.writeFileSync(unidade(rotina.id, 'timer'), timer)
      await run('systemctl', ['--user', 'daemon-reload'])
      const agora = rotina.quando === 'ao-entrar' ? [] : ['--now']
      await run('systemctl', ['--user', 'enable', ...agora, `${PREFIXO_LINUX}${rotina.id}.timer`])
    }
  }

  async function desinstalar(id) {
    if (platform === 'win32') {
      try {
        await run(schtasks, ['/Delete', '/TN', tarefa(id), '/F'])
      } catch (error) {
        // Já não existir é sucesso; continuar existindo é falha, e a rotina fica na lista.
        if (await noSistema(id)) throw new Error(appText('O Windows não deixou remover a tarefa.', 'Windows didn\'t allow the task to be removed.'), { cause: error })
      }
    } else if (platform === 'darwin') {
      // Arquivo primeiro: o `bootout` pode encerrar o próprio processo que está rodando a rotina.
      apagar(plist(id))
      await tentar(run('launchctl', ['bootout', `gui/${uid}/${PREFIXO_MAC}${id}`]))
    } else {
      await tentar(run('systemctl', ['--user', 'disable', '--now', `${PREFIXO_LINUX}${id}.timer`]))
      // O carimbo do `Persistent=true` fica em disco: sobraria depois de remover e, ao religar, dispararia o
      // horário que passou durante a pausa.
      await tentar(run('systemctl', ['--user', 'clean', '--what=state', `${PREFIXO_LINUX}${id}.timer`]))
      apagar(unidade(id, 'timer'))
      apagar(unidade(id, 'service'))
      await tentar(run('systemctl', ['--user', 'daemon-reload']))
    }
  }

  function ler() {
    let bruto
    try {
      bruto = fs.readFileSync(arquivo, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
    try {
      const { rotinas } = JSON.parse(bruto)
      if (Array.isArray(rotinas)) return rotinas.filter((rotina) => ID_ROTINA.test(rotina?.id))
    } catch {
      // cai no erro abaixo
    }
    // Nunca tratar como vazia: gravar por cima perderia o que já está no sistema.
    throw new Error(appText(`A lista de rotinas está ilegível (${arquivo}). Nada foi alterado.`, `The routine list is unreadable (${arquivo}). Nothing was changed.`))
  }

  function gravar(rotinas) {
    fs.mkdirSync(configDir, { recursive: true })
    const temporario = `${arquivo}.${process.pid}.tmp`
    fs.writeFileSync(temporario, `${JSON.stringify({ rotinas }, null, 2)}\n`)
    fs.renameSync(temporario, arquivo)
  }

  const tirarDaLista = (id) => gravar(ler().filter((rotina) => rotina.id !== id))
  const encontrar = (id) => ler().find((rotina) => rotina.id === id) ?? null

  function ultimaExecucao(id) {
    try {
      return JSON.parse(fs.readFileSync(execucao(id), 'utf8'))
    } catch {
      return null
    }
  }

  /** Por que não dá para registrar no sistema daqui; '' quando dá. */
  function bloqueio() {
    if (!isPackaged) return appText('Rotinas só podem ser criadas no app instalado.', 'Routines can only be created in the installed app.')
    if (isTemporary(exe)) {
      return appText('O app está rodando de uma pasta temporária e a rotina deixaria de funcionar. Instale o app e tente de novo.', 'The app is running from a temporary folder and the routine would stop working. Install the app and try again.')
    }
    return ''
  }

  /**
   * No Linux o `openPath` é o `xdg-open`, que mostra o arquivo em vez de rodar o
   * programa e ainda responde que deu certo: atalho `.desktop` e executável são
   * lançados direto. O resto (um documento) continua com o `openPath`.
   */
  async function abrirPrograma(programa) {
    const desktop = programa.endsWith('.desktop')
    if (platform !== 'linux' || (!desktop && !(fs.statSync(programa).mode & 0o111))) {
      const erro = await openPath(programa)
      if (erro) throw new Error(erro)
      return
    }
    // Sem as pastas da montagem do AppImage, que quebrariam o outro programa.
    const montagem = describeRunningAppImage({ environment: env, execPath: process.execPath, platformName: platform, isPackaged })
    const ambiente = montagem ? buildAppImageRelaunchEnv(env, { ...montagem, extracted: false }) : env
    await (desktop ? lancar('gio', ['launch', programa], ambiente) : lancar(programa, [], ambiente))
  }

  async function registrarNoSistema(rotina) {
    try {
      await instalar(rotina)
    } catch (error) {
      console.error('[felixo] rotina recusada pelo sistema:', error?.stderr || error)
      throw new Error(appText('O sistema não aceitou a rotina.', 'The system didn\'t accept the routine.'), { cause: error })
    }
  }

  // Um de cada vez: dois cliques seguidos não podem perder uma linha da lista.
  let fila = Promise.resolve()
  const emFila =
    (tarefaDaFila) =>
    (...args) => {
      const proxima = fila.then(() => tarefaDaFila(...args))
      fila = proxima.catch(() => {})
      return proxima
    }

  const create = emFila(async (definicao, { programa, origem = '' } = {}) => {
    const motivo = bloqueio()
    if (motivo) throw new Error(motivo)
    const rotina = {
      id: newId(),
      ...normalizeRoutine(definicao, now(), ajustes?.listar()),
      origem,
      criadaEm: new Date(now()).toISOString(),
      pausada: false,
    }
    if (rotina.acao === 'abrir-programa') {
      if (!programa || !path.isAbsolute(programa) || !fs.existsSync(programa)) {
        throw new Error(appText('Escolha o programa que a rotina vai abrir.', 'Choose the program the routine will open.'))
      }
      rotina.programa = programa
    } else if (rotina.acao === 'ajuste') {
      // Recusa agora o que só falharia na hora marcada (programa que não está na lista, sistema sem o ajuste).
      await ajustes.planejar(rotina.receita, rotina.params)
    } else {
      if (platform !== 'darwin') throw new Error(appText('Atalhos só existem no macOS.', 'Shortcuts only exist on macOS.'))
      const { stdout } = await run('shortcuts', ['list'])
      if (!stdout.split(/\r?\n/).includes(rotina.atalho)) throw new Error(appText(`Não há atalho chamado "${rotina.atalho}".`, `There's no shortcut called "${rotina.atalho}".`))
    }

    gravar([...ler(), rotina])
    try {
      await registrarNoSistema(rotina)
    } catch (error) {
      // Se nem a limpeza der certo, a rotina continua na lista para a pessoa remover.
      if (await tentar(desinstalar(rotina.id))) tirarDaLista(rotina.id)
      throw error
    }
    return rotina
  })

  const remove = emFila(async (id) => {
    if (!encontrar(id)) return false
    await desinstalar(id)
    tirarDaLista(id)
    apagar(execucao(id))
    return true
  })

  const setPaused = emFila(async (id, pausada) => {
    const rotina = encontrar(id)
    if (!rotina) throw new Error(appText('Essa rotina não existe mais.', 'That routine no longer exists.'))
    if (pausada) {
      await desinstalar(id)
    } else {
      const motivo = bloqueio()
      if (motivo) throw new Error(motivo)
      if (rotina.quando === 'uma-vez' && !nextRoutineRun(rotina, now())) throw new Error(appText('A data desta rotina já passou.', 'The date of this routine has passed.'))
      await registrarNoSistema(rotina)
    }
    gravar(ler().map((item) => (item.id === id ? { ...item, pausada: Boolean(pausada) } : item)))
  })

  async function list() {
    return Promise.all(
      ler().map(async (rotina) => {
        const ultima = ultimaExecucao(rotina.id)
        const concluida = rotina.quando === 'uma-vez' && ultima !== null
        return {
          ...rotina,
          ...describeRoutine(rotina),
          ultima,
          concluida,
          proxima: rotina.pausada || concluida ? null : nextRoutineRun(rotina, now()),
          noSistema: await noSistema(rotina.id),
        }
      }),
    )
  }

  /** O que a tarefa do sistema dispara (`--rotina=<id>`). Só o que está na lista roda. */
  async function runRoutine(id) {
    const rotina = encontrar(id)
    if (!rotina || rotina.pausada) return null
    let resultado
    try {
      if (rotina.acao === 'atalho') {
        await run('shortcuts', ['run', rotina.atalho])
      } else if (rotina.acao === 'ajuste') {
        await ajustes.aplicar(rotina.receita, rotina.params, { origem: `rotina ${rotina.nome}` })
      } else {
        if (!fs.existsSync(rotina.programa)) throw new Error(appText(`O programa não está mais em ${rotina.programa}.`, `The program is no longer at ${rotina.programa}.`))
        await abrirPrograma(rotina.programa)
      }
      resultado = { ok: true }
    } catch (error) {
      resultado = { ok: false, mensagem: error instanceof Error ? error.message : String(error) }
    }
    resultado.em = new Date(now()).toISOString()
    fs.mkdirSync(pastaExecucoes, { recursive: true })
    fs.writeFileSync(execucao(id), `${JSON.stringify(resultado)}\n`)
    // No launchd a data não tem ano e voltaria no ano seguinte.
    if (rotina.quando === 'uma-vez') await tentar(desinstalar(id))
    return resultado
  }

  return { create, remove, setPaused, list, find: encontrar, run: runRoutine }
}

module.exports = { createRoutineService, executavelDaRotina }
