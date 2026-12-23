'use strict'

/**
 * Sessão I: os diálogos redimensionáveis (`useResizableDialog`/`DialogResizeHandles`) no app de verdade (task
 * 3e091f95-497e-815f-ac6e-f2d9c781d873). Cada um é aberto pelo caminho da pessoa e medido em 1366x768 e em 720x500 (a
 * menor janela do app): cabe na janela; a alça muda o tamanho e para em 320x240; soltar o mouse fora não fecha; nenhum
 * texto ou controle fica fora de alcance (o que não couber precisa rolar por dentro); o botão de fechar responde ao
 * clique. No HandoffDialog, o Tab também chega às três alças e não sai do diálogo.
 */

const GRANDE = { width: 1366, height: 768 }
const PEQUENA = { width: 720, height: 500 }
const TIMEOUT_MS = process.platform === 'win32' ? 20_000 : 5_000
const POLLING_MS = 100
const ALCA_DO_CANTO = '[data-felixo-dialog-handle="corner"]'

// Alguns projetos, para o diálogo de Projetos ter uma lista que não cabe no mínimo.
const PROJETOS = Array.from({ length: 6 }, (_, indice) => ({ id: `redim-${indice}`, name: `Projeto ${indice + 1}`, path: `/tmp/redim-projeto-${indice + 1}` }))

const clicar = (alvo) => alvo.dispatchEvent('click')
const botao = (nome) => (page) => clicar(page.getByRole('button', { name: nome, exact: true }).first())

/** Uma ferramenta da barra do chat: a seção "Ferramentas" começa recolhida. */
const ferramenta = (nome) => async (page) => {
  const secao = page.getByRole('button', { name: /^Ferramentas/ }).first()
  if ((await secao.getAttribute('aria-expanded')) !== 'true') await clicar(secao)
  await botao(nome)(page)
}

/**
 * A lista única: `id` é a chave do tamanho salvo (`felixo:dialog-size:<id>`), `tela` onde o diálogo vive, `abrir` o caminho
 * da pessoa e `preparar` o que põe mais conteúdo dentro dele.
 */
const DIALOGOS = [
  {
    id: 'handoff',
    tela: 'canvas',
    abrir: async (page) => {
      await clicar(page.locator('[data-terminal-expand-trigger="sob-terminal"]').first())
      await page.locator('[data-canvas-terminal-drawer]').waitFor({ state: 'visible', timeout: TIMEOUT_MS })
      await clicar(page.locator('[data-felixo-header-menu="painel"]').first())
      await clicar(page.locator('[data-canvas-handoff-trigger]').first())
    },
  },
  { id: 'automations', abrir: ferramenta('Automações') },
  {
    id: 'skills',
    abrir: ferramenta('Skills'),
    // Sem nenhuma skill a lista é só um aviso: cria uma, para as duas colunas terem conteúdo.
    preparar: async (page) => {
      await page.getByPlaceholder('Django REST').fill('Skill de medida')
      await page.getByRole('textbox', { name: 'Superprompt' }).fill('Responda em uma frase.')
      await clicar(page.getByRole('button', { name: 'Criar', exact: true }))
    },
  },
  { id: 'agent-usage-limits', abrir: ferramenta('Limites e uso') },
  { id: 'notes', abrir: ferramenta('Notas'), preparar: (page) => clicar(page.getByRole('button', { name: /^(Nova nota|Criar nota)$/ }).first()) },
  { id: 'chat-export', abrir: ferramenta('Exportar') },
  { id: 'code-panel', abrir: ferramenta('Code') },
  { id: 'projects', abrir: botao('Gerenciar projetos') },
  { id: 'model-manager', abrir: botao('Configurar modelos') },
  {
    id: 'model-config',
    abrir: async (page) => {
      const secao = page.getByRole('button', { name: /^Modelos/ }).first()
      if ((await secao.getAttribute('aria-expanded')) !== 'true') await clicar(secao)
      await clicar(page.locator('.felixo-sidebar-model-main').first())
    },
  },
]

async function redimensionarJanela(page, janela) {
  await page.setViewportSize(janela)
  await page.waitForFunction(([w, h]) => window.innerWidth === w && window.innerHeight === h, [janela.width, janela.height], { timeout: TIMEOUT_MS, polling: POLLING_MS })
  await assentar(page)
}

/** Fim das animações de entrada (as infinitas, como um spinner, ficam de fora). */
async function assentar(page) {
  await page.waitForTimeout(250)
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
    new Promise((resolve) => setTimeout(resolve, 2_000)),
  ]))
}

const moldura = (page) => page.evaluate((alca) => {
  const quadro = document.querySelector(alca)?.parentElement
  if (!quadro) return null
  const { left, top, right, bottom } = quadro.getBoundingClientRect()
  return { width: quadro.offsetWidth, height: quadro.offsetHeight, left, top, right, bottom }
}, ALCA_DO_CANTO)

/**
 * Roda no navegador: o que a pessoa não alcança dentro do diálogo. Só as caixas com rolagem (auto/scroll) são roladas;
 * cada elemento precisa mostrar o começo e o fim dele dentro do diálogo, da janela e de toda caixa que o recorta, e um
 * controle não pode estar coberto.
 */
function medirAlcance(alca) {
  const quadro = document.querySelector(alca).parentElement
  const CONTROLES = 'button, input, select, textarea, a[href], summary, [role="combobox"]'
  const alvos = [...quadro.querySelectorAll(`${CONTROLES}, h2, h3, p, label, pre`)].filter((el) => {
    const estilo = getComputedStyle(el)
    return el.getClientRects().length > 0 && estilo.visibility !== 'hidden' && estilo.opacity !== '0' && !el.closest('.sr-only, [aria-hidden="true"]')
  })
  const caixa = (el) => el.getBoundingClientRect()
  const cruzar = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) })
  const nome = (el) => (el.getAttribute('aria-label') || el.title || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40)
  const falhas = []
  for (const el of alvos) {
    const pais = []
    for (let pai = el.parentElement; pai && pai !== quadro.parentElement; pai = pai.parentElement) pais.push(pai)
    // De dentro para fora: a caixa de fora precisa achar o elemento já onde a de dentro o deixou.
    const rolaveis = pais.filter((pai) => /auto|scroll/.test(`${getComputedStyle(pai).overflowX} ${getComputedStyle(pai).overflowY}`))
    const antes = rolaveis.map((pai) => [pai, pai.scrollLeft, pai.scrollTop])
    const sobras = {}
    for (const ponta of ['comeco', 'fim']) {
      for (const pai of rolaveis) {
        const a = caixa(el)
        const b = caixa(pai)
        const estilo = getComputedStyle(pai)
        if (/auto|scroll/.test(estilo.overflowY)) pai.scrollTop += ponta === 'comeco' ? a.top - b.top : a.bottom - (b.top + pai.clientHeight)
        if (/auto|scroll/.test(estilo.overflowX)) pai.scrollLeft += ponta === 'comeco' ? a.left - b.left : a.right - (b.left + pai.clientWidth)
      }
      let area = cruzar(caixa(quadro), { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })
      for (const pai of pais) {
        const estilo = getComputedStyle(pai)
        if (estilo.overflowX !== 'visible' || estilo.overflowY !== 'visible') area = cruzar(area, caixa(pai))
      }
      const r = caixa(el)
      const falta = ponta === 'comeco' ? { x: area.left - r.left, y: area.top - r.top } : { x: r.right - area.right, y: r.bottom - area.bottom }
      if (falta.x > 1.5 || falta.y > 1.5) sobras[ponta] = { x: Math.max(0, Math.round(falta.x)), y: Math.max(0, Math.round(falta.y)) }
      const visivel = cruzar(area, r)
      if (ponta === 'comeco' && el.matches(CONTROLES) && !el.disabled && getComputedStyle(el).pointerEvents !== 'none' && visivel.right > visivel.left && visivel.bottom > visivel.top) {
        const naFrente = document.elementFromPoint((visivel.left + visivel.right) / 2, (visivel.top + visivel.bottom) / 2)
        if (naFrente && naFrente !== el && !el.contains(naFrente)) sobras.coberto = naFrente.getAttribute('data-felixo-dialog-handle') ?? naFrente.tagName
      }
    }
    for (const [pai, x, y] of antes) {
      pai.scrollLeft = x
      pai.scrollTop = y
    }
    if (Object.keys(sobras).length) falhas.push({ elemento: el.tagName.toLowerCase(), nome: nome(el), ...sobras })
  }
  return { medidos: alvos.length, falhas }
}

/** Arrasta a alça do canto. Devolve o diálogo depois de soltar o mouse (ou `null` se soltar o fechou). */
async function arrastarCanto(page, destino) {
  const canto = await page.locator(ALCA_DO_CANTO).boundingBox()
  const x = canto.x + canto.width / 2
  const y = canto.y + canto.height / 2
  const alvo = destino(x, y)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(alvo.x, alvo.y, { steps: 4 })
  await page.mouse.up()
  // O clique que fecharia o diálogo vem logo depois de soltar.
  await page.waitForTimeout(300)
  return moldura(page)
}

/** Tab a partir do foco de abertura até voltar nele: sempre dentro do diálogo, passando pelas três alças. */
async function medirTab(page) {
  const comecaDentro = await page.evaluate((alca) => {
    window.__focoInicial = document.activeElement
    return document.querySelector(alca).parentElement.contains(document.activeElement)
  }, ALCA_DO_CANTO)
  if (!comecaDentro) return ['o diálogo abriu sem o foco dentro dele']
  const alcas = new Set()
  for (let passo = 0; passo < 80; passo += 1) {
    await page.keyboard.press('Tab')
    const atual = await page.evaluate((alca) => ({
      dentro: document.querySelector(alca).parentElement.contains(document.activeElement),
      alca: document.activeElement.getAttribute('data-felixo-dialog-handle'),
      voltou: document.activeElement === window.__focoInicial,
      elemento: document.activeElement.outerHTML.slice(0, 100),
    }), ALCA_DO_CANTO)
    if (!atual.dentro) return [`o Tab saiu do diálogo: ${atual.elemento}`]
    if (atual.alca) alcas.add(atual.alca)
    if (atual.voltou) return alcas.size === 3 ? [] : [`o Tab deu a volta passando só pelas alças [${[...alcas].join(', ')}]`]
  }
  return ['o Tab não voltou ao começo em 80 passos']
}

/** Um diálogo, do abrir ao fechar. Devolve os problemas achados (vazio = certo). */
async function medirDialogo(page, dialogo) {
  const problemas = []
  const alcance = async (quando) => {
    const { medidos, falhas } = await page.evaluate(medirAlcance, ALCA_DO_CANTO)
    if (medidos < 3) problemas.push(`${quando}: só ${medidos} elementos medidos`)
    if (falhas.length) problemas.push(`${quando}: fora de alcance ${JSON.stringify(falhas.slice(0, 8))}${falhas.length > 8 ? ` e mais ${falhas.length - 8}` : ''}`)
  }
  const dentroDaJanela = async (quando, janela) => {
    const quadro = await moldura(page)
    if (quadro.left < -1 || quadro.top < -1 || quadro.right > janela.width + 1 || quadro.bottom > janela.height + 1) problemas.push(`${quando}: sai da janela ${JSON.stringify(quadro)}`)
  }
  const nasDuasJanelas = async (quando) => {
    for (const janela of [GRANDE, PEQUENA]) {
      await redimensionarJanela(page, janela)
      const rotulo = `${quando} em ${janela.width}x${janela.height}`
      await dentroDaJanela(rotulo, janela)
      await alcance(rotulo)
    }
    await redimensionarJanela(page, GRANDE)
  }

  await page.evaluate((id) => localStorage.removeItem(`felixo:dialog-size:${id}`), dialogo.id)
  await redimensionarJanela(page, GRANDE)
  await dialogo.abrir(page)
  await page.locator(ALCA_DO_CANTO).waitFor({ state: 'visible', timeout: TIMEOUT_MS * 3 })
  await assentar(page)
  if (dialogo.preparar) await dialogo.preparar(page)
  // Seção recolhida também é conteúdo: aberta, tem de ser alcançável.
  await page.evaluate((alca) => document.querySelector(alca).parentElement.querySelectorAll('details').forEach((secao) => { secao.open = true }), ALCA_DO_CANTO)
  await assentar(page)
  if (dialogo.id === 'handoff') problemas.push(...(await medirTab(page)))
  await nasDuasJanelas('tamanho de abertura')

  const original = await moldura(page)
  const pouco = await arrastarCanto(page, (x, y) => ({ x: x - 20, y: y - 15 }))
  if (!pouco) return [...problemas, 'soltar o mouse depois do arrasto fechou o diálogo']
  if (Math.abs(pouco.width - Math.max(320, original.width - 40)) > 2 || Math.abs(pouco.height - Math.max(240, original.height - 30)) > 2) problemas.push(`a alça não seguiu o mouse: de ${original.width}x${original.height} para ${pouco.width}x${pouco.height}`)
  const minimo = await arrastarCanto(page, () => ({ x: 4, y: 4 }))
  if (!minimo) return [...problemas, 'soltar o mouse fora do diálogo o fechou']
  if (minimo.width !== 320 || minimo.height !== 240) problemas.push(`o mínimo deu ${minimo.width}x${minimo.height}, e não 320x240`)
  await nasDuasJanelas('no mínimo')
  const maior = await arrastarCanto(page, (x, y) => ({ x: x + 60, y: y + 60 }))
  if (!maior) return [...problemas, 'soltar o mouse depois de aumentar fechou o diálogo']
  if (maior.width !== 440 || maior.height !== 360) problemas.push(`aumentar pelo canto deu ${maior.width}x${maior.height}, e não 440x360`)

  // Fechar com o mouse de verdade, encolhido de novo: o botão tem de estar onde a pessoa o alcança.
  await arrastarCanto(page, () => ({ x: 4, y: 4 }))
  const fechar = await page.evaluate((alca) => {
    const quadro = document.querySelector(alca).parentElement
    const alvo = [...quadro.querySelectorAll('button')].find((el) => /^Fechar/.test((el.getAttribute('aria-label') || el.title || el.textContent || '').trim()))
    if (!alvo) return null
    const r = alvo.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, ALCA_DO_CANTO)
  if (!fechar) return [...problemas, 'sem botão com o nome "Fechar"']
  await page.mouse.click(fechar.x, fechar.y)
  const fechou = await page.locator(ALCA_DO_CANTO).waitFor({ state: 'detached', timeout: TIMEOUT_MS }).then(() => true, () => false)
  if (!fechou) problemas.push('o clique no botão de fechar não fechou o diálogo no tamanho mínimo')
  return problemas
}

/** Todos os diálogos da lista; o erro junta os problemas de todos, para uma rodada dizer tudo. */
async function medirDialogosRedimensionaveis(page, { log = console.log } = {}) {
  const achados = {}
  let noChat = false
  try {
    for (const dialogo of DIALOGOS) {
      if (dialogo.tela !== 'canvas' && !noChat) {
        await redimensionarJanela(page, GRANDE)
        await page.evaluate((lista) => {
          localStorage.setItem('felixo-ai-core.projects', JSON.stringify(lista))
          localStorage.removeItem('felixo-ai-core.projects.sqlite-migrated')
        }, PROJETOS)
        // A gaveta do handoff fica aberta por cima do botão do chat.
        await clicar(page.getByRole('button', { name: 'Chat', exact: true }).first())
        await page.locator('button[title="Voltar para o canvas"]').waitFor({ state: 'visible', timeout: TIMEOUT_MS * 3 })
        noChat = true
      }
      const problemas = await medirDialogo(page, dialogo).catch((error) => [`erro: ${String(error.message).split('\n')[0]}`])
      if (problemas.length) achados[dialogo.id] = problemas
      log(`[canvas-smoke:redimensionaveis] ${dialogo.id}: ${problemas.length ? problemas.join(' | ') : 'ok'}`)
      // Um diálogo que ficou aberto taparia o próximo.
      if (await page.locator(ALCA_DO_CANTO).count()) {
        await page.reload()
        await page.waitForSelector('.felixo-zoom-pill', { timeout: TIMEOUT_MS * 6 })
        noChat = false
      }
      await page.evaluate((id) => localStorage.removeItem(`felixo:dialog-size:${id}`), dialogo.id)
    }
  } finally {
    if (noChat) await clicar(page.locator('button[title="Voltar para o canvas"]')).catch(() => {})
    await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {})
    await page.evaluate((ids) => {
      localStorage.removeItem('felixo-ai-core.projects')
      return Promise.all(ids.map((id) => window.felixo.projects.delete(id)))
    }, PROJETOS.map((projeto) => projeto.id)).catch(() => {})
  }
  return achados
}

module.exports = { DIALOGOS, medirAlcance, medirDialogosRedimensionaveis }
