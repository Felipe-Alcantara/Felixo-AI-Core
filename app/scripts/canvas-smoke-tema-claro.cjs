'use strict'

/**
 * Tema claro medido nas telas que só aparecem com agente, conta ou conversa: passagem de agente (sessão A), troca de
 * conta (sessão C), bloco do Claude por chave e visualizador de imagem do chat (sessão K). O claro só troca cor
 * (`data-theme` no elemento raiz, que é o que o ThemeProvider faz), então a tela já aberta é medida e devolvida.
 * Reprova texto abaixo do contraste da WCAG AA e superfície quase preta.
 */

const fs = require('node:fs')
const path = require('node:path')
const { contrastRatio, flattenLayers, relativeLuminance } = require('./canvas-smoke-onboarding-geometry.cjs')

const PASTA = path.join(__dirname, '..', 'build', 'canvas-smoke-evidencia')

/** Roda no renderer: cada texto dentro de `seletor` com a cor e as camadas de fundo até a raiz. */
function lerCores(seletor) {
  const raiz = document.querySelector(seletor)
  if (!raiz) return null
  const tela = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const rgba = (css) => {
    tela.clearRect(0, 0, 1, 1)
    tela.fillStyle = 'rgba(0, 0, 0, 0)'
    tela.fillStyle = css
    tela.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = tela.getImageData(0, 0, 1, 1).data
    return [r, g, b, a / 255]
  }
  const camadas = (elemento) => {
    const lista = []
    for (let no = elemento; no; no = no.parentElement) lista.push(rgba(getComputedStyle(no).backgroundColor))
    return lista
  }
  const opacidade = (elemento) => {
    let total = 1
    for (let no = elemento; no; no = no.parentElement) total *= Number(getComputedStyle(no).opacity)
    return total
  }
  const caixa = raiz.getBoundingClientRect()
  const textos = []
  const superficies = []
  for (const elemento of [raiz, ...raiz.querySelectorAll('*')]) {
    const area = elemento.getBoundingClientRect()
    if (area.width <= 1 || area.height <= 1 || !elemento.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    // Superfície é o que ocupa uma parte grande da tela medida; botão de tinta escura não conta.
    const grande = area.width * area.height >= caixa.width * caixa.height * 0.08
    if (grande && !elemento.closest('.felixo-paleta-escura') && rgba(getComputedStyle(elemento).backgroundColor)[3] > 0) {
      superficies.push({ classe: String(elemento.getAttribute('class')).slice(0, 80), camadas: camadas(elemento) })
    }
    // WCAG não cobra controle desativado.
    if (elemento.closest('svg, .sr-only, :disabled, [aria-disabled="true"]')) continue
    const campo = elemento.matches('textarea, input:not([type="checkbox"], [type="radio"], [type="file"])')
    const texto = campo
      ? elemento.value || elemento.placeholder
      : [...elemento.childNodes].filter((no) => no.nodeType === 3).map((no) => no.textContent).join('').trim()
    if (!texto) continue
    const estilo = getComputedStyle(elemento)
    const cor = rgba(getComputedStyle(elemento, campo && !elemento.value ? '::placeholder' : null).color)
    cor[3] *= opacidade(elemento)
    const tamanho = Number.parseFloat(estilo.fontSize)
    textos.push({
      texto: texto.slice(0, 60),
      cor,
      camadas: camadas(elemento),
      grande: tamanho >= 24 || (tamanho >= 18.66 && Number(estilo.fontWeight) >= 700),
    })
  }
  return { textos, superficies }
}

const BRANCO = [255, 255, 255, 1]

/** O que reprova numa medição: texto apagado demais e superfície quase preta. */
function achadosNoClaro({ textos, superficies }) {
  const fundo = (camadas) => flattenLayers(camadas, BRANCO)
  return [
    ...textos.flatMap(({ texto, cor, camadas, grande }) => {
      const razao = Number(contrastRatio(cor, fundo(camadas)).toFixed(2))
      return razao < (grande ? 3 : 4.5) ? [{ texto, razao }] : []
    }),
    ...superficies.flatMap(({ classe, camadas }) =>
      relativeLuminance(fundo(camadas)) < 0.05 ? [{ superficieEscura: classe }] : []),
  ]
}

/** Passa a tela aberta para o claro, fotografa, mede e volta ao tema que estava. Devolve os achados. */
async function medirNoClaro(page, seletor, nome) {
  const anterior = await page.evaluate(() => {
    const tema = document.documentElement.dataset.theme
    document.documentElement.dataset.theme = 'light'
    return tema
  })
  try {
    await page.waitForTimeout(500) // transições de cor
    fs.mkdirSync(PASTA, { recursive: true })
    await page.screenshot({ path: path.join(PASTA, `tema-claro-${nome}-${process.platform}.png`) })
    const medida = await page.evaluate(lerCores, seletor)
    if (!medida?.textos.length) throw new Error(`[canvas-smoke:tema-claro] ${nome}: nada para medir em ${seletor}`)
    const achados = achadosNoClaro(medida)
    console.log(`[canvas-smoke:tema-claro] ${nome}: ${medida.textos.length} textos medidos, ${achados.length} achados`)
    return achados.map((achado) => ({ tela: nome, ...achado }))
  } finally {
    await page.evaluate((tema) => { document.documentElement.dataset.theme = tema }, anterior)
  }
}

function exigirSemAchados(achados) {
  if (achados.length) throw new Error(`[canvas-smoke:tema-claro] ilegível no claro: ${JSON.stringify(achados)}`)
}

const conferirTemaClaro = async (page, seletor, nome) => exigirSemAchados(await medirNoClaro(page, seletor, nome))

const BLOCO = 'smk-tema-claro'
const CONVERSA = 'Conversa do tema claro'
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** Todo tipo de item que o bloco guarda no banco, sem precisar de CLI nem de chave. */
const ITENS = [
  { id: 'c', role: 'user', context: true, text: 'Contexto do canvas.' },
  { id: 'u', role: 'user', text: 'Crie o arquivo de notas.', images: [PNG] },
  { id: 'a', role: 'assistant', text: '## Feito\n\nVeja `notas.txt` e a [documentação](https://example.com).\n\n```js\nconst total = 1 // comentário\n```\n\n> citação\n\n| coluna |\n| --- |\n| valor |' },
  { id: 't1', role: 'tool', toolUseId: 't1', name: 'Write', summary: 'notas.txt', result: 'ok' },
  { id: 't2', role: 'tool', toolUseId: 't2', name: 'Bash', summary: 'npm test', result: 'falhou', isError: true },
  { id: 't3', role: 'tool', toolUseId: 't3', name: 'Edit', summary: 'a.js', denied: true },
  { id: 't4', role: 'tool', toolUseId: 't4', name: 'Read', summary: 'b.js' },
  { id: 'n1', role: 'notice', tone: 'info', text: 'Modelo trocado.' },
  { id: 'n2', role: 'notice', tone: 'error', text: 'A chave foi recusada.' },
]

/** `checarMontagem` é o do canvas-smoke.cjs: espera o canvas voltar depois do reload. */
async function checarBlocoEVisualizadorNoTemaClaro(page, checarMontagem) {
  const agora = new Date().toISOString()
  const salvo = await page.evaluate(async ({ bloco, conversa }) => {
    await window.felixo.canvas.clear()
    return [await window.felixo.canvas.save(bloco), await window.felixo.chats.save(conversa)].every((r) => r?.ok)
  }, {
    bloco: {
      id: BLOCO, type: 'claude-api', position: { x: 0, y: 0 }, width: 460, height: 720,
      data: { label: 'Claude do tema', apiAccountLabel: 'Chave do smoke', apiConversation: { items: ITENS, claudeSessionId: null, totalCostUsd: 0.12, seq: 20 } },
    },
    conversa: {
      id: BLOCO, title: CONVERSA, createdAt: agora, updatedAt: agora,
      messages: [{
        id: 1, role: 'user', content: 'Olha estas imagens.', createdAt: agora,
        attachments: [
          { id: 'i1', name: 'foto.png', type: 'image/png', size: 2048, previewUrl: PNG },
          // Caminho que não existe: o visualizador mostra "Prévia indisponível".
          { id: 'i2', name: 'sumida.png', type: 'image/png', size: 2048, path: '/nao-existe/sumida.png' },
        ],
      }],
    },
  })
  if (!salvo) throw new Error('[canvas-smoke:tema-claro] a fixture não foi gravada')
  await page.reload()
  await checarMontagem(page)
  const no = `.react-flow__node[data-id="${BLOCO}"]`
  await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
  await page.locator(no).waitFor({ state: 'visible', timeout: 20_000 })
  const achados = await medirNoClaro(page, no, 'bloco-claude-por-chave')

  await page.getByRole('button', { name: 'Chat', exact: true }).dispatchEvent('click')
  await page.getByTitle(CONVERSA, { exact: true }).dispatchEvent('click', undefined, { timeout: 20_000 })
  for (const [arquivo, espera] of [['foto.png', 'img'], ['sumida.png', 'text=Prévia indisponível']]) {
    await page.getByTitle(`Expandir ${arquivo}`).dispatchEvent('click', undefined, { timeout: 20_000 })
    const dialogo = `[role="dialog"][aria-label="${arquivo}"]`
    await page.locator(dialogo).locator(espera).waitFor({ state: 'visible', timeout: 20_000 })
    achados.push(...await medirNoClaro(page, dialogo, `visualizador-${arquivo.replace('.png', '')}`))
    await page.keyboard.press('Escape')
    await page.locator(dialogo).waitFor({ state: 'detached', timeout: 20_000 })
  }
  exigirSemAchados(achados)
  console.log('[canvas-smoke:tema-claro] bloco do Claude por chave e visualizador de imagem legíveis no claro: ok')
}

module.exports = { achadosNoClaro, checarBlocoEVisualizadorNoTemaClaro, conferirTemaClaro }
