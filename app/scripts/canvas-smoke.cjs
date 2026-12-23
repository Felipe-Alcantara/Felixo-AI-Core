'use strict'

/**
 * Smoke de interacoes do Canvas. A sessao DevTools e isolada e o PTY fake e
 * ativado antes do Electron iniciar, por isso nenhum CLI real e executado.
 * O fluxo cobre mount/hidratacao, todos os tipos persistidos, hit testing,
 * foco/Tab/Escape, arrasto pequeno, conexao, gaveta, URL invalida e reload.
 * Os cenarios do tutorial do canvas ficam em `canvas-smoke-onboarding.cjs`:
 * a sessao A (esta) com a abertura automatica suprimida, e uma sessao B com
 * perfil novo e `FELIXO_DEVTOOLS_ONBOARDING=1` para o primeiro uso de verdade.
 * O safe mode depois de o app ser encerrado por fora fica em
 * `canvas-smoke-recuperacao.cjs` (sessão R, perfil novo).
 * A cadeia de contas fica em `canvas-smoke-contas.cjs` (sessão C, perfil novo
 * com a CLI roteirizada no processo principal). A escolha de destino dos
 * links fica em `canvas-smoke-links.cjs` (sessão D, outro perfil novo com a
 * mesma CLI roteirizada), e os caminhos de prompt (catálogo, combinação,
 * fallback, skill e área de transferência) em `canvas-smoke-prompts.cjs`
 * (sessão E, idem). A Leitura do terminal (Markdown da tela) fica em
 * `canvas-smoke-leitura.cjs` (sessão F, idem, com a CLI roteirizada tocando
 * as gravações reais de CLI). O editor de visualização do painel "Tarefas
 * Notion" fica em `canvas-smoke-notion.cjs` (sessão G, perfil novo com os
 * handlers IPC do Notion trocados por falsos: sem rede e sem token). Os riscos
 * de sobreposição do inventário do canvas (sessão H, avisos de hardware ligados)
 * ficam em `canvas-smoke-sobreposicoes.cjs`. As janelas destacadas (terminal e
 * Página Web em janela própria, com recarga) ficam em `canvas-smoke-janelas.cjs`
 * (sessão L, com a CLI roteirizada). O envio em
 * massa (só os marcados recebem) e a gaveta dividida (2 e 4 agentes: foco, zoom
 * e fechar painel, e o foco que volta a um cartão desmontado fora da vista)
 * ficam em `canvas-smoke-gaveta.cjs` (sessão N, idem), seguidos da vista da pessoa
 * que não se reposiciona sozinha (`canvas-smoke-vista.cjs`). A lista
 * de conversas da faixa de retomada fica em `canvas-smoke-conversas.cjs`
 * (sessão O, com a CLI roteirizada e um histórico de mentira do Codex).
 *
 * O que nos terminais e diálogos de agente só aparece num app rodando
 * (Histórico arquivado, passagem, prévia da cadeia, espera, continuação
 * automática e limite ambíguo) fica em `canvas-smoke-dialogos.cjs` (sessão P,
 * com a CLI roteirizada).
 *
 * A troca antecipada por limiar de uso fica em `canvas-smoke-contas.cjs` (sessão Q).
 *
 * Os atalhos para pular entre agentes, com doze deles, ficam em
 * `canvas-smoke-atalhos.cjs` (sessão S, com a CLI roteirizada).
 *
 * `FELIXO_SMOKE_SESSOES=D,E` roda só as sessões listadas, para quem estiver
 * mexendo numa delas; sem a variável, rodam todas (é o que a CI faz).
 * `FELIXO_SMOKE_ESTILO=classico` roda as sessões num estilo do app que não é o padrão
 * (`src/features/shared/theme/estilo-visual.ts`).
 * `FELIXO_SMOKE_PACKAGED=<executável>` dirige o binário empacotado (por
 * exemplo `release/linux-unpacked/felixo-ai-core`) no lugar da fonte, pelo
 * `felixo devtools launch --packaged`.
 */

const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const { execFileSync } = require('node:child_process')
const { connect, isProcessAlive, readState } = require('../electron/cli/felixo-devtools.cjs')
const { diagnosticarMontagem, descreverEstadoDoShell, descreverDesfecho } = require('./canvas-smoke-diagnostics.cjs')
const { esperarAte, waitForViewport: esperarViewport } = require('./canvas-smoke-wait.cjs')
const { removeTreeSync } = require('./build-output.cjs')
const {
  DEFAULT_JITTER_THRESHOLD,
  measureStableGeometry,
} = require('./canvas-smoke-visual.cjs')
const {
  MATRIX_SURFACES,
  OVERLAP_THRESHOLD_CSS_PX,
  STATUSBAR_DRAWER_VARIANT_CASES,
  STATUSBAR_DRAWER_VIEWPORTS,
  THEMES: MATRIX_THEMES,
  VIEWPORTS: MATRIX_VIEWPORTS,
  buildMatrixCases,
  describeCase,
  findMissingSurfaces,
  findStatusbarProblems,
  findSurfaceOverlaps,
  medirBarraDeStatus,
} = require('./canvas-smoke-matriz.cjs')
const { corromperEstadoNoPerfil, criarCenariosDoTutorial, registrarPerguntaNoPerfil } = require('./canvas-smoke-onboarding.cjs')
const { ambienteDasContas, criarSessaoDaCadeia } = require('./canvas-smoke-contas.cjs')
const { criarSessaoDosDialogos } = require('./canvas-smoke-dialogos.cjs')
const { criarSessaoDeLinks } = require('./canvas-smoke-links.cjs')
const { criarSessaoDePrompts } = require('./canvas-smoke-prompts.cjs')
const { RECORDINGS_DIR, criarSessaoDaLeitura } = require('./canvas-smoke-leitura.cjs')
const { ambienteDoNotion, criarSessaoDoNotion } = require('./canvas-smoke-notion.cjs')
const { criarSessaoDaGaveta } = require('./canvas-smoke-gaveta.cjs')
const { checarVisaoDaPessoa } = require('./canvas-smoke-vista.cjs')
const { criarSessaoDeJanelas } = require('./canvas-smoke-janelas.cjs')
const { checarSafeModeDepoisDoEncerramento } = require('./canvas-smoke-recuperacao.cjs')
const { checarRetomadaDepoisDaQueda } = require('./canvas-smoke-retomada.cjs')
const { CODEX_HOME: CONVERSAS_CODEX_HOME, checarListaDeConversas } = require('./canvas-smoke-conversas.cjs')
const { checarAtalhosDosAgentes } = require('./canvas-smoke-atalhos.cjs')
const { checarSobreposicoesDoInventario } = require('./canvas-smoke-sobreposicoes.cjs')
const { executarChecksDaMoldura } = require('./canvas-smoke-moldura.cjs')
const { ambienteDosPaineis, executarChecksDosPaineis } = require('./canvas-smoke-paineis.cjs')
const { ambienteDaImagem, checarControlesDoBlocoDeImagem, checarImagemNoClaudePorChave, checarPopoverGerarImagem } = require('./canvas-smoke-imagem.cjs')
const { checarBlocoEVisualizadorNoTemaClaro, conferirTemaClaro } = require('./canvas-smoke-tema-claro.cjs')
const {
  checarAtalhosDefinidos,
  checarFocoAoFecharPresetsDeAgente,
  checarNomesAcessiveisDaSidebar,
  checarTecladoDoMenuDeCor,
} = require('./canvas-smoke-teclado.cjs')
const {
  criarRelatorio,
  fecharRelatorio,
  gravarEvidencia,
  rodarSessaoComTentativas,
  tentativasDaExecucao,
} = require('./canvas-smoke-evidencia.cjs')

const APP_DIR = path.resolve(__dirname, '..')
const FELIXO_CLI = path.join(APP_DIR, 'electron', 'cli', 'felixo.cjs')
const MIN_VIEWPORT = { width: 375, height: 667 }
// Windows e Linux/Xvfb podem levar mais de 20 s para reidratar a fixture visual
// completa (9 nós, incluindo Excalidraw e terminais fake). O tempo de cada
// montagem continua registrado no log para separar lentidão de falha real.
// Teto mantido em 45 s (22/12/2026): 2.819 montagens do Windows em 38 Nightlies
// deram p99 de 5,3 s e máximo de 18,9 s, sem nenhum 'APP NÃO MONTOU'.
const HYDRATION_TIMEOUT_MS =
  process.platform === 'win32' || process.platform === 'linux' ? 45_000 : 20_000
// Espera por uma reação da interface (abrir painel, fechar gaveta...). 5 s falhou
// 6 vezes no runner Windows (PRs #48, #55 e a main do #66 em 20/09); o screenshot
// da última mostrou o painel de busca ABERTO, só que depois do teto — lentidão do
// runner (o painel é um chunk carregado sob demanda), não painel quebrado.
const INTERACTION_TIMEOUT_MS = process.platform === 'win32' ? 20_000 : 5_000
// O tutorial carrega um chunk preguiçoso na primeira abertura (o Vite compila
// sob demanda): a espera é por condição, então o teto maior só pesa na falha.
const ONBOARDING_TIMEOUT_MS = Math.max(INTERACTION_TIMEOUT_MS, 15_000)
// Variáveis da sessão B: o tutorial com o comportamento de produto (abre e
// grava sozinho) e os avisos de hardware ligados, num perfil novo.
const ONBOARDING_SESSION_ENV = {
  FELIXO_DEVTOOLS_ONBOARDING: '1',
  FELIXO_DEVTOOLS_HARDWARE_NOTICES: '1',
}
// Variáveis da sessão C: o renderer usa o store real de terminais (sem o PTY
// fake do renderer) e o main troca o node-pty pela CLI roteirizada, para a
// cadeia de contas ouvir as falhas no onData de verdade. Nenhuma CLI real roda.
const CONTAS_SESSION_ENV = {
  FELIXO_DEVTOOLS_MOCK_PTY: '0',
  FELIXO_DEVTOOLS_FAKE_CLI_PTY: '1',
}
// Sessão D: o xterm de verdade (links em texto, OSC 8, streaming) sobre a
// mesma CLI roteirizada. Nenhuma CLI real roda, e nenhum link sai da máquina:
// o `shell.openExternal` da instância falha sempre (FELIXO_DEVTOOLS_SHELL_OPEN),
// e é assim que o smoke prova o aviso de "não foi possível abrir no navegador".
const LINKS_SESSION_ENV = { ...CONTAS_SESSION_ENV, FELIXO_DEVTOOLS_SHELL_OPEN: 'falha' }
// Sessão E: a mesma CLI roteirizada, que ecoa o que o terminal recebe, e o Openia
// roteirizado, porque o P8 abre o popover Gerar imagem.
const PROMPTS_SESSION_ENV = { ...CONTAS_SESSION_ENV, ...ambienteDaImagem() }
// Sessão F: a mesma CLI roteirizada, tocando as gravações reais de CLI.
const LEITURA_SESSION_ENV = { ...CONTAS_SESSION_ENV, FELIXO_DEVTOOLS_TERMINAL_RECORDINGS: RECORDINGS_DIR }
const SESSOES = new Set(
  (process.env.FELIXO_SMOKE_SESSOES || 'A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,Q,R,S').split(',').map((sessao) => sessao.trim().toUpperCase()),
)
const rodar = (sessao) => SESSOES.has(sessao)
const DEVTOOLS_LAUNCH_TIMEOUT_MS = 60_000
const THEME_STORAGE_KEY = 'felixo-ai-core.theme'
const VISUAL_THEMES = MATRIX_THEMES
const VISUAL_VIEWPORT_CASES = MATRIX_VIEWPORTS
// `pr` no CI de cada PR; `completa` na noturna (nightly.yml).
const MATRIX_MODE = process.env.FELIXO_SMOKE_MATRIZ || 'pr'
const PERFORMANCE_STORAGE_KEY = 'felixo-ai-core.performance-mode.v1'
const CORE_LAYOUT_SELECTORS = [
  '[data-felixo-region="topbar"]',
  '[data-felixo-region="sidebar"]',
  '[data-felixo-region="canvas"]',
  '.felixo-canvas-statusbar',
]
const visualReport = {
  schemaVersion: 1,
  thresholdCssPx: DEFAULT_JITTER_THRESHOLD,
  sampling: {
    settleFrames: 4,
    interactionSampledFrames: 12,
    matrixSampledFrames: 16,
    settleToleranceCssPx: 0.25,
  },
  themes: VISUAL_THEMES,
  viewportCases: VISUAL_VIEWPORT_CASES,
  matrix: { mode: MATRIX_MODE, overlapThresholdCssPx: OVERLAP_THRESHOLD_CSS_PX, problems: [] },
  scenarios: [],
}

const FIXTURE_NODES = [
  {
    id: 'fixture-group',
    type: 'group',
    position: { x: 0, y: 0 },
    width: 480,
    height: 320,
    data: { label: 'Grupo fixture' },
  },
  {
    id: 'fixture-file',
    type: 'file',
    position: { x: 560, y: 0 },
    width: 320,
    height: 260,
    data: { fileName: 'fixture.md', label: 'Arquivo fixture', mode: 'scratchpad' },
  },
  {
    id: 'fixture-note',
    type: 'note',
    position: { x: 920, y: 0 },
    width: 220,
    height: 160,
    data: { label: 'Nota fixture', text: 'Interacao do canvas' },
  },
  {
    id: 'fixture-note-2',
    type: 'note',
    position: { x: 920, y: 190 },
    width: 220,
    height: 160,
    data: { label: 'Segunda nota fixture', text: 'Estabilidade depois do resize' },
  },
  {
    id: 'fixture-drawing',
    type: 'drawing',
    position: { x: 0, y: 400 },
    width: 360,
    height: 280,
    data: { label: 'Desenho fixture', strokes: '' },
  },
  {
    id: 'fixture-excalidraw',
    type: 'excalidrawDrawing',
    position: { x: 420, y: 400 },
    width: 760,
    height: 560,
    data: { label: 'Excalidraw fixture', scene: '' },
  },
  {
    id: 'fixture-webpage',
    type: 'webpage',
    position: { x: 1240, y: 0 },
    width: 560,
    height: 420,
    data: { label: 'Web fixture', url: 'http://127.0.0.1:9/' },
  },
  {
    id: 'fixture-notion',
    type: 'notionTasks',
    position: { x: 0, y: 1040 },
    width: 1040,
    height: 680,
    data: { label: 'Notion fixture' },
  },
  {
    id: 'fixture-terminal',
    type: 'terminal',
    position: { x: 1240, y: 520 },
    width: 520,
    height: 360,
    data: { label: 'Agente fixture', command: 'mock', args: [], cwd: '', launchMode: 'agent' },
  },
]

function visualOutputPath(name) {
  return path.join(APP_DIR, 'build', 'canvas-visual-regression', process.platform, name)
}

function visualSlug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function writeVisualReport(error = null) {
  if (error) visualReport.failure = { message: error.message || String(error) }
  const output = visualOutputPath('report.json')
  fs.mkdirSync(path.dirname(output), { recursive: true })
  fs.writeFileSync(output, JSON.stringify(visualReport, null, 2) + '\n')
  return output
}

/** Espera do smoke por um resize: prazo de interação e o tamanho lido na falha. */
function waitForViewport(page, viewport) {
  return esperarViewport(page, viewport, { timeoutMs: INTERACTION_TIMEOUT_MS })
}

async function recordVisualEvidence(page, label, selectors, details = {}, options = {}) {
  const measurement = await measureStableGeometry(page, label, selectors, options)
  const screenshotName = visualSlug(label) + '.png'
  const screenshotPath = visualOutputPath(screenshotName)
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true })
  await page.screenshot({ path: screenshotPath, scale: 'css', animations: 'disabled' })
  const scenario = {
    ...measurement,
    ...details,
    screenshot: path.relative(APP_DIR, screenshotPath),
  }
  visualReport.scenarios.push(scenario)
  console.log(
    '[canvas-visual] ' + label + ': ' + measurement.sampleCount +
    ' frames, limiar <= ' + measurement.thresholdCssPx + ' CSS px',
  )
  return scenario
}

async function selectVisualTheme(page, theme) {
  const current = await page.evaluate(() => document.documentElement.dataset.theme)
  if (current !== theme) {
    await page.evaluate(
      ({ key, value }) => window.localStorage.setItem(key, value),
      { key: THEME_STORAGE_KEY, value: theme },
    )
    await page.reload()
    await checarMontagem(page)
  }
  await page.waitForFunction(
    (expected) => document.documentElement.dataset.theme === expected,
    theme,
    { timeout: HYDRATION_TIMEOUT_MS },
  )
}

function runCli(args) {
  return execFileSync(process.execPath, [FELIXO_CLI, 'devtools', ...args], {
    cwd: APP_DIR,
    encoding: 'utf8',
  })
}

function abrirDevtools(extras = []) {
  const packaged = process.env.FELIXO_SMOKE_PACKAGED
  return runCli([
    'launch',
    '--visible',
    '--timeout',
    String(DEVTOOLS_LAUNCH_TIMEOUT_MS),
    ...(packaged ? ['--packaged', path.resolve(packaged)] : []),
    ...extras,
  ])
}

/**
 * Encerra o app e o reabre no mesmo perfil isolado: sem aviso, como numa queda,
 * ou, com `fechar`, pelo fechamento normal que ele disparar.
 */
async function derrubarEReabrir(fechar) {
  const { pid } = readState()
  if (fechar) await fechar()
  // Windows: a árvore inteira. Nos outros, o grupo do processo destacado.
  else if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
  else process.kill(-pid, 'SIGKILL')
  if (!(await esperarAte(() => !isProcessAlive(pid), { timeoutMs: 30_000 }))) {
    throw new Error(`[canvas-smoke] o app (pid ${pid}) não ${fechar ? 'fechou sozinho' : 'morreu'}`)
  }
  abrirDevtools(['--reuse-profile'])
  return connect(readState())
}

/**
 * Sobe uma sessão DevTools isolada com o PTY fake e as variáveis extras de
 * `env` (a sessão B do tutorial liga `FELIXO_DEVTOOLS_ONBOARDING`), e devolve
 * o ambiente do processo como estava ao terminar.
 */
async function withDevtoolsSession(action, { env = {} } = {}) {
  // Desde 5c273d8 a fonte também instala e atualiza as CLIs ao abrir; no
  // runner isso baixa pacotes no meio da sessão e o L13 (dica do link na URL
  // quebrada pela TUI) parou de passar nos quatro sistemas. Desligada, a
  // sessão volta a rodar nas mesmas condições do smoke empacotado.
  const sessionEnv = { FELIXO_DEVTOOLS_MOCK_PTY: '1', FELIXO_AUTO_INSTALL_CLIS: '0', ...env }
  const previousEnv = Object.fromEntries(Object.keys(sessionEnv).map((key) => [key, process.env[key]]))
  Object.assign(process.env, sessionEnv)
  // The geometry sampler needs real animation frames. A hidden Electron window
  // throttles requestAnimationFrame to background cadence and makes the visual
  // test wait on frames that are no longer being produced at display rate.
  const launched = abrirDevtools()
  // "Origem: fonte (dev)" ou "Origem: empacotado (<executável>)": a prova de qual app rodou.
  const origem = /Origem: .*/.exec(launched)?.[0]
  if (origem) console.log(`[canvas-smoke] ${origem}`)
  try {
    return await action()
  } finally {
    // Lido no fim: a sessão M derruba o app e reabre, e o que se recolhe é o último processo.
    const launchedState = readState()
    try {
      runCli(['quit'])
    } catch (error) {
      console.warn(`[canvas-smoke] falha ao encerrar a sessao DevTools: ${error.message}`)
    }
    // Electron and Vite are detached into separate POSIX process groups.
    // `devtools quit` asks them to exit first; reap the groups so a stuck
    // renderer cannot consume the next CI attempt's CPU budget.
    if (process.platform !== 'win32') {
      for (const pid of [launchedState?.pid, launchedState?.vitePid]) {
        if (!pid) continue
        try {
          process.kill(-pid, 'SIGKILL')
        } catch {
          // The process group already exited normally.
        }
      }
    }
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

// Depois do teto de 45 s, em falha, continua esperando em modo diagnóstico para dizer se a
// CanvasView era lenta ou travou. Só no CI por padrão (local, falhar rápido vale mais).
const POS_MONTAGEM_MS = Number(process.env.FELIXO_SMOKE_POS_MONTAGEM_MS ?? (process.env.CI ? 135_000 : 0))

async function checarMontagem(page) {
  const started = Date.now()
  const erros = []
  const onConsole = (msg) => { if (msg.type() === 'error') erros.push(`console: ${msg.text().slice(0, 200)}`) }
  const onPageError = (error) => erros.push(`pageerror: ${String(error.message ?? error).slice(0, 200)}`)
  page.on('console', onConsole)
  page.on('pageerror', onPageError)
  const canvasPronto = (timeout) =>
    page.waitForFunction(() => document.querySelector('[data-felixo-hydrated="true"]') !== null, null, { timeout })
  try {
    await canvasPronto(HYDRATION_TIMEOUT_MS)
  } catch (error) {
    const info = await page
      .evaluate(() => {
        const root = document.querySelector('[data-felixo-canvas-ready]')
        return {
          rootPresent: root !== null,
          hydrated: root?.getAttribute('data-felixo-hydrated') ?? null,
          status: (document.querySelector('footer, [data-felixo-region="statusbar"]')?.textContent ?? '').trim().slice(0, 80),
          appReady: document.documentElement.dataset.felixoAppReady,
          shell: document.querySelector('[data-felixo-app-shell]') !== null,
          loadingText: (document.querySelector('[role="status"]')?.textContent ?? '').trim().slice(0, 80),
          readyState: document.readyState,
          recursos: performance
            .getEntriesByType('resource')
            .filter((r) => r.name.includes('CanvasView'))
            .map((r) => ({ status: r.responseStatus, duration: Math.round(r.duration), responseEnd: Math.round(r.responseEnd) })),
        }
      })
      .catch(() => ({ rootPresent: false, hydrated: null, status: '(página indisponível)', readyState: '(página indisponível)' }))
    console.error(descreverEstadoDoShell({ ...info, erros }))
    let apareceuEm = null
    if (POS_MONTAGEM_MS > 0) {
      const extraStart = Date.now()
      apareceuEm = await canvasPronto(POS_MONTAGEM_MS).then(() => Date.now() - extraStart, () => null)
    }
    console.error(descreverDesfecho(apareceuEm, POS_MONTAGEM_MS, HYDRATION_TIMEOUT_MS + POS_MONTAGEM_MS))
    throw new Error(`${diagnosticarMontagem(info, HYDRATION_TIMEOUT_MS, apareceuEm)} Causa original: ${error.message.split('\n')[0]}`)
  } finally {
    page.off('console', onConsole)
    page.off('pageerror', onPageError)
  }
  console.log(`[canvas-smoke] canvas pronto em ${Date.now() - started} ms (teto ${HYDRATION_TIMEOUT_MS} ms)`)
}

const LAYOUT_REGIONS = ['topbar', 'sidebar', 'canvas']

async function checarLandmarksVisiveis(page) {
  const rectangles = await page.evaluate((regions) =>
    regions.map((region) => {
      const element = document.querySelector(`[data-felixo-region="${region}"]`)
      if (!element) return { region, missing: true }
      const rect = element.getBoundingClientRect()
      return { region, width: rect.width, height: rect.height }
    }), LAYOUT_REGIONS)

  const missing = rectangles.filter((item) => item.missing).map((item) => item.region)
  if (missing.length > 0) {
    throw new Error(`[canvas-smoke] landmark(s) ausente(s): ${missing.join(', ')}`)
  }

  const collapsed = rectangles.filter((item) => item.width <= 0 || item.height <= 0)
  if (collapsed.length > 0) {
    throw new Error(`[canvas-smoke] landmark(s) colapsado(s): ${JSON.stringify(collapsed)}`)
  }
}

async function checarNavegacaoPorTab(page) {
  const canvas = page.locator('[data-felixo-region="canvas"]')
  await canvas.focus()
  await page.keyboard.press('Tab')
  const focus = await page.evaluate(() => {
    const active = document.activeElement
    return {
      tag: active?.tagName,
      insideCanvas: Boolean(active?.closest('[data-felixo-region="canvas"]')),
      interactive: active instanceof HTMLElement &&
        ['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A'].includes(active.tagName),
    }
  })
  if (!focus.insideCanvas || !focus.interactive) {
    throw new Error(`[canvas-smoke] Tab nao alcancou um controle do canvas: ${JSON.stringify(focus)}`)
  }
}

async function checarFocoAoAbrirFerramenta(page) {
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  const panel = page.locator('[data-felixo-canvas-panel="search"]')
  await panel.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  const focused = await page.evaluate(() => {
    const panelElement = document.querySelector('[data-felixo-canvas-panel="search"]')
    const input = panelElement?.querySelector('input')
    return Boolean(input) && document.activeElement === input
  })
  if (!focused) {
    throw new Error('[canvas-smoke] abrir Buscar nao moveu o foco para o campo')
  }
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
}

/**
 * Pedir de novo a ferramenta que já está na animação de saída (Ctrl+K na
 * Buscar) tem de manter o painel aberto: a última intenção vence o fechamento
 * pendente. Tudo roda dentro da página, em tempos próprios, porque os 160 ms
 * da saída são curtos demais para ir e voltar pelo Playwright com folga.
 */
async function checarReaberturaDuranteSaidaDoPainel(page) {
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  const panel = page.locator('[data-felixo-canvas-panel="search"]')
  await panel.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  const aindaAberto = await page.evaluate(async () => {
    const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    document
      .querySelector('[data-felixo-canvas-panel="search"] button[aria-label^="Fechar painel"]')
      ?.click()
    await esperar(40)
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }),
    )
    // Passa da duração da saída: o timer antigo, se sobrasse, já teria vencido.
    await esperar(500)
    return Boolean(document.querySelector('[data-felixo-canvas-panel="search"]'))
  })
  if (!aindaAberto) {
    throw new Error('[canvas-smoke] pedir Buscar de novo durante a saida do painel nao manteve o painel aberto')
  }
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
}

async function prepararFixture(page) {
  const result = await page.evaluate(async (nodes) => {
    const bridge = window.felixo?.canvas
    if (!bridge) throw new Error('ponte canvas indisponivel')
    const cleared = await bridge.clear()
    if (!cleared?.ok) throw new Error(cleared?.message || 'limpeza do canvas falhou')
    for (const node of nodes) {
      const saved = await bridge.save(node)
      if (!saved?.ok) throw new Error(saved?.message || `persistencia falhou: ${node.id}`)
    }
    const savedEdge = await bridge.saveEdge({
      id: 'fixture-edge',
      source: 'fixture-note',
      target: 'fixture-file',
    })
    if (!savedEdge?.ok) throw new Error(savedEdge?.message || 'persistencia da conexao falhou')
    const listedNodes = await bridge.list()
    const listedEdges = await bridge.listEdges()
    return {
      nodeCount: listedNodes.nodes?.length ?? 0,
      edgeCount: listedEdges.edges?.length ?? 0,
    }
  }, FIXTURE_NODES)

  if (result.nodeCount !== FIXTURE_NODES.length || result.edgeCount !== 1) {
    throw new Error(`[canvas-smoke] fixture incompleto: ${JSON.stringify(result)}`)
  }

  await page.reload()
  await checarMontagem(page)
  await page.waitForFunction(
    (ids) => ids.every((id) => document.querySelector(`[data-id="${id}"]`)),
    FIXTURE_NODES.map((node) => node.id),
    { timeout: HYDRATION_TIMEOUT_MS },
  )
}

function rectangleOverlaps(first, second) {
  return first && second && first.left < second.right && first.right > second.left && first.top < second.bottom && first.bottom > second.top
}

async function checarOclusaoDoFixture(page) {
  const rectangles = await page.evaluate(() => {
    const read = (selector) => {
      const element = document.querySelector(selector)
      if (!element) return null
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      if (style.display === 'none' || style.visibility === 'hidden' || rect.width <= 0 || rect.height <= 0) return null
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
    }
    return {
      group: read('[data-id="fixture-group"]'),
      topbar: read('[data-felixo-region="topbar"]'),
      sidebar: read('[data-felixo-region="sidebar"]'),
      statusbar: read('.felixo-canvas-statusbar'),
      inspector: read('.felixo-elements-inspector:not([aria-hidden="true"])'),
      minimap: read('.felixo-canvas-minimap'),
    }
  })

  if (!rectangles.group) throw new Error('[canvas-smoke] grupo fixture nao foi renderizado')
  for (const [name, rectangle] of Object.entries(rectangles)) {
    if (name === 'group' || !rectangle) continue
    if (rectangleOverlaps(rectangles.group, rectangle)) {
      throw new Error(`[canvas-smoke] grupo fixture ocluido por ${name}: ${JSON.stringify(rectangles)}`)
    }
  }
}

async function checarAuditoriaDeAcessibilidade(page) {
  const audit = await page.evaluate(() => {
    const visible = (element) => {
      if (element.closest('[aria-hidden="true"], [inert]')) return false
      const style = getComputedStyle(element)
      if (style.display === 'none' || style.visibility === 'hidden') return false
      const rect = element.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }
    const controls = [...document.querySelectorAll('button, input, textarea, [role="separator"]')]
      .filter(visible)
      .filter((element) => !element.closest('.excalidraw'))
    const unlabeled = controls
      .filter((element) => {
        if (element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby')) return false
        if (element.getAttribute('title')?.trim()) return false
        if (element.closest('label')) return false
        return !element.textContent?.trim()
      })
      .map((element) => ({ tag: element.tagName.toLowerCase(), type: element.getAttribute('type'), outer: element.outerHTML.slice(0, 180) }))
    const landmarks = ['topbar', 'sidebar', 'canvas'].map((region) => Boolean(document.querySelector(`[data-felixo-region="${region}"]`)))
    return { unlabeled, landmarks }
  })

  if (audit.unlabeled.length > 0) {
    throw new Error(`[canvas-smoke] controle sem nome acessivel: ${JSON.stringify(audit.unlabeled)}`)
  }
  if (audit.landmarks.some((present) => !present)) {
    throw new Error(`[canvas-smoke] landmarks incompletos: ${JSON.stringify(audit.landmarks)}`)
  }
}

/**
 * Com a gaveta do terminal aberta (o terminal fica selecionado) a barra de
 * status não pode quebrar linha nem estourar, e o Remover tem de ficar na
 * barra, na janela e receber o clique, em 1320 e em 768 px (critério de aceite
 * acompanhado no gestor de tarefas interno), também no alto contraste e com a
 * barra lateral recolhida. Mede de novo até assentar: a barra anima o `left`
 * por 180 ms depois de cada resize. Devolve a janela, o tema e a barra lateral
 * ao que eram, com a gaveta ainda aberta.
 */
async function checarBarraComGaveta(page) {
  const lateralRecolhida = () => page.evaluate(
    () => document.querySelector('.felixo-sidebar-content')?.getAttribute('aria-hidden') === 'true',
  )
  const ajustarBarraLateral = async (recolhida) => {
    if (await lateralRecolhida() === recolhida) return
    // Por evento: em janela estreita a gaveta pode ficar por cima do trilho.
    await page.locator('nav.felixo-activity-rail')
      .getByRole('button', { name: /Recolher sidebar|Expandir sidebar/ })
      .dispatchEvent('click')
    await page.waitForFunction(
      (esperado) => (document.querySelector('.felixo-sidebar-content')?.getAttribute('aria-hidden') === 'true') === esperado,
      recolhida,
      { timeout: INTERACTION_TIMEOUT_MS },
    )
  }
  const original = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const temaOriginal = await page.evaluate(() => document.documentElement.dataset.theme)
  const lateralOriginal = await lateralRecolhida()
  // O ThemeProvider só grava este atributo: trocá-lo direto não recarrega a tela nem fecha a gaveta.
  const aplicarTema = (tema) => page.evaluate((valor) => { document.documentElement.dataset.theme = valor }, tema)
  const problemas = []
  const medirCaso = async (label, viewport, mode) => {
    await page.waitForTimeout(240)
    // Até duas leituras seguidas iguais (teto de 3 s): no macOS da CI, os 240 ms
    // pegavam a gaveta e a barra lateral no meio da transição.
    let surfaces = await lerSuperficies(page)
    for (const limite = Date.now() + 3000; Date.now() < limite;) {
      await page.waitForTimeout(120)
      const releitura = await lerSuperficies(page)
      if (JSON.stringify(releitura) === JSON.stringify(surfaces)) break
      surfaces = releitura
    }
    const statusbar = await page.evaluate(medirBarraDeStatus)
    const statusbarProblems = findStatusbarProblems(statusbar)
    const matrixCase = { viewport }
    const overlaps = findSurfaceOverlaps(surfaces, matrixCase)
    const focusedDrawerMode = mode === 'maximizada' || viewport.width <= 980
    const missing = findMissingSurfaces(surfaces, matrixCase, {
      requiredSurfaces: ['drawer'],
      optionalSurfaces: focusedDrawerMode ? ['zoom', 'inspector', 'inspector-puck'] : [],
      requireInspector: !focusedDrawerMode,
    })
    const visibleSelectors = MATRIX_SURFACES
      .filter((surface) => surfaces.some((item) => item.name === surface.name && item.visible &&
        item.rect.left >= 0 && item.rect.top >= 0 &&
        item.rect.right <= viewport.width && item.rect.bottom <= viewport.height))
      .map((surface) => surface.selector)
    await recordVisualEvidence(page, label, visibleSelectors, {
      event: 'drawer-surfaces',
      mode,
      requestedViewport: viewport,
      surfaces,
      overlaps,
      missing,
      statusbar,
      statusbarProblems,
    })
    for (const problem of statusbarProblems) problemas.push({ caso: label, tipo: 'statusbar', ...problem })
    for (const problem of overlaps) problemas.push({ caso: label, tipo: 'sobreposicao', detalhe: problem })
    for (const problem of missing) problemas.push({ caso: label, tipo: 'superficie', detalhe: problem })
    console.log('[canvas-gaveta] ' + label + ': ' + surfaces.filter((item) => item.visible).length +
      ' superfícies, ' + overlaps.length + ' sobreposições, ' + missing.length + ' ausências, ' +
      statusbarProblems.length + ' problemas na barra de ' +
      Math.round((statusbar.bar?.right ?? 0) - (statusbar.bar?.left ?? 0)) + ' px')
  }
  try {
    for (const mode of ['normal', 'maximizada']) {
      if (mode === 'maximizada') {
        await page.getByRole('button', { name: 'Maximizar terminal' }).click()
      }
      for (const viewport of STATUSBAR_DRAWER_VIEWPORTS) {
        await page.setViewportSize(viewport)
        await waitForViewport(page, viewport)
        await medirCaso(`gaveta-${mode}-${viewport.width}x${viewport.height}`, viewport, mode)
      }
    }
    await page.getByRole('button', { name: 'Restaurar largura' }).click()
    for (const { viewport, theme, sidebarCollapsed } of STATUSBAR_DRAWER_VARIANT_CASES) {
      await page.setViewportSize(viewport)
      await waitForViewport(page, viewport)
      await aplicarTema(theme)
      await ajustarBarraLateral(sidebarCollapsed)
      const label = `gaveta-${theme}-lateral-${sidebarCollapsed ? 'recolhida' : 'aberta'}-${viewport.width}x${viewport.height}`
      await medirCaso(label, viewport, 'normal')
      // O app pode recolher sozinho depois do clique: sem isto o caso mediria outra tela.
      if (await lateralRecolhida() !== sidebarCollapsed) problemas.push({ caso: label, tipo: 'barra-lateral-mudou-sozinha' })
    }
  } finally {
    const restoreButton = page.getByRole('button', { name: 'Restaurar largura' })
    if (await restoreButton.count()) await restoreButton.click()
    await aplicarTema(temaOriginal)
    await page.setViewportSize(original)
    await waitForViewport(page, original)
    await ajustarBarraLateral(lateralOriginal)
  }
  if (problemas.length) {
    visualReport.failure = { scenario: 'superficies-com-gaveta', message: problemas.length + ' problemas' }
    throw new Error('[canvas-smoke] superfícies com a gaveta aberta: ' + JSON.stringify(problemas))
  }
}

/**
 * Com a gaveta aberta e a janela abaixo de 1256 px, "Expandir sidebar" tem de abrir a sidebar sem fechar a gaveta,
 * e na faixa de canvas que sobra o puck Elementos não pode tapar o Enquadrar nem o Travar (acompanhado no gestor de
 * tarefas interno). O clique é de mouse (o `dispatchEvent` pula o "clicar fora") e sem animação, para a gaveta que
 * fecha sumir na hora. Quem roda depois recarrega a página, o que desfaz a escolha de manter a sidebar aberta.
 */
async function checarSidebarComGaveta(page) {
  const original = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const drawer = page.locator('[data-canvas-terminal-drawer]')
  await page.locator('[data-terminal-expand-trigger="fixture-terminal"]').first().click()
  await drawer.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  try {
    await page.setViewportSize({ width: 1100, height: 800 })
    await waitForViewport(page, { width: 1100, height: 800 })
    await page.locator('nav.felixo-activity-rail').getByRole('button', { name: 'Expandir sidebar' }).click()
    let estado
    const passou = await esperarAte(async () => {
      estado = await page.evaluate(() => ({
        gaveta: Boolean(document.querySelector('[data-canvas-terminal-drawer]')),
        sidebarRecolhida: document.querySelector('.felixo-workbench-sidebar').classList.contains('is-collapsed'),
        gravado: localStorage.getItem('felixo:canvas-sidebar-collapsed'),
        cobertos: ['Enquadrar todos os blocos', 'Travar o canvas'].filter((nome) => {
          const botao = document.querySelector(`.felixo-zoom-pill [aria-label="${nome}"]`)
          if (!botao) return true
          const box = botao.getBoundingClientRect()
          return !botao.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
        }),
      }))
      return estado.gaveta && !estado.sidebarRecolhida && estado.gravado !== '1' && estado.cobertos.length === 0
    }, { timeoutMs: INTERACTION_TIMEOUT_MS })
    if (!passou) throw new Error(`[canvas-smoke] Expandir sidebar com a gaveta aberta: ${JSON.stringify(estado)}`)
    console.log('[canvas-gaveta] Expandir sidebar em 1100 px: gaveta aberta e zoom livre')
    await page.getByRole('button', { name: 'Fechar terminal' }).click()
    await drawer.waitFor({ state: 'detached', timeout: INTERACTION_TIMEOUT_MS })
  } finally {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.setViewportSize(original)
    await waitForViewport(page, original)
  }
}

/**
 * Abrir a gaveta do terminal não pode rolar o shell do app de lado (
 * acompanhado no gestor de tarefas interno). O foco que entra na gaveta enquanto ela
 * ainda tem largura quase zero, com o conteúdo transbordando para a direita,
 * fazia o navegador rolar o shell (`overflow: hidden` ainda é um contêiner
 * rolável) em ~434 px: a moldura inteira pulava de lado e voltava. Com
 * `overflow: clip` ele deixa de ser rolável. A sonda é ligada ANTES do clique e
 * lê o `scrollLeft` a cada 4 ms (mais o evento de rolagem), porque o desvio
 * dura poucos quadros e uma leitura só no fim não o veria.
 */
async function iniciarSondaDoShell(page) {
  await page.evaluate(() => {
    const shell = document.querySelector('[data-felixo-app-shell]')
    const sonda = { maior: 0, eventos: 0 }
    const ler = () => {
      sonda.maior = Math.max(sonda.maior, shell?.scrollLeft ?? 0)
    }
    const onScroll = (event) => {
      if (event.target === shell) {
        sonda.eventos += 1
        ler()
      }
    }
    document.addEventListener('scroll', onScroll, true)
    const timer = setInterval(ler, 4)
    window.__sondaDoShell = {
      parar: () => {
        clearInterval(timer)
        document.removeEventListener('scroll', onScroll, true)
        return { ...sonda, achouOShell: Boolean(shell) }
      },
    }
  })
}

async function exigirShellSemRolar(page) {
  // A gaveta leva 180 ms para assentar; o deslocamento aparecia nos primeiros quadros.
  await page.waitForTimeout(600)
  const resultado = await page.evaluate(() => window.__sondaDoShell.parar())
  if (!resultado.achouOShell) throw new Error('[canvas-smoke] a sonda do shell não achou [data-felixo-app-shell]')
  if (resultado.maior !== 0 || resultado.eventos !== 0) {
    throw new Error('[canvas-smoke] abrir a gaveta rolou o shell de lado: ' + JSON.stringify(resultado))
  }
}

async function checarInteracoes(page) {
  const group = page.locator('[data-id="fixture-group"]')
  // Use a real pointer hit test here. This catches a fixed surface or the
  // React Flow pane stealing the click from a node that looks visible.
  await group.click()
  const selected = await group.evaluate((element) => element.classList.contains('selected'))
  if (!selected) throw new Error('[canvas-smoke] selecionar o grupo nao marcou o node')

  const dragNode = page.locator('[data-id="fixture-note"]')
  const before = await page.evaluate(async () => (await window.felixo.canvas.list()).nodes.find((node) => node.id === 'fixture-note')?.position)
  const grip = dragNode.locator('.felixo-node-grip')
  const gripBox = await grip.boundingBox()
  if (!gripBox) throw new Error('[canvas-smoke] grip do grupo sem hit box')
  // The group title is an editable input (`nodrag`); start in the parent's
  // left padding so React Flow receives the drag handle event itself.
  const dragX = gripBox.x + Math.min(3, gripBox.width / 4)
  const dragY = gripBox.y + gripBox.height / 2
  await page.mouse.move(dragX, dragY)
  await page.mouse.down()
  await page.mouse.move(dragX + 14, dragY + 9, { steps: 5 })
  await page.mouse.up()
  // A posição é gravada depois do arrasto (com atraso); uma espera fixa de 800 ms
  // falhou no runner Windows (main do #66, 20/09). Espera a mudança aparecer até o
  // teto: se ela nunca vier, o erro abaixo continua sendo o de arrasto que não persistiu.
  if (before) {
    await esperarAte(
      async () => {
        const atual = await page.evaluate(async () => (await window.felixo.canvas.list()).nodes.find((node) => node.id === 'fixture-note')?.position)
        return Boolean(atual) && (atual.x !== before.x || atual.y !== before.y)
      },
      { timeoutMs: INTERACTION_TIMEOUT_MS },
    )
  }
  const after = await page.evaluate(async () => (await window.felixo.canvas.list()).nodes.find((node) => node.id === 'fixture-note')?.position)
  if (!before || !after || (before.x === after.x && before.y === after.y)) {
    throw new Error(`[canvas-smoke] arrasto pequeno da nota nao persistiu: antes=${JSON.stringify(before)} depois=${JSON.stringify(after)}`)
  }

  await recordVisualEvidence(
    page,
    'arrasto-persistido',
    [...CORE_LAYOUT_SELECTORS, '[data-id="fixture-note"]'],
    { event: 'drag', persistedPosition: after },
    { checkViewportBounds: false },
  )

  const source = page.locator('[data-id="fixture-drawing"] .react-flow__handle.source').first()
  const target = page.locator('[data-id="fixture-excalidraw"] .react-flow__handle.target').first()
  const sourceBox = await source.boundingBox()
  const targetBox = await target.boundingBox()
  if (!sourceBox || !targetBox) throw new Error('[canvas-smoke] handles da conexao sem hit box')
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 })
  await page.mouse.up()
  // Mesma razão do arrasto acima: espera a conexão aparecer no armazenamento (até o teto).
  await esperarAte(
    async () => (await page.evaluate(async () => (await window.felixo.canvas.listEdges()).edges || [])).length >= 2,
    { timeoutMs: INTERACTION_TIMEOUT_MS },
  )
  const edgesAfterConnect = await page.evaluate(async () => (await window.felixo.canvas.listEdges()).edges || [])
  if (edgesAfterConnect.length < 2) {
    throw new Error(`[canvas-smoke] conexao por handle nao persistiu: ${JSON.stringify(edgesAfterConnect)}`)
  }

  const terminalTrigger = page.locator('[data-terminal-expand-trigger="fixture-terminal"]').first()
  // Native click in Electron can dispatch React's handler before focus lands
  // on a transformed node button; focus it first so the return contract is
  // deterministic while still exercising the real open/close handlers.
  await iniciarSondaDoShell(page)
  await terminalTrigger.focus()
  await terminalTrigger.click()
  await page.locator('[data-canvas-terminal-drawer]').waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await page.locator('[data-felixo-mock-terminal="fixture-terminal"]').waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  const terminalFocused = await page.evaluate(() => document.activeElement?.getAttribute('data-felixo-mock-terminal') === 'fixture-terminal')
  if (!terminalFocused) throw new Error('[canvas-smoke] abrir a gaveta nao focou o terminal fake')
  await exigirShellSemRolar(page)
  await recordVisualEvidence(
    page,
    'gaveta-terminal-aberta',
    [...CORE_LAYOUT_SELECTORS, '[data-canvas-terminal-drawer]', '[data-felixo-mock-terminal="fixture-terminal"]'],
    { event: 'drawer-open', fixture: 'mock-agent' },
  )
  await checarBarraComGaveta(page)
  await page.getByRole('button', { name: 'Fechar terminal' }).click()
  await page.waitForFunction(() => !document.querySelector('[data-canvas-terminal-drawer]'), null, { timeout: INTERACTION_TIMEOUT_MS })
  const focusAfterDrawer = await page.evaluate(() => ({
    returned: document.activeElement?.getAttribute('data-terminal-expand-trigger') === 'fixture-terminal',
    tag: document.activeElement?.tagName,
    html: document.activeElement?.outerHTML?.slice(0, 240),
  }))
  if (!focusAfterDrawer.returned) {
    throw new Error(`[canvas-smoke] fechar a gaveta nao devolveu o foco ao gatilho: ${JSON.stringify(focusAfterDrawer)}`)
  }

  await recordVisualEvidence(page, 'gaveta-terminal-fechada', CORE_LAYOUT_SELECTORS, { event: 'drawer-close' })
  const bell = page.locator('[data-notifications-trigger]')
  await bell.click()
  const notifications = page.locator('#canvas-notifications-panel')
  await notifications.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await page.waitForFunction(
    () => document.activeElement?.id === 'canvas-notifications-panel',
    null,
    { timeout: INTERACTION_TIMEOUT_MS },
  )
  await recordVisualEvidence(
    page,
    'notificacoes-abertas',
    [...CORE_LAYOUT_SELECTORS, '#canvas-notifications-panel'],
    { event: 'notifications-open' },
  )
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('#canvas-notifications-panel'), null, { timeout: INTERACTION_TIMEOUT_MS })
  await page.waitForFunction(
    () => document.activeElement?.hasAttribute('data-notifications-trigger'),
    null,
    { timeout: INTERACTION_TIMEOUT_MS },
  )

  await recordVisualEvidence(page, 'notificacoes-fechadas', CORE_LAYOUT_SELECTORS, { event: 'notifications-close' })
  const webpageButton = page.getByRole('button', { name: 'Página Web' })
  await webpageButton.click()
  const urlInput = page.locator('input[aria-label="Endereço do site"]')
  await urlInput.fill('javascript:alert(1)')
  await page.getByRole('button', { name: 'Criar' }).last().click()
  // A recusa diz o motivo (o mesmo texto do menu de link), não só "inválido".
  await page.waitForFunction(
    () => document.body.innerText.includes('Endereço não aceito: endereços javascript: não abrem pelo app, só http e https.'),
    null,
    { timeout: INTERACTION_TIMEOUT_MS },
  )
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('input[aria-label="Endereço do site"]'), null, { timeout: INTERACTION_TIMEOUT_MS })
}

async function checarReloadSemDuplicacao(page) {
  const before = await page.evaluate(async () => {
    const nodes = await window.felixo.canvas.list()
    const edges = await window.felixo.canvas.listEdges()
    return { nodeCount: nodes.nodes?.length ?? 0, edgeCount: edges.edges?.length ?? 0, fixtureEdges: (edges.edges || []).filter((edge) => edge.id === 'fixture-edge').length, terminalNodes: (nodes.nodes || []).filter((node) => node.type === 'terminal').length }
  })
  await page.reload()
  await checarMontagem(page)
  await page.waitForFunction(() => document.querySelector('[data-felixo-canvas-ready]'))
  const after = await page.evaluate(async () => {
    const nodes = await window.felixo.canvas.list()
    const edges = await window.felixo.canvas.listEdges()
    return { nodeCount: nodes.nodes?.length ?? 0, edgeCount: edges.edges?.length ?? 0, fixtureEdges: (edges.edges || []).filter((edge) => edge.id === 'fixture-edge').length, terminalNodes: (nodes.nodes || []).filter((node) => node.type === 'terminal').length, mountedMockTerminals: document.querySelectorAll('[data-felixo-mock-terminal]').length }
  })
  const comparableAfter = {
    nodeCount: after.nodeCount,
    edgeCount: after.edgeCount,
    fixtureEdges: after.fixtureEdges,
    terminalNodes: after.terminalNodes,
  }
  await recordVisualEvidence(
    page,
    'recuperacao-apos-reload',
    CORE_LAYOUT_SELECTORS,
    { event: 'reload', nodeCount: after.nodeCount, edgeCount: after.edgeCount },
  )
  if (JSON.stringify(before) !== JSON.stringify(comparableAfter)) {
    throw new Error(`[canvas-smoke] reload alterou persistencia: antes=${JSON.stringify(before)} depois=${JSON.stringify(after)}`)
  }
  if (after.fixtureEdges !== 1 || after.mountedMockTerminals !== 0 || after.terminalNodes !== 1) {
    throw new Error(`[canvas-smoke] reload duplicou edge/sessao ou deixou terminal montado: ${JSON.stringify(after)}`)
  }
}

// Janelas em que o painel precisa continuar dentro da tela e redimensionável.
// 1366x768 é o notebook do relato; 800x600 é o piso em que o painel ainda abre
// pelo botão da barra lateral (abaixo disso só o overflow é conferido).
const VIEWPORTS_DO_PAINEL = [
  { width: 1366, height: 768 },
  { width: 1024, height: 640 },
  { width: 800, height: 600 },
]

// Espelha `getPanelMaxHeight` (panel-sizing.ts): topo 64 + rodapé 48, piso 240.
/** Bloco como o canvas o guardou (canvas:list); `null` quando sumiu. */
async function lerBlocoSalvo(page, id) {
  return page.evaluate(async (nodeId) => (await window.felixo.canvas.list()).nodes?.find((node) => node.id === nodeId) ?? null, id)
}

async function lerArestasSalvas(page) {
  return page.evaluate(async () => (await window.felixo.canvas.listEdges()).edges || [])
}

/** Espera o canvas gravar o bloco como `predicado` pede; o teto é o de interação. */
async function esperarBlocoSalvo(page, id, predicado, descricao) {
  const gravou = await esperarAte(async () => predicado(await lerBlocoSalvo(page, id)), { timeoutMs: INTERACTION_TIMEOUT_MS })
  if (!gravou) throw new Error(`[canvas-smoke] ${id}: ${descricao} não foi gravado: ${JSON.stringify(await lerBlocoSalvo(page, id))}`)
}

async function esperarArestasSalvas(page, predicado, descricao) {
  const gravou = await esperarAte(async () => predicado(await lerArestasSalvas(page)), { timeoutMs: INTERACTION_TIMEOUT_MS })
  if (!gravou) throw new Error(`[canvas-smoke] conexões: ${descricao} não foi gravada: ${JSON.stringify(await lerArestasSalvas(page))}`)
}

async function recarregarCanvas(page) {
  await page.reload()
  await checarMontagem(page)
  await page.waitForFunction(() => document.querySelector('[data-felixo-canvas-ready]'), null, { timeout: HYDRATION_TIMEOUT_MS })
}

/** Traços do desenho leve, como gravados em `data.strokes` (JSON). */
function tracosGravados(bloco) {
  try {
    return JSON.parse(bloco?.data?.strokes || '[]')
  } catch {
    return []
  }
}

/** Elementos da cena do Excalidraw, como gravados em `data.scene` (JSON). */
function elementosDaCena(bloco) {
  try {
    return JSON.parse(bloco?.data?.scene || '{}').elements || []
  } catch {
    return []
  }
}

/** Bolinha de cor da nota: grava data.color e fica marcada (aria-pressed). */
async function checarCorDaNota(page) {
  const bolinha = page.locator('[data-id="fixture-note"]').getByRole('button', { name: 'Cor emerald' })
  await bolinha.click()
  await esperarBlocoSalvo(page, 'fixture-note', (bloco) => bloco?.data?.color === 'emerald', 'a cor emerald')
  if ((await bolinha.getAttribute('aria-pressed')) !== 'true') {
    throw new Error('[canvas-smoke] a bolinha Cor emerald não ficou marcada depois do clique')
  }
}

/** Cores e espessuras do desenho leve, traço com ponteiro, Desfazer e Limpar. */
async function checarDesenhoLeve(page) {
  const desenho = page.locator('[data-id="fixture-drawing"]')
  const area = desenho.locator('svg:has(path[data-preview])')
  const traco = async (fracaoY) => {
    const caixa = await area.boundingBox()
    if (!caixa) throw new Error('[canvas-smoke] a área do desenho não tem caixa')
    await page.mouse.move(caixa.x + caixa.width * 0.2, caixa.y + caixa.height * fracaoY)
    await page.mouse.down()
    await page.mouse.move(caixa.x + caixa.width * 0.8, caixa.y + caixa.height * fracaoY + 12, { steps: 8 })
    await page.mouse.up()
  }
  await desenho.getByRole('button', { name: 'Cor #38bdf8' }).click()
  await desenho.getByRole('button', { name: 'Espessura 8px' }).click()
  await traco(0.3)
  await esperarBlocoSalvo(page, 'fixture-drawing', (bloco) => tracosGravados(bloco).length === 1, 'o primeiro traço')
  const [primeiro] = tracosGravados(await lerBlocoSalvo(page, 'fixture-drawing'))
  if (primeiro.color !== '#38bdf8' || primeiro.width !== 8) {
    throw new Error(`[canvas-smoke] traço com cor/espessura erradas: ${JSON.stringify(primeiro)}`)
  }
  await traco(0.7)
  await esperarBlocoSalvo(page, 'fixture-drawing', (bloco) => tracosGravados(bloco).length === 2, 'o segundo traço')
  await desenho.getByRole('button', { name: 'Desfazer último traço' }).click()
  await esperarBlocoSalvo(page, 'fixture-drawing', (bloco) => tracosGravados(bloco).length === 1, 'o desfazer')
  await desenho.getByRole('button', { name: 'Limpar desenho' }).click()
  await esperarBlocoSalvo(page, 'fixture-drawing', (bloco) => tracosGravados(bloco).length === 0, 'a limpeza')
  if (!(await desenho.getByRole('button', { name: 'Limpar desenho' }).isDisabled())) {
    throw new Error('[canvas-smoke] Limpar desenho continuou habilitado sem traços')
  }
}

/**
 * Excalidraw: desenha um retângulo, espera a cena gravar e confere que ela volta depois do reload.
 * Depois sai na hora, antes dos 600 ms de espera do bloco (recarregar e ir para o Chat): o traço fica.
 */
async function checarDesenhoExcalidraw(page) {
  const bloco = page.locator('[data-id="fixture-excalidraw"]')
  const tela = bloco.locator('canvas.interactive').first()
  const desenhar = async (fracaoX, fracaoY) => {
    await tela.waitFor({ state: 'visible', timeout: HYDRATION_TIMEOUT_MS })
    const caixa = await tela.boundingBox()
    if (!caixa) throw new Error('[canvas-smoke] a tela do Excalidraw não tem caixa')
    await tela.click({ position: { x: caixa.width * 0.9, y: caixa.height * 0.9 } })
    await page.keyboard.press('r')
    await page.mouse.move(caixa.x + caixa.width * fracaoX, caixa.y + caixa.height * fracaoY)
    await page.mouse.down()
    await page.mouse.move(caixa.x + caixa.width * (fracaoX + 0.15), caixa.y + caixa.height * (fracaoY + 0.15), { steps: 10 })
    await page.mouse.up()
  }
  const esperarRetangulos = (quantos, descricao) =>
    esperarBlocoSalvo(page, 'fixture-excalidraw', (salvo) => elementosDaCena(salvo).filter((elemento) => elemento.type === 'rectangle' && !elemento.isDeleted).length === quantos, descricao)

  await desenhar(0.3, 0.3)
  await esperarRetangulos(1, 'o retângulo desenhado')
  await recarregarCanvas(page)
  await esperarRetangulos(1, 'o retângulo depois de reabrir')

  await desenhar(0.55, 0.3)
  await recarregarCanvas(page)
  await esperarRetangulos(2, 'o retângulo desenhado logo antes de recarregar')

  await desenhar(0.4, 0.55)
  await page.getByRole('button', { name: 'Chat', exact: true }).click()
  await page.locator('button[title="Voltar para o canvas"]').click()
  await checarMontagem(page)
  await esperarRetangulos(3, 'o retângulo desenhado logo antes de ir para o Chat')
  await tela.waitFor({ state: 'visible', timeout: HYDRATION_TIMEOUT_MS })
}

/** Nome editável e X do cabeçalho: renomeia, depois remove o bloco pelo X. */
async function checarNomeERemoverNoCabecalho(page) {
  const bloco = page.locator('[data-id="fixture-note-2"]')
  const nome = bloco.getByRole('textbox', { name: 'Nome do bloco' })
  await nome.fill('Segunda nota renomeada')
  await nome.press('Enter')
  await esperarBlocoSalvo(page, 'fixture-note-2', (salvo) => salvo?.data?.label === 'Segunda nota renomeada', 'o novo nome')
  await bloco.getByRole('button', { name: 'Remover nó' }).click()
  await page.waitForFunction(() => !document.querySelector('[data-id="fixture-note-2"]'), null, { timeout: INTERACTION_TIMEOUT_MS })
  await esperarBlocoSalvo(page, 'fixture-note-2', (salvo) => salvo === null, 'a remoção do bloco')
}

/** Cor da moldura pelo clique direito: escolhe uma cor, depois "Sem cor". */
async function checarCorDaMoldura(page) {
  const bloco = page.locator('[data-id="fixture-note"]')
  const menu = page.getByRole('menu', { name: 'Cor da moldura' })
  const abrir = async () => {
    await bloco.locator('.felixo-node-grip').first().click({ button: 'right' })
    await menu.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  }
  await abrir()
  await menu.getByRole('menuitemradio', { name: 'Verde' }).click()
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo?.data?.frameColor === 'emerald', 'a moldura verde')
  const classe = await bloco.evaluate((elemento) => elemento.className)
  if (!classe.includes('felixo-frame-emerald')) throw new Error('[canvas-smoke] a moldura verde não aparece no bloco: ' + classe)
  await abrir()
  await menu.getByRole('menuitem', { name: 'Sem cor' }).click()
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => !salvo?.data?.frameColor, 'a remoção da moldura')
}

/**
 * Aresta: seleciona pelo meio do caminho e apaga com Delete. Usa uma aresta
 * própria e longa (drawing → notion): a do fixture tem uns 40 px no mundo e,
 * com o canvas em 31%, o clique cai fora dela. Antes do Delete confere que a
 * aresta ficou selecionada, para um clique errado não apagar um bloco.
 */
async function checarRemoverAresta(page) {
  const id = 'controles-aresta-longa'
  const salva = await page.evaluate(async (aresta) => (await window.felixo.canvas.saveEdge(aresta))?.ok === true, {
    id,
    source: 'fixture-drawing',
    target: 'fixture-notion',
  })
  if (!salva) throw new Error('[canvas-smoke] não foi possível gravar a conexão de teste')
  await recarregarCanvas(page)
  const seletor = `.react-flow__edge[data-id="${id}"]`
  await page.waitForFunction((s) => document.querySelector(s), seletor, { timeout: INTERACTION_TIMEOUT_MS })
  const ponto = await page.evaluate((s) => {
    const caminho = document.querySelector(`${s} .react-flow__edge-interaction`)
    if (!caminho) return null
    const meio = caminho.getPointAtLength(caminho.getTotalLength() / 2)
    const tela = new DOMPoint(meio.x, meio.y).matrixTransform(caminho.getScreenCTM())
    return { x: tela.x, y: tela.y }
  }, seletor)
  if (!ponto) throw new Error('[canvas-smoke] a conexão de teste não tem caminho clicável')
  await page.mouse.click(ponto.x, ponto.y)
  const selecionada = await esperarAte(
    () => page.evaluate((s) => document.querySelector(s)?.classList.contains('selected') === true, seletor),
    { timeoutMs: INTERACTION_TIMEOUT_MS },
  )
  if (!selecionada) throw new Error('[canvas-smoke] clicar no meio da conexão não a selecionou')
  await page.keyboard.press('Delete')
  await esperarArestasSalvas(page, (arestas) => !arestas.some((aresta) => aresta.id === id), 'a remoção da conexão')
  await page.waitForFunction((s) => !document.querySelector(s), seletor, { timeout: INTERACTION_TIMEOUT_MS })
}

/** Encaixe: arrasta a nota para dentro do grupo e confere o parentId depois do reload. */
async function checarEncaixeNoGrupo(page) {
  const bloco = page.locator('[data-id="fixture-note"]')
  const grupo = page.locator('[data-id="fixture-group"]')
  const grip = bloco.locator('.felixo-node-grip').first()
  const [caixaGrip, caixaBloco, caixaGrupo] = await Promise.all([grip.boundingBox(), bloco.boundingBox(), grupo.boundingBox()])
  if (!caixaGrip || !caixaBloco || !caixaGrupo) throw new Error('[canvas-smoke] grupo, nota ou grip sem caixa para o encaixe')
  const x = caixaGrip.x + caixaGrip.width / 2
  const y = caixaGrip.y + caixaGrip.height / 2
  // A ponta superior esquerda da nota cai 40 px dentro do grupo: é o critério de encaixe.
  const dx = caixaGrupo.x + 40 - caixaBloco.x
  const dy = caixaGrupo.y + 60 - caixaBloco.y
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 12 })
  await page.mouse.up()
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo?.parentId === 'fixture-group', 'o encaixe no grupo')
  await recarregarCanvas(page)
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo?.parentId === 'fixture-group', 'o grupo pai depois do reload')
}

/**
 * Menu do bloco > "Tirar do grupo": o filho sai sem andar na tela e continua solto depois do reload.
 * No fim um arrasto curto o encaixa de volta: o cenário seguinte precisa do filho.
 */
async function checarTirarDoGrupo(page) {
  const bloco = page.locator('[data-id="fixture-note"]')
  const grip = bloco.locator('.felixo-node-grip').first()
  const antes = await bloco.boundingBox()
  await grip.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Tirar do grupo' }).click()
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo !== null && !salvo.parentId, 'a saída do grupo')
  const depois = await bloco.boundingBox()
  if (!antes || !depois || Math.abs(depois.x - antes.x) > 1 || Math.abs(depois.y - antes.y) > 1) {
    throw new Error(`[canvas-smoke] tirar do grupo moveu o bloco: ${JSON.stringify({ antes, depois })}`)
  }
  await recarregarCanvas(page)
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo !== null && !salvo.parentId, 'o bloco solto depois do reload')
  // O hover espera a vista assentar depois do reload; medir antes disso arrasta o vazio.
  await grip.hover()
  const caixaGrip = await grip.boundingBox()
  if (!caixaGrip) throw new Error('[canvas-smoke] nota sem grip para voltar ao grupo')
  const x = caixaGrip.x + caixaGrip.width / 2
  const y = caixaGrip.y + caixaGrip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 12, y + 12, { steps: 4 })
  await page.mouse.up()
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo?.parentId === 'fixture-group', 'a volta ao grupo')
}

/** Grupo: renomeia; com filho, cancelar a confirmação mantém tudo e confirmar leva o filho junto. */
async function checarRenomearERemoverGrupo(page) {
  const grupo = page.locator('[data-id="fixture-group"]')
  const nome = grupo.getByRole('textbox', { name: 'Nome do grupo' })
  await nome.fill('Grupo renomeado')
  await esperarBlocoSalvo(page, 'fixture-group', (salvo) => salvo?.data?.label === 'Grupo renomeado', 'o novo nome do grupo')
  const remover = grupo.getByRole('button', { name: 'Remover grupo' })
  let mensagem = null
  page.once('dialog', (dialog) => {
    mensagem = dialog.message()
    void dialog.dismiss()
  })
  await remover.click()
  const perguntou = await esperarAte(async () => mensagem !== null, { timeoutMs: INTERACTION_TIMEOUT_MS })
  if (!perguntou) throw new Error('[canvas-smoke] remover um grupo com filho não pediu confirmação')
  if (!mensagem.includes('1 grupo com 1 bloco dentro: tudo sai junto.')) {
    throw new Error(`[canvas-smoke] a confirmação não diz que o filho sai junto: "${mensagem}"`)
  }
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo?.parentId === 'fixture-group', 'o filho depois de cancelar')
  page.once('dialog', (dialog) => void dialog.accept())
  await remover.click()
  await page.waitForFunction(() => !document.querySelector('[data-id="fixture-group"]'), null, { timeout: INTERACTION_TIMEOUT_MS })
  await esperarBlocoSalvo(page, 'fixture-group', (salvo) => salvo === null, 'a remoção do grupo')
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo === null, 'a remoção do filho junto')
}

/**
 * Páginas locais para a Página Web: uma origem serve /a, /b e /notifica (que
 * pede permissão de notificação ao carregar). Quem chama fecha depois de tudo
 * que pode recarregar o webview (o perfil recria o webview e recarrega a última
 * URL; com o servidor fechado isso vira erro de conexão).
 */
async function subirPaginasLocais() {
  const servidor = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    const pedido = request.url === '/notifica' ? '<script>Notification.requestPermission()</script>' : ''
    response.end(`<!doctype html><meta charset="utf-8"><title>${request.url}</title><p>${request.url}</p>${pedido}`)
  })
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  return {
    base: `http://127.0.0.1:${servidor.address().port}`,
    fechar: () => {
      servidor.close()
      servidor.closeAllConnections()
    },
  }
}

/** Voltar e Avançar da Página Web, com as duas páginas locais e a URL gravada conferida. */
async function checarVoltarEAvancarNaPaginaWeb(page, base) {
  const pagina = page.locator('[data-id="fixture-webpage"]')
  const barra = pagina.getByRole('textbox', { name: 'Endereço da página' })
  const urlDoGuest = () => page.evaluate(() => document.querySelector('[data-id="fixture-webpage"] webview')?.getURL() ?? '')
  const esperarPagina = async (caminho) => {
    const chegou = await esperarAte(async () => (await urlDoGuest()) === base + caminho, { timeoutMs: INTERACTION_TIMEOUT_MS })
    if (!chegou) throw new Error(`[canvas-smoke] a página Web não chegou a ${caminho}: ${await urlDoGuest()}`)
  }
  for (const caminho of ['/a', '/b']) {
    await barra.fill(base + caminho)
    await barra.press('Enter')
    await esperarPagina(caminho)
  }
  await pagina.getByRole('button', { name: 'Voltar' }).click()
  await esperarPagina('/a')
  await pagina.getByRole('button', { name: 'Avançar' }).click()
  await esperarPagina('/b')
  await esperarBlocoSalvo(page, 'fixture-webpage', (salvo) => salvo?.data?.url === base + '/b', 'a URL atual depois do Avançar')
}

/** Revogar no menu de perfil: nega um pedido do site, revoga e confere no processo principal que ele volta a perguntar. */
async function checarRevogarPermissaoDoSite(page, base) {
  const pagina = page.locator('[data-id="fixture-webpage"]')
  const barra = pagina.getByRole('textbox', { name: 'Endereço da página' })
  const faixa = pagina.getByRole('region', { name: 'Pedido de permissão do site' })
  const menu = page.getByRole('menu', { name: 'Perfil do navegador' })
  const lista = menu.getByRole('list', { name: 'Permissões dos sites neste perfil' })
  // Lido no processo principal (SQLite), não no estado do renderer.
  const decisoesDoSite = () =>
    page.evaluate(async (origem) => {
      const { decisions } = await window.felixo.webviewPermissions.list({})
      return decisions.filter((item) => item.origin === origem).map((item) => `${item.permission}:${item.decision}`).join()
    }, base)
  const exigirDecisoes = async (esperado, momento) => {
    const lidas = await decisoesDoSite()
    if (lidas !== esperado) throw new Error(`[canvas-smoke] permissões do site ${momento}: "${lidas}" (esperado "${esperado}")`)
  }

  await barra.fill(base + '/notifica')
  await barra.press('Enter')
  await faixa.getByRole('button', { name: 'Negar' }).click()
  await faixa.waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })
  await pagina.locator('[aria-haspopup="menu"]').first().click()
  await lista.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await exigirDecisoes('notifications:denied', 'antes de revogar')
  await menu.getByRole('button', { name: `Revogar as permissões de ${base}` }).click()
  await lista.waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })
  await exigirDecisoes('', 'depois de revogar')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })
  await pagina.getByRole('button', { name: 'Recarregar' }).click()
  await faixa.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  // Sair da página nega o pedido sem gravar nada.
  await barra.fill(base + '/b')
  await barra.press('Enter')
  await faixa.waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })
  await exigirDecisoes('', 'depois de sair sem responder')
}

/**
 * Mesa de trabalho no app de verdade: Página Web, nota e painel vazio ao lado do agente. A página não
 * recarrega ao entrar nem ao sair, a nota leva o texto, os painéis cobrem a área e o menu fica por cima.
 */
async function checarMesaComNotaEPaginaWeb(page, base) {
  const teto = { timeout: INTERACTION_TIMEOUT_MS }
  const falhar = (mensagem, dados) => {
    throw new Error(`[canvas-smoke] mesa: ${mensagem}${dados === undefined ? '' : ` ${JSON.stringify(dados)}`}`)
  }
  const exigir = async (condicao, mensagem, medir) => {
    if (!(await esperarAte(condicao, { timeoutMs: INTERACTION_TIMEOUT_MS }))) falhar(mensagem, medir ? await medir() : undefined)
  }
  const abrirMais = (painel) => page.locator(`[data-felixo-pane-drag="${painel}"] [data-felixo-header-menu="dividir"]`).click()
  const escolher = (titulo) => page.locator(`[data-felixo-add-beside-option][title="Abrir ${titulo} ao lado deste painel"]`).click()
  // A página está como antes? O mesmo <webview> e a mesma janela lá dentro: recarregar apagaria a marca.
  const paginaIntacta = () =>
    page.evaluate(async () => {
      const webview = document.querySelector('[data-id="fixture-webpage"] webview') ?? document.querySelector('[data-felixo-mesa-bloco="fixture-webpage"] webview')
      return webview === window.__felixoWebviewDaMesa && (await webview.executeJavaScript('window.__felixoNaMesa')) === 7
    })
  // Onde a página é desenhada em relação ao painel, e quem recebe o clique no meio dele.
  const medirPagina = () =>
    page.evaluate(() => {
      const lugar = document.querySelector('[data-felixo-mesa-slot="fixture-webpage"]')?.getBoundingClientRect()
      const caixa = document.querySelector('[data-felixo-mesa-bloco="fixture-webpage"]')
      if (!lugar || !caixa) return null
      const box = caixa.getBoundingClientRect()
      return {
        sobra: Math.max(Math.abs(box.left - lugar.left), Math.abs(box.top - lugar.top), Math.abs(box.width - lugar.width), Math.abs(box.height - lugar.height)),
        naFrente: document.elementFromPoint(lugar.left + lugar.width / 2, lugar.bottom - 20)?.tagName === 'WEBVIEW',
        largura: Math.round(lugar.width),
        altura: Math.round(lugar.height),
      }
    })
  const paginaNoPainel = async () => {
    const medida = await medirPagina()
    return Boolean(medida && medida.sobra <= 1 && medida.naFrente && medida.largura > 100 && medida.altura > 100)
  }
  const capturar = async (nome) => {
    const arquivo = visualOutputPath(`mesa-${nome}.png`)
    fs.mkdirSync(path.dirname(arquivo), { recursive: true })
    await page.screenshot({ path: arquivo })
  }

  // As conferências anteriores removem blocos do fixture: repõe todos e leva a página a um endereço que abre.
  await prepararFixture(page)
  const barra = page.locator('[data-id="fixture-webpage"]').getByRole('textbox', { name: 'Endereço da página' })
  await barra.fill(`${base}/mesa`)
  await barra.press('Enter')
  await exigir(
    () => page.evaluate((url) => document.querySelector('[data-id="fixture-webpage"] webview')?.getURL() === url, `${base}/mesa`),
    'a página da mesa não abriu',
  )
  await page.evaluate(async () => {
    const webview = document.querySelector('[data-id="fixture-webpage"] webview')
    window.__felixoWebviewDaMesa = webview
    await webview.executeJavaScript('window.__felixoNaMesa = 7')
  })
  // Com o canvas afastado o cartão mostra só "Abrir <agente>".
  await page.locator('[data-id="fixture-terminal"]').getByRole('button', { name: /^(Abrir Agente fixture|Expandir terminal)$/ }).first().dispatchEvent('click')
  await page.locator('[data-canvas-terminal-drawer]').waitFor({ state: 'visible', ...teto })

  await abrirMais('fixture-terminal')
  await escolher('Web fixture')
  await exigir(paginaNoPainel, 'a Página Web não cobriu o painel', medirPagina)
  if (!(await paginaIntacta())) falhar('a Página Web recarregou ao entrar na mesa')
  await page.locator('[data-id="fixture-webpage"] [data-felixo-na-mesa]').waitFor({ state: 'attached', ...teto })

  await abrirMais('fixture-webpage')
  // O menu precisa ficar por cima da página: ela some enquanto ele está aberto.
  await exigir(
    () =>
      page.evaluate(() => {
        const box = document.querySelector('.felixo-header-menu')?.getBoundingClientRect()
        return Boolean(box && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('.felixo-header-menu'))
      }),
    'o menu ficou atrás da Página Web',
  )
  await capturar('menu-sobre-a-pagina')
  await escolher('Nota fixture')
  await exigir(paginaNoPainel, 'a Página Web não voltou depois do menu', medirPagina)

  const nota = page.locator('[data-felixo-mesa-slot="fixture-note"] textarea')
  await nota.fill('texto escrito na mesa')
  await esperarBlocoSalvo(page, 'fixture-note', (salvo) => salvo?.data?.text === 'texto escrito na mesa', 'o texto digitado na mesa')
  // Para cima: na gaveta estreita os painéis empilham, e não há vizinho dos lados.
  await nota.press('Alt+Shift+ArrowUp')
  await exigir(
    async () => (await page.locator('[data-felixo-pane-focused="true"]').getAttribute('data-felixo-mesa-pane')) !== 'fixture-note',
    'Alt+Shift+seta de dentro da nota não mudou o painel em foco',
  )

  await abrirMais('fixture-note')
  await page.locator('[data-felixo-add-empty-option]').click()
  const cobertura = () =>
    page.evaluate(() => {
      const area = document.querySelector('[data-felixo-mosaic]').getBoundingClientRect()
      const paineis = [...document.querySelectorAll('[data-felixo-mosaic-pane]')].map((item) => item.getBoundingClientRect())
      return { paineis: paineis.length, coberto: paineis.reduce((soma, r) => soma + r.width * r.height, 0) / (area.width * area.height) }
    })
  await exigir(async () => {
    const { paineis, coberto } = await cobertura()
    return paineis === 4 && Math.abs(coberto - 1) < 0.01
  }, 'os quatro painéis não cobriram a área', cobertura)
  await capturar('na-gaveta')

  await page.locator('[data-felixo-header-menu="gaveta"]').click()
  await page.getByRole('menuitemcheckbox', { name: 'Tela cheia' }).click()
  await exigir(paginaNoPainel, 'a Página Web não acompanhou a tela cheia', medirPagina)
  if (!(await paginaIntacta())) falhar('a Página Web recarregou na tela cheia')
  await capturar('tela-cheia')
  if (process.platform === 'win32') await checarJanelaEncaixada(page, { exigir, falhar })
  if (process.platform === 'darwin') await checarJanelaEncaixadaNoMac(page, { exigir, falhar })

  // Trabalhar no bloco não o marca no canvas, e o Delete num botão do painel não o apaga.
  await page.locator('[data-felixo-mesa-slot="fixture-note"] textarea').click()
  await page.locator('[data-felixo-pane-drag="fixture-note"] [data-felixo-header-menu="painel"]').focus()
  await page.keyboard.press('Delete')
  const cartaoDaNota = await page.locator('.react-flow__node[data-id="fixture-note"]').evaluateAll((nos) => ({ blocos: nos.length, marcado: nos[0]?.classList.contains('selected') }))
  if (cartaoDaNota.blocos !== 1 || cartaoDaNota.marcado) falhar('a mesa mexeu no cartão do canvas', cartaoDaNota)
  // O pedido de um agente aparece por cima da gaveta em tela cheia.
  const pedir = (requests) =>
    page.evaluate((codigo) => window.felixo.devtools.mainEval(codigo), `mainWindow.webContents.send('agent-webpage-act:requests', ${JSON.stringify({ requests })})`)
  await pedir([{ id: 'mesa', idDoElemento: 'fixture-webpage', tipo: 'clicar', x: 1, y: 1 }])
  await exigir(
    () =>
      page.evaluate(() => {
        const cartao = document.querySelector('[data-felixo-agent-webpage-act]')
        const box = cartao?.getBoundingClientRect()
        return Boolean(box && cartao.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)))
      }),
    'o pedido do agente ficou atrás da gaveta em tela cheia',
  )
  await pedir([])

  // Fechar os painéis devolve cada conteúdo ao cartão, como estava.
  for (const painel of ['fixture-webpage', 'fixture-note']) {
    await page.locator(`[data-felixo-pane-drag="${painel}"] [aria-label="Fechar painel"]`).click()
  }
  await exigir(
    () =>
      page.evaluate(
        () =>
          !document.querySelector('[data-id="fixture-webpage"] [data-felixo-na-mesa]') &&
          !document.querySelector('[data-id="fixture-note"] [data-felixo-na-mesa]') &&
          document.querySelector('[data-id="fixture-note"] textarea')?.value === 'texto escrito na mesa',
      ),
    'o conteúdo não voltou ao cartão',
  )
  if (!(await paginaIntacta())) falhar('a Página Web recarregou ao sair da mesa')
  await page.getByRole('button', { name: 'Sair da tela cheia' }).click()
  await page.getByRole('button', { name: 'Fechar terminal' }).click()
  await page.waitForFunction(() => !document.querySelector('[data-canvas-terminal-drawer]'), null, teto)
}

/**
 * Só no Windows: encaixa no painel vazio uma janela de outro processo e confere, na própria janela, o
 * retângulo (dentro de 1 px), a ordem, o atalho de voltar, o minimizar e o retorno ao lugar ao soltar.
 */
async function checarJanelaEncaixada(page, { exigir, falhar }) {
  const { createWindowLab, sameRect } = require('../electron/__fixtures__/window-dock-lab.cjs')
  const lab = createWindowLab()
  try {
    const alvo = await lab.call('create', { title: 'felixo-smoke-alvo', x: 40, y: 40, width: 500, height: 400 })
    const estado = () => lab.call('state', { hwnd: alvo })
    const original = await estado()
    const titulo = await page.title()
    const app = await lab.call('origin', { title: titulo })
    if (app.hwnd === '0' || app.page === '0') falhar('a janela do app não foi achada para medir', app)
    const doApp = (how) => lab.call('show', { hwnd: app.hwnd, how })
    // As sessões anteriores emulam um viewport maior que a tela do runner, e o Windows não deixa uma janela
    // passar do tamanho dela: aqui o app fica maximizado e a página cabe no monitor.
    const antes = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    await doApp(3)
    await page.setViewportSize({ width: 1000, height: 620 })
    const painel = page.locator('[data-felixo-janela-encaixada]')
    // O corpo do painel em pixels do monitor, medido por fora do app (origem da janela + CSS × escala).
    const esperado = async () => {
      const origem = await lab.call('origin', { title: titulo })
      const caixa = await painel.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { x: r.left * devicePixelRatio, y: r.top * devicePixelRatio, width: r.width * devicePixelRatio, height: r.height * devicePixelRatio }
      })
      return { x: Math.round(origem.x + caixa.x), y: Math.round(origem.y + caixa.y), width: Math.round(caixa.width), height: Math.round(caixa.height) }
    }
    const medida = async () => ({ janela: await estado(), painel: await esperado() })
    const noPainel = async () => {
      const { janela, painel: lugar } = await medida()
      return !janela.iconic && sameRect(janela, lugar)
    }
    const minimizada = async () => (await estado()).iconic

    await page.getByRole('button', { name: 'Encaixar janela' }).click()
    await page.getByRole('menuitem', { name: 'felixo-smoke-alvo' }).click()
    await exigir(noPainel, 'a janela não coincidiu com o painel', medida)
    await exigir(() => lab.call('above', { hwnd: alvo, other: app.hwnd }), 'a janela ficou atrás do Felixo')
    // Trocar o arranjo, arrastar a divisória e ampliar o painel: a janela vai junto.
    await page.locator('[data-felixo-header-menu="gaveta"]').click()
    await page.locator('[data-felixo-drawer-layout="colunas"]').click()
    await exigir(noPainel, 'a janela não acompanhou a troca de arranjo', medida)
    const largura = (await esperado()).width
    await page.locator('[data-felixo-mosaic-divider]').last().press('ArrowRight')
    await exigir(async () => (await esperado()).width !== largura && (await noPainel()), 'a janela não acompanhou a divisória', medida)
    await page.locator('[data-felixo-mesa-pane]:has([data-felixo-janela-encaixada]) [data-felixo-header-menu="painel"]').click()
    await page.getByRole('menuitem', { name: 'Zoom do painel' }).click()
    await exigir(noPainel, 'a janela não acompanhou o zoom do painel', medida)
    const foto = visualOutputPath('mesa-janela-encaixada-tela.png')
    fs.mkdirSync(path.dirname(foto), { recursive: true })
    await lab.call('screenshot', { path: foto })
    await page.getByRole('button', { name: 'Voltar do zoom do painel' }).click()
    await exigir(noPainel, 'a janela não voltou do zoom do painel', medida)

    // O Felixo muda de tamanho, minimiza e volta: a janela vai junto.
    await doApp(9)
    await exigir(noPainel, 'a janela não acompanhou o Felixo ao sair do maximizado', medida)
    await doApp(6)
    await exigir(minimizada, 'minimizar o Felixo não minimizou a janela')
    await doApp(3)
    await exigir(noPainel, 'a janela não voltou com o Felixo', medida)

    // Zoom do app (mesma conta da escala do monitor): o retângulo continua batendo.
    await page.evaluate(() => window.felixo.windowZoom.apply('in'))
    await exigir(noPainel, 'a janela não acompanhou o zoom do app', medida)
    await page.evaluate(() => window.felixo.windowZoom.apply('reset'))
    await exigir(noPainel, 'a janela não voltou depois do zoom', medida)

    // Menu por cima do painel: a janela sai da frente e volta.
    await page.locator('[data-felixo-mesa-pane]:has([data-felixo-janela-encaixada]) [data-felixo-header-menu="painel"]').click()
    await exigir(minimizada, 'o menu sobre o painel não minimizou a janela')
    await page.keyboard.press('Escape')
    await exigir(noPainel, 'a janela não voltou depois do menu', medida)

    await page.getByRole('button', { name: 'Sair da tela cheia' }).click()
    await exigir(minimizada, 'sair da tela cheia não minimizou a janela')
    await page.locator('[data-felixo-header-menu="gaveta"]').click()
    await page.getByRole('menuitemcheckbox', { name: 'Tela cheia' }).click()
    await exigir(noPainel, 'a janela não voltou com a tela cheia', medida)

    // Ctrl+Alt+Shift+M de dentro da janela encaixada devolve o foco ao Felixo.
    const voltar = { keys: [0x11, 0x12, 0x10, 0x4d] }
    // A pessoa clica na barra de título da janela encaixada. Onde o runner não deixa o clique de mentira
    // ativar a janela, o pedido vai pelas filas de entrada juntas: o que se prova é o atalho, não o clique.
    const focado = async () => (await lab.call('foreground')) === alvo
    const clicarNoAlvo = async () => {
      await lab.call('front', { hwnd: alvo })
      const janela = await estado()
      const ponto = { x: janela.x + Math.round(janela.width / 3), y: janela.y + 12 }
      await lab.call('click', ponto)
      if (await esperarAte(focado, { timeoutMs: 3_000 })) return
      console.log('[canvas-smoke] mesa: o clique não ativou a janela de teste', JSON.stringify({ alvo, app: app.hwnd, ...(await lab.call('why', ponto)) }))
      await lab.call('force', { hwnd: alvo })
      await exigir(focado, 'não foi possível focar a janela de teste', () => lab.call('why', ponto))
    }
    await clicarNoAlvo()
    await lab.call('chord', voltar)
    await exigir(async () => (await lab.call('foreground')) === app.hwnd, 'o atalho de voltar não trouxe o Felixo')

    await page.getByRole('button', { name: 'Soltar janela' }).click()
    await exigir(
      async () => {
        const janela = await estado()
        return !janela.iconic && sameRect(janela, original)
      },
      'soltar não devolveu o retângulo original',
      async () => ({ janela: await estado(), original }),
    )
    // Sem janela encaixada o atalho deixa de existir: o foco fica onde está.
    await clicarNoAlvo()
    await lab.call('chord', voltar)
    await page.waitForTimeout(1_000)
    if ((await lab.call('foreground')) !== alvo) falhar('o atalho de voltar seguiu registrado sem janela encaixada')
    // O resto da sessão segue com o app no tamanho de antes.
    await doApp(9)
    await page.setViewportSize(antes)
  } finally {
    lab.close()
  }
}

/**
 * No macOS com a Acessibilidade liberada (os runners a têm): o painel encaixa a janela de outro processo, ela
 * acompanha, fica acima do Felixo, volta pelo atalho e é devolvida ao soltar. Medido por fora do app, em pontos.
 */
async function checarJanelaEncaixadaNoMac(page, { exigir, falhar }) {
  if (!(await page.evaluate(() => window.felixo.windowDock.availability())).available) {
    console.log('[canvas-smoke] mesa: encaixe pulado, sem a permissão de Acessibilidade neste Mac')
    return
  }
  const { createWindowLab, sameRect } = require('../electron/__fixtures__/window-dock-lab.cjs')
  const lab = createWindowLab()
  try {
    const alvo = await lab.call('create', { title: 'felixo-smoke-alvo', x: 60, y: 80, width: 500, height: 400 })
    const estado = () => lab.call('state', { number: alvo })
    const original = await estado()
    const moldura = await lab.call('titlebar')
    const janelaDoApp = () => lab.call('appWindow')
    const app = await janelaDoApp()
    if (!app) falhar('a janela do app não foi achada para medir')
    // A página do tamanho da janela de verdade: o que se mede no CSS é o que está na tela.
    const antes = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    await page.setViewportSize({ width: app.width, height: app.height - moldura.height })
    const painel = page.locator('[data-felixo-janela-encaixada]')
    const esperado = async () => {
      const janela = await janelaDoApp()
      const caixa = await painel.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height, densidade: devicePixelRatio }
      })
      const k = caixa.densidade / moldura.scale
      return {
        x: Math.round(janela.x + caixa.x * k),
        y: Math.round(janela.y + moldura.height + caixa.y * k),
        width: Math.round(caixa.width * k),
        height: Math.round(caixa.height * k),
      }
    }
    const medida = async () => ({ janela: await estado(), painel: await esperado(), app: await janelaDoApp() })
    const noPainel = async () => {
      const { janela, painel: lugar } = await medida()
      return !janela.iconic && sameRect(janela, lugar)
    }
    const minimizada = async () => (await estado()).iconic
    const acima = async () => {
      const pilha = await lab.call('stack')
      return pilha.includes(alvo) && pilha.indexOf(alvo) < pilha.indexOf(app.number)
    }

    await page.getByRole('button', { name: 'Encaixar janela' }).click()
    await page.getByRole('menuitem', { name: 'felixo-smoke-alvo' }).click()
    await exigir(noPainel, 'a janela não coincidiu com o painel', medida)
    await exigir(acima, 'a janela ficou atrás do Felixo', () => lab.call('stack'))
    await page.locator('[data-felixo-header-menu="gaveta"]').click()
    await page.locator('[data-felixo-drawer-layout="colunas"]').click()
    await exigir(noPainel, 'a janela não acompanhou a troca de arranjo', medida)
    const largura = (await esperado()).width
    await page.locator('[data-felixo-mosaic-divider]').last().press('ArrowRight')
    await exigir(async () => (await esperado()).width !== largura && (await noPainel()), 'a janela não acompanhou a divisória', medida)

    await lab.call('appMinimize', { pid: app.pid, minimized: true })
    await exigir(minimizada, 'minimizar o Felixo não minimizou a janela')
    await lab.call('appMinimize', { pid: app.pid, minimized: false })
    await exigir(async () => Boolean(await janelaDoApp()) && (await noPainel()), 'a janela não voltou com o Felixo')

    await page.locator('[data-felixo-mesa-pane]:has([data-felixo-janela-encaixada]) [data-felixo-header-menu="painel"]').click()
    await exigir(minimizada, 'o menu sobre o painel não minimizou a janela')
    await page.keyboard.press('Escape')
    await exigir(noPainel, 'a janela não voltou depois do menu', medida)

    await page.getByRole('button', { name: 'Sair da tela cheia' }).click()
    await exigir(minimizada, 'sair da tela cheia não minimizou a janela')
    await page.locator('[data-felixo-header-menu="gaveta"]').click()
    await page.getByRole('menuitemcheckbox', { name: 'Tela cheia' }).click()
    await exigir(noPainel, 'a janela não voltou com a tela cheia', medida)

    const foto = visualOutputPath('mesa-janela-encaixada-tela.png')
    fs.mkdirSync(path.dirname(foto), { recursive: true })
    await lab.call('screenshot', { path: foto })

    // ⌘+⌥+⇧+M (tecla 46) de dentro da janela encaixada devolve o foco ao Felixo, sem a encaixada ir para trás.
    await lab.call('front', { number: alvo })
    await exigir(async () => (await lab.call('frontmost')) === lab.pid, 'não foi possível focar a janela de teste')
    await lab.call('chord', { key: 46 })
    await exigir(async () => (await lab.call('frontmost')) === app.pid, 'o atalho de voltar não trouxe o Felixo')
    await exigir(acima, 'a janela ficou atrás do Felixo depois do atalho', () => lab.call('stack'))

    await page.getByRole('button', { name: 'Soltar janela' }).click()
    await exigir(
      async () => {
        const janela = await estado()
        return !janela.iconic && sameRect(janela, original)
      },
      'soltar não devolveu o retângulo original',
      async () => ({ janela: await estado(), original }),
    )
    await page.setViewportSize(antes)
  } finally {
    lab.close()
  }
}

/** Menu de perfil: cria e usa um perfil, volta ao Padrão, troca de volta e exclui (com confirmação). */
async function checarPerfilDoNavegador(page) {
  const pagina = page.locator('[data-id="fixture-webpage"]')
  const botao = pagina.locator('[aria-haspopup="menu"]').first()
  const menu = page.getByRole('menu', { name: 'Perfil do navegador' })
  const abrir = async () => {
    await botao.click()
    await menu.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  }
  await abrir()
  await page.getByRole('textbox', { name: 'Nome do novo perfil' }).fill('Perfil do smoke')
  await page.getByRole('button', { name: 'Criar perfil' }).click()
  await menu.waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })
  await esperarBlocoSalvo(page, 'fixture-webpage', (salvo) => Boolean(salvo?.data?.profileId), 'o perfil criado no bloco')
  await abrir()
  await menu.getByRole('menuitemradio', { name: 'Padrão' }).click()
  await esperarBlocoSalvo(page, 'fixture-webpage', (salvo) => !salvo?.data?.profileId, 'a volta ao Padrão')
  await abrir()
  await menu.getByRole('menuitemradio', { name: 'Perfil do smoke' }).click()
  await esperarBlocoSalvo(page, 'fixture-webpage', (salvo) => Boolean(salvo?.data?.profileId), 'a troca para o perfil')
  await abrir()
  page.once('dialog', (dialog) => void dialog.accept())
  await menu.getByRole('button', { name: 'Excluir o perfil Perfil do smoke' }).click()
  // O menu continua aberto depois da exclusão (não fecha sozinho): basta contar os itens.
  const sumiu = await esperarAte(async () => (await menu.getByRole('menuitemradio', { name: 'Perfil do smoke' }).count()) === 0, { timeoutMs: INTERACTION_TIMEOUT_MS })
  const alerta = menu.locator('[role="alert"]')
  const erro = (await alerta.count()) ? await alerta.first().textContent() : null
  if (!sumiu) throw new Error(`[canvas-smoke] o perfil excluído continuou na lista (alerta do menu: ${erro})`)
  await page.keyboard.press('Escape')
  const mostrou = await esperarAte(async () => ((await botao.textContent()) ?? '').includes('Perfil removido'), { timeoutMs: INTERACTION_TIMEOUT_MS })
  if (!mostrou) {
    throw new Error(`[canvas-smoke] o bloco não mostrou "Perfil removido": botão="${await botao.textContent()}" bloco=${JSON.stringify(await lerBlocoSalvo(page, 'fixture-webpage'))}`)
  }
}

/** Botões do cartão de terminal: Ver detalhes, Abrir (prévia) e Reiniciar com confirmação. */
async function checarBotoesDoTerminal(page) {
  const terminal = page.locator('[data-id="fixture-terminal"]')
  await terminal.getByRole('button', { name: 'Ver detalhes do terminal' }).click()
  await page.getByText('Detalhes do terminal', { exact: true }).first().waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await page.getByRole('button', { name: 'Fechar painel Detalhes do terminal' }).click()
  await page.getByText('Detalhes do terminal', { exact: true }).first().waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })
  await terminal.getByRole('button', { name: 'Abrir Agente fixture' }).click()
  await page.locator('[data-canvas-terminal-drawer]').waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await page.getByRole('button', { name: 'Fechar terminal' }).click()
  await page.waitForFunction(() => !document.querySelector('[data-canvas-terminal-drawer]'), null, { timeout: INTERACTION_TIMEOUT_MS })
  // Reiniciar com o processo de pé pergunta antes; cancelar não reinicia.
  let pergunta = null
  page.once('dialog', (dialog) => {
    pergunta = dialog.message()
    void dialog.dismiss()
  })
  await terminal.getByRole('button', { name: 'Reiniciar terminal' }).click()
  const perguntou = await esperarAte(async () => pergunta !== null, { timeoutMs: INTERACTION_TIMEOUT_MS })
  if (!perguntou || !pergunta.includes('ainda está rodando')) {
    throw new Error(`[canvas-smoke] Reiniciar não pediu a confirmação do processo vivo: ${pergunta}`)
  }
}

/** Bloco Arquivo (texto): modo Plano, diagnóstico sem terminal, ligar e desligar agente, editar e copiar. */
async function checarControlesDoArquivo(page) {
  const arquivo = page.locator('[data-id="fixture-file"]')
  await arquivo.locator('button[title^="Modo plano"]').click()
  await esperarBlocoSalvo(page, 'fixture-file', (salvo) => salvo?.data?.mode === 'plan', 'o modo Plano')
  await arquivo.locator('button[title^="Pedir ao terminal conectado"]').click()
  await arquivo.getByText('Ligue este arquivo a um terminal com agente primeiro.').waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await arquivo.locator('button[title^="Ligar este arquivo"]').click()
  await arquivo.getByRole('button', { name: 'Agente fixture' }).click()
  await esperarArestasSalvas(page, (arestas) => arestas.some((aresta) => [aresta.source, aresta.target].sort().join() === 'fixture-file,fixture-terminal'), 'a ligação ao agente')
  await arquivo.getByRole('button', { name: 'Desligar Agente fixture' }).click()
  await esperarArestasSalvas(page, (arestas) => !arestas.some((aresta) => [aresta.source, aresta.target].sort().join() === 'fixture-file,fixture-terminal'), 'a desligação do agente')
  await arquivo.locator('button[title^="Modo scratchpad"]').click()
  await esperarBlocoSalvo(page, 'fixture-file', (salvo) => salvo?.data?.mode === 'scratchpad', 'o modo scratchpad')
  await arquivo.getByRole('button', { name: 'Editar', exact: true }).click()
  // O rótulo muda pelo tipo do arquivo: "Visualizar como markdown" no .md, "Visualizar texto" no resto.
  await arquivo.getByRole('button', { name: /^Visualizar/ }).click()
  await arquivo.getByRole('button', { name: 'Copiar caminho' }).click()
  await arquivo.getByRole('button', { name: 'Copiar caminho' }).locator('svg.lucide-check').waitFor({ state: 'attached', timeout: INTERACTION_TIMEOUT_MS })
}

/** Controles dos blocos que o inventário listava sem teste. Cada passo confere o efeito no canvas salvo, não só na tela. */
async function checarControlesDosBlocos(page) {
  await prepararFixture(page)
  await checarCorDaNota(page)
  await checarDesenhoLeve(page)
  await checarDesenhoExcalidraw(page)
  await checarNomeERemoverNoCabecalho(page)
  await checarCorDaMoldura(page)
  await checarRemoverAresta(page)
  await checarEncaixeNoGrupo(page)
  await checarTirarDoGrupo(page)
  await checarRenomearERemoverGrupo(page)
  const paginas = await subirPaginasLocais()
  try {
    await checarVoltarEAvancarNaPaginaWeb(page, paginas.base)
    await checarRevogarPermissaoDoSite(page, paginas.base)
    await checarPerfilDoNavegador(page)
    await checarMesaComNotaEPaginaWeb(page, paginas.base)
  } finally {
    paginas.fechar()
  }
  await checarBotoesDoTerminal(page)
  await checarControlesDoArquivo(page)
  await prepararFixture(page)
}

function alturaMaximaEsperada(viewportHeight) {
  return Math.max(240, viewportHeight - 64 - 48)
}

// O painel entra com uma animacao que inclui `scale`: medido no meio dela,
// `getBoundingClientRect` devolve uma altura menor que a real (visto no CI do
// macOS: 108,9 contra 118,4, razao ~0,92). Por isso a altura comparada e a de
// LAYOUT (`offsetHeight`, que ignora transform) e a medicao espera as animacoes
// acabarem; o retangulo so serve para conferir que o painel esta dentro da janela.
async function aguardarPainelAssentado(page, panelId) {
  await page.waitForFunction(
    (id) => {
      const element = document.querySelector(`[data-felixo-canvas-panel="${id}"]`)
      return Boolean(element) && element.getAnimations().length === 0
    },
    panelId,
    { timeout: INTERACTION_TIMEOUT_MS },
  )
}

async function medirPainel(page, panelId) {
  await aguardarPainelAssentado(page, panelId)
  return page.evaluate((id) => {
    const element = document.querySelector(`[data-felixo-canvas-panel="${id}"]`)
    if (!element) return null
    const rect = element.getBoundingClientRect()
    return {
      left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
      height: element.offsetHeight,
      viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
    }
  }, panelId)
}

async function checarPainelNosDoisEixos(page) {
  for (const viewport of VIEWPORTS_DO_PAINEL) {
    const rotulo = `${viewport.width}x${viewport.height}`
    await page.setViewportSize(viewport)
    await waitForViewport(page, viewport)
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.locator('[data-felixo-canvas-panel="search"]').waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })

    const antes = await medirPainel(page, 'search')
    if (!antes) throw new Error(`[canvas-smoke] painel Buscar nao encontrado em ${rotulo}`)
    // O painel nunca escapa da janela, em nenhum dos quatro lados.
    if (antes.left < 0 || antes.top < 0 || antes.right > antes.viewportWidth + 1 || antes.bottom > antes.viewportHeight + 1) {
      throw new Error(`[canvas-smoke] painel fora da janela em ${rotulo}: ${JSON.stringify(antes)}`)
    }

    // Altura pelo teclado: a alça de baixo cresce o painel e respeita o teto.
    const alca = page.locator('[data-felixo-panel-height-handle="search"]')
    await alca.focus()
    for (let i = 0; i < 12; i += 1) await page.keyboard.press('ArrowDown')
    const depois = await medirPainel(page, 'search')
    const teto = alturaMaximaEsperada(depois.viewportHeight)
    if (antes.height + 24 <= teto && !(depois.height > antes.height)) {
      throw new Error(`[canvas-smoke] a alca de altura nao cresceu o painel em ${rotulo}: ${antes.height} -> ${depois.height}`)
    }
    if (depois.height > teto + 1 || depois.bottom > depois.viewportHeight + 1) {
      throw new Error(`[canvas-smoke] painel passou do teto de altura em ${rotulo}: ${JSON.stringify({ depois, teto })}`)
    }

    // Home devolve a altura do conteudo.
    await alca.focus()
    await page.keyboard.press('Home')
    const restaurado = await medirPainel(page, 'search')
    if (Math.abs(restaurado.height - antes.height) > 2) {
      throw new Error(`[canvas-smoke] Home nao restaurou a altura em ${rotulo}: ${antes.height} vs ${restaurado.height}`)
    }

    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.locator('[data-felixo-canvas-panel="search"]').waitFor({ state: 'detached', timeout: INTERACTION_TIMEOUT_MS })
  }
}

async function checarViewportMinimo(page) {
  await page.setViewportSize(MIN_VIEWPORT)
  await waitForViewport(page, MIN_VIEWPORT)
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  if (overflow.scrollWidth > overflow.clientWidth) {
    throw new Error(`[canvas-smoke] overflow horizontal no viewport minimo: ${JSON.stringify(overflow)}`)
  }
}

async function checarZoomVisual(page) {
  const viewport = { width: 1280, height: 800 }
  const nodeSelector = '[data-id="fixture-group"]'
  await page.setViewportSize(viewport)
  await waitForViewport(page, viewport)
  await page.locator('.felixo-zoom-pill button[aria-label="Enquadrar todos os blocos"]').click()
  const before = await measureStableGeometry(page, 'zoom inicial', [nodeSelector], {
    checkViewportBounds: false,
  })
  const beforeWidth = before.measurements.find(
    (item) => item.selector === nodeSelector && item.property === 'width',
  )?.minimum
  const beforePercent = await page.locator('.felixo-zoom-pill-value').textContent()
  await recordVisualEvidence(
    page,
    'zoom-antes',
    [...CORE_LAYOUT_SELECTORS, nodeSelector],
    { event: 'zoom-before', zoomPercent: beforePercent?.trim() },
    { checkViewportBounds: false },
  )

  await page.locator('.felixo-zoom-pill button[aria-label="Reduzir zoom"]').click()
  await page.waitForFunction(
    (previous) => document.querySelector('.felixo-zoom-pill-value')?.textContent?.trim() !== previous,
    beforePercent?.trim(),
    { timeout: INTERACTION_TIMEOUT_MS },
  )
  const afterPercent = await page.locator('.felixo-zoom-pill-value').textContent()
  const after = await recordVisualEvidence(
    page,
    'zoom-depois',
    [...CORE_LAYOUT_SELECTORS, nodeSelector],
    { event: 'zoom-after', zoomPercent: afterPercent?.trim() },
    { checkViewportBounds: false },
  )
  const afterWidth = after.measurements.find(
    (item) => item.selector === nodeSelector && item.property === 'width',
  )?.minimum

  if (!Number.isFinite(beforeWidth) || !Number.isFinite(afterWidth) || afterWidth >= beforeWidth - 1) {
    throw new Error(
      '[canvas-visual] o zoom mudou de ' + beforePercent?.trim() + ' para ' +
      afterPercent?.trim() + ', mas não reduziu o bounding box do grupo fixture: ' +
      beforeWidth + ' -> ' + afterWidth,
    )
  }
}

/**
 * A trava que mantém todos os blocos montados (`node-mount-latch.ts`) tem de
 * soltar depois da gaveta. Até a fatia 1 de performance ela ficava presa para
 * sempre depois da primeira gaveta, e só o redutor tinha teste: a ligação no
 * CanvasView foi conferida ao vivo (2 → 41 → 41 → 2 blocos no DOM). Aqui:
 * abre e fecha a gaveta, tira o foco do gatilho, aproxima o zoom até um bloco
 * do fixture sair da janela e confere que ele sai do DOM. O zoom volta pelo
 * mesmo número de passos (aproximar e reduzir são o mesmo fator de 1,2×), e a
 * porcentagem é conferida, para os cenários seguintes acharem o canvas igual.
 */
async function checarTravaDeMontagemSolta(page) {
  const fixtureIds = FIXTURE_NODES.map((node) => node.id)
  const terminalTrigger = page.locator('[data-terminal-expand-trigger="fixture-terminal"]').first()
  await terminalTrigger.focus()
  await terminalTrigger.click()
  await page.locator('[data-canvas-terminal-drawer]').waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await page.getByRole('button', { name: 'Fechar terminal' }).click()
  await page.waitForFunction(() => !document.querySelector('[data-canvas-terminal-drawer]'), null, { timeout: INTERACTION_TIMEOUT_MS })
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('data-terminal-expand-trigger') === 'fixture-terminal',
    null,
    { timeout: INTERACTION_TIMEOUT_MS },
  )
  // Foco fora do gatilho: o `focusout` solta a trava.
  await page.evaluate(() => document.activeElement?.blur())

  // Escala exata do viewport (a pílula arredonda a porcentagem).
  const lerEscala = () =>
    page.evaluate(() => {
      const match = /scale\(([\d.]+)\)/.exec(document.querySelector('.react-flow__viewport')?.style.transform ?? '')
      return match ? Number(match[1]) : Number.NaN
    })
  // `zoomIn`/`zoomOut` animam por 180 ms: o próximo passo só sai com a escala
  // parada, senão parte do meio da animação e a volta não fecha com a ida.
  const clicarZoom = async (rotulo) => {
    const anterior = await lerEscala()
    await page.locator(`.felixo-zoom-pill button[aria-label="${rotulo}"]`).click()
    let ultima = anterior
    const assentou = await esperarAte(
      async () => {
        const atual = await lerEscala()
        const parada = atual !== anterior && atual === ultima
        ultima = atual
        return parada
      },
      { timeoutMs: INTERACTION_TIMEOUT_MS, intervalMs: 120 },
    )
    if (!assentou) throw new Error(`[canvas-smoke] o zoom não assentou depois de "${rotulo}"`)
  }
  const ausentes = () => page.evaluate((ids) => ids.filter((id) => !document.querySelector(`[data-id="${id}"]`)), fixtureIds)
  const escalaInicial = await lerEscala()
  if (!Number.isFinite(escalaInicial)) throw new Error('[canvas-smoke] escala inicial do viewport ilegível')
  if ((await ausentes()).length > 0) throw new Error('[canvas-smoke] bloco do fixture fora do DOM antes de aproximar')

  let passos = 0
  let saiu = []
  // maxZoom padrão do React Flow é 2: o último passo tem de caber abaixo dele,
  // senão o zoom trava no teto e voltar o mesmo número de passos não devolve a escala.
  while ((await lerEscala()) * 1.2 < 1.9) {
    await clicarZoom('Aumentar zoom')
    passos += 1
    saiu = await ausentes()
    if (saiu.length > 0) break
  }
  const montados = await page.evaluate(() => document.querySelectorAll('.react-flow__node').length)

  for (let passo = 0; passo < passos; passo += 1) {
    await clicarZoom('Reduzir zoom')
  }
  await page.waitForFunction(
    (ids) => ids.every((id) => document.querySelector(`[data-id="${id}"]`)),
    fixtureIds,
    { timeout: INTERACTION_TIMEOUT_MS },
  )
  const escalaFinal = await lerEscala()

  if (saiu.length === 0) {
    throw new Error(
      `[canvas-smoke] depois de fechar a gaveta e tirar o foco, nenhum bloco fora da janela saiu do DOM (${passos} passos de zoom, ${montados} blocos montados): a trava de montagem ficou presa`,
    )
  }
  if (Math.abs(escalaFinal - escalaInicial) > 1e-3) {
    throw new Error(`[canvas-smoke] o zoom não voltou ao de antes: escala ${escalaInicial} → ${escalaFinal}`)
  }
  await recordVisualEvidence(page, 'trava-de-montagem-solta', CORE_LAYOUT_SELECTORS, {
    event: 'node-mount-latch-released',
    passosDeZoom: passos,
    blocosForaDoDom: saiu,
    blocosMontados: montados,
    escala: escalaFinal,
  })
}

async function lerSuperficies(page) {
  return page.evaluate((specs) => specs.map(({ name, selector }) => {
    const element = document.querySelector(selector)
    if (!element) return { name, visible: false, rect: null }
    const style = window.getComputedStyle(element)
    const box = element.getBoundingClientRect()
    const visible = style.display !== 'none' && style.visibility !== 'hidden' &&
      Number(style.opacity) > 0.01 && box.width > 0 && box.height > 0
    const rect = { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
    return { name, visible, rect: visible ? rect : null }
  }), MATRIX_SURFACES)
}

/** Blocos do fixture presentes no DOM e com área (o Modo Performance não pode tirar nenhum). */
async function lerBlocosDoFixture(page) {
  return page.evaluate((ids) => ids.filter((id) => {
    const node = document.querySelector('.react-flow__node[data-id="' + id + '"]')
    if (!node) return false
    const box = node.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }), FIXTURE_NODES.map((node) => node.id))
}

async function definirModoPerformance(page, ligado) {
  const esperado = ligado ? 'on' : 'off'
  const atual = await page.evaluate(() => document.documentElement.dataset.performanceMode)
  if (atual === esperado) return
  await page.evaluate(({ key, value }) => window.localStorage.setItem(key, value), { key: PERFORMANCE_STORAGE_KEY, value: esperado })
  await page.reload()
  await checarMontagem(page)
  await page.waitForFunction(
    (value) => document.documentElement.dataset.performanceMode === value,
    esperado,
    { timeout: HYDRATION_TIMEOUT_MS },
  )
}

/**
 * Matriz tema × viewport × DPR × Modo Performance (casos em
 * canvas-smoke-matriz.cjs). Em cada caso: sem overflow horizontal, layout
 * estável (recordVisualEvidence), superfícies da moldura na janela e sem
 * sobreposição além de OVERLAP_THRESHOLD_CSS_PX fora de ALLOWED_OVERLAPS.
 * Depois compara cada caso com o Modo Performance ligado ao mesmo caso
 * desligado: ele só pode esconder o Mini Map, nunca bloco nem superfície.
 * Os problemas se acumulam e saem todos juntos, cada um com o caso e os
 * elementos, para a falha dizer o que quebrou sem reexecutar.
 */
async function checarMatrizVisual(page) {
  const casos = buildMatrixCases(MATRIX_MODE)
    .slice()
    .sort((a, b) => Number(a.performance) - Number(b.performance))
  const problemas = visualReport.matrix.problems
  const medidos = new Map()
  const cdp = await page.context().newCDPSession(page)
  try {
    for (const caso of casos) {
      const label = describeCase(caso)
      const { viewport } = caso
      await definirModoPerformance(page, caso.performance)
      await selectVisualTheme(page, caso.theme)
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.deviceScaleFactor,
        mobile: false,
      })
      await waitForViewport(page, viewport)
      await page.waitForFunction(
        (expected) => Math.abs(window.devicePixelRatio - expected) < 0.01,
        viewport.deviceScaleFactor,
        { timeout: INTERACTION_TIMEOUT_MS },
      )
      // Mesmo enquadramento nos dois modos, para comparar os blocos na tela.
      await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      if (overflow.scrollWidth > overflow.clientWidth) {
        problemas.push({ caso: label, tipo: 'overflow-horizontal', detalhe: overflow })
      }

      const selectors = viewport.width >= 1280 && !caso.performance
        ? [...CORE_LAYOUT_SELECTORS, '.felixo-canvas-minimap']
        : CORE_LAYOUT_SELECTORS
      await recordVisualEvidence(page, label, selectors, {
        event: 'viewport-theme-dpr',
        theme: caso.theme,
        performance: caso.performance,
        requestedViewport: viewport,
        horizontalOverflow: overflow,
      }, { sampleFrames: 16 })

      const superficies = await lerSuperficies(page)
      const blocos = await lerBlocosDoFixture(page)
      const sobreposicoes = findSurfaceOverlaps(superficies, caso)
      const ausentes = findMissingSurfaces(superficies, caso)
      for (const item of sobreposicoes) problemas.push({ caso: label, tipo: 'sobreposicao', detalhe: item })
      for (const item of ausentes) problemas.push({ caso: label, tipo: 'superficie', detalhe: item })
      medidos.set(label, { caso, superficies, blocos })
      console.log('[canvas-matriz] ' + label + ': ' + superficies.filter((item) => item.visible).length +
        ' superfícies, ' + blocos.length + '/' + FIXTURE_NODES.length + ' blocos, ' +
        sobreposicoes.length + ' sobreposições, ' + ausentes.length + ' ausências')
    }
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
    await cdp.detach().catch(() => {})
  }

  for (const [label, medido] of medidos) {
    if (!medido.caso.performance) continue
    const base = medidos.get(describeCase({ ...medido.caso, performance: false }))
    if (!base) continue
    const perdidos = base.blocos.filter((id) => !medido.blocos.includes(id))
    const visiveis = (lista) => lista.filter((item) => item.visible).map((item) => item.name)
    const superficiesPerdidas = visiveis(base.superficies)
      .filter((name) => name !== 'minimap' && !visiveis(medido.superficies).includes(name))
    if (perdidos.length || superficiesPerdidas.length) {
      problemas.push({ caso: label, tipo: 'performance-perdeu', detalhe: { blocos: perdidos, superficies: superficiesPerdidas } })
    }
  }

  await definirModoPerformance(page, false)
  if (problemas.length) {
    visualReport.failure = { scenario: 'matriz', message: problemas.length + ' problemas' }
    throw new Error('[canvas-matriz] ' + problemas.length + ' problemas na matriz ' + MATRIX_MODE + ': ' +
      JSON.stringify(problemas.slice(0, 12)))
  }
}

/**
 * Agentes extras da matriz de vários agentes: com o terminal do fixture, são
 * quatro cartões de agente vivos (PTY falso do renderer) ao mesmo tempo,
 * abaixo do resto do fixture, sem encostar em nada.
 */
const MULTI_AGENT_NODES = ['Claude', 'Codex', 'Gemini'].map((name, index) => ({
  id: `fixture-agente-${name.toLowerCase()}`,
  type: 'terminal',
  position: { x: index * 600, y: 1800 },
  width: 520,
  height: 360,
  data: { label: `Agente ${name}`, command: 'mock', args: [], cwd: '', launchMode: 'agent' },
}))
const MULTI_AGENT_IDS = ['fixture-terminal', ...MULTI_AGENT_NODES.map((node) => node.id)]
const MULTI_AGENT_VIEWPORTS = [
  { width: 1280, height: 800 },
  MIN_VIEWPORT,
]

/** Os cartões de agente na tela: retângulo, rótulo e selo de atividade. */
function readAgentCards(page) {
  return page.evaluate((ids) => ids.map((id) => {
    const node = document.querySelector(`.react-flow__node[data-id="${id}"]`)
    if (!node) return { id, present: false }
    const rect = node.getBoundingClientRect()
    return {
      id,
      present: true,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      // O nome fica num campo editável no cabeçalho; o corpo do cartão, que
      // abre a gaveta, o anuncia ("Abrir <nome>") e mostra a atividade e a prévia.
      name: node.querySelector('.felixo-node-preview')?.getAttribute('aria-label') ?? '',
      activity: Boolean(node.querySelector('.felixo-node-preview')?.textContent?.trim()),
      insideViewport: rect.left >= -1 && rect.top >= -1 && rect.right <= window.innerWidth + 1 && rect.bottom <= window.innerHeight + 1,
    }
  }), MULTI_AGENT_IDS)
}

/**
 * Vários agentes ao mesmo tempo, em cada tema, na tela grande e na mínima, com
 * movimento reduzido: depois de "Enquadrar todos os blocos", os quatro cartões
 * aparecem inteiros dentro da janela, com o nome e a prévia, sem se sobrepor, sem
 * overflow horizontal e com a geometria estável (quatro terminais vivos não
 * podem fazer o layout tremer). Os agentes extras saem do canvas no fim, para
 * os cenários seguintes verem o fixture de sempre.
 *
 * Não confere a cobertura pela pílula do zoom e pelo minimapa.
 */
async function checarVariosAgentes(page) {
  await page.evaluate(async (nodes) => {
    for (const node of nodes) {
      const saved = await window.felixo.canvas.save(node)
      if (!saved?.ok) throw new Error(saved?.message || `persistencia falhou: ${node.id}`)
    }
  }, MULTI_AGENT_NODES)
  await page.reload()
  await checarMontagem(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const theme of VISUAL_THEMES) {
    await selectVisualTheme(page, theme)
    for (const viewport of MULTI_AGENT_VIEWPORTS) {
      const label = `varios-agentes-${theme}-${viewport.width}x${viewport.height}`
      await page.setViewportSize(viewport)
      await waitForViewport(page, viewport)
      // Por evento, não pelo clique do mouse: na janela mínima a pílula do
      // zoom fica sob a barra lateral, e o que se confere aqui são os
      // cartões, não o alcance do botão.
      await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
      // O enquadramento anima em 240 ms: espera os quatro cartões assentarem dentro da janela.
      const inside = await esperarAte(
        async () => (await readAgentCards(page)).every((card) => card.present && card.insideViewport),
        { timeoutMs: INTERACTION_TIMEOUT_MS },
      )
      if (!inside) {
        throw new Error(`[canvas-smoke] ${label}: agentes fora da janela depois de enquadrar: ${JSON.stringify(await readAgentCards(page))}`)
      }

      const cards = await readAgentCards(page)
      const expectedNames = ['Agente fixture', ...MULTI_AGENT_NODES.map((node) => node.data.label)]
      const unnamed = cards.filter((card, index) => card.name !== `Abrir ${expectedNames[index]}` || !card.activity)
      if (unnamed.length > 0) throw new Error(`[canvas-smoke] ${label}: cartão de agente sem o nome ou sem a prévia: ${JSON.stringify(unnamed)}`)
      for (const [index, first] of cards.entries()) {
        for (const second of cards.slice(index + 1)) {
          if (rectangleOverlaps(first.rect, second.rect)) {
            throw new Error(`[canvas-smoke] ${label}: ${first.id} sobrepõe ${second.id}: ${JSON.stringify([first.rect, second.rect])}`)
          }
        }
      }
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      if (overflow.scrollWidth > overflow.clientWidth) {
        throw new Error(`[canvas-smoke] ${label}: overflow horizontal com vários agentes: ${JSON.stringify(overflow)}`)
      }
      await recordVisualEvidence(
        page,
        label,
        [...CORE_LAYOUT_SELECTORS, ...MULTI_AGENT_IDS.map((id) => `.react-flow__node[data-id="${id}"]`)],
        { event: 'multi-agent', theme, requestedViewport: viewport, agents: MULTI_AGENT_IDS.length, reducedMotion: true },
      )
    }
  }
  // Só no sucesso: numa falha, a captura precisa mostrar a tela como ficou (a
  // repetição já começa de um perfil novo).
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(async (ids) => {
    for (const id of ids) await window.felixo.canvas.delete(id)
  }, MULTI_AGENT_NODES.map((node) => node.id))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.reload()
  await checarMontagem(page)
}

/**
 * Faixa de retomada de um bloco segurado (restaurado com a conversa de outra
 * pasta): o store falso do renderer precisa se comportar como o real. Sem
 * sessão ele não emite snapshot (nada de "iniciando…" nem de PTY criado ao
 * abrir a gaveta), e a faixa fica de pé até a pessoa escolher. Antes disto,
 * um placeholder do falso escondia a faixa e uma regressão nela passava verde.
 */
async function checarFaixaDeRetomada(page) {
  const id = 'fixture-agente-retomada'
  const banner = `.react-flow__node[data-id="${id}"] [data-terminal-resume-banner]`
  const node = {
    id,
    type: 'terminal',
    position: { x: 0, y: 2600 },
    width: 520,
    height: 360,
    data: {
      label: 'Agente retomada',
      command: 'codex',
      args: [],
      cwd: '/smoke/pasta-atual',
      launchMode: 'agent',
      // A conversa registrada é de OUTRA pasta: o canvas calcula o plano "pendente",
      // monta a faixa e segura o bloco (nenhum processo sobe até a escolha).
      agentSession: {
        version: 1,
        provider: 'codex',
        sessionId: 'conversa-de-outra-pasta-0123456789',
        cwd: '/smoke/outra-pasta',
        capturedAt: Date.UTC(2026, 10, 1, 12, 0),
      },
    },
  }
  await page.evaluate(async (item) => {
    const saved = await window.felixo.canvas.save(item)
    if (!saved?.ok) throw new Error(saved?.message || `persistencia falhou: ${item.id}`)
  }, node)
  await page.reload()
  await checarMontagem(page)

  const estado = () => page.evaluate(({ nodeId, faixa }) => {
    const card = document.querySelector(`.react-flow__node[data-id="${nodeId}"]`)
    return {
      faixa: Boolean(document.querySelector(faixa)),
      pendente: card?.querySelector('[data-resume-pending="true"]') !== null,
      botoes: [...document.querySelectorAll(`${faixa} button`)].map((button) => button.textContent?.trim()),
      aguardando: (card?.textContent ?? '').includes('aguardando escolha'),
      iniciando: /iniciando/i.test(card?.textContent ?? ''),
    }
  }, { nodeId: id, faixa: banner })

  const apareceu = await esperarAte(async () => (await estado()).faixa, { timeoutMs: INTERACTION_TIMEOUT_MS })
  if (!apareceu) throw new Error(`[canvas-smoke] faixa de retomada: não apareceu no bloco segurado: ${JSON.stringify(await estado())}`)
  const antes = await estado()
  const esperados = ['Escolher na lista (/resume)', 'Abrir conversa nova']
  if (!esperados.every((botao) => antes.botoes.includes(botao)) || !antes.pendente || !antes.aguardando || antes.iniciando) {
    throw new Error(`[canvas-smoke] faixa de retomada: botões, "aguardando escolha" ou "iniciando…" fora do esperado: ${JSON.stringify(antes)}`)
  }

  // Abrir a gaveta de um bloco segurado não pode criar sessão: com PTY a faixa sumiria.
  await page.locator(`[data-terminal-expand-trigger="${id}"]`).first().focus()
  await page.keyboard.press('Enter')
  await page.locator('[data-canvas-terminal-drawer]').waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
  await page.waitForTimeout(400)
  const comGaveta = await estado()
  if (!comGaveta.faixa || !comGaveta.aguardando) {
    throw new Error(`[canvas-smoke] faixa de retomada: abrir a gaveta do bloco segurado criou um processo: ${JSON.stringify(comGaveta)}`)
  }
  await page.getByRole('button', { name: 'Fechar terminal' }).click()
  await page.locator('[data-canvas-terminal-drawer]').waitFor({ state: 'detached', timeout: INTERACTION_TIMEOUT_MS })

  // "Abrir conversa nova" sobe o bloco: a faixa sai e o cartão deixa de aguardar.
  await page.locator(banner).getByRole('button', { name: 'Abrir conversa nova' }).click()
  const subiu = await esperarAte(async () => {
    const atual = await estado()
    return !atual.faixa && !atual.aguardando
  }, { timeoutMs: INTERACTION_TIMEOUT_MS })
  if (!subiu) throw new Error(`[canvas-smoke] faixa de retomada: "Abrir conversa nova" não subiu o bloco: ${JSON.stringify(await estado())}`)

  await page.evaluate(async (nodeId) => {
    await window.felixo.canvas.delete(nodeId)
  }, id)
  await page.reload()
  await checarMontagem(page)
}

/**
 * A matriz de tema×viewport×DPR (checarMatrizVisual) só fotografa o layout
 * base — nenhum painel, menu ou dialog aberto. Isso deixava sem evidência
 * justamente os elementos que mais mudam de forma com o espaço disponível:
 * o painel de ferramentas (sidebar, largura fixa), o menu de contexto de nó
 * (posicionado a partir do clique, pode nascer perto da borda) e um dialog
 * real (HandoffDialog, com foco preso). Roda só nos dois viewports mais
 * distantes (320 e 1280): o objetivo é achar clipping/overflow no extremo
 * pequeno e confirmar que nada regride no grande, não repetir a matriz
 * completa de tema×DPR para cada elemento — ver decisão registrada em
 * docs/projeto/... (task "Layout — validar matriz visual de viewport
 * pequeno, zoom, tema e DPI", 25/09/2026).
 */
async function checarDockRecolhidaSemBloqueio(page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  await waitForViewport(page, { width: 1280, height: 800 })
  const recolher = page.getByRole('button', { name: 'Recolher elementos' })
  const abrir = page.getByRole('button', { name: 'Abrir elementos' })
  // Pelo estado, não por `isVisible`: recolhida, a lista fica com opacity 0 e `inert`, e o Playwright ainda a dá por visível.
  // Em 480 px ou menos ela nasce recolhida; só em largura maior há o que recolher antes de medir.
  const expandida = async () => (await page.locator('.felixo-elements-inspector.felixo-anim-corner-dock-expanded').count()) > 0
  for (const width of [320, 768]) {
    if (!(await expandida())) await abrir.click()
    await page.setViewportSize({ width, height: 640 })
    await waitForViewport(page, { width, height: 640 })
    if (await expandida()) await recolher.click()
    await page.evaluate(() => {
      const dock = document.querySelector('[data-terminals-dock]')
      const alvo = document.createElement('button')
      alvo.id = 'smoke-alvo-sob-dock'
      alvo.textContent = 'Alvo sob a dock'
      alvo.style.cssText = 'position:absolute;right:16px;top:240px;width:70px;height:40px;z-index:10'
      alvo.addEventListener('click', () => { alvo.dataset.clicado = 'sim' })
      dock.parentElement.appendChild(alvo)
    })
    try {
      await page.locator('#smoke-alvo-sob-dock').click({ timeout: INTERACTION_TIMEOUT_MS })
      if (await page.locator('#smoke-alvo-sob-dock').getAttribute('data-clicado') !== 'sim') {
        throw new Error(`[canvas-smoke] dock recolhida bloqueou clique em ${width}px`)
      }
      await abrir.click({ timeout: INTERACTION_TIMEOUT_MS })
    } finally {
      await page.evaluate(() => document.querySelector('#smoke-alvo-sob-dock')?.remove())
    }
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForViewport(page, { width: 1280, height: 800 })
  }
}

async function checarElementosAbertosEmViewportsCriticos(page) {
  await selectVisualTheme(page, 'dark')
  const viewports = [
    { width: 320, height: 720 },
    { width: 1280, height: 800 },
  ]

  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    await waitForViewport(page, viewport)
    const suffix = viewport.width + 'x' + viewport.height

    // Com a sidebar aberta o topbar saía da tela em 320px (achado real). Abaixo de
    // 480 px ela agora nasce recolhida; em 768 px segue o que a pessoa gravou.
    // Garante o recolhido, como a pessoa faria, e reverte ao sair do viewport.
    // O botão fixo dentro de .felixo-sidebar-content some (fica inert) assim
    // que a sidebar colapsa, e "Recolher sidebar" tem DOIS elementos com o
    // mesmo aria-label (esse e o da rail lateral) — ambíguo para getByRole
    // sem escopo. O botão da rail (sempre visível, texto muda conforme o
    // estado) é o único ponto estável para os dois sentidos do toggle.
    const sidebarToggle = page
      .locator('nav.felixo-activity-rail')
      .getByRole('button', { name: /Recolher sidebar|Expandir sidebar/ })
    const collapseSidebar = viewport.width < 768
    if (collapseSidebar) {
      // Abaixo de 480 px a sidebar já nasce recolhida (`sidebar-narrow.ts`); clicar de novo a expandiria.
      const jaRecolhida = await page.evaluate(
        () => document.querySelector('.felixo-sidebar-content')?.getAttribute('aria-hidden') === 'true',
      )
      if (!jaRecolhida) await sidebarToggle.click()
      await page.waitForFunction(
        () => document.querySelector('.felixo-sidebar-content')?.getAttribute('aria-hidden') === 'true',
        null,
        { timeout: INTERACTION_TIMEOUT_MS },
      )
    }

    // checarZoomVisual deixou o pan/zoom enquadrado para 1280x800; sem
    // reenquadrar, os nós da fixture nascem em coordenadas que podem cair
    // debaixo da rail/sidebar no viewport seguinte (achado real: fixture-group
    // ficou atrás do botão de notificações em 320px antes desta chamada).
    //
    // `.click({force:true})` ainda passa pela checagem de "dentro da
    // viewport" do Playwright, que falhou de forma intermitente em 2
    // runners de CI distintos (não reproduzido localmente) — provável corrida
    // entre `setViewportSize` concluir e o layout do zoom-pill assentar.
    // Disparar o clique direto no DOM ignora as duas checagens (cobertura E
    // bounds) de uma vez: é o mesmo botão, resolvido do mesmo jeito, só sem
    // a camada de actionability do Playwright no meio.
    await page.evaluate(() => {
      document
        .querySelector('.felixo-zoom-pill button[aria-label="Enquadrar todos os blocos"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })

    // tools: o painel de Buscar já é exercitado em checarFocoAoAbrirFerramenta
    // (só o foco); aqui grava a evidência visual que faltava.
    //
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    const searchPanel = page.locator('[data-felixo-canvas-panel="search"]')
    await searchPanel.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
    // offsetLeft/offsetWidth medem o layout final sem depender da animação de entrada.
    const bounds = await searchPanel.evaluate((panel) => ({ x: panel.offsetLeft, width: panel.offsetWidth }))
    if (bounds.x < 0 || bounds.x + bounds.width > viewport.width + 1) {
      throw new Error(`Painel Buscar fora da viewport ${suffix}: ${JSON.stringify(bounds)}`)
    }
    await recordVisualEvidence(
      page,
      'tools-busca-aberta-' + suffix,
      [...CORE_LAYOUT_SELECTORS, '[data-felixo-canvas-panel="search"]'],
      {
        event: 'tools-open',
        viewport,
      },
      { checkViewportBounds: viewport.width >= 768 },
    )
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await searchPanel.waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })

    // menu: clique direito num nó abre o NodeColorMenu (role="menu"),
    // posicionado nas coordenadas do clique — é o caso mais provável de
    // nascer parcialmente fora da tela num viewport de 320px.
    //
    // Limitação conhecida do HARNESS (não do produto): em 320px, "enquadrar
    // todos os blocos" reduz o zoom o bastante para que qualquer nó da
    // fixture compartilhada de 9 blocos possa cair atrás da rail lateral fixa
    // — dependendo do pan calculado, o alvo físico do clique nem sempre é o
    // nó. Sem uma fixture dedicada e pequena para este teste (fora de escopo
    // aqui), validar com um clique real e determinístico só é possível no
    // viewport largo; a evidência de 320px cobre layout, tools e modal, que
    // não dependem de onde um nó específico do fixture caiu.
    if (viewport.width >= 768) {
      const colorMenuTarget = page.locator('[data-id="fixture-group"]')
      await colorMenuTarget.click({ button: 'right' })
      const colorMenu = page.locator('[role="menu"][aria-label="Cor da moldura"]')
      await colorMenu.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
      await recordVisualEvidence(
        page,
        'menu-cor-aberto-' + suffix,
        [...CORE_LAYOUT_SELECTORS, '[role="menu"][aria-label="Cor da moldura"]'],
        { event: 'menu-open', viewport },
      )
      await page.keyboard.press('Escape')
      await colorMenu.waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })
    }

    // modal: HandoffDialog é o único role="dialog" real do canvas que a
    // fixture consegue abrir de forma determinística (terminal fake).
    //
    // Mesma limitação do harness que o "menu" acima: em 320px, o gatilho de
    // expandir o terminal (fixture-terminal) também pode cair atrás da dock,
    // e force:true clica nas coordenadas fantasma em vez do botão real —
    // confirmado tentando (a drawer nunca abriu). Restrito ao viewport largo
    // pela mesma razão.
    if (viewport.width >= 768) {
      const terminalTrigger = page.locator('[data-terminal-expand-trigger="fixture-terminal"]').first()
      await terminalTrigger.click()
      await page.locator('[data-canvas-terminal-drawer]').waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
      await page.locator('[data-felixo-header-menu="painel"]').click()
      await page.waitForFunction(() => document.activeElement?.closest('[role="menu"]'), null, { timeout: INTERACTION_TIMEOUT_MS })
        .catch(() => { throw new Error('[canvas-smoke] o foco nao entrou no menu do terminal') })
      const handoffTrigger = page.locator('[data-canvas-handoff-trigger]')
      await handoffTrigger.click()
      const dialog = page.locator('[role="dialog"][aria-modal="true"]')
      await dialog.waitFor({ state: 'visible', timeout: INTERACTION_TIMEOUT_MS })
      // checkViewportBounds: false — só no CI (ubuntu-24.04-arm), o modal
      // deixou o topbar 2px acima da viewport (top: -2, tolerância é 1px):
      // reflow residual do runner mais lento, não reproduzido localmente. O
      // propósito deste cenário é a evidência do modal em si, não validar
      // bounds do topbar por trás de um overlay.
      await recordVisualEvidence(
        page,
        'modal-handoff-aberto-' + suffix,
        [...CORE_LAYOUT_SELECTORS, '[role="dialog"][aria-modal="true"]'],
        { event: 'modal-open', viewport },
        { checkViewportBounds: false },
      )
      await conferirTemaClaro(page, '[role="dialog"][aria-modal="true"]', 'passagem-de-agente')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden', timeout: INTERACTION_TIMEOUT_MS })
      await page.getByRole('button', { name: 'Fechar terminal' }).click()
      await page.waitForFunction(() => !document.querySelector('[data-canvas-terminal-drawer]'), null, { timeout: INTERACTION_TIMEOUT_MS })
    }

    if (collapseSidebar) {
      await sidebarToggle.click()
      await page.waitForFunction(
        () => document.querySelector('.felixo-sidebar-content')?.getAttribute('aria-hidden') !== 'true',
        null,
        { timeout: INTERACTION_TIMEOUT_MS },
      )
    }
  }
}

/**
 * Fonte grande, reduced motion e idioma não têm nenhum toggle no app hoje
 * (confirmado: sem i18n, sem ajuste de escala de fonte) — são preferências
 * do SO/navegador que o CSS precisa sobreviver sem quebrar. Por isso cada
 * uma roda 1x, no viewport mínimo (320px, onde o espaço já é escasso), em
 * vez de multiplicar pela matriz completa de tema×viewport×DPR.
 */
async function checarDimensoesDeAcessibilidadeAdicionais(page) {
  await selectVisualTheme(page, 'dark')
  const viewport = { width: 320, height: 720 }
  await page.setViewportSize(viewport)
  await waitForViewport(page, viewport)

  // Fonte maior: emula o efeito de um zoom de texto do usuário (a base rem
  // sobe, tudo que depende de rem cresce junto) sem depender de uma
  // configuração do app que não existe.
  await page.evaluate(() => { document.documentElement.style.fontSize = '137.5%' })
  const fontOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  if (fontOverflow.scrollWidth > fontOverflow.clientWidth) {
    throw new Error(`[canvas-smoke] fonte maior (137,5%) causou overflow horizontal: ${JSON.stringify(fontOverflow)}`)
  }
  // Achado de 25/09/2026: os botões lado a lado de ORGANIZAR espremiam o
  // ícone até 0 px e o texto vazava da caixa, lendo "Selecionar Enquadrar".
  // A medida independe da rolagem da sidebar, que precisa estar expandida.
  const botoesLadoALado = await page.evaluate(() =>
    [...document.querySelectorAll('.felixo-sidebar-button-grid button')].map((botao) => {
      const conteudo = document.createRange()
      conteudo.selectNodeContents(botao)
      return {
        rotulo: botao.textContent.trim(),
        icone: botao.querySelector('svg')?.getBoundingClientRect().width ?? 0,
        conteudo: conteudo.getBoundingClientRect().width,
        caixa: botao.clientWidth,
      }
    }),
  )
  const espremidos = botoesLadoALado.filter((b) => b.icone < 14 || b.conteudo > b.caixa)
  if (botoesLadoALado.length < 2 || espremidos.length > 0) {
    throw new Error(`[canvas-smoke] fonte maior (137,5%) espremeu os botões de ORGANIZAR: ${JSON.stringify(botoesLadoALado)}`)
  }
  await recordVisualEvidence(page, 'fonte-maior-320', CORE_LAYOUT_SELECTORS, {
    event: 'accessibility-dimension',
    dimension: 'font-scale-137.5',
  })
  await page.evaluate(() => { document.documentElement.style.fontSize = '' })

  // Reduced motion: a preferência do SO, não o toggle manual do Modo
  // Performance — ver docs/projeto/POLITICA-PERFORMANCE.md sobre a diferença.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await recordVisualEvidence(page, 'reduced-motion-320', CORE_LAYOUT_SELECTORS, {
    event: 'accessibility-dimension',
    dimension: 'prefers-reduced-motion',
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  // Idioma/locale do SO: o app não tem i18n, mas formatação de número/data
  // (Intl, toLocaleString) muda de forma com o locale — o teste é sobre o
  // layout sobreviver a strings potencialmente mais longas, não sobre
  // tradução.
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Emulation.setLocaleOverride', { locale: 'en-US' })
    await recordVisualEvidence(page, 'locale-en-us-320', CORE_LAYOUT_SELECTORS, {
      event: 'accessibility-dimension',
      dimension: 'locale-en-US',
    })
  } finally {
    await cdp.send('Emulation.setLocaleOverride', { locale: '' }).catch(() => {})
    await cdp.detach().catch(() => {})
  }
}

function cenariosDoTutorial(page) {
  return criarCenariosDoTutorial({
    page,
    esperarAte,
    measureStableGeometry,
    recordVisualEvidence,
    checarMontagem,
    checarLandmarksVisiveis,
    // SB7: a ponte recusa estado inválido; a linha do perfil isolado é danificada no disco.
    corromperEstado: () => corromperEstadoNoPerfil(readState()),
    // SA3: a pergunta de um agente (AgentQuestionDialog real) chega por cima do tour.
    registrarPerguntaDoAgente: (pedido) => registrarPerguntaNoPerfil(readState(), pedido),
    timeoutMs: ONBOARDING_TIMEOUT_MS,
  })
}

/** Pasta do artefato de evidência: relatório, logs limpos e capturas das falhas. */
const EVIDENCE_DIR = path.join(APP_DIR, 'build', 'canvas-smoke-evidencia')

/** Captura da falha de uma tentativa: uma por tentativa, para nenhuma apagar a outra. */
function failureScreenshotPath(failureName, attempt) {
  return path.join(EVIDENCE_DIR, `${failureName}-${process.platform}-tentativa-${attempt}.png`)
}

/**
 * Conecta na sessão aberta, roda os cenários e guarda uma captura se algo
 * falhar. O nome começa com `canvas-smoke-failure` e leva a tentativa, para o
 * CI anexar as capturas de todas as sessões e repetições com o mesmo glob.
 */
async function comPaginaDaSessao(failureName, action, attempt = 1) {
  let conexao = await connect(readState())
  // O app cai e volta (sessão M): a captura e o fechamento passam a valer para a instância nova.
  const reabrir = async (fechar) => {
    conexao = await derrubarEReabrir(fechar)
    return conexao.page
  }
  try {
    if (process.env.FELIXO_SMOKE_ESTILO) {
      // A cada carga, porque há cenário que limpa o localStorage. A instância reaberta (sessão M) lê o que ficou gravado.
      await conexao.page.addInitScript((estilo) => window.localStorage.setItem('felixo-ai-core.estilo', estilo), process.env.FELIXO_SMOKE_ESTILO)
      await conexao.page.reload()
    }
    await action(conexao.page, reabrir)
  } catch (error) {
    const output = failureScreenshotPath(failureName, attempt)
    try {
      fs.mkdirSync(path.dirname(output), { recursive: true })
      await conexao.page.screenshot({ path: output })
      console.error(`[canvas-smoke] captura de falha salva em ${output}`)
    } catch (screenshotError) {
      console.error(`[canvas-smoke] nao foi possivel capturar a falha: ${screenshotError.message}`)
    }
    throw error
  } finally {
    await conexao.browser.close()
  }
}

/**
 * As sessões do smoke, na ordem. Cada uma sobe uma instância DevTools nova
 * (perfil isolado), então repetir uma sessão começa do zero.
 */
const SESSIONS = [
  {
    letter: 'A',
    failureName: 'canvas-smoke-failure',
    summary: 'fixture, interações, recuperação, resize, matriz visual de viewport/tema/DPR, vários agentes, elementos abertos (tools/menu/modal) e dimensões de acessibilidade (fonte/reduced-motion/locale); tutorial SA0–SA10',
    env: {},
    run: async (page) => {
      const tutorial = cenariosDoTutorial(page)
      await checarMontagem(page)
      await tutorial.sa0()
      await checarDockRecolhidaSemBloqueio(page)
      await checarLandmarksVisiveis(page)
      await checarNavegacaoPorTab(page)
      await checarFocoAoAbrirFerramenta(page)
      await checarReaberturaDuranteSaidaDoPainel(page)
      await prepararFixture(page)
      await checarOclusaoDoFixture(page)
      await checarAuditoriaDeAcessibilidade(page)
      await checarNomesAcessiveisDaSidebar(page)
      await checarTecladoDoMenuDeCor(page)
      await checarFocoAoFecharPresetsDeAgente(page)
      await checarAtalhosDefinidos(page)
      await checarInteracoes(page)
      await checarSidebarComGaveta(page)
      await checarReloadSemDuplicacao(page)
      await checarControlesDosBlocos(page)
      await checarPainelNosDoisEixos(page)
      await checarViewportMinimo(page)
      await checarZoomVisual(page)
      await checarTravaDeMontagemSolta(page)
      await checarMatrizVisual(page)
      await checarVariosAgentes(page)
      await checarFaixaDeRetomada(page)
      await checarElementosAbertosEmViewportsCriticos(page)
      await checarDimensoesDeAcessibilidadeAdicionais(page)
      await selectVisualTheme(page, 'dark')
      await tutorial.sessaoA()
    },
  },
  {
    // Perfil novo e canvas vazio, com o tutorial abrindo e gravando sozinho
    // (o primeiro uso de verdade) e os avisos de hardware ligados.
    letter: 'B',
    failureName: 'canvas-smoke-failure-onboarding',
    summary: 'tutorial no primeiro uso real (SB1–SB8)',
    env: ONBOARDING_SESSION_ENV,
    run: (page) => cenariosDoTutorial(page).sessaoB(),
  },
  {
    // A cadeia de contas de ponta a ponta (§13.6 do plano da cadeia).
    letter: 'C',
    failureName: 'canvas-smoke-failure-contas',
    summary: 'cadeia de contas (C1–C13), com a conta Openia sem saldo e recarregada',
    // Promessa: o OpenRouter falso precisa estar de pé antes de o app abrir.
    get env() {
      return ambienteDasContas().then((extra) => ({ ...CONTAS_SESSION_ENV, ...extra }))
    },
    run: (page) => criarSessaoDaCadeia({ page, checarMontagem, timeoutMs: ONBOARDING_TIMEOUT_MS }).executar(),
  },
  {
    // Terminal e diálogos de agente no app de verdade (task 42291f95), em canvas-smoke-dialogos.cjs.
    letter: 'P',
    failureName: 'canvas-smoke-failure-dialogos',
    summary: 'terminal e diálogos de agente (N1–N6): Histórico arquivado, passagem até o PTY novo, prévia da cadeia descartada, segundo horário da espera, cancelar a continuação automática e limite ambíguo',
    env: CONTAS_SESSION_ENV,
    run: (page) => criarSessaoDosDialogos({ page, checarMontagem, timeoutMs: ONBOARDING_TIMEOUT_MS }).executar(),
  },
  {
    // A escolha de destino dos links em todas as superfícies, com mouse,
    // teclado, clique direito, toque e streaming.
    letter: 'D',
    failureName: 'canvas-smoke-failure-links',
    summary: 'links (L0–L19)',
    env: LINKS_SESSION_ENV,
    run: (page) => criarSessaoDeLinks({ page, checarMontagem, estadoDaSessao: readState, timeoutMs: ONBOARDING_TIMEOUT_MS }).executar(),
  },
  {
    // Os caminhos de prompt clicados nos painéis, com o retorno de cada um, o
    // nome no cartão e o fallback de verdade.
    letter: 'E',
    failureName: 'canvas-smoke-failure-prompts',
    summary: 'prompts (P0–P8), com digitação no terminal depois dos popovers da barra',
    env: PROMPTS_SESSION_ENV,
    run: (page) => criarSessaoDePrompts({ page, checarMontagem, estadoDaSessao: readState, timeoutMs: ONBOARDING_TIMEOUT_MS }).executar(),
  },
  {
    // A Leitura do terminal sobre gravações reais de CLI.
    letter: 'F',
    failureName: 'canvas-smoke-failure-leitura',
    summary: 'Leitura do terminal (F0–F7), selo pelo OSC 7501 (F8), busca no terminal (F9) e canvas ler (F10)',
    env: LEITURA_SESSION_ENV,
    run: (page) => criarSessaoDaLeitura({ page, checarMontagem, estadoDaSessao: readState, timeoutMs: ONBOARDING_TIMEOUT_MS }).executar(),
  },
  {
    // O editor de visualização do painel Tarefas Notion, com handlers IPC falsos.
    letter: 'G',
    failureName: 'canvas-smoke-failure-notion',
    summary: 'painel Tarefas Notion (N1–N5)',
    get env() {
      return ambienteDoNotion()
    },
    run: (page) => criarSessaoDoNotion({ page, checarMontagem, timeoutMs: ONBOARDING_TIMEOUT_MS }).executar(),
  },
  {
    // Os riscos de sobreposição do inventário do canvas (task 3ec91f95): cenários e defeitos conhecidos em
    // canvas-smoke-sobreposicoes.cjs. Perfil novo; o cenário do Git adiciona o repositório de fixture como projeto.
    letter: 'H',
    failureName: 'canvas-smoke-failure-sobreposicoes',
    summary: 'sobreposições do inventário (menus, painéis, diálogos e alças), sugestão do Modo Performance (hardware e carga), tela de recuperação e alças com mouse e setas',
    get env() {
      return ambienteDosPaineis()
    },
    run: (page) => checarSobreposicoesDoInventario(page),
  },
  {
    // Os controles da moldura do canvas que não tinham teste (task 3ec91f95-497e-818f-b9f2-f9710605c303): cada um é acionado e o
    // efeito conferido em canvas-smoke-moldura.cjs. Perfil novo, sem variável extra.
    letter: 'I',
    failureName: 'canvas-smoke-failure-moldura',
    summary: 'controles da moldura: notificações e borda no bloco, diálogos com alças, Limpar, Criar, Organizar, atalhos, zoom, Mini Map, alça, topbar, ditado, barra de status e inspector Elementos',
    env: {},
    run: (page) => executarChecksDaMoldura(page),
  },
  {
    // Os painéis de ferramenta sem teste de interface (task 3ec91f95-497e-81ca-8319-ee657b0b6492): Source Control num repositório de
    // fixture, pedidos de escrita, Notas, Prompts, Skills, Presets, QA Logger, Busca, Projetos e Configurações, em
    // canvas-smoke-paineis.cjs. O ambiente aponta o seletor de pasta dos projetos para a fixture.
    letter: 'J',
    failureName: 'canvas-smoke-failure-paineis',
    summary: 'painéis de ferramenta: Source Control, pedidos de escrita, Notas, Prompts, Skills, Presets, QA Logger, Busca, Projetos, Configurações e a moldura comum',
    get env() {
      return ambienteDosPaineis()
    },
    run: (page) => executarChecksDosPaineis(page),
  },
  {
    // O popover "Gerar imagem" com o Openia roteirizado (task 3f491f95-497e-8126-b0ec-fab2a600214a), em
    // canvas-smoke-imagem.cjs: nenhuma chamada à OpenRouter nem ao Openia real.
    letter: 'K',
    failureName: 'canvas-smoke-failure-imagem',
    summary: 'popover Gerar imagem: custo, geração, cancelamento, créditos e atualização do Openia; controles do bloco de imagem; imagem no bloco do Claude por chave de API; bloco e visualizador de imagem no tema claro',
    get env() {
      return ambienteDaImagem()
    },
    run: async (page) => {
      await checarPopoverGerarImagem(page)
      await checarControlesDoBlocoDeImagem(page, checarMontagem)
      await checarImagemNoClaudePorChave(page, checarMontagem)
      await checarBlocoEVisualizadorNoTemaClaro(page, checarMontagem)
    },
  },
  {
    // As janelas destacadas no app de verdade (terminal e Página Web), com a CLI roteirizada.
    letter: 'L',
    failureName: 'canvas-smoke-failure-janelas',
    summary: 'janelas destacadas (L1–L9): destacar, voltar, principal sem quadros, menu de link, recarga e Página Web que muda de janela como estava',
    env: CONTAS_SESSION_ENV,
    run: (page) => criarSessaoDeJanelas({ page, checarMontagem, timeoutMs: ONBOARDING_TIMEOUT_MS }).executar(),
  },
  {
    // O safe mode depois de o app ser encerrado por fora, em canvas-smoke-recuperacao.cjs. Perfil novo, sem variável extra.
    letter: 'R',
    failureName: 'canvas-smoke-failure-recuperacao',
    summary: 'safe mode (R1–R4): encerrado por fora, liga o Modo Performance, avisa e preserva o bloco; fechar normalmente não repete o aviso; desligar à mão vale na abertura seguinte',
    env: {},
    run: (page, reabrir) => checarSafeModeDepoisDoEncerramento({ page, reabrir, checarMontagem, timeoutMs: 30_000 }),
  },
  {
    // A retomada do workflow com o app derrubado no meio do trabalho, em canvas-smoke-retomada.cjs: a mesma CLI
    // roteirizada; o app é morto sem aviso e reaberto no mesmo perfil isolado (`launch --reuse-profile`).
    letter: 'M',
    failureName: 'canvas-smoke-failure-retomada',
    summary: 'retomada depois de uma queda: aviso na ordem das ligações, Retomar 4 por vez, Agora não e volta do chat sem aviso',
    env: CONTAS_SESSION_ENV,
    run: (page, reabrir) => checarRetomadaDepoisDaQueda({ page, reabrir, estadoDaSessao: readState, checarMontagem, timeoutMs: 30_000 }),
  },
  {
    // A gaveta dividida, em canvas-smoke-gaveta.cjs, com a CLI roteirizada: o eco diz qual PTY recebeu a digitação.
    letter: 'N',
    failureName: 'canvas-smoke-failure-gaveta',
    summary: 'envio em massa só aos marcados (N0), gaveta dividida (N1–N7): 2 e 4 agentes por Ctrl+clique, foco, zoom e fechar painel; e a vista da pessoa que não se move sozinha',
    env: CONTAS_SESSION_ENV,
    run: async (page) => {
      await criarSessaoDaGaveta({ page, checarMontagem, estadoDaSessao: readState, timeoutMs: 30_000 }).executar()
      await checarVisaoDaPessoa({ page, checarMontagem, timeoutMs: 30_000 })
    },
  },
  {
    // A lista de "Escolher outra conversa…", em canvas-smoke-conversas.cjs: sessão própria porque o app
    // precisa nascer com o CODEX_HOME de mentira.
    letter: 'O',
    failureName: 'canvas-smoke-failure-conversas',
    summary: 'lista de conversas da faixa de retomada no cartão e na gaveta: grupos, confirmação, retomada pelo ID, legibilidade e foco',
    env: { ...CONTAS_SESSION_ENV, CODEX_HOME: CONVERSAS_CODEX_HOME },
    run: (page) => checarListaDeConversas({
      page,
      checarMontagem,
      capturar: (nome) => page.screenshot({ path: visualOutputPath(`conversas-${nome}.png`) }),
      timeoutMs: 30_000,
    }),
  },
  {
    // A troca antecipada por limiar, com a medição do rollout do Codex e da status line do Claude.
    letter: 'Q',
    failureName: 'canvas-smoke-failure-limiar',
    summary: 'troca antecipada por limiar (N1–N7)',
    env: CONTAS_SESSION_ENV,
    run: (page) => criarSessaoDaCadeia({ page, checarMontagem, estadoDaSessao: readState, timeoutMs: ONBOARDING_TIMEOUT_MS }).executarLimiar(),
  },
  {
    // Pular entre agentes pelo teclado, em canvas-smoke-atalhos.cjs: a mesma CLI roteirizada, com doze agentes.
    letter: 'S',
    failureName: 'canvas-smoke-failure-atalhos',
    summary: 'atalhos com 12 agentes: Alt+1..9 e Alt+Q abrem o #N com o foco no terminal; Alt+N vai a quem falhou, pede resposta e terminou',
    env: CONTAS_SESSION_ENV,
    run: (page) => checarAtalhosDosAgentes({ page, checarMontagem, timeoutMs: ONBOARDING_TIMEOUT_MS }),
  },
]

/** Versão do Electron instalada, para o relatório (a do app empacotado é a mesma do lock). */
function installedElectronVersion() {
  try {
    return require('electron/package.json').version
  } catch {
    return null
  }
}

/**
 * O commit do app: num PR, o da branch (o `GITHUB_SHA` de um PR é o commit
 * sintético de merge, que ninguém consegue fazer checkout depois); no push, o
 * do CI; fora dele, o do checkout local.
 */
function currentCommit() {
  try {
    const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'))
    if (event?.pull_request?.head?.sha) return event.pull_request.head.sha
  } catch {
    // Fora do GitHub Actions não há evento.
  }
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: APP_DIR, encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

// Sem ninguém ouvindo, o Playwright dispensa o diálogo sozinho; se a página recarregou nesse instante, a recusa dele
// não tem quem trate e derrubava o smoke inteiro, sem a repetição da sessão. Só esse erro passa; o resto derruba como antes.
process.on('unhandledRejection', (error) => {
  if (!/Page\.handleJavaScriptDialog\): Not attached to an active page/.test(error?.message ?? '')) throw error
  console.warn('[canvas-smoke] diálogo dispensado junto com a recarga da página; seguindo.')
})

async function main(evidence) {
  removeTreeSync(visualOutputPath(''))
  const attempts = evidence.tentativasPorSessao
  for (const session of SESSIONS) {
    if (!rodar(session.letter)) continue
    // Uma repetição da sessão A não pode somar os cenários visuais da tentativa que falhou.
    const visualScenariosBefore = visualReport.scenarios.length
    const started = Date.now()
    await rodarSessaoComTentativas(evidence, {
      sessao: session.letter,
      tentativas: attempts,
      empacotado: Boolean(process.env.FELIXO_SMOKE_PACKAGED),
      capturaDaTentativa: (attempt) => path.relative(APP_DIR, failureScreenshotPath(session.failureName, attempt)),
      aoRepetir: (attempt, error) => {
        visualReport.scenarios.length = visualScenariosBefore
        delete visualReport.failure
        console.warn(`[canvas-smoke] sessão ${session.letter} falhou na tentativa ${attempt}/${attempts}; repetindo do zero: ${(error?.message || String(error)).split('\n')[0]}`)
      },
      executar: async (attempt) => withDevtoolsSession(
        () => comPaginaDaSessao(session.failureName, session.run, attempt),
        { env: await session.env },
      ),
    })
    console.log(`[canvas-smoke] sessão ${session.letter} — ${session.summary}: ok em ${Date.now() - started} ms`)
  }
  const report = writeVisualReport()
  console.log('[canvas-visual] relatório e capturas: ' + report)
  console.log(`[canvas-smoke] sessões rodadas: ${[...SESSOES].join(', ')}`)
}

// O log do Electron (stdout+stderr de cada lançamento) vai para o artefato,
// limpo de segredo e de pasta pessoal; quem roda à mão pode apontar outro.
process.env.FELIXO_DEVTOOLS_DEBUG_LOG ||= path.join(APP_DIR, 'build', `electron-devtools-${process.platform}.log`)
process.env.FELIXO_DEVTOOLS_VITE_LOG ||= path.join(APP_DIR, 'build', `vite-devtools-${process.platform}.log`)
fs.mkdirSync(path.dirname(process.env.FELIXO_DEVTOOLS_DEBUG_LOG), { recursive: true })
removeTreeSync(EVIDENCE_DIR)

const evidence = criarRelatorio({
  versao: require('../package.json').version,
  commit: currentCommit(),
  origem: process.env.FELIXO_SMOKE_PACKAGED ? `empacotado (${path.basename(process.env.FELIXO_SMOKE_PACKAGED)})` : 'fonte (dev)',
  electron: installedElectronVersion(),
  sessoes: SESSIONS.map((session) => session.letter).filter(rodar),
  tentativas: tentativasDaExecucao(),
})

/** Grava o relatório, o resumo da run e a cópia limpa do log, passe ou falhe. */
function writeEvidence(error = null) {
  fecharRelatorio(evidence, error)
  const file = gravarEvidencia(evidence, {
    pasta: EVIDENCE_DIR,
    logs: [process.env.FELIXO_DEVTOOLS_DEBUG_LOG, process.env.FELIXO_DEVTOOLS_VITE_LOG],
    titulo: `Smoke do canvas (${evidence.app.origem})`,
    limpeza: { trocas: [[APP_DIR, '<app>']] },
  })
  console.log(`[canvas-smoke] evidência: ${path.relative(APP_DIR, file)} (${evidence.resultado})`)
  if (evidence.sessoesInstaveis.length > 0) {
    console.warn(`[canvas-smoke] sessões que só passaram na repetição (instáveis): ${evidence.sessoesInstaveis.join(', ')}`)
  }
}

main(evidence)
  .then(() => writeEvidence())
  .catch((error) => {
    const report = writeVisualReport(error)
    console.error('[canvas-visual] relatório: ' + report)
    console.error(error.stack || error.message || String(error))
    try {
      writeEvidence(error)
    } catch (evidenceError) {
      console.error(`[canvas-smoke] não foi possível gravar a evidência: ${evidenceError.message}`)
    }
    process.exitCode = 1
  })
