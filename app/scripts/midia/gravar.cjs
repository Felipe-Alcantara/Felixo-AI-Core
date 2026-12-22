'use strict'

/**
 * Grava as cenas do app real para animações, vídeos e peças, com o projeto fictício de `projeto-demo.cjs`.
 *
 *   source scripts/midia/preparar-runner.sh
 *   node scripts/midia/gravar.cjs <saida> [--so agentes,pagina] [--capturas] [--ritmo 6]
 *
 * Só roda num Linux descartável (o `preparar-runner.sh` monta um): troca a pasta pessoal e ocupa a tela inteira.
 */

const fs = require('node:fs')
const path = require('node:path')
const { felixo, abrirPalco, pausa } = require('./palco.cjs')
const demo = require('./projeto-demo.cjs')

const PASTA = '/home/demo/cafe-tres-nuvens'
const GRAVACOES = '/home/demo/gravacoes'
const CARTAZ = '/home/demo/cartaz.png'
const DESCRICAO_DO_CARTAZ = 'Cartaz da inauguração: uma xícara com três nuvens no céu do amanhecer'
const PAINEL_DE_ESCRITA = '[data-felixo-canvas-panel="agent-canvas-write-requests"]'
const POPOVER_DE_IMAGEM = '[role="group"][aria-label="Gerar imagem com o Openia"]'

/** Troca o canvas inteiro pelos blocos pedidos e deixa os agentes prontos (com `prontos`, já com a conversa terminada). */
async function montar(palco, nomes, { prontos = [], cartaz, leitura = true } = {}) {
  const todos = demo.blocos(PASTA, cartaz)
  const nos = nomes.map((nome) => todos[nome]).map((bloco) => (leitura ? bloco : { ...bloco, data: { ...bloco.data, readingMode: false } }))
  const ligs = demo.LIGACOES.filter(({ source, target }) => nomes.includes(source) && nomes.includes(target))
  await palco.page.evaluate(async ([blocos, linhas]) => {
    const { canvas } = window.felixo
    // Gaveta aberta e avisos da cena anterior não passam para esta; as preferências voltam na recarga.
    localStorage.clear()
    await canvas.clear()
    for (const bloco of blocos) {
      const salvo = await canvas.save(bloco)
      if (!salvo?.ok) throw new Error(salvo?.message ?? bloco.id)
    }
    for (const linha of linhas) await canvas.saveEdge(linha)
  }, [nos, ligs])
  await palco.recarregar()
  await pausa(2500)
  for (const { id, type } of nos) if (type === 'terminal') await palco.tocarNoTerminal(id, `${prontos.includes(id) ? 'pronto' : 'vazio'}-${id}`)
  await pausa(2500)
  await enquadrar(palco)
}

async function enquadrar(palco) {
  await palco.page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
  await palco.espera(500)
}

/** O que o agente roda no terminal dele: o `felixo` de verdade, na pasta do projeto e no perfil isolado. */
const comoAgente = (palco, args) => felixo(args, { cwd: PASTA, env: { ...process.env, FELIXO_USER_DATA_DIR: palco.estado.userData } })

const CENAS = {
  /** O time inteiro trabalhando ao mesmo tempo. */
  async agentes(palco) {
    await montar(palco, ['briefing', 'site', 'textos', 'revisao', 'pagina'])
    await palco.gravar('agentes', async () => {
      await palco.espera(500)
      for (const nome of ['site', 'textos', 'revisao']) await palco.tocarNoTerminal(nome, `demo-${nome}`)
      await palco.espera(15_000)
    })
  },

  /** O agente pede para abrir o site; a página nasce no canvas só depois do clique. */
  async pagina(palco) {
    await montar(palco, ['briefing', 'site', 'textos', 'revisao'], { prontos: ['site', 'textos', 'revisao'] })
    await palco.gravar('pagina', async () => {
      await palco.mover(900, 640, 500)
      comoAgente(palco, ['browser', 'abrir', demo.URL_DO_SITE, '--embutido'])
      await palco.achar('button', /Abrir como Página Web/)
      await palco.espera(1300)
      await palco.clicar('button', /Abrir como Página Web/, 900)
      await palco.espera(1500)
      await enquadrar(palco)
      await palco.espera(2500)
    })
  },

  /** Descrever uma imagem, ver o preço, confirmar e receber o bloco. */
  async imagem(palco) {
    await montar(palco, ['briefing', 'site', 'textos', 'revisao', 'pagina'], { prontos: ['site', 'textos', 'revisao'] })
    // Fora de quadro: a primeira consulta do catálogo roteirizado falha de propósito, e o modelo já fica escolhido.
    await palco.acionar('.felixo-sidebar-content button', /^Gerar imagem/)
    await palco.acionar(`${POPOVER_DE_IMAGEM} button`, /Tentar de novo/)
    await palco.acionar(`${POPOVER_DE_IMAGEM} button`, /Escolha o modelo/)
    await palco.acionar('[role="option"]', /demonstração/)
    await palco.acionar('.felixo-sidebar-content button', /^Gerar imagem/)
    await palco.mover(760, 560, 60)
    await palco.gravar('imagem', async () => {
      await palco.espera(400)
      await palco.clicar('.felixo-sidebar-content button', /^Gerar imagem/, 900)
      await palco.espera(400)
      await palco.clicar(`${POPOVER_DE_IMAGEM} textarea`, null, 450)
      await palco.digitar(DESCRICAO_DO_CARTAZ, 32)
      await palco.espera(400)
      await palco.clicar(`${POPOVER_DE_IMAGEM} button`, /^Gerar$/, 550)
      await palco.espera(900)
      await palco.clicar(`${POPOVER_DE_IMAGEM} button`, /^Confirmar e gerar$/, 450)
      await palco.mover(620, 760, 600)
      await palco.page.waitForFunction((sel) => /Imagem adicionada/.test(document.querySelector(sel)?.innerText ?? ''), POPOVER_DE_IMAGEM, { timeout: 120_000 })
      await palco.espera(900)
      // O bloco nasce baixo; puxar o canto mostra o cartaz inteiro.
      const canto = await palco.achar('.react-flow__node.selected .react-flow__resize-control.handle.bottom.right')
      await palco.arrastar(canto, { x: canto.x, y: canto.y + 200 }, 800)
      await palco.espera(700)
      await enquadrar(palco)
      await palco.espera(2500)
    })
  },

  /** O agente propõe o texto; a pessoa lê o pedido e aceita. */
  async escrita(palco) {
    await montar(palco, ['briefing', 'posts', 'site', 'textos'], { prontos: ['site', 'textos'] })
    await palco.acionar('.felixo-sidebar-content button', /^Ferramentas/)
    await palco.acionar('[aria-label="Ferramentas auxiliares"] button', /Pedidos de escrita/)
    await palco.acionar('.felixo-sidebar-content button', /^Ferramentas/)
    await enquadrar(palco)
    await palco.gravar('escrita', async () => {
      await palco.mover(820, 700, 400)
      comoAgente(palco, ['canvas', 'escrever', 'posts', demo.TEXTO_DOS_POSTS])
      await palco.espera(2200)
      await palco.clicar(`${PAINEL_DE_ESCRITA} button`, /^Aceitar e escrever/, 900)
      await palco.espera(3000)
    })
  },

  /** Os quatro estilos, pela tela de Configurações. */
  async aparencia(palco) {
    await montar(palco, ['briefing', 'site', 'textos', 'revisao', 'pagina'], { prontos: ['site', 'textos', 'revisao'] })
    // A primeira abertura carrega o código da tela: fica fora de quadro.
    await palco.acionar('button', /^Configurações$/)
    await palco.acionar('nav[aria-label="Tópicos de configurações"] button', /^Aparência$/)
    await palco.achar('[data-settings-topic="aparencia"] [role="radio"], [data-settings-topic="aparencia"] input[type="radio"]')
    await palco.page.keyboard.press('Escape')
    await palco.mover(420, 700, 60)
    await palco.gravar('aparencia', async () => {
      await palco.clicar('button', /^Configurações$/, 700)
      await palco.clicar('nav[aria-label="Tópicos de configurações"] button', /^Aparência$/, 600)
      await palco.espera(500)
      for (const estilo of ['Preto e branco', 'Discreto', 'Clássico', 'Colorido']) {
        await palco.clicar('[data-settings-topic="aparencia"] label, [data-settings-topic="aparencia"] [role="radio"]', new RegExp(`^${estilo}`), 550)
        await palco.espera(650)
      }
      await palco.page.keyboard.press('Escape')
      await palco.espera(1200)
    })
  },

  /** Abrir um agente e ler a resposta formatada, sem ler terminal. */
  async leitura(palco) {
    await montar(palco, ['briefing', 'site', 'textos', 'revisao'], { prontos: ['site', 'textos', 'revisao'], leitura: false })
    await palco.gravar('leitura', async () => {
      await palco.clicar('button', /^Abrir Textos$/, 800)
      await palco.espera(1600)
      await palco.clicar('[role="tab"], button', /^Leitura$/, 600)
      await palco.espera(2500)
    })
    await palco.acionar('[data-felixo-terminal-drawer] button, button', /^Fechar (a )?(gaveta|terminal|painel)/)
  },

  /** Escolher a IA e a conta de um agente novo. */
  async criar(palco) {
    await montar(palco, ['briefing', 'site', 'textos'], { prontos: ['site', 'textos'] })
    await palco.acionar('button', /^Configurar novo agente$/)
    await palco.page.evaluate(() => {
      const campo = document.querySelector('[role="combobox"][aria-label="Agente"]')
      campo.scrollIntoView({ block: 'start' })
      document.activeElement?.blur()
    })
    await palco.mover(640, 640, 60)
    await palco.gravar('criar', async () => {
      await palco.espera(300)
      await palco.clicar('[role="combobox"][aria-label="Agente"]', null, 900)
      await palco.espera(1800)
      await palco.clicar('[role="option"]', /^Claude/, 500)
      await palco.espera(500)
      await palco.clicar('[role="combobox"][aria-label="Conta"]', null, 500)
      await palco.espera(2500)
    })
  },

  /** As tarefas do Notion num bloco, ao lado dos agentes. */
  async notion(palco) {
    palco.principal(demo.notionFalso())
    await palco.page.evaluate(async () => {
      await window.felixo.canvas.clear()
      await window.felixo.canvas.save({ id: 'tarefas', type: 'notionTasks', position: { x: 0, y: 0 }, width: 900, height: 620, data: { label: 'Tarefas do café', notionConnectionId: 'c1', notionDataSourceId: 'ds1' } })
    })
    await palco.recarregar()
    await pausa(3000)
    await enquadrar(palco)
    await palco.gravar('notion', async () => {
      await palco.espera(3000)
    })
  },

  /**
   * O mesmo canvas nos quatro estilos e no tema claro: fotos para as peças e para a troca rápida do vídeo. Fica por
   * último: o terminal sobrevive à recarga, e a conversa que a foto pega no meio seguiria tocando na cena seguinte.
   */
  async estilos(palco, ritmo) {
    fs.mkdirSync(path.join(palco.estado.userData, 'generated-images'), { recursive: true })
    const cartaz = path.join(palco.estado.userData, 'generated-images', 'cartaz.png')
    fs.copyFileSync(CARTAZ, cartaz)
    await montar(palco, ['briefing', 'cartaz', 'site', 'textos', 'revisao', 'pagina'], { prontos: ['site', 'textos', 'revisao'], cartaz })
    for (const [nome, estilo, tema] of [['canvas-preto-e-branco', 'preto-e-branco', 'dark'], ['canvas-discreto', 'discreto', 'dark'], ['canvas-classico', 'classico', 'dark'], ['canvas-claro', 'colorido', 'light'], ['canvas', 'colorido', 'dark']]) {
      await palco.page.evaluate(([e, t]) => { localStorage.setItem('felixo-ai-core.estilo', e); localStorage.setItem('felixo-ai-core.theme', t) }, [estilo, tema])
      await palco.recarregar()
      await pausa(2500)
      await enquadrar(palco)
      if (nome === 'canvas') {
        // A foto principal pega os três no meio do trabalho.
        for (const agente of ['site', 'textos', 'revisao']) await palco.tocarNoTerminal(agente, `demo-${agente}`)
        await pausa(4800 * ritmo)
      }
      await palco.foto(nome)
    }
  },
}

async function principal() {
  const args = process.argv.slice(2)
  const valor = (nome) => (args.includes(nome) ? args[args.indexOf(nome) + 1] : undefined)
  const saida = path.resolve(args[0])
  const ritmo = Number(valor('--ritmo') ?? 6)
  const so = valor('--so')?.split(',')
  const nomes = Object.keys(CENAS).filter((nome) => !so || so.includes(nome))
  fs.mkdirSync(saida, { recursive: true })
  const fecharSite = await demo.montarProjeto(PASTA)
  demo.gravarTerminais(GRAVACOES, ritmo)
  await demo.desenharCartaz(CARTAZ)
  const palco = await abrirPalco({
    saida,
    ritmo,
    preferencias: { 'felixo-ai-core.estilo': 'colorido', 'felixo-ai-core.theme': 'dark', 'felixo:elements-dock-collapsed': '1' },
    env: {
      FELIXO_DEVTOOLS_TERMINAL_RECORDINGS: GRAVACOES,
      FELIXO_DEVTOOLS_FAKE_OPENIA: '1',
      FELIXO_DEVTOOLS_FAKE_OPENIA_DEMO: JSON.stringify({ png: CARTAZ, id: 'demonstracao/imagem', modelo: 'Modelo de demonstração', esperaMs: 1800 * ritmo }),
    },
  })
  const falhas = []
  try {
    for (const nome of nomes) {
      const inicio = Date.now()
      try {
        await CENAS[nome](palco, ritmo)
        if (await palco.page.evaluate(() => /encerrado/.test(document.body.innerText))) throw new Error('um agente aparece como encerrado')
        console.log(`[midia] ${nome}: ok em ${Math.round((Date.now() - inicio) / 1000)} s`)
      } catch (erro) {
        falhas.push(nome)
        console.error(`[midia] ${nome}: ${erro.message}`)
      }
      await palco.foto(`fim-${nome}`)
      await palco.esconderSeta()
    }
  } finally {
    await palco.fechar()
    fecharSite()
  }
  if (falhas.length) throw new Error(`cenas que falharam: ${falhas.join(', ')}`)
}

principal().then(() => process.exit(0), (erro) => {
  console.error(erro)
  process.exit(1)
})
