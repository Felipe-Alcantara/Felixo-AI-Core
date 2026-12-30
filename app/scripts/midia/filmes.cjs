'use strict'

/**
 * O que cada filme mostra. Um plano é um pedaço de uma cena gravada (`trechos: [[de, até, velocidade]]`, em segundos da
 * cena) ou uma foto dela, com a câmera (`[segundo do plano, x, y, zoom]`, em px do app de 1600x900) e a fala.
 *
 * A fala em português é o roteiro da narração, e a inglesa é a legenda. `voz` diz de onde até onde a fala está na tomada
 * da narração, e `em`, o segundo do plano em que ela começa (ver `docs/divulgacao/ROTEIRO-DEMONSTRACAO.md`).
 */

const path = require('node:path')
const { pathToFileURL } = require('node:url')

const APP_DIR = path.resolve(__dirname, '..', '..')
const url = (...partes) => pathToFileURL(path.join(APP_DIR, ...partes)).href
const FONTE = url('src', 'features', 'shared', 'brand', 'fonts', 'space-grotesk-latin.woff2')
const MASCOTE = url('public', 'brand', 'logos', 'png', 'felixo-symbol-white-1024.png')

const CHEIA = { width: 1920, height: 1080 }
const FUNDO = 'background:radial-gradient(62% 90% at 4% -12%,rgb(126 34 206/.46),transparent 70%),radial-gradient(56% 86% at 102% 110%,rgb(37 99 235/.32),transparent 72%),#09090b'
/** Segura um instante da cena parado por `dura` segundos. */
const segura = (instante, dura) => [instante, instante + 0.04, 0.04 / dura]

const TAGLINE = '<span class="antes" style="color:#a1a1ad">Pare de trocar de IA.</span><br><span class="depois">Comece a orquestrar.</span>'
/**
 * Fecho de tudo que tem cartela: as telas são reais, o que os agentes respondem é roteiro. `onde` é o endereço, e
 * `sistemas`, onde o app roda, para o filme que tem tempo de mostrar.
 */
const FIM = (escala, onde = '<br>aicore.felixo.com.br', sistemas = '') => `<div class="fim" style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;text-align:center">
  <img src="${MASCOTE}" style="width:${170 * escala}px;margin-bottom:${34 * escala}px" alt="">
  <div style="font-weight:600;font-size:${84 * escala}px;line-height:1.04;letter-spacing:-.042em">${TAGLINE}</div>
  <div class="onde" style="margin-top:${42 * escala}px;font-weight:500;font-size:${30 * escala}px;letter-spacing:-.01em;color:#d6d6de;line-height:1.5">Felixo AI Core · grátis e de código aberto${onde}${sistemas && `<br>${sistemas}`}</div>
  <div class="aviso" style="margin-top:${40 * escala}px;font-size:${20 * escala}px;color:#8d8d98">Telas do app real, com um projeto fictício e respostas de exemplo.</div></div>`

// --- Demonstração (cerca de 2 min), narrada --------------------------------------------------------------------------

/** Animação de cartela: `passos` é `[segundo, declarações]`, e quem a adianta é o `--t` que a montagem escreve. */
const animar = (seletor, nome, dura, passos) => `@keyframes ${nome}{${passos.map(([s, css]) => `${((s / dura) * 100).toFixed(3)}%{animation-timing-function:cubic-bezier(.65,0,.35,1);${css}}`).join('')}}
  ${seletor}{animation:${nome} ${dura}s linear both paused;animation-delay:calc(var(--t,0)*-1s)}`

const ABERTURA_S = 8.1
const FRASE = 'Abrimos sábado, às 9h.'
/**
 * O problema, antes da solução: a mesma frase copiada à mão de uma janela para a outra. No fim, as três viram a coluna
 * de agentes do canvas, na posição em que os blocos estão no começo do plano seguinte. Só nomes, sem marca de terceiros.
 */
const ABERTURA = `${['Claude', 'Codex', 'Gemini'].map((nome, i) => `<div class="solta" id="solta${i}"><b>${nome}</b><div><u style="width:78%"></u><u style="width:56%"></u><p><span>${FRASE}</span></p><u style="width:68%"></u><u style="width:42%"></u></div></div>`).join('')}
  <div id="mao"><span>${FRASE}</span><svg width="56" height="56" viewBox="0 0 24 24"><path d="M5 2l14 11-6.5.9L9.6 20z" fill="#fff" stroke="#09090b" stroke-width="1.4" stroke-linejoin="round"/></svg></div>`
/** Canto de cada janela solta, o segundo em que a voz diz o nome dela e o topo do bloco que ela vira. */
const SOLTAS = [[130, 72, 1, 203], [680, 474, 1.75, 616], [1230, 106, 2.5, 411]]
const CSS_ABERTURA = `.solta{position:absolute;overflow:hidden;border:2px solid rgb(255 255 255/.16);border-radius:18px;background:#121217;box-shadow:0 30px 80px rgb(0 0 0/.5)}
  .solta b{display:flex;align-items:center;height:64px;padding:0 28px;font-weight:600;font-size:31px;letter-spacing:-.02em;border-bottom:1px solid rgb(255 255 255/.1);background:#1b1b22}
  .solta div{width:560px;padding:34px 32px}.solta u{display:block;height:15px;margin-bottom:22px;border-radius:8px;background:rgb(255 255 255/.13)}
  .solta p{margin:6px 0 28px;font-weight:500;font-size:37px;letter-spacing:-.015em}.solta span,#mao span{padding:5px 10px;margin-left:-10px;border-radius:8px}
  .solta span{background:linear-gradient(#7e22ce,#7e22ce) no-repeat 0 0/0 100%}
  #mao{position:absolute;left:0;top:0}#mao svg{display:block}#mao span{position:absolute;left:52px;top:42px;white-space:nowrap;font-weight:500;font-size:32px;background:#7e22ce;box-shadow:0 12px 30px rgb(0 0 0/.5)}
  ${SOLTAS.map(([x, y, nome, topo], i) => animar(`#solta${i}`, `solta${i}`, ABERTURA_S, [
    [0, `left:${x}px;top:${y}px;width:560px;height:390px;opacity:.38`], [nome - 0.15, `left:${x}px;top:${y}px;width:560px;height:390px;opacity:.38`],
    [nome + 0.3, `left:${x}px;top:${y}px;width:560px;height:390px;opacity:1;border-color:rgb(255 255 255/.16)`], [7.1, `left:${x}px;top:${y}px;width:560px;height:390px;opacity:1;border-color:rgb(255 255 255/.16)`],
    [7.85, `left:844px;top:${topo}px;width:343px;height:179px;opacity:1;border-color:#a855f7`], [ABERTURA_S, `left:844px;top:${topo}px;width:343px;height:179px;opacity:1;border-color:#a855f7`],
  ])).join('')}
  ${animar('.solta div', 'recheio', ABERTURA_S, [[0, 'opacity:1'], [7.1, 'opacity:1'], [7.5, 'opacity:0'], [ABERTURA_S, 'opacity:0']])}
  ${animar('#solta0 span', 'marca0', ABERTURA_S, [[0, 'background-size:0 100%'], [3.5, 'background-size:0 100%'], [3.95, 'background-size:100% 100%'], [4.8, 'background-size:100% 100%'], [5, 'background-size:0 100%'], [ABERTURA_S, 'background-size:0 100%']])}
  ${animar('#solta1 span', 'marca1', ABERTURA_S, [[0, 'opacity:0;background-size:0 100%'], [4.8, 'opacity:0;background-size:0 100%'], [4.9, 'opacity:1;background-size:0 100%'], [5.15, 'opacity:1;background-size:0 100%'], [5.55, 'opacity:1;background-size:100% 100%'], [6.45, 'opacity:1;background-size:100% 100%'], [6.6, 'opacity:1;background-size:0 100%'], [ABERTURA_S, 'opacity:1;background-size:0 100%']])}
  ${animar('#solta2 span', 'marca2', ABERTURA_S, [[0, 'opacity:0'], [6.42, 'opacity:0'], [6.52, 'opacity:1'], [ABERTURA_S, 'opacity:1']])}
  ${animar('#mao', 'mao', ABERTURA_S, [[0, 'opacity:0;transform:translate(960px,860px)'], [2.7, 'opacity:0;transform:translate(960px,860px)'], [3.45, 'opacity:1;transform:translate(160px,272px)'], [3.95, 'opacity:1;transform:translate(524px,272px)'], [4.8, 'opacity:1;transform:translate(716px,674px)'], [5.1, 'opacity:1;transform:translate(716px,674px)'], [5.55, 'opacity:1;transform:translate(1074px,674px)'], [6.42, 'opacity:1;transform:translate(1266px,306px)'], [6.6, 'opacity:1;transform:translate(1266px,306px)'], [7.2, 'opacity:0;transform:translate(1000px,420px)'], [ABERTURA_S, 'opacity:0;transform:translate(1000px,420px)']])}
  ${animar('#mao span', 'carga', ABERTURA_S, [[0, 'opacity:0'], [3.95, 'opacity:0'], [4.05, 'opacity:1'], [4.8, 'opacity:1'], [4.88, 'opacity:0'], [5.55, 'opacity:0'], [5.65, 'opacity:1'], [6.42, 'opacity:1'], [6.5, 'opacity:0'], [ABERTURA_S, 'opacity:0']])}`

const FIM_S = 9.8
/** Cada parte do fecho entra quando a voz chega nela. */
const CSS_FIM = [['.fim img', 0], ['.fim .antes', 0.25], ['.fim .depois', 2], ['.fim .onde', 3.6], ['.fim .aviso', 3.9]]
  .map(([seletor, s], i) => animar(seletor, `fim${i}`, FIM_S, [[0, 'opacity:0'], [s, 'opacity:0'], [s + 0.45, 'opacity:1'], [FIM_S, 'opacity:1']])).join('')

const DEMONSTRACAO = {
  nome: 'demonstracao',
  tamanho: CHEIA,
  janela: { x: 148, y: 30, width: 1624, height: 913.5, raio: 18 },
  faixa: { y: 948, height: 128, letra: 36, margem: 190 },
  css: `body,.cartela{${FUNDO}}${CSS_ABERTURA}${CSS_FIM}.fim .onde{line-height:1.6!important}.fim .onde strong{font-size:54px;font-weight:600;letter-spacing:-.03em;color:#fff}.fim .aviso{font-size:24px!important;color:#a1a1ad!important}`,
  planos: [
    {
      cartela: ABERTURA, dura: ABERTURA_S,
      legenda: [
        { em: 0.3, voz: [0, 2.78], pt: 'Você usa Claude, Codex e Gemini.', en: 'You use Claude, Codex and Gemini.' },
        { em: 3.3, voz: [2.94, 7.44], pt: 'Cada um numa janela, e você no meio, copiando de um para o outro.', en: 'Each in its own window, and you in the middle, copying from one to the other.' },
      ],
    },
    {
      cena: 'agentes', trechos: [[0.6, 7.8]], camera: [[0, 800, 450, 1], [7, 855, 461, 1.45, 6.4]],
      legenda: [
        { em: 0.25, voz: [7.5, 10.72], pt: 'O Felixo AI Core põe todos na mesma tela.', en: 'Felixo AI Core puts them all on one screen.' },
        { em: 3.8, voz: [10.93, 14.05], pt: 'Cada um vira um bloco, e eles trabalham juntos.', en: 'Each one becomes a block, and they work together.' },
      ],
    },
    {
      cena: 'agentes', trechos: [segura(0.45, 8.1)], camera: [[0, 610, 274, 2.5], [4, 640, 285, 2.3, 4], [8.1, 790, 350, 1.75, 4.1]],
      legenda: [
        { em: 0.3, voz: [14.1, 17.35], pt: 'Neste exemplo, o trabalho é inaugurar um café.', en: 'In this example, the job is to open a café.' },
        { em: 3.95, voz: [17.67, 21.5], pt: 'O pedido fica numa nota, ligada a quem vai trabalhar nele.', en: 'The brief is a note, connected to whoever will work on it.' },
      ],
    },
    {
      // A câmera fica acima da linha "Modelo": sem a CLI instalada no runner, o app mostra ali o erro da consulta.
      cena: 'criar', trechos: [[0.3, 4.6, 0.95], [4.6, 8.1, 0.8]], camera: [[0, 340, 232, 2.3], [8.9, 330, 225, 2.5, 8.9]],
      legenda: [
        { em: 0.3, voz: [21.6, 25.2], pt: 'Para criar um agente, você escolhe a IA e a conta.', en: 'To create an agent, you pick the AI and the account.' },
        { em: 4.25, voz: [25.49, 30.05], pt: 'O app usa as contas que você já tem, e dá para ter mais de uma de cada.', en: 'The app uses the accounts you already have, and you can keep more than one of each.' },
      ],
    },
    {
      cena: 'agentes', trechos: [[0.9, 11.9, 0.97]], camera: [[0, 855, 262, 2.25], [2, 855, 262, 2.4, 2], [3, 855, 462, 2.4, 1], [4.8, 855, 655, 2.4, 1], [7.6, 855, 461, 1.45, 1.3], [11.3, 855, 461, 1.52, 3.6]],
      legenda: [
        { em: 0.3, voz: [30.08, 35.92], pt: 'Aqui, um agente monta o site, outro escreve os posts, e o terceiro confere os dois.', en: 'Here, one agent builds the site, another writes the posts, and the third checks both.' },
        { em: 6.55, voz: [36.22, 40.55], pt: 'Todos ao mesmo tempo, e o selo mostra quem ainda está trabalhando.', en: 'All at the same time, and the badge shows who is still working.' },
      ],
    },
    {
      // O corte de 3,88 para 4,3 pula o "Carregando prévia…", que a gravação em câmera lenta esticaria.
      cena: 'leitura', trechos: [[0.2, 1.4, 0.9], [1.4, 2.8, 0.35], [2.8, 3.88, 0.95], [4.3, 6.5, 0.455]], camera: [[0, 800, 450, 1.1], [2, 1179, 236, 1.9, 1.2], [11.3, 1219, 214, 2.1, 9]],
      legenda: [
        { em: 0.3, voz: [40.61, 43.95], pt: 'Por trás de cada agente, há um terminal de verdade.', en: 'Behind every agent there is a real terminal.' },
        { em: 3.95, voz: [44.3, 46.2], pt: 'Mas você não precisa ler terminal:', en: 'But you don’t have to read a terminal:' },
        { em: 6.05, voz: [46.49, 51.3], pt: 'a aba Leitura mostra a mesma resposta como texto, pronta para copiar.', en: 'the Reading tab shows the same answer as text, ready to copy.' },
      ],
    },
    {
      cena: 'pagina', trechos: [[0.5, 1.2, 0.5], [1.2, 3, 0.32], [3, 4, 0.8], [4, 5.4, 0.7]], camera: [[0, 800, 400, 1.2], [1.8, 800, 204, 2.2, 1.2], [7.6, 800, 204, 2.3, 5.6], [9, 943, 455, 1.55, 0.9], [10.2, 943, 455, 1.62, 1.2]],
      legenda: [
        { em: 0.3, voz: [51.38, 54.42], pt: 'Quando um agente quer abrir uma página, ele pede.', en: 'When an agent wants to open a page, it asks.' },
        { em: 3.65, voz: [54.67, 59.2], pt: 'Você escolhe: no navegador, dentro do app, ou em lugar nenhum.', en: 'You choose: in the browser, inside the app, or not at all.' },
      ],
    },
    {
      cena: 'imagem', trechos: [[0.9, 2, 0.8], [2, 3, 1.6], [3, 5.4, 1.8], [5.4, 6.3, 2.2], [6.3, 7.3, 0.24], [7.3, 8.2, 1.3], [8.2, 9.8, 2.4], [9.8, 11, 1.2], [11, 12.4, 1.3], [12.4, 13.3, 0.6]],
      camera: [[0, 500, 420, 1.3], [1.6, 330, 540, 1.9, 1.3], [5.2, 300, 592, 2.3, 1.5], [8.8, 290, 600, 2.5, 3.6], [10, 944, 560, 1.7, 1], [12.8, 944, 560, 1.8, 2.8]],
      legenda: [
        { em: 0.3, voz: [59.27, 60.5], pt: 'Falta o cartaz?', en: 'Need a poster?' },
        { em: 1.8, voz: [60.65, 64.2], pt: 'Descreva a imagem, confira o preço e confirme.', en: 'Describe the image, check the price and confirm.' },
        { em: 5.65, voz: [64.21, 67.48], pt: 'O custo sai dos créditos da sua conta no OpenRouter.', en: 'The cost comes out of the credits in your own OpenRouter account.' },
        { em: 9.6, voz: [67.74, 70.31], pt: 'E a imagem vira mais um bloco na tela.', en: 'And the image becomes one more block on the screen.' },
      ],
    },
    {
      cena: 'escrita', trechos: [[0.1, 0.6, 0.6], [0.6, 2.5, 0.39], [2.5, 3.8, 1.2], [3.8, 6.6, 1.1]], camera: [[0, 800, 450, 1.1], [1.6, 524, 228, 2.2, 1.3], [6.6, 524, 228, 2.3, 4.8], [8, 946, 600, 1.75, 1], [9.3, 946, 600, 1.82, 1.3]],
      legenda: [
        { em: 0.3, voz: [70.33, 73.4], pt: 'Para escrever numa nota, o agente também pede.', en: 'To write in a note, the agent asks too.' },
        { em: 3.7, voz: [73.73, 77.22], pt: 'Você lê o texto antes, e aceita ou recusa.', en: 'You read the text first, then accept or refuse it.' },
      ],
    },
    {
      cena: 'notion', trechos: [[0, 3.2, 0.75]], camera: [[0, 944, 440, 1.3], [4.2, 944, 440, 1.42, 4.2]],
      legenda: [{ em: 0.35, voz: [77.24, 80.38], pt: 'Suas tarefas do Notion também entram na tela.', en: 'Your Notion tasks join the screen too.' }],
    },
    {
      cena: 'aparencia', trechos: [[1.3, 3.3, 0.65]], camera: [[0, 800, 450, 1], [2.4, 800, 330, 1.45, 1.2]],
      legenda: [{ em: 0.35, voz: [80.4, 82.92], pt: 'E a cara do app é você quem escolhe:', en: 'And you choose how the app looks:' }],
    },
    // O app inteiro em cada estilo, na hora em que a voz diz o nome dele.
    {
      foto: 'canvas', dura: 0.95, camera: [[0, 800, 450, 1]],
      legenda: [{ em: 0.1, voz: [83.14, 86.8], pt: 'colorido, preto e branco, discreto ou clássico.', en: 'colorful, black and white, subtle or classic.' }],
    },
    { foto: 'canvas-preto-e-branco', dura: 1.3, camera: [[0, 800, 450, 1]] },
    { foto: 'canvas-discreto', dura: 0.85, camera: [[0, 800, 450, 1]] },
    { foto: 'canvas-classico', dura: 1.05, camera: [[0, 800, 450, 1]] },
    {
      foto: 'canvas', dura: 0.85, camera: [[0, 800, 450, 1]],
      legenda: [{ em: 0.05, voz: [87.05, 88.62], pt: 'No escuro ou no claro.', en: 'In dark or in light.' }],
    },
    { foto: 'canvas-claro', dura: 1.9, camera: [[0, 800, 450, 1], [1.9, 800, 450, 1.05, 1.9]] },
    {
      foto: 'canvas', dura: 6, camera: [[0, 1010, 350, 1.6], [5.6, 800, 450, 1, 5.6]],
      legenda: [{ em: 0.35, voz: [88.7, 93.96], pt: 'É grátis, de código aberto, e funciona no Windows, no Mac e no Linux.', en: 'It’s free, open source, and runs on Windows, Mac and Linux.' }],
    },
    {
      cartela: FIM(1, '<br><strong>aicore.felixo.com.br</strong>', 'Windows, macOS (chip Apple) e Linux'), dura: FIM_S,
      legenda: [
        { em: 0.35, voz: [94.02, 95.6], naTela: 'pt', pt: 'Pare de trocar de IA.', en: 'Stop switching AIs.' },
        { em: 2.1, voz: [95.78, 97.22], naTela: 'pt', pt: 'Comece a orquestrar.', en: 'Start orchestrating.' },
        { em: 3.8, voz: [97.48, 101.8], naTela: 'pt', pt: 'Baixe em aicore.felixo.com.br.', en: 'Download it at aicore.felixo.com.br.' },
      ],
    },
  ],
}

// --- Loop da landing (20 a 30 s), sem texto e sem áudio: termina no quadro em que começa ------------------------------

const LOOP = {
  nome: 'loop-landing',
  tamanho: CHEIA,
  janela: { x: 0, y: 0, ...CHEIA },
  web: true,
  planos: [
    { cena: 'agentes', trechos: [[0.3, 7.3, 1.15]], camera: [[0, 800, 450, 1], [3.4, 900, 420, 1.35, 2.4]] },
    { cena: 'pagina', trechos: [[1.6, 7.6, 1.15]], camera: [[0, 796, 280, 1.35], [3, 943, 464, 1.3, 1], [4.6, 860, 450, 1.08, 1.1]] },
    { cena: 'imagem', trechos: [[3.6, 5.2, 1.6], [7, 8.4, 1.4], [9.4, 14.4, 1.15]], camera: [[0, 380, 500, 1.6], [2.7, 944, 500, 1.4, 0.9], [5.4, 850, 450, 1.08, 1.1]] },
    { cena: 'aparencia', trechos: [[2.4, 5.9, 1.25]], camera: [[0, 860, 400, 1.35]] },
    ...['canvas-discreto', 'canvas-classico', 'canvas-claro'].map((foto) => ({ foto, dura: 0.8, camera: [[0, 850, 450, 1.08]] })),
    { foto: 'canvas', dura: 1.5, camera: [[0, 850, 450, 1.08], [1.4, 800, 450, 1, 1]] },
    { cena: 'agentes', trechos: [segura(0.3, 0.7)], camera: [[0, 800, 450, 1]] },
  ],
}

// --- Animações do README ---------------------------------------------------------------------------------------------------

const animacao = (nome, ...planos) => ({ nome, tamanho: { width: 1280, height: 720 }, janela: { x: 0, y: 0, width: 1280, height: 720 }, animacao: { fps: 12, largura: 960 }, planos })
const ANIMACOES = [
  animacao('animacao-agentes', { cena: 'agentes', trechos: [[0.4, 14.8, 1.45]], camera: [[0, 920, 420, 1.22]] }),
  animacao('animacao-pagina', { cena: 'pagina', trechos: [[0.8, 8.2, 1]], camera: [[0, 830, 300, 1.35], [3.8, 943, 450, 1.35, 0.8], [5.4, 900, 420, 1.22, 0.8]] }),
  animacao('animacao-imagem', { cena: 'imagem', trechos: [[1, 2.6, 1], [2.6, 5, 1.6], [5, 8.6, 1.1], [8.6, 9.6, 1.5], [9.6, 12.8, 1], segura(12.8, 1)], camera: [[0, 440, 500, 1.5], [8, 944, 520, 1.5, 0.7]] }),
  animacao('animacao-escrita', { cena: 'escrita', trechos: [[0, 7, 0.9]], camera: [[0, 760, 400, 1.35]] }),
]

// --- Cortes verticais (9:16) -------------------------------------------------------------------------------------------

/** Texto e rodapé ficam longe do topo e da base, que o Reels, o Shorts e o TikTok cobrem com os botões deles. */
const vertical = (nome, ...planos) => ({
  nome,
  tamanho: { width: 1080, height: 1920 },
  janela: { x: 40, y: 580, width: 1000, height: 900, raio: 28 },
  css: `body,.cartela{${FUNDO}}.texto{position:absolute;left:56px;right:56px;top:262px;height:270px;display:flex;align-items:flex-end;font-weight:600;font-size:84px;line-height:1.02;letter-spacing:-.042em;text-wrap:balance}
    .fixo{position:absolute;left:0;right:0;top:1520px;display:flex;align-items:center;justify-content:center;gap:16px;font-weight:600;font-size:38px;letter-spacing:-.02em}`,
  fixo: `<img src="${MASCOTE}" width="64" height="64" alt="">Felixo AI Core`,
  planos: [...planos, { cartela: FIM(0.92), dura: 3.4 }],
})
const VERTICAIS = [
  vertical('vertical-time',
    { cena: 'agentes', trechos: [[0.4, 5.4]], camera: [[0, 855, 262, 1.75], [3.6, 855, 300, 1.75, 1]], texto: 'Uma IA monta o site.' },
    { cena: 'agentes', trechos: [[3.4, 8.2]], camera: [[0, 855, 462, 1.75]], texto: 'Outra escreve os posts.' },
    { cena: 'agentes', trechos: [[9.4, 14.8, 1.1]], camera: [[0, 855, 640, 1.75]], texto: 'A terceira confere as duas.' },
    { foto: 'canvas', dura: 4, camera: [[0, 900, 460, 1.3], [3.6, 850, 450, 1, 3.4]], texto: 'Ao mesmo tempo, no mesmo canvas.' }),
  vertical('vertical-voce-decide',
    { cena: 'pagina', trechos: [[0.8, 3.7, 0.8]], camera: [[0, 796, 240, 1.7]], texto: 'O agente quer abrir uma página? Ele pede.' },
    { cena: 'pagina', trechos: [[3.7, 7.4, 1.05]], camera: [[0, 943, 464, 1.5]], texto: 'Você aceita, e ela abre no canvas.' },
    { cena: 'escrita', trechos: [[0.2, 3.5, 0.7]], camera: [[0, 523, 250, 1.75]], texto: 'Quer escrever numa nota? Também pede.' },
    { cena: 'escrita', trechos: [[3.5, 6.8, 0.95]], camera: [[0, 900, 560, 1.6]], texto: 'Quem decide é você.' }),
  vertical('vertical-imagem',
    { cena: 'imagem', trechos: [[1.6, 5.6, 1.1]], camera: [[0, 262, 510, 1.72]], texto: 'Descreva a imagem.' },
    { cena: 'imagem', trechos: [[5.6, 9.6, 1]], camera: [[0, 262, 560, 1.72]], texto: 'Veja o preço antes de gerar.' },
    { cena: 'imagem', trechos: [[9.6, 13, 0.85]], camera: [[0, 944, 520, 1.5]], texto: 'Ela vira um bloco do canvas.' },
    { cena: 'aparencia', trechos: [[2.6, 9.6, 1.3]], camera: [[0, 900, 360, 1.3], [5.2, 850, 450, 1, 0.8]], texto: 'E o app fica com a sua cara.' }),
]

const FILMES = [LOOP, ...ANIMACOES, ...VERTICAIS, DEMONSTRACAO]

module.exports = { FILMES, FONTE }
