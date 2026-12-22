'use strict'

/**
 * Processo principal mínimo (NÃO é o app) que `external-url-policy-chromium.test.cjs`
 * sobe com o Electron do projeto: carrega a política do renderer numa página do
 * Chromium e a compara com a do processo principal, no Node do próprio Electron,
 * que é o par que decide no app. Imprime `RESULT:<json>` e sai.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { domainToASCII } = require('node:url')
const { app, BrowserWindow } = require('electron')
const ts = require('typescript')

// O Node marca o `punycode` embutido como obsoleto; aqui ele só monta entradas,
// inclusive as que nenhum parser de URL geraria.
process.noDeprecation = true
const punycode = require('node:punycode')

const mainPolicy = require('../../electron/services/external-url-policy.cjs')
const policyJson = require('../../electron/services/external-url-policy.json')
const { casos } = require('../../electron/services/external-url-policy.cases.json')

const AMOSTRAS = 20_000

// O Chromium traz uma tabela de caracteres mais nova que a do Node do Electron. O host com um caractere que o
// Node nem sabe codificar é recusado no main (falha fechada, com aviso na tela) e não é defeito da política.
const caractereNovoDemaisParaONode = (url) =>
  new URL(url).hostname
    .split('.')
    .some((label) => label.startsWith('xn--') && domainToASCII(punycode.decode(label.slice(4))) === '')

// Divergências já conhecidas de Punycode não canônico: o main aceita e o
// renderer recusa (falha fechada). O teste cobra que continuem assim.
const NAO_CANONICOS = ['https://xn---sor.com/']

// Domínios de exemplo da IANA em vários alfabetos, mais os que o IDNA trata de
// forma especial (ß) e um homógrafo, que sai em punycode visível.
const IDN_LEGITIMOS = [
  'bücher.example', 'faß.de', 'пример.испытание', 'пример.рф', 'παράδειγμα.δοκιμή', 'مثال.إختبار',
  'مثال.آزمایشی', 'בײַשפּיל.טעסט', 'उदाहरण.परीक्षा', 'உதாரணம்.பரிட்சை', '例子.测试', '例子.測試',
  '例え.テスト', '실례.테스트', 'еxample.com',
]

// Faixas de onde saem os rótulos: alfabetos comuns e o que o IDNA mapeia,
// proíbe ou condiciona (marcas, pontuação, largura cheia, símbolos, emoji).
const FAIXAS = [
  [0x21, 0x7e], [0xa0, 0x24f], [0x2b0, 0x36f], [0x370, 0x3ff], [0x400, 0x52f], [0x590, 0x6ff],
  [0x900, 0x97f], [0xe00, 0xe7f], [0x10a0, 0x11ff], [0x2000, 0x27bf], [0x3000, 0x30ff],
  [0x4e00, 0x4eff], [0xac00, 0xacff], [0xd800, 0xdfff], [0xfb00, 0xfffd], [0x1d400, 0x1d7ff],
  [0x1f100, 0x1f9ff], [0x20000, 0x200ff], [0x80, 0x10ffff],
]

/** Gerador determinístico (mulberry32): a falha se repete. */
function semente(seed) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function sortear(random, lista) {
  return lista[Math.floor(random() * lista.length)]
}

function texto(random, max, caractere) {
  let saida = ''
  for (let n = 1 + Math.floor(random() * max); n > 0; n -= 1) saida += caractere()
  return saida
}

/** Três famílias: `xn--` de ASCII solto, Punycode bem formado de qualquer caractere e Unicode cru. */
function entradasDoFuzz() {
  const random = semente(0x5eed_0390)
  const ascii = 'abcdefghijklmnopqrstuvwxyz0123456789--'
  const sufixos = ['.com', '.example', '.xn--p1ai', '', '.рф', '.עברית']
  const caractere = () => {
    const [de, ate] = sortear(random, FAIXAS)
    return String.fromCodePoint(de + Math.floor(random() * (ate - de + 1)))
  }
  const url = (rotulo) => `https://${random() < 0.2 ? 'www.' : ''}${rotulo}${sortear(random, sufixos)}/`
  const entradas = []
  for (let i = 0; i < AMOSTRAS; i += 1) {
    const rotulo = `xn--${texto(random, 12, () => sortear(random, ascii))}`
    entradas.push(url(random() < 0.2 ? rotulo.toUpperCase() : rotulo))
  }
  for (let i = 0; i < AMOSTRAS; i += 1) {
    const unicode = texto(random, 5, caractere)
    let codificado = punycode.encode(unicode)
    if (random() < 0.3) {
      const em = Math.floor(random() * codificado.length)
      codificado = codificado.slice(0, em) + sortear(random, ascii) + codificado.slice(em + 1)
    }
    entradas.push(url(`xn--${codificado}`), url(unicode))
  }
  return entradas
}

function fonteDaPagina() {
  const arquivo = path.join(__dirname, '../../src/features/shared/external-url-policy.ts')
  const { outputText } = ts.transpileModule(fs.readFileSync(arquivo, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  })
  return `(() => {
    const exports = {}
    const require = (id) => {
      if (!id.endsWith('external-url-policy.json')) throw new Error('import que este carregador não resolve: ' + id)
      return ${JSON.stringify(policyJson)}
    }
    ${outputText}
    window.politica = exports
  })()`
}

function schemesDoCaso(politica, caso) {
  return caso.esquemas === 'web' ? politica.EXTERNAL_WEB_SCHEMES : politica.EXTERNAL_OPENER_SCHEMES
}

/** A linha da tabela que a decisão descumpre, ou `null`. */
function falhaDoCaso(caso, decisao) {
  const ok =
    caso.esperado === 'ok'
      ? decisao.ok && decisao.url === caso.url
      : !decisao.ok && decisao.reason === caso.esperado
  return ok ? null : { entrada: caso.entrada, esperado: caso.esperado, decisao }
}

async function medir(pagina) {
  const noChromium = (entradas, web = []) =>
    pagina(`(${JSON.stringify(entradas)}).map((entrada, i) => politica.classifyExternalUrl(
      entrada, ${JSON.stringify(web)}[i] ? politica.EXTERNAL_WEB_SCHEMES : undefined))`)

  const tabelaNoChromium = await noChromium(
    casos.map((caso) => caso.entrada),
    casos.map((caso) => caso.esquemas === 'web'),
  )
  const tabela = {
    total: casos.length,
    renderer: casos.map((caso, i) => falhaDoCaso(caso, tabelaNoChromium[i])).filter(Boolean),
    main: casos
      .map((caso) => falhaDoCaso(caso, mainPolicy.classifyExternalUrl(caso.entrada, schemesDoCaso(mainPolicy, caso))))
      .filter(Boolean),
  }

  const entradas = entradasDoFuzz()
  const doRenderer = await noChromium(entradas)
  const recusadosPeloMain = []
  let semTabelaNoNode = 0
  const soOMain = []
  let aprovadosNoChromium = 0
  entradas.forEach((entrada, i) => {
    const renderer = doRenderer[i]
    const main = mainPolicy.classifyExternalUrl(entrada)
    if (renderer.ok) {
      aprovadosNoChromium += 1
      // O que o renderer manda abrir é o `url` dele, não o texto original.
      if (!main.ok || !mainPolicy.classifyExternalUrl(renderer.url).ok) {
        if (caractereNovoDemaisParaONode(renderer.url)) semTabelaNoNode += 1
        else recusadosPeloMain.push({ entrada, url: renderer.url })
      }
    } else if (main.ok) {
      soOMain.push({ entrada, motivo: renderer.reason, url: main.url })
    }
  })

  const idn = []
  for (const host of IDN_LEGITIMOS) idn.push(`https://${host}/`, `https://${new URL(`https://${host}/`).hostname}/`)
  const idnNoChromium = await noChromium(idn)
  const idnDivergente = idn
    .map((entrada, i) => ({ entrada, renderer: idnNoChromium[i], main: mainPolicy.classifyExternalUrl(entrada) }))
    .filter(({ renderer, main }) => !renderer.ok || !main.ok || renderer.url !== main.url)

  const naoCanonicosNoChromium = await noChromium(NAO_CANONICOS)
  const naoCanonicos = NAO_CANONICOS.map((entrada, i) => ({
    entrada,
    renderer: naoCanonicosNoChromium[i].ok,
    main: mainPolicy.classifyExternalUrl(entrada).ok,
  }))

  return {
    versoes: { chrome: process.versions.chrome, node: process.versions.node },
    tabela,
    fuzz: {
      total: entradas.length,
      aprovadosNoChromium,
      recusadosPeloMain: recusadosPeloMain.slice(0, 20),
      semTabelaNoNode,
      soOMain: { total: soOMain.length, exemplos: soOMain.slice(0, 40) },
    },
    idn: { total: idn.length, divergente: idnDivergente },
    naoCanonicos,
  }
}

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-url-')))
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-gpu')
// Se o Chromium travar ao subir (máquina ocupada), sai para o teste tentar de novo.
setTimeout(() => {
  process.stderr.write('watchdog: sem resultado em 60 s\n')
  process.exit(3)
}, 60000).unref()

async function main() {
  await app.whenReady()
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
  await win.loadURL('about:blank')
  const pagina = (codigo) => win.webContents.executeJavaScript(codigo)
  await pagina(fonteDaPagina())
  process.stdout.write(`RESULT:${JSON.stringify(await medir(pagina))}\n`, () => app.exit(0))
}

main().catch((error) => {
  process.stderr.write(`${error && error.stack}\n`)
  app.exit(2)
})
