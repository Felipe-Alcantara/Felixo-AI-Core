'use strict'

/**
 * O que cada filme mostra. Um plano é um pedaço de uma cena gravada (`trechos: [[de, até, velocidade]]`, em segundos da
 * cena) ou uma foto dela, com a câmera (`[segundo do plano, x, y, zoom]`, em px do app de 1600x900) e a fala.
 *
 * A fala em português é também o roteiro da narração, e a inglesa é a legenda. Não há voz: quem narra é decisão do Felipe.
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

const TAGLINE = '<span style="color:#a1a1ad">Pare de trocar de IA.</span><br>Comece a orquestrar.'
/** Fecho de tudo que tem cartela: as telas são reais, o que os agentes respondem é roteiro. */
const FIM = (escala) => `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;text-align:center">
  <img src="${MASCOTE}" style="width:${170 * escala}px;margin-bottom:${34 * escala}px" alt="">
  <div style="font-weight:600;font-size:${84 * escala}px;line-height:1.04;letter-spacing:-.042em">${TAGLINE}</div>
  <div style="margin-top:${42 * escala}px;font-weight:500;font-size:${30 * escala}px;letter-spacing:-.01em;color:#d6d6de;line-height:1.5">Felixo AI Core · grátis e de código aberto<br>aicore.felixo.com.br</div>
  <div style="margin-top:${40 * escala}px;font-size:${20 * escala}px;color:#8d8d98">Telas do app real, com um projeto fictício e respostas de exemplo.</div></div>`

// --- Demonstração (2 a 3 min), sem voz ------------------------------------------------------------------------------

const DEMONSTRACAO = {
  nome: 'demonstracao',
  tamanho: CHEIA,
  janela: { x: 148, y: 30, width: 1624, height: 913.5, raio: 18 },
  faixa: { y: 948, height: 128, letra: 34, margem: 190 },
  css: `body,.cartela{${FUNDO}}`,
  planos: [
    {
      cena: 'agentes', trechos: [[0.4, 11.4]], camera: [[0, 800, 450, 1], [10, 850, 440, 1.1, 9]],
      legenda: [
        { pt: 'Você usa Claude, Codex e Gemini. Cada um na sua janela, e você no meio, copiando de um para o outro.', en: 'You use Claude, Codex and Gemini. Each in its own window, and you in the middle, copying between them.' },
        { pt: 'O Felixo AI Core põe todos no mesmo canvas.', en: 'Felixo AI Core puts them all on one canvas.' },
      ],
    },
    {
      cena: 'agentes', trechos: [segura(0.3, 9.6)], camera: [[0, 560, 330, 1.7], [6.4, 700, 400, 1.55, 2]],
      legenda: [
        { pt: 'Este projeto de exemplo é a inauguração de um café.', en: 'This sample project is the opening of a café.' },
        { pt: 'O pedido fica numa nota, ligada a quem vai trabalhar nele.', en: 'The brief is a note, connected to whoever will work on it.' },
      ],
    },
    {
      cena: 'criar', trechos: [[0.3, 7.2, 0.72], segura(7.2, 2.4)], camera: [[0, 333, 232, 2.3]],
      legenda: [
        { pt: 'Para criar um agente, você escolhe a IA e a conta.', en: 'To create an agent, you pick the AI and the account.' },
        { pt: 'O app usa as contas que você já tem, e dá para ter mais de uma de cada.', en: 'The app uses the accounts you already have, and you can keep more than one of each.' },
      ],
    },
    {
      cena: 'agentes', trechos: [[0.5, 15.6, 0.9]], camera: [[0, 855, 270, 1.9], [6.2, 855, 450, 1.9, 1.2], [10.6, 855, 640, 1.9, 1.2], [14.8, 855, 450, 1.25, 1.4]],
      legenda: [
        { pt: 'Cada agente é um bloco, com um terminal de verdade por trás.', en: 'Each agent is a block, with a real terminal behind it.' },
        { pt: 'Aqui, um monta o site, outro escreve os posts, e o terceiro confere os dois.', en: 'Here, one builds the site, another writes the posts, and the third checks both.' },
        { pt: 'Todos ao mesmo tempo, e o selo mostra quem ainda está trabalhando.', en: 'All at the same time, and the badge shows who is still working.' },
      ],
    },
    {
      cena: 'leitura', trechos: [[0.3, 6.2, 0.75], segura(6.2, 2.4)], camera: [[0, 800, 450, 1], [6.6, 1180, 300, 1.6, 1.4]],
      legenda: [
        { pt: 'Você não precisa ler terminal.', en: 'You don’t have to read a terminal.' },
        { pt: 'A aba Leitura mostra a mesma resposta como texto, pronta para copiar.', en: 'The Reading tab shows the same answer as text, ready to copy.' },
      ],
    },
    {
      cena: 'pagina', trechos: [[0.6, 2.4, 0.6], [2.4, 5.4, 0.8], [5.4, 8.3, 0.9]], camera: [[0, 800, 450, 1], [2.1, 796, 230, 1.7, 1.2], [6.2, 943, 464, 1.35, 1], [8.4, 800, 450, 1, 1.2]],
      legenda: [
        { pt: 'Quando um agente quer abrir uma página, ele pede.', en: 'When an agent wants to open a page, it asks.' },
        { pt: 'Você decide: no navegador, dentro do canvas ou em lugar nenhum.', en: 'You decide: in the browser, inside the canvas, or not at all.' },
      ],
    },
    {
      cena: 'imagem', trechos: [[0.3, 8.6, 0.8], [8.6, 9.6, 1.4], [9.6, 12.9, 0.7], [12.9, 15.8, 0.9]],
      camera: [[0, 800, 450, 1], [2.4, 330, 500, 1.75, 1.3], [12.4, 944, 500, 1.5, 0.9], [16.8, 800, 450, 1, 0.9]],
      legenda: [
        { pt: 'Falta o cartaz? Descreva a imagem, veja o preço antes e confirme.', en: 'Need a poster? Describe the image, see the price first, and confirm.' },
        { pt: 'A geração usa os créditos da sua conta do OpenRouter.', en: 'Generating uses the credits in your own OpenRouter account.' },
        { pt: 'E a imagem vira mais um bloco do canvas.', en: 'And the image becomes one more block on the canvas.' },
      ],
    },
    {
      cena: 'escrita', trechos: [[0.1, 3.4, 0.5], [3.4, 7, 0.8]], camera: [[0, 800, 450, 1], [2.4, 560, 260, 1.8, 1.3], [8.2, 900, 540, 1.6, 1]],
      legenda: [
        { pt: 'Nenhum agente escreve nas suas notas sem você ver.', en: 'No agent writes in your notes without you seeing it.' },
        { pt: 'Ele propõe o texto, você lê, e aceita ou recusa.', en: 'It proposes the text, you read it, and accept or refuse.' },
      ],
    },
    {
      cena: 'notion', trechos: [segura(1, 8.4)], camera: [[0, 800, 450, 1], [7, 944, 470, 1.35, 5.5]],
      legenda: [
        { pt: 'As tarefas do Notion também entram no canvas, ao lado de quem vai resolvê-las.', en: 'Your Notion tasks join the canvas too, next to whoever will get them done.' },
      ],
    },
    {
      cena: 'aparencia', trechos: [[0.6, 9.9, 0.85]], camera: [[0, 800, 450, 1], [3, 860, 400, 1.45, 1.2], [9.2, 800, 450, 1, 1.1]],
      legenda: [
        { pt: 'E a cara do app é você quem escolhe: Colorido, Preto e branco, Discreto ou Clássico.', en: 'And you choose how the app looks: Colorful, Black and white, Discreet or Classic.' },
      ],
    },
    {
      foto: 'canvas-claro', dura: 3, camera: [[0, 800, 450, 1], [3, 800, 450, 1.04, 3]],
      legenda: [{ pt: 'No escuro ou no claro.', en: 'In dark or in light.' }],
    },
    {
      foto: 'canvas', dura: 6.4, camera: [[0, 800, 450, 1.35], [5, 800, 450, 1, 5]],
      legenda: [{ pt: 'É grátis e de código aberto, para Windows, macOS e Linux.', en: 'It’s free and open source, for Windows, macOS and Linux.' }],
    },
    {
      cartela: FIM(1), dura: 6,
      legenda: [{ pt: 'Baixe em aicore.felixo.com.br.', en: 'Stop switching AIs. Start orchestrating. Get it at aicore.felixo.com.br.' }],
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
