'use strict'

/**
 * @module tray-controller
 * Fechar a janela (o X) esconde o app na bandeja e NÃO encerra os agentes: a
 * única coisa que encerra um agente é excluí-lo do canvas, ou o "Sair" confirmado.
 * Quem pergunta "encerrar N agentes?" no Sair é a guarda de fechamento
 * (`close-guard.cjs`), que já diz quantos terminais vivos serão perdidos.
 * A pessoa pode trocar isso em Configurações → Geral ("Ao fechar a janela:
 * encerrar"): aí o X cai direto na guarda, como numa instalação sem bandeja.
 *
 * Só no Windows e no Linux: no macOS fechar a janela encerra o app e os agentes.
 * No GNOME sem a extensão de ícones também não se esconde: o ícone não apareceria (`trayIconVisible`).
 * Também fora do modo de desenvolvimento, do release smoke e da automação
 * (`felixo devtools`): ali o fechamento precisa encerrar o processo, senão o
 * Vite e a porta ficam órfãos e o smoke nunca termina. Só o teste da própria
 * bandeja liga isto na automação, com `FELIXO_DEVTOOLS_TRAY=1` e porta válida.
 *
 * O módulo não importa `electron`: tudo que toca a plataforma entra por
 * parâmetro, e o teste usa um app e uma bandeja falsos.
 */

const { appText } = require('../core/app-locale.cjs')
/**
 * A bandeja vale neste processo?
 *
 * @param {object} params
 * @param {string} params.platformName
 * @param {boolean} params.isDevelopment
 * @param {boolean} params.isReleaseSmoke
 * @param {number} [params.devtoolsPort] - Porta do `felixo devtools`, se este for um processo de automação.
 * @param {NodeJS.ProcessEnv} [params.env]
 * @returns {boolean}
 */
function trayEnabled({ platformName, isDevelopment, isReleaseSmoke, devtoolsPort, env = {} }) {
  if (platformName === 'darwin' || isReleaseSmoke) return false
  const automation = Number.isInteger(devtoolsPort) && devtoolsPort > 0 && devtoolsPort <= 65535
  if (automation) return env.FELIXO_DEVTOOLS_TRAY === '1'
  return !isDevelopment
}

/**
 * O ícone vai aparecer na tela? O GNOME não tem bandeja própria: sem a extensão de ícones ninguém atende em
 * `org.kde.StatusNotifierWatcher`, o ícone não é desenhado e a janela escondida não teria por onde voltar.
 * Nos outros ambientes, e quando o D-Bus não responde, vale a bandeja.
 *
 * @param {object} params
 * @param {string} params.platformName
 * @param {NodeJS.ProcessEnv} [params.env]
 * @param {typeof import('node:child_process').execFileSync} params.execFileSync
 * @returns {boolean}
 */
function trayIconVisible({ platformName, env = {}, execFileSync }) {
  // O Electron pode reescrever XDG_CURRENT_DESKTOP no Linux; aí o da sessão fica em ORIGINAL_XDG_CURRENT_DESKTOP.
  const ambiente = env.ORIGINAL_XDG_CURRENT_DESKTOP || env.XDG_CURRENT_DESKTOP || ''
  if (platformName !== 'linux' || !/(^|:)gnome(:|$)/i.test(ambiente)) return true
  try {
    const resposta = execFileSync(
      'dbus-send',
      ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.NameHasOwner', 'string:org.kde.StatusNotifierWatcher'],
      { encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    return !/boolean false/.test(resposta)
  } catch {
    return true
  }
}

/** O texto da dica da bandeja: diz quantos agentes seguem rodando. */
function trayTooltip(appName, sessoesVivas) {
  if (!(sessoesVivas > 0)) return appName
  return `${appName} — ${sessoesVivas === 1 ? appText('1 agente rodando', '1 agent running') : appText(`${sessoesVivas} agentes rodando`, `${sessoesVivas} agents running`)}`
}

/**
 * @param {object} deps
 * @param {boolean} deps.enabled
 * @param {{ on: Function, quit: Function }} deps.app
 * @param {new (image: unknown) => { setToolTip: Function, setContextMenu: Function, on: Function, destroy: Function }} deps.Tray
 * @param {{ buildFromTemplate: Function }} deps.Menu
 * @param {{ createFromPath: Function }} deps.nativeImage
 * @param {string} deps.iconPath
 * @param {() => import('electron').BrowserWindow | null | undefined} deps.getMainWindow
 * @param {() => number} [deps.contarSessoesVivas]
 * @param {() => 'tray' | 'quit'} [deps.getCloseBehavior] - A escolha "Ao fechar a janela" (`close-behavior.cjs`), lida a cada X.
 * @param {() => boolean} [deps.iconeVisivel] - O sistema tem onde desenhar o ícone agora? (`trayIconVisible`)
 * @param {string} [deps.appName]
 */
function createTrayController({
  enabled,
  app,
  Tray,
  Menu,
  nativeImage,
  iconPath,
  getMainWindow,
  contarSessoesVivas,
  getCloseBehavior = () => 'tray',
  iconeVisivel = () => true,
  appName = 'Felixo AI Core',
}) {
  let tray = null
  // Verdadeiro enquanto o app está saindo de verdade (Sair, Ctrl+Q, atualização): aí o X não esconde.
  let saindo = false

  const janela = () => {
    const win = getMainWindow?.()
    return win && !win.isDestroyed?.() ? win : null
  }

  function abrir() {
    const win = janela()
    if (!win) return
    if (win.isMinimized?.()) win.restore()
    win.show()
    win.focus()
  }

  function sair() {
    saindo = true
    app.quit()
  }

  function garantirBandeja() {
    if (tray) return
    tray = new Tray(nativeImage.createFromPath(iconPath))
    montarMenu()
    tray.on('click', abrir)
  }

  function montarMenu() {
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: appText(`Abrir o ${appName}`, `Open ${appName}`), click: abrir },
        { type: 'separator' },
        { label: appText('Sair', 'Quit'), click: sair },
      ]),
    )
  }

  function atualizarDica() {
    tray?.setToolTip(trayTooltip(appName, Number(contarSessoesVivas?.() ?? 0)))
  }

  if (enabled) {
    // Qualquer saída real (menu, Ctrl+Q, instalar atualização) passa por aqui antes de fechar as janelas.
    app.on('before-quit', () => {
      saindo = true
    })
    app.on('will-quit', () => {
      tray?.destroy()
      tray = null
    })
  }

  // Há bandeja e o ícone aparece: perguntado a cada vez, porque a extensão do GNOME liga e desliga com o app aberto.
  const disponivel = () => Boolean(enabled) && iconeVisivel()

  // "Ao fechar a janela: encerrar" (Configurações → Geral) desliga o esconder; o X cai na guarda de fechamento.
  const escondeAoFechar = () => getCloseBehavior() !== 'quit' && disponivel()

  return {
    /**
     * Chamado no `close` da janela principal, antes da guarda de fechamento.
     * Devolve true quando escondeu a janela em vez de fechar: a guarda não pergunta.
     */
    interceptar(evento) {
      if (!escondeAoFechar() || saindo) return false
      const win = janela()
      if (!win) return false
      evento.preventDefault()
      win.hide()
      garantirBandeja()
      atualizarDica()
      return true
    },
    /** A pessoa cancelou o "Fechar mesmo assim?" do Sair: o app segue, e o X volta a esconder. */
    aoCancelarSaida() {
      saindo = false
    },
    disponivel,
    escondeAoFechar,
    abrir,
    sair,
    existe: () => tray !== null,
    /** O idioma do app mudou: o menu e a dica são refeitos. */
    refazerTextos() {
      montarMenu()
      if (tray) atualizarDica()
    },
  }
}

module.exports = { createTrayController, trayEnabled, trayIconVisible, trayTooltip }
