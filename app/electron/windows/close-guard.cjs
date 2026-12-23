/**
 * @module close-guard
 * Pergunta antes de fechar a janela quando há agente rodando.
 *
 * Tirar o ⌘+W do menu resolve o acidente mais comum, mas não o único: o botão
 * de fechar da janela, o ⌘+Q e um atalho do sistema continuam existindo. Esta
 * guarda é a segunda camada — e é a que protege o que realmente se perde.
 *
 * O que se perde não é "uma aba": os terminais com agente morrem junto com a
 * janela, e sem a janela o app encerra, também no macOS (`app-lifecycle.cjs`).
 *
 * O incômodo relatado nunca foi "o app fecha". Foi "o app fecha SEM PERGUNTAR".
 * Por isso aqui não se impede o fechamento — se confirma.
 */

const { appText } = require('../core/app-locale.cjs')

/**
 * O fechamento pode seguir direto?
 *
 * Função pura, separada do efeito de propósito: a decisão é o que precisa ser
 * verificável sem Electron, diálogo ou janela de verdade.
 *
 * @param {object} params
 * @param {number} params.sessoesVivas
 * @param {boolean} [params.jaConfirmado] - A pessoa já disse que quer fechar.
 * @returns {'fechar' | 'perguntar'}
 */
function decidirFechamento({ sessoesVivas, jaConfirmado = false }) {
  if (jaConfirmado) {
    return 'fechar'
  }

  return Number(sessoesVivas) > 0 ? 'perguntar' : 'fechar'
}

/**
 * Texto da pergunta.
 *
 * Diz QUANTOS agentes serão encerrados. "Tem certeza?" sem número é a pergunta
 * que a pessoa clica no automático; com número ela para e lê.
 *
 * @param {number} sessoesVivas
 * @returns {{ titulo: string, mensagem: string, detalhe: string, botoes: string[] }}
 */
function montarPergunta(sessoesVivas, { comBandeja = false } = {}) {
  const plural = sessoesVivas === 1 ? appText('1 terminal ativo', '1 active terminal') : appText(`${sessoesVivas} terminais ativos`, `${sessoesVivas} active terminals`)

  return {
    ...(comBandeja
      ? {
          titulo: appText('Sair do Felixo AI Core?', 'Quit Felixo AI Core?'),
          mensagem: appText(`Você tem ${plural}.`, `You have ${plural}.`),
          detalhe:
            appText('Sair encerra os agentes em execução e o trabalho em andamento neles se perde. Para mantê-los rodando, feche só a janela: o app fica na bandeja.', 'Quitting stops the running agents and their work in progress is lost. To keep them running, just close the window: the app stays in the tray.'),
          botoes: [appText('Cancelar', 'Cancel'), appText('Sair e encerrar os agentes', 'Quit and stop the agents')],
        }
      : {
          titulo: appText('Fechar o Felixo AI Core?', 'Close Felixo AI Core?'),
          mensagem: appText(`Você tem ${plural}.`, `You have ${plural}.`),
          detalhe:
            appText('Fechar encerra o app e os agentes em execução, e o trabalho em andamento neles se perde.', 'Closing quits the app and stops the running agents, and their work in progress is lost.'),
          botoes: [appText('Cancelar', 'Cancel'), appText('Fechar mesmo assim', 'Close anyway')],
        }),
  }
}

const INDICE_CANCELAR = 0
const INDICE_FECHAR = 1

/**
 * Instalar a atualização também encerra os agentes. Pergunta ANTES de o instalador começar: depois
 * disso é ele quem fecha o app, e a guarda da janela perguntaria tarde demais.
 *
 * @param {{ sessoesVivas: number, perguntar: (pergunta: object) => Promise<number> }} params
 * @returns {Promise<boolean>} Se pode instalar.
 */
async function confirmarAtualizacao({ sessoesVivas, perguntar, continuaSozinho = false }) {
  if (sessoesVivas <= 0) return true
  const resposta = await perguntar({
    titulo: appText('Reiniciar para atualizar?', 'Restart to update?'),
    mensagem: montarPergunta(sessoesVivas).mensagem,
    detalhe: continuaSozinho
      ? appText('Atualizar fecha o app e interrompe os agentes em execução. Ao abrir, o app retoma cada conversa e manda quem estava trabalhando continuar. A atualização já baixada espera: dá para reiniciar depois.', 'Updating closes the app and interrupts the running agents. When it opens, the app resumes each conversation and tells the ones that were working to continue. The downloaded update waits: you can restart later.')
      : appText('Atualizar fecha o app e encerra os agentes em execução, e o trabalho em andamento neles se perde. A atualização já baixada espera: dá para reiniciar depois.', 'Updating closes the app and stops the running agents, and their work in progress is lost. The downloaded update waits: you can restart later.'),
    botoes: [appText('Cancelar', 'Cancel'), appText('Reiniciar e atualizar', 'Restart and update')],
  })
  return resposta === INDICE_FECHAR
}

/**
 * Liga a guarda numa janela.
 *
 * @param {import('electron').BrowserWindow} browserWindow
 * @param {object} deps
 * @param {() => number} deps.contarSessoesVivas
 * @param {(pergunta: object) => Promise<number>} deps.perguntar - Devolve o índice do botão.
 * @param {(evento: { preventDefault: () => void }) => boolean} [deps.interceptar] - Roda antes de tudo; se
 *   devolver true, o fechamento já foi tratado (a bandeja escondeu a janela) e a guarda não pergunta.
 * @param {() => void} [deps.aoCancelar] - A pessoa escolheu Cancelar.
 * @param {() => void} [deps.fechar] - Retoma o fechamento confirmado; sem ele, só fecha a janela.
 * @param {boolean | (() => boolean)} [deps.comBandeja] - O X esconde o app na bandeja: o texto fala em Sair, não em fechar
 *   a janela. Função quando a escolha pode mudar com o app aberto ("Ao fechar a janela", nas Configurações).
 * @param {() => boolean} [deps.saindo] - O app está saindo (`before-quit`).
 * @param {(segurar: () => boolean) => void} [deps.segurarOutras] - Recebe a condição que segura o fechamento das outras
 *   janelas: ao sair, o Electron fecha todas, mesmo com esta segurada para perguntar (no macOS, até antes dela).
 * @returns {() => void} Desliga a guarda.
 */
function registrarGuardaDeFechamento(browserWindow, { contarSessoesVivas, perguntar, interceptar, aoCancelar, fechar = () => browserWindow.close(), comBandeja = false, saindo = () => false, segurarOutras }) {
  // Uma vez confirmado, o segundo `close()` precisa passar reto — senão a
  // guarda pergunta de novo sobre a resposta que a pessoa acabou de dar.
  let confirmado = false
  let perguntando = false
  const decidir = () => decidirFechamento({ sessoesVivas: Number(contarSessoesVivas?.() ?? 0), jaConfirmado: confirmado })

  segurarOutras?.(() => saindo() && decidir() === 'perguntar')

  const aoFechar = (evento) => {
    // A bandeja trata o X antes: esconde a janela e os agentes seguem, sem perguntar.
    if (interceptar?.(evento)) {
      return
    }

    if (decidir() === 'fechar') {
      return
    }

    evento.preventDefault()

    // Fechar repetido enquanto o diálogo está aberto não deve empilhar diálogos.
    if (perguntando) {
      return
    }

    perguntando = true

    const sessoesVivas = Number(contarSessoesVivas())
    const bandeja = typeof comBandeja === 'function' ? Boolean(comBandeja()) : comBandeja
    // O "Sair" da bandeja chega com a janela escondida, e a pergunta é modal dela: nascia atrás das outras janelas.
    if (bandeja) {
      if (browserWindow.isMinimized?.()) browserWindow.restore()
      browserWindow.show?.()
    }
    Promise.resolve(perguntar(montarPergunta(sessoesVivas, { comBandeja: bandeja })))
      .then((escolha) => {
        if (escolha === INDICE_FECHAR) {
          confirmado = true
          fechar()
        } else {
          aoCancelar?.()
        }
      })
      .catch(() => {
        // Diálogo falhou: não fechar. Perder trabalho por causa de um erro de
        // interface seria o pior desfecho possível aqui.
      })
      .finally(() => {
        perguntando = false
      })
  }

  browserWindow.on('close', aoFechar)

  return () => browserWindow.removeListener('close', aoFechar)
}

module.exports = {
  INDICE_CANCELAR,
  INDICE_FECHAR,
  confirmarAtualizacao,
  decidirFechamento,
  montarPergunta,
  registrarGuardaDeFechamento,
}
