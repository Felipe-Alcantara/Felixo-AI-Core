'use strict'

/**
 * Projeto fictício das gravações de divulgação: o Café Três Nuvens não existe. Aqui ficam o site, o cartaz, os blocos do
 * canvas e o que cada agente "diz" no terminal. Nada vem de conta, pasta ou projeto de verdade.
 */

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const PORTA_DO_SITE = 4173
const URL_DO_SITE = `http://localhost:${PORTA_DO_SITE}`

/** Xícara com três nuvens: desenho próprio, usado no site e no cartaz. */
const XICARA = `
  <g fill="#fff">
    <g opacity=".95"><circle cx="150" cy="96" r="26"/><circle cx="182" cy="82" r="34"/><circle cx="216" cy="96" r="26"/><rect x="148" y="92" width="70" height="30" rx="15"/></g>
    <g opacity=".78"><circle cx="258" cy="54" r="18"/><circle cx="282" cy="44" r="24"/><circle cx="306" cy="54" r="18"/><rect x="256" y="52" width="52" height="20" rx="10"/></g>
    <g opacity=".62"><circle cx="96" cy="40" r="13"/><circle cx="113" cy="33" r="17"/><circle cx="130" cy="40" r="13"/><rect x="95" y="38" width="36" height="15" rx="7.5"/></g>
  </g>
  <ellipse cx="190" cy="318" rx="150" ry="16" fill="#1d2b4f" opacity=".28"/>
  <path d="M96 160h188v70a94 78 0 0 1-188 0Z" fill="#f4efe6"/>
  <path d="M284 176h22a34 34 0 0 1 0 68h-30" fill="none" stroke="#f4efe6" stroke-width="16"/>
  <ellipse cx="190" cy="160" rx="94" ry="17" fill="#fffaf0"/><ellipse cx="190" cy="161" rx="80" ry="11" fill="#5b3420"/>
  <path d="M96 196q47 22 94 0t94 0v34a94 78 0 0 1-188 0Z" fill="#e2744a" opacity=".92"/>`

const FONTE = path.resolve(__dirname, '..', '..', 'src', 'features', 'shared', 'brand', 'fonts', 'space-grotesk-latin.woff2')
const fonte = () => `@font-face{font-family:'Space Grotesk';src:url(data:font/woff2;base64,${fs.readFileSync(FONTE).toString('base64')}) format('woff2');font-weight:300 700}`

/** Desenhado para a largura de um bloco Página Web (uns 550 px). */
const paginaDoSite = () => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Café Três Nuvens</title><style>${fonte()}
*{box-sizing:border-box;margin:0}body{font-family:'Space Grotesk',sans-serif;background:#f6f1e7;color:#22304f}
header{display:flex;justify-content:space-between;align-items:center;padding:13px 22px;font-weight:700;font-size:16px}nav{display:flex;gap:16px;font-weight:500;font-size:12.5px;opacity:.75}
.topo{display:grid;grid-template-columns:1.25fr 1fr;margin:0 12px;border-radius:20px;background:linear-gradient(160deg,#6ea6e3,#b9d3ef 62%,#f3cfa9);padding:18px 10px 12px 24px;align-items:center}
h1{font-size:34px;line-height:1.02;letter-spacing:-.035em}p{margin:11px 0 15px;font-size:14px;line-height:1.4}
.botao{display:inline-block;background:#22304f;color:#fff;padding:9px 16px;border-radius:999px;font-weight:600;font-size:13px}svg{width:100%;display:block}
.itens{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:12px}.itens div{background:#fff;border-radius:14px;padding:12px;font-size:12px;line-height:1.35}.itens b{display:block;margin-bottom:3px;font-size:13px}
</style><header>Café Três Nuvens<nav><span>Cardápio</span><span>Horário</span><span>Endereço</span></nav></header>
<section class="topo"><div><h1>Um café mais perto do céu.</h1><p>Abrimos sábado, às 9h. A primeira xícara é por nossa conta.</p><span class="botao">Ver o cardápio</span></div>
<svg viewBox="70 12 280 326">${XICARA}</svg></section>
<section class="itens"><div><b>Pão quente</b>Sai do forno às 9h e às 16h</div><div><b>Café da serra</b>Moído na hora</div><div><b>Mesa na calçada</b>Seu cachorro é bem-vindo</div></section></html>`

const paginaDoCartaz = () => `<!doctype html><meta charset="utf-8"><style>${fonte()}*{margin:0}body{width:1024px;height:1024px;background:linear-gradient(#5f97d8,#a9c9ec 48%,#f6c795 82%,#ee9a6c);font-family:'Space Grotesk';color:#fff;overflow:hidden;position:relative}
svg{position:absolute;left:202px;top:196px;width:640px}h1{position:absolute;top:62px;width:100%;text-align:center;font-size:104px;letter-spacing:-.04em;line-height:1}h2{position:absolute;bottom:52px;width:100%;text-align:center;font-size:40px;color:#22304f}</style>
<h1>Três Nuvens</h1><svg viewBox="40 6 310 340">${XICARA}</svg><h2>Inauguração · sábado, 9h</h2>`

async function desenharCartaz(destino) {
  const { chromium } = require('playwright-core')
  const navegador = await chromium.launch({ channel: 'chrome' })
  const pagina = await navegador.newPage({ viewport: { width: 1024, height: 1024 } })
  await pagina.setContent(paginaDoCartaz())
  await pagina.evaluate(() => document.fonts.ready)
  await pagina.screenshot({ path: destino })
  await navegador.close()
}

// ---------------------------------------------------------------------------
// Terminais: gravações sintéticas no formato que o PTY roteirizado do smoke já toca
// ---------------------------------------------------------------------------

const ESC = '\u001b['
const cor = (r, g, b) => (texto) => `${ESC}38;2;${r};${g};${b}m${texto}${ESC}39m`
const negrito = (texto) => `${ESC}1m${texto}${ESC}22m`
const fraco = cor(150, 150, 158)
const verde = cor(126, 211, 150)
const interromper = (s) => `(${s}s • esc to interrupt)`
// O `status` segue a escrita de cada CLI: é por ele que o app sabe que o agente está trabalhando.
const CLIS = {
  claude: { app: 'claude-code', titulo: 'Claude Code', entrada: '❯ ', ponto: cor(215, 119, 87)('●'), giro: ['·', '✢', '✳', '✶', '✻', '✽'], tinta: cor(215, 119, 87), status: interromper },
  gemini: { app: 'gemini', titulo: 'Gemini CLI', entrada: '> ', ponto: cor(132, 142, 230)('✦'), giro: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧'], tinta: cor(132, 142, 230), status: (s) => `(esc to cancel, ${s}s)` },
  codex: { app: 'codex', titulo: 'Codex', entrada: '› ', ponto: cor(148, 226, 213)('•'), giro: ['◦', '•'], tinta: cor(148, 226, 213), status: interromper },
}
/** O PTY roteirizado corta cada intervalo em 40 ms: pausa maior vira vários pedaços vazios. */
const FATIA_MS = 40

/**
 * Monta a gravação de um agente. `ritmo` é o da câmera lenta: o processo principal não desacelera, então a gravação
 * já sai esticada.
 */
function gravacao(cli, passos, ritmo) {
  const estilo = CLIS[cli]
  const chunks = []
  let t = 0
  const pausa = (ms) => {
    for (let resta = ms * ritmo; resta > 0; resta -= FATIA_MS) {
      t += Math.min(FATIA_MS, resta)
      chunks.push({ t, data: '' })
    }
  }
  const escreve = (data) => chunks.push({ t, data })
  const estado = (valor) => escreve(`\u001b]7501;state=${valor}:app=${estilo.app}\u001b\\`)
  escreve(`${negrito(estilo.titulo)}  ${fraco('~/cafe-tres-nuvens')}\r\n\r\n`)
  for (const [tipo, valor, ms = 0] of passos) {
    if (tipo === 'pede') {
      escreve(`${fraco(estilo.entrada)}${negrito(valor)}\r\n\r\n`)
      estado('working')
    } else if (tipo === 'pensa') {
      for (let i = 0; i * 130 < ms; i += 1) {
        escreve(`\r${ESC}K${estilo.tinta(estilo.giro[i % estilo.giro.length])} ${estilo.tinta(`${valor}…`)} ${fraco(estilo.status(Math.floor((i * 130) / 1000) + 1))}`)
        pausa(130)
      }
      escreve(`\r${ESC}K`)
    } else if (tipo === 'diz') {
      escreve(`${estilo.ponto} `)
      for (const palavra of valor.split(' ')) {
        escreve(`${palavra} `)
        pausa(45)
      }
      escreve('\r\n')
      pausa(ms)
    } else if (tipo === 'linha') {
      escreve(`  ${valor}\r\n`)
      pausa(ms || 120)
    } else if (tipo === 'fim') {
      escreve(`\r\n${verde('✔')} ${valor}\r\n\r\n${fraco(estilo.entrada)}`)
      estado('done')
    }
  }
  return { provider: cli, synthetic: true, anonymized: true, chunks }
}

const ROTEIROS = {
  site: ['claude', [
    ['pede', 'Monte o site do café seguindo a nota Briefing.'],
    ['pensa', 'Lendo o briefing', 1400],
    ['diz', 'O briefing pede tom acolhedor e o horário logo no topo.', 500],
    ['pensa', 'Escrevendo a página', 1700],
    ['diz', `Criei ${negrito('index.html')}, ${negrito('estilo.css')} e ${negrito('cardapio.js')}.`, 500],
    ['pensa', 'Conferindo no navegador', 2000],
    ['diz', 'Título, botão e cardápio aparecem certos no celular.', 500],
    ['pensa', 'Ajustando o rodapé', 1600],
    ['diz', 'Coloquei o endereço no rodapé, como a Revisão pediu.', 400],
    ['fim', `Site pronto em ${negrito('localhost:4173')}`],
  ]],
  textos: ['gemini', [
    ['pede', 'Escreva os posts da semana de inauguração.'],
    ['pensa', 'Pensando no tom', 1900],
    ['diz', negrito('Quarta: ') + 'As xícaras chegaram. Falta só você.', 600],
    ['diz', negrito('Sexta: ') + 'Amanhã o forno acende às 7h. A porta abre às 9h.', 600],
    ['pensa', 'Encurtando o de sábado', 1500],
    ['diz', negrito('Sábado: ') + 'Abrimos! A primeira xícara é por nossa conta.', 400],
    ['fim', 'Três posts prontos para revisar.'],
  ]],
  revisao: ['codex', [
    ['pede', 'Confira o site e os posts contra o briefing.'],
    ['pensa', 'Comparando com o briefing', 3400],
    ['diz', 'Horário igual no site e nos posts.', 700],
    ['diz', 'Tom acolhedor, sem promessa exagerada.', 700],
    ['diz', `${negrito('Faltou')} o endereço no rodapé. Avisei o Site.`, 700],
    ['pensa', 'Conferindo de novo', 3300],
    ['diz', 'Endereço no rodapé. Tudo de acordo com o briefing.', 300],
    ['fim', 'Revisão terminada.'],
  ]],
}

function gravarTerminais(pasta, ritmo) {
  fs.mkdirSync(pasta, { recursive: true })
  for (const [nome, [cli, passos]] of Object.entries(ROTEIROS)) {
    fs.writeFileSync(path.join(pasta, `demo-${nome}.json`), JSON.stringify(gravacao(cli, passos, ritmo)))
    // A mesma conversa já terminada, para a cena que começa com o trabalho feito.
    fs.writeFileSync(path.join(pasta, `pronto-${nome}.json`), JSON.stringify(gravacao(cli, passos, 0)))
    // Só a abertura, para o agente que ainda não recebeu pedido.
    fs.writeFileSync(path.join(pasta, `vazio-${nome}.json`), JSON.stringify(gravacao(cli, [], 0)))
  }
}

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------

const BRIEFING = 'Café Três Nuvens\n\nAbre sábado, às 9h.\nTom acolhedor, de vizinho.\nPrimeira xícara grátis.\n\nFalta: site, cartaz e posts.'

/** Três colunas: pedido, quem trabalha, resultado. O canto de baixo à direita fica para o mapa do app. */
const COLUNAS = { pedido: 0, trabalho: 395, resultado: 875 }
const agente = (id, label, command, y, cwd) => ({
  id, type: 'terminal', position: { x: COLUNAS.trabalho, y }, width: 420, height: 215,
  // `readingMode`: o cartão mostra a resposta formatada e ao vivo (a aba Leitura), não a tela crua do terminal.
  data: { label, command, args: [], cwd, launchMode: 'agent', readingMode: true },
})
const nota = (id, label, color, y, height, text) => ({ id, type: 'note', position: { x: COLUNAS.pedido, y }, width: 320, height, data: { label, color, text } })

const blocos = (cwd, cartaz) => ({
  briefing: nota('briefing', 'Briefing', 'amber', 0, 250, BRIEFING),
  posts: nota('posts', 'Posts', 'sky', 300, 425, ''),
  cartaz: {
    id: 'cartaz', type: 'file', position: { x: COLUNAS.pedido, y: 300 }, width: 320, height: 445,
    data: { label: 'Cartaz', fileLabel: 'cartaz.png', filePath: cartaz, fileKind: 'image', image: { kind: 'local-image', mimeType: 'image/png' } },
  },
  site: agente('site', 'Site', 'claude', 0, cwd),
  textos: agente('textos', 'Textos', 'gemini', 255, cwd),
  revisao: agente('revisao', 'Revisão', 'codex', 510, cwd),
  pagina: { id: 'pagina', type: 'webpage', position: { x: COLUNAS.resultado, y: 0 }, width: 560, height: 430, data: { label: 'Café Três Nuvens', url: URL_DO_SITE } },
})
const ligacao = (source, target) => ({ id: `${source}-${target}`, source, target })
const LIGACOES = [ligacao('briefing', 'site'), ligacao('briefing', 'textos'), ligacao('textos', 'revisao'), ligacao('site', 'pagina')]
const TEXTO_DOS_POSTS = 'Quarta: As xícaras chegaram. Falta só você.\n\nSexta: Amanhã o forno acende às 7h. A porta abre às 9h.\n\nSábado: Abrimos! A primeira xícara é por nossa conta.'

const TAREFAS_DO_NOTION = [
  ['Publicar o site do café', 'Em andamento', 'Site', '2027-01-15'],
  ['Escrever os posts da semana', 'Em andamento', 'Redes', '2027-01-13'],
  ['Trocar o horário no mapa', 'Não iniciada', 'Site', '2027-01-15'],
  ['Imprimir o cartaz da vitrine', 'Não iniciada', 'Loja', '2027-01-14'],
  ['Responder às mensagens da inauguração', 'Não iniciada', 'Redes', '2027-01-16'],
]

/** Expressão do `devtools main`: responde pelo Notion com as tarefas do café, sem rede nem token. */
function notionFalso() {
  const agora = new Date().toISOString()
  const opcoes = (...nomes) => ({ options: nomes.map((name) => ({ name })) })
  const schema = {
    Nome: { id: 'title', name: 'Nome', type: 'title' },
    Status: { id: 's', name: 'Status', type: 'status', status: opcoes('Não iniciada', 'Em andamento', 'Concluída') },
    'Área': { id: 'a', name: 'Área', type: 'select', select: opcoes('Site', 'Redes', 'Loja') },
    Prazo: { id: 'p', name: 'Prazo', type: 'date', date: {} },
  }
  const tasks = TAREFAS_DO_NOTION.map(([title, status, area, prazo], i) => ({
    id: `t${i}`, title, status, completed: false, dueDate: prazo, priority: '', text: '', archived: false, url: 'https://app.notion.com/', createdAt: agora, updatedAt: agora,
    fields: { Nome: title, Status: status, 'Área': area, Prazo: prazo },
  }))
  const respostas = {
    'notion:connections:list': { ok: true, connections: [{ id: 'c1', label: 'Café Três Nuvens', profileId: 'p1', createdAt: agora, updatedAt: agora, lastTestedAt: agora, hasToken: true }], secureStorage: { ok: true, reason: null } },
    'notion:databases:list': { ok: true, databases: [{ id: 'ds1', name: 'Tarefas do café', databaseId: 'db1', url: null, lastEditedAt: agora }] },
    'notion:tasks:cached': { ok: true, hasCache: false, tasks: [] },
    'notion:tasks:content': { ok: true, content: '' },
    'notion:tasks:list': { ok: true, tasks, schema, dataSourceId: 'ds1', fetchedAt: agora, hasMore: false, syncStatus: 'success' },
  }
  return `(() => { const ipc = mainWindow.webContents.ipc; for (const [canal, resposta] of Object.entries(${JSON.stringify(respostas)})) { ipc.removeHandler(canal); ipc.handle(canal, async () => resposta) } return 'ok' })()`
}

/** Cria a pasta do projeto e serve o site em localhost. */
async function montarProjeto(pasta) {
  fs.mkdirSync(pasta, { recursive: true })
  fs.writeFileSync(path.join(pasta, 'index.html'), paginaDoSite())
  const servidor = http.createServer((_pedido, resposta) => resposta.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(paginaDoSite()))
  await new Promise((resolve) => servidor.listen(PORTA_DO_SITE, '127.0.0.1', resolve))
  return () => { servidor.close(); servidor.closeAllConnections() }
}

module.exports = { LIGACOES, ROTEIROS, TAREFAS_DO_NOTION, notionFalso, TEXTO_DOS_POSTS, URL_DO_SITE, blocos, desenharCartaz, gravacao, gravarTerminais, montarProjeto }
