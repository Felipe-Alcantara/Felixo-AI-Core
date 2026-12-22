'use strict'

/**
 * Popover "Gerar imagem" da sidebar (task 3f491f95-497e-8126-b0ec-fab2a600214a), com o Openia roteirizado
 * (FELIXO_DEVTOOLS_FAKE_OPENIA=1; electron/services/devtools-fake-openia.cjs): nenhuma chamada à OpenRouter nem ao Openia real.
 * O desfecho de cada geração vem de uma marca na descrição: [lento], [saldo], [antigo]; sem marca, gera um PNG.
 *
 * Os cliques são `dispatchEvent` (a janela escondida não entrega RAF).
 *
 * Depois, imagem no bloco do Claude por chave de API: o Claude Code de verdade (o do PATH) com uma chave inventada, contra uma API
 * falsa em 127.0.0.1. O endereço entra pelo `settings.json` da pasta da conta, configuração do próprio Claude Code: o app não muda.
 */

const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { resolveCommandPath } = require('../electron/core/cli-detector.cjs')
const { readState } = require('../electron/cli/felixo-devtools.cjs')
const { getProfileDir } = require('../electron/services/cli-account-profiles.cjs')

const { esperar, exigirClique, falhar, prepararJanela, preencher } = require('./canvas-smoke-paineis.cjs')

const POPOVER = '[role="group"][aria-label="Gerar imagem com o Openia"]'
const GATILHO_TEXTO = '^(Gerar imagem|Gerando imagem)'

function ambienteDaImagem() {
  return { FELIXO_DEVTOOLS_FAKE_OPENIA: '1' }
}

// O rodapé conta todos os blocos; `.react-flow__node` só tem os visíveis (o canvas virtualiza).
const CONTAGEM = () => Number.parseInt(document.querySelector('.felixo-statusbar-count')?.textContent ?? '', 10)
const blocos = (page) => page.evaluate(CONTAGEM)
const clicarGatilho = (page) =>
  page.evaluate((fonte) => {
    const botao = [...document.querySelectorAll('.felixo-sidebar-content button')].find((b) => new RegExp(fonte).test(b.textContent?.trim() ?? ''))
    if (!botao) return false
    botao.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
    return true
  }, GATILHO_TEXTO)

async function abrirPopover(page) {
  if (!(await clicarGatilho(page))) falhar('gatilho "Gerar imagem" ausente')
  await page.locator(POPOVER).waitFor({ state: 'visible', timeout: 20_000 })
}

/** Espera o texto do popover bater com o padrão. */
const esperarTexto = (page, padrao, mensagem) =>
  esperar(page, ([sel, fonte]) => new RegExp(fonte).test(document.querySelector(sel)?.innerText ?? ''), [POPOVER, padrao.source], mensagem)

async function esperarBlocos(page, esperado, mensagem) {
  await esperar(page, (n) => Number.parseInt(document.querySelector('.felixo-statusbar-count')?.textContent ?? '', 10) === n, esperado, mensagem)
}

/** Depois de um desfecho, a contagem de blocos precisa continuar a mesma: nada de bloco duplicado ou tardio. */
async function blocosEstaveis(page, esperado, mensagem) {
  await page.waitForTimeout(600)
  const atual = await blocos(page)
  if (atual !== esperado) falhar(mensagem, { esperado, atual })
}

async function gerar(page, descricao) {
  await preencher(page, `${POPOVER} textarea`, descricao)
  await exigirClique(page, POPOVER, /^Gerar$/, 'Gerar')
}

const confirmacao = (page) => page.evaluate(() => Boolean(document.querySelector('[aria-label="Confirmar o custo da geração"]')))

async function esperarConfirmacao(page, visivel, mensagem) {
  await esperar(page, (v) => Boolean(document.querySelector('[aria-label="Confirmar o custo da geração"]')) === v, visivel, mensagem)
}

async function checarPopoverGerarImagem(page) {
  await prepararJanela(page)
  const inicial = await blocos(page)
  await abrirPopover(page)

  // Catálogo: a primeira consulta roteirizada falha, "Tentar de novo" consulta de novo.
  await esperarTexto(page, /Tentar de novo/, 'o catálogo que falhou não mostrou "Tentar de novo"')
  await exigirClique(page, POPOVER, /Tentar de novo/, 'Tentar de novo')
  await exigirClique(page, POPOVER, /Escolha o modelo/, 'seletor de modelo')
  await exigirClique(page, '[role="listbox"]', /Modelo roteirizado/, 'modelo roteirizado')
  await esperar(page, () => document.querySelector('[data-image-pricing]')?.getAttribute('data-image-pricing') === 'ready', null, 'o preço do modelo não chegou')

  // Custo: o primeiro Gerar pede confirmação; Voltar não gera nada.
  await gerar(page, 'um gato astronauta')
  await esperarConfirmacao(page, true, 'o primeiro Gerar não pediu a confirmação de custo')
  await exigirClique(page, POPOVER, /^Voltar$/, 'Voltar')
  await esperarConfirmacao(page, false, 'Voltar não fechou a confirmação')
  await blocosEstaveis(page, inicial, 'Voltar da confirmação gerou um bloco')

  // Confirmar e gerar: exatamente um bloco novo.
  await exigirClique(page, POPOVER, /^Gerar$/, 'Gerar')
  await exigirClique(page, POPOVER, /^Confirmar e gerar$/, 'Confirmar e gerar')
  await esperarTexto(page, /Imagem adicionada ao canvas\./, 'a geração não terminou com "Imagem adicionada ao canvas."')
  await esperarBlocos(page, inicial + 1, 'a imagem gerada não entrou no canvas')
  await blocosEstaveis(page, inicial + 1, 'a imagem gerada duplicou o bloco')

  // "Não perguntar de novo para este modelo": o próximo Gerar é direto.
  await exigirClique(page, POPOVER, /^Gerar$/, 'Gerar')
  await esperarConfirmacao(page, true, 'o segundo Gerar não pediu confirmação (ainda não havia lembrado)')
  await page.evaluate(() => {
    document.querySelector('[aria-label="Confirmar o custo da geração"] input[type="checkbox"]')?.click()
  })
  await exigirClique(page, POPOVER, /^Confirmar e gerar$/, 'Confirmar e gerar (lembrando)')
  await esperarBlocos(page, inicial + 2, 'a segunda imagem não entrou no canvas')
  await exigirClique(page, POPOVER, /^Gerar$/, 'Gerar (sem confirmação)')
  await esperarBlocos(page, inicial + 3, 'com a escolha lembrada, o Gerar não gerou direto')
  if (await confirmacao(page)) falhar('a confirmação de custo apareceu apesar de lembrada')
  await blocosEstaveis(page, inicial + 3, 'a geração direta duplicou o bloco')

  // "Voltar a perguntar" restaura a confirmação.
  await exigirClique(page, POPOVER, /^Voltar a perguntar$/, 'Voltar a perguntar')
  await exigirClique(page, POPOVER, /^Gerar$/, 'Gerar')
  await esperarConfirmacao(page, true, 'Voltar a perguntar não restaurou a confirmação')
  await exigirClique(page, POPOVER, /^Voltar$/, 'Voltar')

  // Cancelar no meio: nenhum bloco entra.
  await gerar(page, '[lento] uma imagem que não termina')
  await exigirClique(page, POPOVER, /^Confirmar e gerar$/, 'Confirmar e gerar (lento)')
  await esperarTexto(page, /Gerando imagem…/, 'a geração lenta não ficou em andamento')
  await exigirClique(page, POPOVER, /^Cancelar$/, 'Cancelar')
  await esperarTexto(page, /A geração de imagem foi cancelada\./, 'Cancelar não mostrou "cancelada"')
  await blocosEstaveis(page, inicial + 3, 'o Cancelar deixou a imagem entrar no canvas')

  // Falta de créditos com o popover fechado: alerta no gatilho; aberto de novo, a mensagem de saldo.
  await gerar(page, '[saldo] sem créditos')
  await exigirClique(page, POPOVER, /^Confirmar e gerar$/, 'Confirmar e gerar (saldo)')
  if (!(await clicarGatilho(page))) falhar('gatilho ausente ao fechar o popover')
  await page.locator(POPOVER).waitFor({ state: 'hidden', timeout: 20_000 })
  await esperar(
    page,
    () => [...document.querySelectorAll('.felixo-sidebar-content button')].some((b) => /falhou/.test(b.title ?? '')),
    null,
    'a falha com o popover fechado não gerou o alerta no gatilho',
  )
  await abrirPopover(page)
  await esperarTexto(page, /falta de créditos/, 'a mensagem de falta de créditos não apareceu')
  await blocosEstaveis(page, inicial + 3, 'a falha por créditos criou um bloco')

  // Openia antigo: oferta de atualizar, confirmação, atualização roteirizada e geração depois dela.
  await gerar(page, '[antigo] com o Openia velho')
  await exigirClique(page, POPOVER, /^Confirmar e gerar$/, 'Confirmar e gerar (antigo)')
  await esperarTexto(page, /Este Openia é antigo/, 'o Openia antigo não ofereceu a atualização')
  await exigirClique(page, POPOVER, /^Atualizar o Openia$/, 'Atualizar o Openia')
  await exigirClique(page, POPOVER, /^Confirmar atualização$/, 'Confirmar atualização')
  await esperarTexto(page, /Openia atualizado\. Clique em Gerar de novo\./, 'a atualização não terminou')
  await exigirClique(page, POPOVER, /^Gerar$/, 'Gerar (depois de atualizar)')
  await exigirClique(page, POPOVER, /^Confirmar e gerar$/, 'Confirmar e gerar (atualizado)')
  await esperarBlocos(page, inicial + 4, 'depois de atualizar o Openia a imagem não entrou no canvas')
  await blocosEstaveis(page, inicial + 4, 'a geração depois da atualização duplicou o bloco')
}

const CHAVE_INVENTADA = 'sk-ant-api03-inventada-pelo-smoke'
const BLOCO = 'smk-claude-chave'
const NO_BLOCO = `.react-flow__node[data-id="${BLOCO}"]`
const MINIATURAS_NO_CAMPO = `${NO_BLOCO} ul[aria-label="Imagens que vão com a mensagem"] img`
const MINIATURAS_NA_CONVERSA = `${NO_BLOCO} [aria-live="polite"] img`

/** API falsa da Anthropic: guarda as imagens que chegaram em cada pedido e responde em streaming quantas viu. */
async function subirApiFalsa() {
  const pedidos = []
  const servidor = http.createServer((request, response) => {
    const partes = []
    request.on('data', (parte) => partes.push(parte))
    request.on('end', () => {
      if (request.method !== 'POST' || !/^\/v1\/messages(\?|$)/.test(request.url)) return void response.writeHead(404).end('{}')
      const corpo = JSON.parse(Buffer.concat(partes).toString('utf8'))
      const imagens = corpo.messages
        .flatMap((mensagem) => (Array.isArray(mensagem.content) ? mensagem.content : []))
        .filter((bloco) => bloco.type === 'image')
        .map((bloco) => bloco.source.data)
      pedidos.push({ chave: request.headers['x-api-key'], imagens })
      const evento = (type, dados) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...dados })}\n\n`)
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      evento('message_start', { message: { id: `msg_${pedidos.length}`, type: 'message', role: 'assistant', model: corpo.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } })
      evento('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      evento('content_block_delta', { index: 0, delta: { type: 'text_delta', text: `Resposta ${pedidos.length}: vi ${imagens.length} imagens.` } })
      evento('content_block_stop', { index: 0 })
      evento('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } })
      evento('message_stop', {})
      response.end()
    })
  })
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  return { pedidos, url: `http://127.0.0.1:${servidor.address().port}`, fechar: () => { servidor.close(); servidor.closeAllConnections() } }
}

/** PNG de verdade, desenhado na página (base64). */
const desenharPng = (page, texto, cor) =>
  page.evaluate(([escrito, fundo]) => {
    const tela = Object.assign(document.createElement('canvas'), { width: 320, height: 200 })
    const pincel = tela.getContext('2d')
    pincel.fillStyle = fundo
    pincel.fillRect(0, 0, 320, 200)
    pincel.fillStyle = '#fff'
    pincel.font = '48px sans-serif'
    pincel.fillText(escrito, 40, 115)
    return tela.toDataURL('image/png').split(',')[1]
  }, [texto, cor])

async function enviarAoClaude(page, texto, resposta) {
  const campo = page.locator(`${NO_BLOCO} textarea`)
  await campo.fill(texto)
  await campo.press('Enter')
  if (resposta) await esperar(page, ([sel, fonte]) => new RegExp(fonte).test(document.querySelector(sel)?.innerText ?? ''), [NO_BLOCO, resposta.source], `"${texto}" não teve a resposta ${resposta}`)
}

const esperarMiniaturas = (page, seletor, total, mensagem) =>
  esperar(page, ([sel, n]) => {
    const imagens = [...document.querySelectorAll(sel)]
    return imagens.length === n && imagens.every((imagem) => imagem.complete && imagem.naturalWidth > 0)
  }, [seletor, total], mensagem)

/** `checarMontagem` é o do canvas-smoke.cjs: espera o canvas voltar depois do reload. */
async function checarImagemNoClaudePorChave(page, checarMontagem) {
  if (!resolveCommandPath('claude', process.env)) {
    console.log('[canvas-smoke:imagem] Claude por chave: PULADO, o Claude Code não está no PATH')
    return
  }
  const criada = await page.evaluate(() => window.felixo.cliAccounts.create({ providerId: 'claude', label: 'Chave do smoke', authKind: 'api-key' }))
  if (!criada?.ok) falhar('a conta do Claude por chave não foi criada', criada)
  const guardada = await page.evaluate((params) => window.felixo.cliAccounts.setSecret(params), { accountId: criada.account.id, secret: CHAVE_INVENTADA })
  if (!guardada?.ok && process.platform === 'linux') {
    console.log(`[canvas-smoke:imagem] Claude por chave: PULADO, este sistema não guarda chave (${guardada?.message})`)
    return
  }
  if (!guardada?.ok) falhar('a chave inventada não foi guardada', guardada)

  const api = await subirApiFalsa()
  const projeto = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-claude-chave-'))
  try {
    const perfil = getProfileDir(readState().userData, 'claude', criada.account.id)
    fs.writeFileSync(path.join(perfil, 'settings.json'), JSON.stringify({ env: { ANTHROPIC_BASE_URL: api.url, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } }))
    const salvo = await page.evaluate(async (node) => {
      await window.felixo.canvas.clear()
      return window.felixo.canvas.save(node)
    }, {
      id: BLOCO, type: 'claude-api', position: { x: 0, y: 0 }, width: 460, height: 520,
      data: { label: 'Claude do smoke', apiAccountId: criada.account.id, apiAccountLabel: 'Chave do smoke', apiCwd: projeto },
    })
    if (!salvo?.ok) falhar('o bloco do Claude por chave não foi gravado', salvo)
    await page.reload()
    await checarMontagem(page)
    await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
    await page.locator(NO_BLOCO).waitFor({ state: 'visible', timeout: 20_000 })
    await exigirClique(page, NO_BLOCO, /^Entendi, continuar$/, 'aviso de custo da chave')

    // Colar: evento com o arquivo na área de transferência do evento (a do sistema é da pessoa e não é tocada).
    const colada = await desenharPng(page, 'COLADA', '#2563eb')
    await page.evaluate(([sel, base64]) => {
      const transferencia = new DataTransfer()
      transferencia.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }))
      document.querySelector(sel).dispatchEvent(new ClipboardEvent('paste', { clipboardData: transferencia, bubbles: true, cancelable: true }))
    }, [`${NO_BLOCO} textarea`, colada])
    await esperarMiniaturas(page, MINIATURAS_NO_CAMPO, 1, 'a imagem colada não virou miniatura no campo')

    // Soltar: gesto do navegador pelas coordenadas da tela, com um arquivo do disco. O canvas não pode ficar com ele.
    const solta = await desenharPng(page, 'SOLTA', '#16a34a')
    const arquivo = path.join(projeto, 'solta.png')
    fs.writeFileSync(arquivo, Buffer.from(solta, 'base64'))
    const caixa = await page.locator(`${NO_BLOCO} textarea`).boundingBox()
    const cdp = await page.context().newCDPSession(page)
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await cdp.send('Input.dispatchDragEvent', { type, x: caixa.x + caixa.width / 2, y: caixa.y + caixa.height / 2, data: { items: [], files: [arquivo], dragOperationsMask: 1 } })
    }
    await cdp.detach()
    await esperarMiniaturas(page, MINIATURAS_NO_CAMPO, 2, 'a imagem solta não virou miniatura no campo')
    await blocosEstaveis(page, 1, 'soltar no campo abriu um bloco de imagem no canvas')

    await enviarAoClaude(page, 'O que está escrito nas imagens?', /vi 2 imagens\./)
    const comImagem = api.pedidos.find((pedido) => pedido.imagens.length > 0)
    if (comImagem.imagens[0] !== colada || comImagem.imagens[1] !== solta) falhar('as imagens chegaram à API diferentes das coladas')
    if (api.pedidos.some((pedido) => pedido.chave !== CHAVE_INVENTADA)) falhar('um pedido saiu sem a chave da conta')
    await esperarMiniaturas(page, MINIATURAS_NA_CONVERSA, 2, 'as miniaturas não ficaram na mensagem enviada')
    await esperarMiniaturas(page, MINIATURAS_NO_CAMPO, 0, 'as miniaturas não saíram do campo depois do envio')

    // Reabrir: a conversa volta do canvas salvo, com as miniaturas.
    await esperar(page, async (id) => (await window.felixo.canvas.list()).nodes.find((node) => node.id === id)?.data?.apiConversation?.items?.some((item) => item.images?.length === 2), BLOCO, 'as miniaturas não foram gravadas com o canvas')
    await page.reload()
    await checarMontagem(page)
    await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
    await esperarMiniaturas(page, MINIATURAS_NA_CONVERSA, 2, 'as miniaturas não voltaram ao reabrir')
    if (await page.locator(NO_BLOCO).getByRole('button', { name: 'Entendi, continuar' }).count()) await exigirClique(page, NO_BLOCO, /^Entendi, continuar$/, 'aviso de custo ao reabrir')

    // /resume: a lista, a contagem no lugar das miniaturas e a conversa que continua com as imagens no contexto.
    await enviarAoClaude(page, '/resume', /Conversas anteriores[\s\S]*1\. /)
    await enviarAoClaude(page, '/resume 1', /2 imagens nesta mensagem/)
    await esperarMiniaturas(page, MINIATURAS_NA_CONVERSA, 0, 'o /resume misturou miniaturas com a contagem')
    const antes = api.pedidos.length
    await enviarAoClaude(page, 'E agora?', new RegExp(`Resposta ${antes + 1}: vi 2 imagens\\.`))
    console.log(`[canvas-smoke:imagem] Claude por chave (API falsa): colar, soltar, resposta, miniaturas ao reabrir e /resume com "2 imagens nesta mensagem": ok (${api.pedidos.length} pedidos)`)
  } finally {
    await page.evaluate((id) => window.felixo.claudeApi.stop(id), BLOCO).catch(() => {})
    api.fechar()
    // No Windows o processo solta a pasta um instante depois de encerrar.
    await fs.promises.rm(projeto, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {})
  }
}

module.exports = { ambienteDaImagem, checarImagemNoClaudePorChave, checarPopoverGerarImagem }
