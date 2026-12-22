'use strict'

/**
 * Prova das Configurações no app EMPACOTADO (Fase 5 do PLANO-CONFIGURACOES), com o diálogo
 * usado só pelo teclado: percorre todos os tópicos com Tab (nome, foco visível e alcance de
 * cada controle), testa o Esc, muda uma opção de cada tipo de "quando vale" (na hora, em
 * terminais novos, ao reabrir o app), confere que a janela não recarrega e que o terminal
 * aberto é o mesmo processo, e faz o "Reiniciar agora" do modo gráfico.
 *
 *   node scripts/validar-configuracoes.cjs <saida> <executavel>
 *
 * Grava `resultado.json` e capturas em <saida>; sai 1 se algum passo falhar.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { findFreePort, waitForCdp } = require('../electron/cli/felixo-devtools.cjs')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')

const [saida, executavel] = process.argv.slice(2)
if (!saida || !executavel) {
  console.error('Uso: node scripts/validar-configuracoes.cjs <saida> <executavel>')
  process.exit(2)
}
fs.mkdirSync(saida, { recursive: true })

const DIALOGO = '[data-felixo-settings-dialog] [role="dialog"]'
const WINDOWS = process.platform === 'win32'
const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const passos = []
const errosNoConsole = []
const topicos = {}
let versao = null

const conferir = (ok, mensagem) => {
  if (!ok) throw new Error(mensagem)
}

async function esperar(descricao, leitura, prazoMs = 30_000) {
  const limite = Date.now() + prazoMs
  let ultimo
  while (Date.now() < limite) {
    try {
      ultimo = await leitura()
      if (ultimo) return ultimo
    } catch (erro) {
      ultimo = erro.message
    }
    await dormir(200)
  }
  throw new Error(`não aconteceu em ${prazoMs / 1000}s: ${descricao} (último: ${JSON.stringify(ultimo)})`)
}

/**
 * Roda na página: descreve o que está com o foco, marca o controle como alcançado e diz se o
 * controle anterior mudou de aparência ao perder o foco (senão o foco nele é invisível).
 */
function medirFoco() {
  const painel = document.querySelector('[data-felixo-settings-dialog] [role="dialog"]')
  const assinar = (el) =>
    [el, el.parentElement, el.previousElementSibling, el.nextElementSibling, ...el.children]
      .filter(Boolean)
      .map((alvo) =>
        ['', '::before', '::after']
          .map((pseudo) => {
            const s = getComputedStyle(alvo, pseudo || undefined)
            return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationLine].join('|')
          })
          .join('#'),
      )
      .join('/')
  const nomear = (el) => {
    const porId = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim()
    const campo = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
    const nome = porId || el.getAttribute('aria-label') || [...(el.labels ?? [])].map((l) => l.textContent).join(' ').trim() ||
      (campo ? '' : el.textContent.trim()) || el.getAttribute('title') || el.getAttribute('placeholder') || ''
    return nome.replace(/\s+/g, ' ').slice(0, 90)
  }
  const el = document.activeElement
  if (!el || el === document.body) return { nome: '', tag: 'BODY', noDialogo: false }
  const anterior = window.__provaAnterior
  const semIndicador = anterior && anterior.el !== el && anterior.el.isConnected && assinar(anterior.el) === anterior.focado ? anterior.nome : null
  const nome = nomear(el)
  window.__provaAnterior = { el, focado: assinar(el), nome: `${el.tagName} ${nome}` }
  const jaVisto = el.dataset.prova !== undefined
  el.dataset.prova = '1'
  return {
    nome,
    tag: el.tagName,
    papel: el.getAttribute('role'),
    noDialogo: Boolean(painel?.contains(el)),
    naNav: Boolean(el.closest('nav[aria-label="Tópicos de configurações"]')),
    naConfirmacao: Boolean(el.closest('[role="alertdialog"]')),
    jaVisto,
    semIndicador,
  }
}

async function principal() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-configuracoes-'))
  apagarAoSair(raiz)
  const porta = await findFreePort()
  const ambiente = {
    ...process.env,
    FELIXO_USER_DATA_DIR: path.join(raiz, 'perfil'),
    FELIXO_DEVTOOLS_PORT: String(porta),
    FELIXO_DEVTOOLS_HEADLESS: process.env.CI ? '0' : '1',
    FELIXO_AUTO_INSTALL_CLIS: '0',
    FELIXO_DISABLE_AUTO_UPDATE: '1',
    CLAUDE_CONFIG_DIR: path.join(raiz, 'claude'),
  }
  delete ambiente.ELECTRON_RUN_AS_NODE
  const log = fs.openSync(path.join(saida, 'app.log'), 'w')
  const app = spawn(executavel, process.platform === 'linux' ? ['--no-sandbox'] : [], { env: ambiente, stdio: ['ignore', log, log] })
  let appSaiu = false
  app.on('exit', () => { appSaiu = true })

  const { chromium } = require('playwright-core')
  let navegador
  let page

  async function conectar() {
    await waitForCdp(porta, { timeoutMs: 120_000 })
    navegador = await chromium.connectOverCDP(`http://127.0.0.1:${porta}`)
    page = await esperar('a janela do app', () =>
      navegador.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('app://') && !p.url().includes('__migracao')), 90_000)
    page.on('console', (m) => { if (m.type() === 'error') errosNoConsole.push(m.text().slice(0, 300)) })
    page.on('pageerror', (e) => errosNoConsole.push(String(e.message).slice(0, 300)))
    await page.locator('[data-felixo-app-shell]').waitFor({ timeout: 60_000 })
    page.setDefaultTimeout(15_000)
    // As máquinas da CI abrem a janela em tamanhos diferentes, e a estreita recolhe a barra lateral.
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.mouse.move(0, 0)
  }

  const foto = (nome) => page.screenshot({ path: path.join(saida, `${nome}.png`) }).catch(() => {})

  async function passo(id, descricao, fn) {
    const inicio = Date.now()
    try {
      const detalhe = await fn()
      passos.push({ id, descricao, ok: true, ms: Date.now() - inicio, detalhe })
      console.log(`ok    ${id} ${descricao}${detalhe ? ` ${JSON.stringify(detalhe)}` : ''}`)
    } catch (erro) {
      passos.push({ id, descricao, ok: false, erro: String(erro.message).slice(0, 600) })
      console.log(`FALHA ${id} ${descricao}: ${erro.message}`)
      await foto(`falha-${id}`)
    }
  }

  const foco = () => page.evaluate(medirFoco)
  const dialogoAberto = () => page.locator(DIALOGO).count()

  /** Aperta Tab (ou Shift+Tab) até o foco chegar no controle pedido. */
  async function tabAte(descricao, bate, max = 250) {
    for (let i = 0; i < max; i += 1) {
      await page.keyboard.press('Tab')
      const atual = await foco()
      if (bate(atual)) return atual
    }
    throw new Error(`o Tab não chegou em ${descricao}`)
  }

  async function abrirPeloTeclado() {
    if (await dialogoAberto()) return
    await page.locator('nav.felixo-activity-rail button').first().focus()
    await tabAte('o botão Configurações do trilho', (f) => !f.noDialogo && f.tag === 'BUTTON' && f.nome === 'Configurações', 40)
    await page.keyboard.press('Enter')
    await page.locator(DIALOGO).waitFor()
  }

  const topicoVisivel = () => page.locator(`${DIALOGO} [data-settings-topic]:not([hidden])`)

  async function irAoTopico(rotulo) {
    await abrirPeloTeclado()
    await tabAte(`o tópico ${rotulo}`, (f) => f.naNav && f.nome === rotulo)
    await page.keyboard.press('Enter')
    await topicoVisivel().locator('[data-settings-id]').first().waitFor()
    // Cada seção ainda lê o próprio estado no processo principal.
    await dormir(1_200)
    return topicoVisivel().getAttribute('data-settings-topic')
  }

  const rolar = (fim) => page.evaluate((paraOFim) => {
    const rolagem = document.querySelector('[data-felixo-settings-dialog] [data-settings-topic]:not([hidden])')?.closest('.overflow-y-auto')
    if (!rolagem) return { sobraHorizontal: 0, temMais: false }
    rolagem.scrollTop = paraOFim ? rolagem.scrollHeight : 0
    return { sobraHorizontal: rolagem.scrollWidth - rolagem.clientWidth, temMais: rolagem.scrollHeight > rolagem.clientHeight + 1 }
  }, fim)

  async function fotografarTopico(prefixo, id) {
    const medida = await rolar(false)
    await foto(`${prefixo}-${id}`)
    if (medida.temMais) {
      await rolar(true)
      await dormir(150)
      await foto(`${prefixo}-${id}-fim`)
      await rolar(false)
    }
    return medida
  }

  /** Abre as opções avançadas do tópico pelo teclado, se houver e estiverem recolhidas. */
  async function abrirAvancadas() {
    if (!(await topicoVisivel().locator('[data-settings-advanced-toggle][aria-expanded="false"]').count())) return false
    await tabAte('Mostrar opções avançadas', (f) => f.noDialogo && f.nome === 'Mostrar opções avançadas')
    await page.keyboard.press('Enter')
    await dormir(600)
    return true
  }

  /** Um ciclo inteiro de Tab no tópico: nada escapa do diálogo, todo controle é alcançado, tem nome e mostra o foco. */
  async function percorrerComTab(rotulo) {
    await page.evaluate(() => {
      window.__provaAnterior = null
      for (const el of document.querySelectorAll('[data-prova]')) delete el.dataset.prova
    })
    const relato = { alcancados: 0, semNome: [], semFocoVisivel: [], fugiu: [] }
    let ultimo = ''
    for (let i = 0; i < 300; i += 1) {
      await page.keyboard.press('Tab')
      await dormir(220)
      const f = await foco()
      if (f.semIndicador) relato.semFocoVisivel.push(f.semIndicador)
      if (!f.noDialogo) relato.fugiu.push(`${f.tag} "${f.nome}" depois de "${ultimo}"`)
      if (f.jaVisto) break
      relato.alcancados += 1
      if (!f.nome) relato.semNome.push(`${f.tag} depois de "${ultimo}"`)
      ultimo = f.nome
    }
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('Shift+Tab')
      const f = await foco()
      if (!f.noDialogo) relato.fugiu.push(`Shift+Tab: ${f.tag} "${f.nome}"`)
    }
    relato.naoAlcancados = await page.evaluate((seletor) => {
      const painel = document.querySelector(seletor)
      return [...painel.querySelectorAll('a[href],button,summary,input:not([type="hidden"]),select,textarea,[tabindex]')]
        .filter((el) => el.tabIndex >= 0 && !el.disabled && el.dataset.prova === undefined && !el.closest('[hidden],[inert],[aria-hidden="true"],details:not([open]) > :not(summary)') &&
          el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' &&
          !(el.type === 'radio' && painel.querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"][data-prova]`)))
        .map((el) => `${el.tagName} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60)}"`)
    }, DIALOGO)
    topicos[rotulo] = relato
    return relato
  }

  /** Setas no seletor ou no grupo de opções com o foco, até a opção pedida ficar marcada. */
  async function setasAte(descricao, tecla, leitura) {
    for (let i = 0; i < 8; i += 1) {
      if (await leitura()) return
      await page.keyboard.press(tecla)
      await dormir(150)
    }
    throw new Error(`as setas não chegaram em ${descricao}`)
  }

  async function escolherTema(valor) {
    await irAoTopico('Aparência')
    await tabAte('o grupo Tema', (f) => f.noDialogo && f.tag === 'INPUT' && /^(Sistema|Escuro|Claro|Alto contraste)$/.test(f.nome))
    await setasAte(`o tema ${valor}`, 'ArrowRight', () => page.evaluate((v) => document.activeElement?.value === v && document.activeElement.checked, valor))
    await esperar(`o tema ${valor} valer`, () => page.evaluate((v) => document.documentElement.dataset.theme === v, valor), 5_000)
  }

  const documento = () => page.evaluate(() => ({ origem: performance.timeOrigin, marca: window.__felixoMesmoDocumento === true }))
  let origemInicial = 0
  const conferirMesmoDocumento = async () => {
    const agora = await documento()
    conferir(agora.marca && agora.origem === origemInicial, `a janela recarregou: ${JSON.stringify(agora)}`)
  }

  const textoDoTerminal = () => page.evaluate(() => [...document.querySelectorAll('.xterm-rows')].map((r) => r.textContent).join('\n').replace(/\u00a0/g, ' '))
  async function perguntarAoTerminal(rotulo) {
    const linha = WINDOWS ? `"${rotulo} PID=$PID M=$m"` : `echo "${rotulo} PID=$$ M=$m"`
    const xterm = page.locator('.xterm-helper-textarea').last()
    // Mexer na barra lateral fecha a gaveta: o item da lista Elementos a reabre.
    if (!(await xterm.count())) await page.locator('button[title="Shell · local"]').first().click()
    const esperado = new RegExp(`${rotulo} PID=(\\d+) M=VIVO`)
    for (let tentativa = 0; tentativa < 4; tentativa += 1) {
      await xterm.focus()
      await page.keyboard.type(linha)
      await page.keyboard.press('Enter')
      const achado = await esperar('a resposta do terminal', async () => esperado.exec(await textoDoTerminal()), 8_000).catch(() => null)
      if (achado) return Number(achado[1])
      await page.keyboard.type(WINDOWS ? "$m='VIVO'" : 'm=VIVO')
      await page.keyboard.press('Enter')
      if (tentativa > 1) break
    }
    throw new Error(`o terminal não respondeu "${rotulo}": ${(await textoDoTerminal()).slice(-400)}`)
  }
  let pidDoShell = 0
  const conferirMesmoTerminal = async (rotulo) => {
    const pid = await perguntarAoTerminal(rotulo)
    conferir(pid === pidDoShell, `o terminal é outro processo: ${pid} no lugar de ${pidDoShell}`)
  }

  const abrirFormularioDeAgente = async () => {
    const expandir = page.getByRole('button', { name: 'Expandir sidebar' })
    if (await expandir.isVisible()) await expandir.click()
    const grupo = page.getByRole('group', { name: 'Configurar novo agente' })
    if (!(await grupo.count())) await page.getByRole('button', { name: 'Configurar novo agente' }).click()
    await grupo.waitFor()
    return grupo
  }
  const escolherAgente = async (grupo, opcao) => {
    await grupo.getByRole('combobox', { name: 'Agente', exact: true }).click()
    await page.getByRole('option', { name: opcao }).first().click()
  }
  /** Caixa "Yolo" (acesso total) do formulário de agente novo, que fica montado na barra lateral. */
  async function yoloDoFormulario() {
    const grupo = await abrirFormularioDeAgente()
    const marcada = await grupo.getByRole('checkbox', { name: /Yolo/ }).isChecked()
    await page.getByRole('button', { name: 'Configurar novo agente' }).click()
    return marcada
  }

  const modoGrafico = () => page.evaluate(async () => (await window.felixo.graphics.getConfig()).config)

  /** Deixa a confirmação recém-aberta, com o foco onde o app o pôs. */
  async function pedirReinicio() {
    await irAoTopico('Desempenho')
    await abrirAvancadas()
    if (await page.locator(`${DIALOGO} [role="alertdialog"]`).count()) {
      await tabAte('Cancelar', (f) => f.naConfirmacao && f.nome === 'Cancelar')
      await page.keyboard.press('Enter')
    }
    await tabAte('Reiniciar agora', (f) => f.noDialogo && f.nome === 'Reiniciar agora')
    await page.keyboard.press('Enter')
    await page.getByRole('alertdialog', { name: 'Confirmar reinício do Felixo' }).waitFor()
    await dormir(600)
  }

  try {
    await conectar()
    versao = await page.evaluate(() => window.felixo.getVersion())
    console.log(`versão do app: ${versao}; ${process.platform} ${os.release()}`)

    await passo('01', 'terminal de shell aberto antes de mexer em qualquer coisa', async () => {
      const grupo = await abrirFormularioDeAgente()
      await escolherAgente(grupo, /Nenhum \(shell\)/)
      await grupo.getByRole('button', { name: 'Abrir agente' }).click()
      await page.locator('.xterm-helper-textarea').last().waitFor({ state: 'attached', timeout: 30_000 })
      await dormir(4_000)
      await page.locator('.xterm-helper-textarea').last().focus()
      await page.keyboard.type(WINDOWS ? "$m='VIVO'" : 'm=VIVO')
      await page.keyboard.press('Enter')
      pidDoShell = await perguntarAoTerminal('ANTES')
      origemInicial = await page.evaluate(() => { window.__felixoMesmoDocumento = true; return performance.timeOrigin })
      return { pidDoShell }
    })

    await passo('02', 'abrir as Configurações só com Tab e Enter', async () => {
      await abrirPeloTeclado()
      conferir((await page.evaluate((s) => document.querySelector(s).contains(document.activeElement), DIALOGO)), 'o foco não entrou no diálogo')
    })

    await passo('03', 'tema escuro pelas setas, na hora', () => escolherTema('dark'))

    const rotulos = await page.locator(`${DIALOGO} nav[aria-label="Tópicos de configurações"] button`).allTextContents().catch(() => [])
    await passo('04', 'há tópicos na lateral', async () => {
      conferir(rotulos.length >= 14, `só ${rotulos.length} tópicos`)
      return { topicos: rotulos.length }
    })

    for (const [i, rotulo] of rotulos.entries()) {
      await passo(`T${String(i + 1).padStart(2, '0')}`, `tópico ${rotulo}: Tab alcança tudo, com nome e foco visível`, async () => {
        const id = await irAoTopico(rotulo)
        await abrirAvancadas()
        const medida = await fotografarTopico('escuro', id)
        const relato = await percorrerComTab(rotulo)
        const problemas = Object.entries(relato).filter(([, v]) => Array.isArray(v) && v.length)
        if (medida.sobraHorizontal > 1) problemas.push(['sobraHorizontal', medida.sobraHorizontal])
        conferir(!problemas.length, JSON.stringify(Object.fromEntries(problemas)))
        return { alcancados: relato.alcancados }
      })
    }

    await passo('05', 'Esc fecha só o que está aberto por cima, depois o diálogo, e o foco volta ao gatilho', async () => {
      await irAoTopico('Desempenho')
      await abrirAvancadas()
      await tabAte('o seletor Modo gráfico', (f) => f.noDialogo && f.papel === 'combobox' && f.nome === 'Modo gráfico')
      await page.keyboard.press('Enter')
      await page.getByRole('listbox').waitFor()
      await page.keyboard.press('Escape')
      await page.getByRole('listbox').waitFor({ state: 'detached' })
      conferir(await dialogoAberto(), 'o Esc do menu fechou o diálogo inteiro')
      await irAoTopico('Atalhos')
      await tabAte('um atalho gravável', (f) => f.noDialogo && f.nome.startsWith('Atalho de '))
      await page.keyboard.press('Enter')
      await dormir(400)
      await page.keyboard.press('Escape')
      await dormir(400)
      conferir(await dialogoAberto(), 'o Esc da captura de atalho fechou o diálogo inteiro')
      await page.keyboard.press('Escape')
      await page.locator(DIALOGO).waitFor({ state: 'detached' })
      await esperar('o foco voltar ao botão Configurações', () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Configurações'), 5_000)
    })

    await passo('06', 'busca e resultado só pelo teclado', async () => {
      await abrirPeloTeclado()
      await tabAte('a busca', (f) => f.noDialogo && f.nome === 'Buscar configurações')
      await page.keyboard.type('modo gráfico')
      await tabAte('o resultado', (f) => f.noDialogo && f.nome.startsWith('Modo gráfico e placa de vídeo'))
      await page.keyboard.press('Enter')
      await page.getByRole('combobox', { name: 'Modo gráfico' }).waitFor()
      await page.keyboard.press('Escape')
      await page.locator(DIALOGO).waitFor({ state: 'detached' })
    })

    await passo('07', 'tema claro na hora, sem recarregar, com o mesmo terminal', async () => {
      await escolherTema('light')
      for (const rotulo of rotulos) {
        await fotografarTopico('claro', await irAoTopico(rotulo))
      }
      await page.keyboard.press('Escape')
      await page.locator(DIALOGO).waitFor({ state: 'detached' })
      await conferirMesmoDocumento()
      await conferirMesmoTerminal('TEMA')
    })

    await passo('08', 'em terminais novos: "Agentes nascem com acesso total" chega ao formulário de agente, sem reiniciar o terminal', async () => {
      const grupo = await abrirFormularioDeAgente()
      await escolherAgente(grupo, /Claude/)
      const antes = await yoloDoFormulario()
      await irAoTopico('Agentes')
      await tabAte('o interruptor de acesso total', (f) => f.noDialogo && f.nome === 'Agentes nascem com acesso total')
      await page.keyboard.press('Space')
      await esperar('a preferência gravada', () => page.evaluate((v) => window.localStorage.getItem('felixo:agents-full-access-default') === v, antes ? 'off' : 'on'), 5_000)
      await foto('acesso-total-mudado')
      await page.keyboard.press('Escape')
      await page.locator(DIALOGO).waitFor({ state: 'detached' })
      await conferirMesmoDocumento()
      await conferirMesmoTerminal('ACESSO')
      const depois = await yoloDoFormulario()
      conferir(depois !== antes, `a preferência mudou, mas o formulário de agente novo continua com Yolo ${depois ? 'marcado' : 'desmarcado'}`)
      return { antes, depois }
    })

    await passo('09', 'ao reabrir o app: modo gráfico salvo, aviso e "Reiniciar agora", nada muda nesta abertura', async () => {
      const antes = await modoGrafico()
      await irAoTopico('Desempenho')
      await abrirAvancadas()
      await tabAte('o seletor Modo gráfico', (f) => f.noDialogo && f.papel === 'combobox' && f.nome === 'Modo gráfico')
      await page.keyboard.press('Enter')
      await setasAte('Modo compatível', 'ArrowDown', () => page.evaluate(() => {
        const ativa = document.getElementById(document.activeElement?.getAttribute('aria-activedescendant') ?? '')
        return Boolean(ativa?.textContent.includes('Modo compatível'))
      }))
      await page.keyboard.press('Enter')
      const config = await esperar('o modo salvo', async () => { const c = await modoGrafico(); return c.persistedMode === 'software' && c }, 10_000)
      // Sem placa de vídeo (CI) a rasterização já pode ser por software: o que não pode é mudar.
      conferir(config.mode === antes.mode && config.softwareRenderingActive === antes.softwareRenderingActive,
        `o modo desta abertura mudou sem reiniciar: ${config.mode}, software ${config.softwareRenderingActive}`)
      await page.getByRole('button', { name: 'Reiniciar agora' }).waitFor()
      await foto('modo-grafico-salvo')
      await conferirMesmoDocumento()
      return { salvo: config.persistedMode, nestaAbertura: config.mode }
    })

    await passo('10', 'a confirmação do reinício recebe o foco (no botão seguro)', async () => {
      await pedirReinicio()
      await foto('confirmacao-reinicio')
      const texto = await page.getByRole('alertdialog').textContent()
      conferir(texto.includes('Há 1 terminal ativo'), `aviso inesperado: ${texto}`)
      const f = await foco()
      conferir(f.naConfirmacao && f.nome === 'Cancelar', `o foco foi para ${f.tag} "${f.nome}"`)
    })

    await passo('11', 'Esc cancela só a confirmação, e o foco volta a "Reiniciar agora"', async () => {
      await pedirReinicio()
      await page.keyboard.press('Escape')
      await dormir(600)
      conferir(await dialogoAberto(), 'o Esc fechou as Configurações inteiras')
      conferir(!(await page.getByRole('alertdialog').count()), 'o Esc não fechou a confirmação')
      const f = await foco()
      conferir(f.nome === 'Reiniciar agora', `o foco foi para ${f.tag} "${f.nome}"`)
    })

    await passo('12', '"Reiniciar mesmo assim" pelo teclado: o app reabre em modo compatível e encerra o terminal', async () => {
      await pedirReinicio()
      await tabAte('Reiniciar mesmo assim', (f) => f.naConfirmacao && f.nome === 'Reiniciar mesmo assim')
      // O app se encerra ao receber o Enter: a tecla pode não ter resposta.
      await page.keyboard.press('Enter').catch(() => {})
      await esperar('o app antigo sair', async () => appSaiu, 60_000)
      await navegador.close().catch(() => {})
      await dormir(2_000)
      await conectar()
      const config = await modoGrafico()
      conferir(config.mode === 'software' && config.softwareRenderingActive, `depois de reabrir: ${JSON.stringify({ mode: config.mode, software: config.softwareRenderingActive })}`)
      const tema = await page.evaluate(() => document.documentElement.dataset.theme)
      conferir(tema === 'light', `o tema não foi lembrado: ${tema}`)
      let vivo = true
      try { process.kill(pidDoShell, 0) } catch { vivo = false }
      conferir(!vivo, `o shell antigo (${pidDoShell}) continua vivo depois do reinício`)
      await irAoTopico('Desempenho')
      await abrirAvancadas()
      conferir(!(await page.getByRole('button', { name: 'Reiniciar agora' }).count()), 'o app reiniciado ainda pede para reiniciar')
      await page.getByText('Esta abertura está usando rasterização por software.').scrollIntoViewIfNeeded()
      await foto('depois-de-reiniciar')
      return { modo: config.mode, origem: config.source }
    })
  } finally {
    // O processo reaberto pelo app não é filho deste script: encerra pelo pid que ele mesmo informa.
    try {
      const cdp = await navegador.newBrowserCDPSession()
      const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
      process.kill(processInfo.find((p) => p.type === 'browser').id)
    } catch { /* já encerrado */ }
    await navegador?.close().catch(() => {})
    app.kill()
    const logs = path.join(raiz, 'perfil', 'logs')
    if (fs.existsSync(logs)) fs.cpSync(logs, path.join(saida, 'logs'), { recursive: true })
    fs.writeFileSync(path.join(saida, 'resultado.json'), JSON.stringify({ sistema: process.platform, versao, passos, topicos, errosNoConsole }, null, 2))
  }
  const falhas = passos.filter((p) => !p.ok)
  console.log(`erros no console: ${errosNoConsole.length}${errosNoConsole.length ? ` ${JSON.stringify(errosNoConsole.slice(0, 5))}` : ''}`)
  console.log(`${passos.length - falhas.length}/${passos.length} passos ok; falharam: ${falhas.map((p) => p.id).join(', ') || 'nenhum'}`)
  process.exit(falhas.length || !passos.length ? 1 : 0)
}

// Uma chamada sem prazo que nunca responde não pode segurar o roteiro até o limite da CI.
setTimeout(() => {
  console.error(`o roteiro passou de 14 minutos; último passo: ${passos.at(-1)?.id ?? 'nenhum'}`)
  process.exit(1)
}, 14 * 60_000).unref()

principal().catch((erro) => {
  console.error(erro)
  process.exit(1)
})
