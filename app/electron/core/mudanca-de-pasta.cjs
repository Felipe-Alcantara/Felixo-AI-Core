'use strict'

/**
 * @module mudanca-de-pasta
 * Termina, no Windows, a mudança de uma instalação que morava em %TEMP%.
 *
 * O instalador (`customInstall`, em `installer/instalador.nsh`) atualiza a
 * pasta antiga, copia o app para a pasta padrão, troca o que é da instalação
 * (registro, atalhos, associações) e deixa um bilhete em cada pasta:
 * - na antiga, `instalacao-nova.txt`: quem ainda abre por lá (ícone fixado,
 *   "iniciar com o Windows") é levado para a nova;
 * - na nova, `instalacao-anterior.txt`: com a janela aberta, o app corrige o
 *   que é da pessoa e só então apaga a antiga. Até lá, a antiga funciona.
 *
 * Fica no app, e não no instalador, porque o instalador pode rodar elevado por
 * outra conta de administrador: o "iniciar com o Windows" e os ícones fixados
 * que ele enxerga não seriam os da pessoa. Sem bilhete, nada disto roda.
 */

const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const BILHETE_NA_ANTIGA = 'instalacao-nova.txt'
const BILHETE_NA_NOVA = 'instalacao-anterior.txt'
const PASTA_DO_SMOKE = /^felixo-release-smoke-/i
const TENTATIVAS_DE_APAGAR = 10
const ESPERA_ENTRE_TENTATIVAS_MS = 3000

function lerBilhete(execPath, nome) {
  try {
    return fs.readFileSync(path.join(path.dirname(execPath), nome), 'utf16le').trim() || null
  } catch {
    return null
  }
}

/** Forma longa e real do caminho (o Windows mistura nome curto 8.3, `PESSOA~1`, e longo), mesmo se o arquivo já saiu. */
function caminhoReal(alvo) {
  try {
    return fs.realpathSync.native(alvo)
  } catch {
    const pai = path.dirname(alvo)
    return pai === alvo ? alvo : path.join(caminhoReal(pai), path.basename(alvo))
  }
}

function estaDentro(alvo, pasta) {
  const relativo = path.relative(pasta.toLowerCase(), alvo.toLowerCase())
  return relativo !== '' && !relativo.startsWith('..') && !path.isAbsolute(relativo)
}

/**
 * Na pasta antiga: abre a instalação nova com os mesmos argumentos e encerra
 * este processo. Vem antes da trava de instância única.
 *
 * @returns {boolean} `true` quando a nova foi aberta.
 */
function abrirInstalacaoNova({ app, execPath = process.execPath, argv = process.argv, spawnProcess = spawn }) {
  const nova = app.isPackaged ? lerBilhete(execPath, BILHETE_NA_ANTIGA) : null
  if (!nova || !fs.existsSync(nova)) return false
  // Na pasta nova: um processo com a antiga como pasta de trabalho impediria apagá-la.
  const filho = spawnProcess(nova, argv.slice(1), { cwd: path.dirname(nova), detached: true, stdio: 'ignore' })
  filho.on('error', () => {})
  if (!filho.pid) return false
  filho.unref()
  app.exit(0)
  return true
}

function pastasTemporarias() {
  // A padrão também: numa sessão remota, %TEMP% pode ser uma subpasta dela (`Temp\2`).
  const padrao = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Temp')
  return [os.tmpdir(), process.env.TEMP, process.env.TMP, padrao].filter(Boolean)
}

/** O que apagar: só a pasta do app antigo, ou a pasta do release smoke que a contém. Fora do %TEMP% da pessoa, nada. */
function pastaParaApagar(antiga, temporarias = pastasTemporarias()) {
  for (const temporaria of temporarias.map(caminhoReal)) {
    if (!estaDentro(antiga, temporaria)) continue
    const [primeira] = path.relative(temporaria, antiga).split(path.sep)
    return PASTA_DO_SMOKE.test(primeira) ? path.join(temporaria, primeira) : antiga
  }
  return null
}

function pastasDeAtalho(app) {
  const menu = path.join('Microsoft', 'Windows', 'Start Menu', 'Programs')
  return [
    path.join(app.getPath('appData'), 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
    app.getPath('desktop'),
    path.join(app.getPath('appData'), menu),
    path.join(app.getPath('appData'), menu, 'Startup'),
    path.join(process.env.PUBLIC ?? '', 'Desktop'),
    path.join(process.env.ProgramData ?? '', menu),
  ].filter(path.isAbsolute)
}

/** @returns {number} Quantos atalhos continuaram apontando para a pasta antiga. */
function corrigirAtalhos({ antiga, execPath, pastas, shell }) {
  let sobraram = 0
  for (const pasta of pastas) {
    let nomes = []
    try {
      nomes = fs.readdirSync(pasta).filter((nome) => nome.toLowerCase().endsWith('.lnk'))
    } catch {
      continue
    }
    for (const nome of nomes) {
      const atalho = path.join(pasta, nome)
      let atual
      try {
        atual = shell.readShortcutLink(atalho)
      } catch {
        continue // Atalho sem arquivo de destino (app da loja, por exemplo).
      }
      // O nome antes do caminho real: resolver um destino de rede fora do ar travaria a janela.
      if (path.basename(atual.target).toLowerCase() !== path.basename(execPath).toLowerCase()) continue
      if (!estaDentro(caminhoReal(atual.target), antiga)) continue
      const icone = atual.icon && estaDentro(caminhoReal(atual.icon), antiga) ? { icon: execPath, iconIndex: 0 } : {}
      if (!shell.writeShortcutLink(atalho, 'update', { target: execPath, cwd: path.dirname(execPath), ...icone })) sobraram += 1
    }
  }
  return sobraram
}

/** "Iniciar com o Windows": mantém o nome e a escolha (ligado ou desligado no Gerenciador de Tarefas). */
function corrigirItemDeLogin({ app, antigos }) {
  for (const antigo of antigos) {
    for (const { name, scope, enabled } of app.getLoginItemSettings({ path: antigo }).launchItems ?? []) {
      if (scope === 'user') app.setLoginItemSettings({ openAtLogin: true, name, enabled })
    }
  }
}

/**
 * Na pasta nova, com a janela aberta: corrige o que ainda aponta para a antiga
 * e a apaga. O que falhar fica para a próxima abertura, com a antiga inteira.
 *
 * @param {object} options
 * @param {typeof fs} options.fileSystem - `original-fs`: o `fs` do Electron
 *   trata o `app.asar` da pasta antiga como pasta e não consegue apagá-lo.
 * @returns {Promise<'nada' | 'atalho-preso' | 'em-uso' | 'mantida' | 'apagada'>}
 */
async function concluirMudancaDePasta({
  app,
  shell,
  fileSystem,
  execPath = process.execPath,
  pastas = pastasDeAtalho(app),
  temporarias,
  esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const registrada = app.isPackaged ? lerBilhete(execPath, BILHETE_NA_NOVA) : null
  if (!registrada || !fs.existsSync(registrada)) return 'nada'
  const antiga = caminhoReal(registrada)
  if (estaDentro(caminhoReal(execPath), antiga)) return 'nada'

  // O assistente do electron-builder põe `\Felixo AI Core` numa pasta sem esse
  // nome: o exe antigo pode estar nela ou na subpasta.
  const exe = path.basename(execPath)
  const antigos = [registrada, antiga].flatMap((pasta) => [path.join(pasta, exe), path.join(pasta, path.parse(exe).name, exe)])
  corrigirItemDeLogin({ app, antigos: new Set(antigos) })
  const alvo = pastaParaApagar(antiga, temporarias)
  if (corrigirAtalhos({ antiga: alvo ?? antiga, execPath, pastas, shell }) > 0) return 'atalho-preso'
  if (!alvo) return 'mantida'
  // O exe primeiro: o Windows recusa apagar um programa em execução, então a
  // recusa prova que alguém ainda usa a pasta, e nada mais nela é tocado.
  for (let tentativa = 1; ; tentativa += 1) {
    try {
      for (const antigo of antigos) await fileSystem.promises.rm(antigo, { force: true })
      await fileSystem.promises.rm(alvo, { recursive: true, force: true })
      return 'apagada'
    } catch {
      if (tentativa === TENTATIVAS_DE_APAGAR) return 'em-uso'
      await esperar(ESPERA_ENTRE_TENTATIVAS_MS)
    }
  }
}

module.exports = {
  BILHETE_NA_ANTIGA,
  BILHETE_NA_NOVA,
  abrirInstalacaoNova,
  concluirMudancaDePasta,
  pastaParaApagar,
}
