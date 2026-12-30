/**
 * @module app-menu
 * Menu de aplicação próprio — existe para TIRAR um atalho, não para adicionar.
 *
 * O app nunca definiu menu. Sem menu próprio, vale o menu padrão do Electron,
 * que no macOS entrega `Close Window` com o acelerador ⌘+W de graça. Ninguém
 * escolheu esse atalho; ele veio junto. E no Mac a tecla ⌘ fica fisicamente
 * onde no Windows fica o Alt, então quem alterna entre os dois sistemas acerta
 * ⌘+W sem querer — fechando a janela e levando os terminais junto.
 *
 * ATENÇÃO ao mexer aqui: no macOS, ⌘+C, ⌘+V, ⌘+A e ⌘+Z vêm DO MENU, não do
 * sistema. Um menu sem os *roles* de edição deixa o app sem copiar e colar —
 * troca um incômodo por um pior. É por isso que este arquivo repõe cada role
 * em vez de simplesmente apagar o menu.
 *
 * O que muda em relação ao padrão: o item de fechar janela continua existindo
 * (dá para fechar de propósito, pelo menu), mas SEM acelerador. Fechar passa a
 * exigir intenção.
 *
 * O menu também é onde uma função que só tinha atalho fica À VISTA. O zoom da
 * janela (Ctrl/Cmd + = - 0) não aparecia em lugar nenhum: quem apertasse Ctrl+-
 * sem querer encolhia o app sem ter como descobrir o Ctrl+0. Os itens de zoom de
 * "Exibir" mostram o atalho e fazem a mesma coisa que ele — sem criar um segundo
 * caminho de teclado (ver `itemDeZoom`).
 */

const { appText } = require('../core/app-locale.cjs')
const { applyZoomAction } = require('../services/window-zoom-shortcuts.cjs')
const { DEFAULT_THEME_ACCELERATOR, resetToDefaultTheme } = require('./default-theme.cjs')

/**
 * Item de menu que aplica uma ação de zoom na janela focada.
 *
 * Por que não os roles `zoomIn`/`zoomOut`/`resetZoom`: eles somam 0,5 ao zoom sem
 * teto nem piso e agem no webContents focado — que pode ser um `<webview>` do
 * canvas, não a janela. Chamar `applyZoomAction` garante o mesmo passo e o mesmo
 * limite de ±3 do atalho de teclado.
 *
 * Por que `registerAccelerator: false`: a tecla já é tratada pelo
 * `before-input-event` de `window-zoom-shortcuts.cjs`, que cobre '=' e '+' dos
 * vários layouts. O acelerador aqui é só para EXIBIR o atalho. No macOS a opção
 * não existe, mas o `preventDefault` daquele handler já impede o menu de
 * disparar junto.
 *
 * A janela vem do segundo argumento do `click` (a janela focada, como em
 * `fecharJanela`), e não de `BrowserWindow.getFocusedWindow()`: assim este
 * arquivo continua sem depender do módulo `electron` e o teste roda em Node puro.
 *
 * @param {string} label
 * @param {'in'|'out'|'reset'} acao
 * @param {string} acelerador
 * @returns {object}
 */
function itemDeZoom(label, acao, acelerador) {
  return {
    label,
    accelerator: acelerador,
    registerAccelerator: false,
    click: (_item, janela) => {
      // Sem janela focada, ou numa janela sem página (BaseWindow), não há o
      // que ampliar.
      if (janela?.webContents) {
        applyZoomAction(janela.webContents, acao)
      }
    },
  }
}

/**
 * Monta o template do menu para uma plataforma.
 *
 * Recebe a plataforma em vez de ler `process.platform` para o teste conseguir
 * exercitar o menu do macOS rodando em Linux — que é exatamente a situação em
 * que este arquivo foi escrito.
 *
 * @param {object} [options]
 * @param {string} [options.plataforma] - 'darwin', 'win32', 'linux'.
 * @param {string} [options.nomeDoApp]
 * @returns {Array<object>}
 */
function construirTemplateDoMenu({ plataforma = process.platform, nomeDoApp = 'Felixo AI Core' } = {}) {
  const ehMac = plataforma === 'darwin'

  /**
   * Fechar janela sem acelerador.
   *
   * `role: 'close'` traria ⌘+W/Ctrl+W embutido, então o item é declarado à mão.
   * `accelerator: undefined` não basta em todos os casos — o role é que carrega
   * o atalho, e por isso ele não é usado aqui.
   */
  const fecharJanela = {
    label: appText('Fechar janela', 'Close window'),
    click: (_item, janela) => janela?.close(),
  }

  const menuDeJanela = {
    label: appText('Janela', 'Window'),
    submenu: [
      { role: 'minimize', label: appText('Minimizar', 'Minimize') },
      ...(ehMac
        ? [
            { role: 'zoom', label: 'Zoom' },
            { type: 'separator' },
            { role: 'front', label: appText('Trazer tudo para a frente', 'Bring all to front') },
            { type: 'separator' },
          ]
        : [{ type: 'separator' }]),
      fecharJanela,
    ],
  }

  const menuDeEdicao = {
    label: appText('Editar', 'Edit'),
    submenu: [
      { role: 'undo', label: appText('Desfazer', 'Undo') },
      { role: 'redo', label: appText('Refazer', 'Redo') },
      { type: 'separator' },
      { role: 'cut', label: appText('Recortar', 'Cut') },
      { role: 'copy', label: appText('Copiar', 'Copy') },
      { role: 'paste', label: appText('Colar', 'Paste') },
      ...(ehMac ? [{ role: 'pasteAndMatchStyle', label: appText('Colar e igualar estilo', 'Paste and match style') }] : []),
      { role: 'delete', label: appText('Excluir', 'Delete') },
      { role: 'selectAll', label: appText('Selecionar tudo', 'Select all') },
    ],
  }

  const menuDeVisualizacao = {
    label: appText('Exibir', 'View'),
    submenu: [
      { role: 'reload', label: appText('Recarregar', 'Reload') },
      { role: 'forceReload', label: appText('Recarregar ignorando cache', 'Force reload') },
      { role: 'toggleDevTools', label: appText('Ferramentas de desenvolvedor', 'Developer tools') },
      { type: 'separator' },
      {
        label: appText('Voltar ao tema padrão', 'Reset to default theme'),
        accelerator: DEFAULT_THEME_ACCELERATOR,
        registerAccelerator: false,
        click: () => resetToDefaultTheme(),
      },
      { type: 'separator' },
      itemDeZoom(appText('Aumentar zoom', 'Zoom in'), 'in', 'CmdOrCtrl+Plus'),
      itemDeZoom(appText('Diminuir zoom', 'Zoom out'), 'out', 'CmdOrCtrl+-'),
      itemDeZoom(appText('Tamanho real', 'Actual size'), 'reset', 'CmdOrCtrl+0'),
      { type: 'separator' },
      { role: 'togglefullscreen', label: appText('Tela cheia', 'Full screen') },
    ],
  }

  // O menu do aplicativo (macOS) mantém ⌘+Q: sair é uma decisão deliberada e
  // continua disponível. O que esta mudança combate é o fechamento ACIDENTAL.
  const menuDoApp = {
    label: nomeDoApp,
    submenu: [
      { role: 'about', label: appText(`Sobre o ${nomeDoApp}`, `About ${nomeDoApp}`) },
      { type: 'separator' },
      { role: 'services', label: appText('Serviços', 'Services') },
      { type: 'separator' },
      { role: 'hide', label: appText(`Ocultar ${nomeDoApp}`, `Hide ${nomeDoApp}`) },
      { role: 'hideOthers', label: appText('Ocultar outros', 'Hide others') },
      { role: 'unhide', label: appText('Mostrar tudo', 'Show all') },
      { type: 'separator' },
      { role: 'quit', label: appText(`Sair do ${nomeDoApp}`, `Quit ${nomeDoApp}`) },
    ],
  }

  return [
    ...(ehMac ? [menuDoApp] : []),
    menuDeEdicao,
    menuDeVisualizacao,
    menuDeJanela,
  ]
}

/**
 * Existe algum item do menu com este acelerador?
 *
 * Usada pelos testes para provar que ⌘+W não fecha janela — a asserção que
 * trava a regressão. Percorre submenu recursivamente porque o item pode estar
 * em qualquer nível.
 *
 * @param {Array<object>} template
 * @param {string} acelerador
 * @returns {boolean}
 */
function temAcelerador(template, acelerador) {
  const alvo = String(acelerador).toLowerCase()

  const percorrer = (itens) =>
    (itens ?? []).some((item) => {
      if (String(item.accelerator ?? '').toLowerCase() === alvo) {
        return true
      }

      return percorrer(item.submenu)
    })

  return percorrer(template)
}

/**
 * Instala o menu no app.
 *
 * @param {object} deps
 * @param {{ buildFromTemplate: Function, setApplicationMenu: Function }} deps.Menu
 * @param {string} [deps.plataforma]
 * @param {string} [deps.nomeDoApp]
 * @returns {Array<object>} O template aplicado, para inspeção em teste.
 */
function instalarMenuDoApp({ Menu, plataforma, nomeDoApp } = {}) {
  const template = construirTemplateDoMenu({ plataforma, nomeDoApp })
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  return template
}

module.exports = {
  construirTemplateDoMenu,
  instalarMenuDoApp,
  temAcelerador,
}
