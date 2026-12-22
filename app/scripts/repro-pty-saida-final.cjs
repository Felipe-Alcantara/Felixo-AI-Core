#!/usr/bin/env node
'use strict'

/**
 * Fim da saída do PTY com a pausa do controle de fluxo ligada: processos reais que
 * escrevem alguns MB e terminam, pelo `PtyProcessManager` do app, com o controle de
 * fluxo do app (`terminal-flow-control.ts`) e um "renderer" que escoa devagar ou
 * trava. Conta as linhas que chegaram e confere o FIM. Cada cenário roda N vezes
 * com o spawn do app e N vezes com o node-pty cru (controle).
 *
 * Uso, em app/ (Node 24+): node scripts/repro-pty-saida-final.cjs [--runs 50]
 *   [--summary arquivo.md] [--report arquivo.json]
 * Sai com erro se o app perder saída, ou se no Linux o controle não perder nada
 * (o runner não reproduziu o defeito). Roda no workflow `pty-saida-final.yml`.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { PtyProcessManager } = require('../electron/services/pty-process-manager.cjs')
const {
  FLOW_HIGH_WATERMARK_CHARS,
  createFlowControl,
} = require('../src/features/canvas/terminal/terminal-flow-control.ts')

const EMISSOR = path.join(__dirname, '..', 'electron', '__fixtures__', 'pty-saida-final.cjs')
const CARACTERES_POR_LINHA = 61 // 59 do emissor, mais \r\n
const TIQUE_MS = 12 // a fatia de trabalho do xterm
const TEMPO_LIMITE_MS = 60_000

const linhasPara = (caracteres) => Math.ceil(caracteres / CARACTERES_POR_LINHA)
const naPausa = (sobra) => ({
  nome: `tela travada desde o início: ~${sobra / 1000} KB além da marca alta, volta 0,7 s depois da pausa`,
  linhas: () => linhasPara(FLOW_HIGH_WATERMARK_CHARS) + linhasPara(sobra),
  travadaMs: 700,
  porTique: 200_000,
  // Sem isto o renderer escoa enquanto a saída chega e a marca alta nunca é cruzada.
  travadaDesdeOInicio: true,
})

const CENARIOS = [
  naPausa(500),
  naPausa(4_000),
  naPausa(16_000),
  naPausa(64_000),
  {
    nome: 'xterm lento (~3 M caracteres/s), 2 a 8 MB, sem travar',
    // Espalha os tamanhos, iguais nas duas variantes.
    linhas: (execucao) => linhasPara(2_100_000 + ((execucao * 1_234_567) % 5_900_000)),
    travadaMs: 0,
    porTique: 40_000,
  },
  {
    nome: '30 MB, tela travada 3 s na primeira pausa',
    linhas: () => linhasPara(30_000_000),
    travadaMs: 3_000,
    porTique: 200_000,
    fracaoDasExecucoes: 0.1,
  },
]

function executar(manager, id, cenario, linhas, cwd) {
  return new Promise((resolve) => {
    const pedacos = []
    let pendente = 0
    let travadoAte = cenario.travadaDesdeOInicio ? Infinity : 0
    let pausas = 0
    const inicio = Date.now()
    const flow = createFlowControl((paused) => {
      if (paused && (pausas += 1) === 1) travadoAte = Date.now() + cenario.travadaMs
      // O pedido chega ao processo principal pelo IPC, depois do pedaço atual.
      setImmediate(() => manager.setFlowPaused(id, paused))
    })
    const tique = setInterval(() => {
      if (Date.now() < travadoAte || pendente === 0) return
      const fatia = Math.min(pendente, cenario.porTique)
      pendente -= fatia
      flow.parsed(fatia)
    }, TIQUE_MS)

    const terminar = (travou) => {
      clearInterval(tique)
      clearTimeout(limite)
      const texto = pedacos.join('')
      const recebidas = new Set(texto.match(/\d{8}(?= x{50})/g)).size
      manager.kill(id, { force: true })
      resolve({
        linhas,
        faltaram: linhas - recebidas,
        temFim: /\nFIM\r?\n/.test(texto),
        pausadoNoFim: flow.paused,
        travou,
        ms: Date.now() - inicio,
      })
    }
    const limite = setTimeout(() => terminar(true), TEMPO_LIMITE_MS)

    manager.spawn(id, {
      command: process.execPath,
      args: [EMISSOR, String(linhas)],
      cwd,
      cols: 80,
      rows: 24,
      onData: (data) => {
        pedacos.push(data)
        pendente += data.length
        flow.written(data.length)
      },
      onExit: () => terminar(false),
    })
  })
}

function resumir(cenario, variante, execucoes) {
  const perdidas = execucoes.filter((e) => e.faltaram > 0 || !e.temFim || e.travou)
  return {
    cenario: cenario.nome,
    variante,
    execucoes: execucoes.length,
    pausadasNoFim: execucoes.filter((e) => e.pausadoNoFim).length,
    comPerda: perdidas.length,
    semFim: execucoes.filter((e) => !e.temFim).length,
    maiorPerdaEmLinhas: Math.max(0, ...execucoes.map((e) => e.faltaram)),
    travadas: execucoes.filter((e) => e.travou).length,
    msMediano: execucoes.map((e) => e.ms).sort((a, b) => a - b)[Math.floor(execucoes.length / 2)],
  }
}

function tabela(linhas) {
  return [
    `### Fim da saída do PTY com pausa: ${process.platform} ${os.release()} (${process.arch}), Node ${process.version}`,
    '',
    '| Cenário | Spawn | Execuções | Pausadas no fim | Com perda | Sem FIM | Maior perda (linhas) | Travaram | ms (mediana) |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...linhas.map(
      (l) =>
        `| ${l.cenario} | ${l.variante} | ${l.execucoes} | ${l.pausadasNoFim} | ${l.comPerda} | ${l.semFim} | ${l.maiorPerdaEmLinhas} | ${l.travadas} | ${l.msMediano} |`,
    ),
    '',
  ].join('\n')
}

async function main() {
  const { values } = parseArgs({
    options: { runs: { type: 'string', default: '50' }, summary: { type: 'string' }, report: { type: 'string' } },
  })
  const runs = Number(values.runs)
  if (!Number.isInteger(runs) || runs < 1) throw new Error(`--runs inválido: ${values.runs}`)

  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pty-saida-'))
  const app = new PtyProcessManager()
  // Antes do controle: prepara o spawn-helper do node-pty (macOS).
  app.resolveSpawnPty()
  const variantes = [
    ['app', app],
    ['node-pty cru (controle)', new PtyProcessManager({ spawnPty: require('node-pty').spawn })],
  ]

  const linhas = []
  for (const [indice, cenario] of CENARIOS.entries()) {
    const vezes = Math.max(1, Math.round(runs * (cenario.fracaoDasExecucoes ?? 1)))
    for (const [variante, manager] of variantes) {
      const execucoes = []
      for (let i = 0; i < vezes; i += 1) {
        execucoes.push(await executar(manager, `saida-${indice}-${i}`, cenario, cenario.linhas(i), cwd))
      }
      linhas.push(resumir(cenario, variante, execucoes))
      console.log(JSON.stringify(linhas.at(-1)))
    }
  }

  const texto = tabela(linhas)
  console.log(`\n${texto}`)
  if (values.summary) fs.appendFileSync(values.summary, `${texto}\n`)
  if (values.report) {
    fs.writeFileSync(values.report, JSON.stringify({ platform: process.platform, arch: process.arch, linhas }, null, 2))
  }

  const perdasDoApp = linhas.filter((l) => l.variante === 'app' && l.comPerda > 0)
  if (perdasDoApp.length > 0) {
    console.error(`O app perdeu o fim da saída em ${perdasDoApp.length} cenário(s).`)
    process.exitCode = 1
  }
  if (process.platform === 'linux' && !linhas.some((l) => l.variante !== 'app' && l.comPerda > 0)) {
    console.error('O controle não perdeu nada: este runner não reproduz o defeito, a prova não vale.')
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
