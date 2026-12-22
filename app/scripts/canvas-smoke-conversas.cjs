'use strict'

/**
 * Sessão N do smoke do canvas: a lista de "Escolher outra conversa…" no cartão
 * e na gaveta. O histórico é de mentira (rollouts num
 * CODEX_HOME temporário) e a CLI é a roteirizada: nenhuma conversa real é lida.
 * A retomada pelo ID é conferida pelo `pty:session` que o processo principal
 * emite a partir dos argumentos com que o PTY nasceu.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { esperarAte } = require('./canvas-smoke-wait.cjs')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')

// O app da sessão precisa nascer com esta variável; a pasta é criada depois.
const CODEX_HOME = path.join(os.tmpdir(), `felixo-smoke-conversas-${process.pid}`)
const TRIGGER = 'Escolher outra conversa…'
const HORA = 60 * 60 * 1000

/** Uma conversa do Codex como a CLI grava: metadados e a primeira mensagem. */
function gravarConversa(cwd, mensagem, horasAtras) {
  const id = randomUUID()
  const pasta = path.join(CODEX_HOME, 'sessions', '2026', '01', '01')
  const arquivo = path.join(pasta, `rollout-${id}.jsonl`)
  fs.mkdirSync(pasta, { recursive: true })
  fs.writeFileSync(arquivo, [
    { type: 'session_meta', payload: { id, cwd } },
    { type: 'event_msg', payload: { type: 'user_message', message: mensagem } },
  ].map((linha) => JSON.stringify(linha)).join('\n'))
  const quando = new Date(Date.now() - horasAtras * HORA)
  fs.utimesSync(arquivo, quando, quando)
  return { id, cwd, mensagem }
}

/** Tamanho da letra e contraste do texto sobre o fundo composto dos ancestrais. */
function medirTexto(elemento) {
  const tela = document.createElement('canvas')
  tela.width = 1
  tela.height = 1
  const ctx = tela.getContext('2d', { willReadFrequently: true })
  const pintar = (cor) => {
    ctx.fillStyle = cor
    ctx.fillRect(0, 0, 1, 1)
    return [...ctx.getImageData(0, 0, 1, 1).data]
  }
  const cadeia = []
  for (let no = elemento; no; no = no.parentElement) cadeia.unshift(no)
  let fundo = pintar('#fff')
  for (const no of cadeia) fundo = pintar(getComputedStyle(no).backgroundColor)
  const texto = pintar(getComputedStyle(elemento).color)
  const luminancia = ([r, g, b]) => [r, g, b]
    .map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : (((v / 255) + 0.055) / 1.055) ** 2.4))
    .reduce((soma, v, i) => soma + v * [0.2126, 0.7152, 0.0722][i], 0)
  const [claro, escuro] = [luminancia(texto), luminancia(fundo)].sort((a, b) => b - a)
  return {
    letra: getComputedStyle(elemento).fontSize,
    contraste: Math.round(((claro + 0.05) / (escuro + 0.05)) * 100) / 100,
  }
}

async function checarListaDeConversas({ page, checarMontagem, capturar, timeoutMs, log = (m) => console.log(`[canvas-smoke:conversas] ${m}`) }) {
  function exigir(condicao, mensagem, detalhe) {
    if (condicao) return
    const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
    throw new Error(`[canvas-smoke:conversas] ${mensagem}${extra}`)
  }
  async function esperar(descricao, check, estado) {
    if (await esperarAte(check, { timeoutMs })) return
    exigir(false, `${descricao} não aconteceu em ${timeoutMs} ms`, await estado?.().catch(() => null))
  }

  apagarAoSair(CODEX_HOME)
  const daqui = path.join(CODEX_HOME, 'pasta-do-bloco')
  const outra = path.join(CODEX_HOME, 'outra-pasta')
  for (const pasta of [daqui, outra]) fs.mkdirSync(pasta, { recursive: true })
  // Nove na pasta do bloco: a lista mostra 8 (o pior caso de altura).
  const aqui = Array.from({ length: 9 }, (_, i) =>
    gravarConversa(daqui, `Conversa ${i + 1} desta pasta: corrigir o relatório mensal de vendas e revisar os testes`, i + 1))
  const registrada = gravarConversa(outra, 'Revisar o texto da página inicial', 30)
  const escolhida = gravarConversa(outra, 'Migrar o banco de dados para o servidor novo', 20)

  /** Um bloco novo, segurado porque a conversa gravada é de outra pasta. */
  async function semear(id) {
    await page.evaluate(async (node) => {
      await window.felixo.canvas.clear()
      const salvo = await window.felixo.canvas.save(node)
      if (!salvo?.ok) throw new Error(salvo?.message || 'o bloco não foi gravado')
    }, {
      id,
      type: 'terminal',
      position: { x: 0, y: 0 },
      width: 520,
      height: 420,
      data: {
        label: 'Agente conversas',
        command: 'codex',
        args: [],
        cwd: daqui,
        launchMode: 'agent',
        agentSession: { version: 1, provider: 'codex', sessionId: registrada.id, cwd: outra, capturedAt: Date.now() - 30 * HORA },
      },
    })
    await page.reload()
    await checarMontagem(page)
    await page.evaluate(() => {
      window.__felixoConversas = []
      window.felixo.pty.onSession((conversa) => window.__felixoConversas.push(conversa))
    })
    await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
  }

  const gravado = (id) => page.evaluate(async (nodeId) =>
    (await window.felixo.canvas.list()).nodes.find((node) => node.id === nodeId)?.data, id)
  const nascidas = () => page.evaluate(() => window.__felixoConversas)
  const focado = () => page.evaluate(() => {
    const atual = document.activeElement
    return {
      texto: atual?.textContent?.trim().slice(0, 80) ?? '',
      tag: atual?.tagName,
      naLista: Boolean(atual?.closest('[data-terminal-resume-picker]')),
      contorno: atual ? getComputedStyle(atual).outlineStyle !== 'none' || getComputedStyle(atual).boxShadow !== 'none' : false,
    }
  })

  /** Abre a lista pelo teclado e confere grupos, legibilidade e o vaivém do foco. */
  async function conferirLista(faixa, onde, letra) {
    const abrir = faixa.getByRole('button', { name: TRIGGER })
    const lista = faixa.locator('[data-terminal-resume-picker]')
    await abrir.focus()
    await page.keyboard.press('Enter')
    await lista.getByText('Nesta pasta').waitFor({ state: 'visible', timeout: timeoutMs })

    const linhas = await lista.locator('li button').allInnerTexts()
    const nesta = linhas.filter((linha) => linha.includes('desta pasta'))
    exigir(nesta.length === 8 && nesta[0].includes('Conversa 1 ') && nesta[7].includes('Conversa 8 '),
      `${onde}: "Nesta pasta" não traz as 8 mais recentes em ordem`, linhas)
    exigir(linhas.slice(8).length === 2 && linhas[8].includes(`outra-pasta · ${escolhida.mensagem}`)
      && linhas[9].includes(`outra-pasta · ${registrada.mensagem}`),
    `${onde}: "Em outras pastas da conta" não traz as duas com a pasta`, linhas)
    exigir(await lista.getByText('Em outras pastas da conta').count() === 1, `${onde}: falta o segundo grupo`)
    exigir(!linhas.join().includes(escolhida.id.slice(0, 8)), `${onde}: o ID apareceu na lista`, linhas)

    for (const [nome, alvo] of [['linha', lista.locator('li button').first()], ['grupo', lista.getByText('Nesta pasta')]]) {
      const medida = await alvo.evaluate(medirTexto)
      log(`${onde}: ${nome} com letra ${medida.letra} e contraste ${medida.contraste}:1`)
      exigir(medida.letra === letra && medida.contraste >= 4.5, `${onde}: ${nome} ilegível`, medida)
    }
    await capturar(`${onde}-lista`)

    let atual
    for (let passos = 0; passos < 6 && !(atual = await focado()).naLista; passos += 1) await page.keyboard.press('Tab')
    exigir(atual.naLista && atual.tag === 'BUTTON' && atual.contorno, `${onde}: Tab não leva o foco visível até a lista`, atual)
    await capturar(`${onde}-foco`)

    await lista.getByRole('button', { name: 'Fechar lista' }).focus()
    await page.keyboard.press('Enter')
    await lista.waitFor({ state: 'detached', timeout: timeoutMs })
    atual = await focado()
    exigir(atual.texto === TRIGGER, `${onde}: "Fechar lista" não devolve o foco a quem abriu`, atual)

    await page.keyboard.press('Enter')
    await lista.getByText('Nesta pasta').waitFor({ state: 'visible', timeout: timeoutMs })
    return lista
  }

  /** A escolha vira a conversa do bloco, e o PTY nasce com o ID dela. */
  async function conferirRetomada(id, conversa, onde) {
    await esperar(`${onde}: o PTY retomar a conversa escolhida`, async () =>
      (await nascidas()).some((item) => item.sessionId === conversa.id && item.source === 'resume-args'), nascidas)
    await esperar(`${onde}: a escolha ser gravada no bloco`, async () => {
      const data = await gravado(id)
      return data?.agentSession?.sessionId === conversa.id && data.cwd === conversa.cwd
        && data.previousAgentSession?.reference?.sessionId === registrada.id
    }, () => gravado(id))
    const outras = (await nascidas()).filter((item) => item.sessionId !== conversa.id)
    exigir(outras.length === 0, `${onde}: outro terminal nasceu`, outras)
    log(`${onde}: retomou pelo ID a conversa escolhida e guardou a anterior: ok`)
  }

  async function conferirDetalhes(id, onde) {
    await page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Ver detalhes do terminal' }).click()
    const anterior = page.getByText('Conversa anterior', { exact: true })
    await anterior.waitFor({ state: 'visible', timeout: timeoutMs })
    await anterior.scrollIntoViewIfNeeded()
    await capturar(`${onde}-detalhes`)
  }

  await checarMontagem(page)
  await page.setViewportSize({ width: 1280, height: 800 })

  for (const tema of ['light', 'dark']) {
    await page.evaluate((valor) => window.localStorage.setItem('felixo-ai-core.theme', valor), tema)

    // --- cartão: conversa de outra pasta, com a confirmação ------------------
    const cartaoId = `conversas-cartao-${tema}`
    await semear(cartaoId)
    const cartao = page.locator(`.react-flow__node[data-id="${cartaoId}"] [data-terminal-resume-banner]`)
    await cartao.waitFor({ state: 'visible', timeout: timeoutMs })
    let lista = await conferirLista(cartao, `cartao-${tema}`, '10px')
    const linha = lista.getByRole('button', { name: escolhida.mensagem })

    let pergunta = ''
    page.once('dialog', (dialogo) => {
      pergunta = dialogo.message()
      void dialogo.dismiss()
    })
    await linha.click()
    exigir(pergunta === `Esta conversa é da pasta ${outra}. O bloco passa a abrir nessa pasta. Continuar?`,
      'cartão: a conversa de outra pasta não pediu confirmação', pergunta)
    const recusada = await gravado(cartaoId)
    exigir(recusada.agentSession.sessionId === registrada.id && recusada.cwd === daqui && (await nascidas()).length === 0
      && await lista.count() === 1, 'cartão: recusar a confirmação mudou o bloco', recusada)

    page.once('dialog', (dialogo) => void dialogo.accept())
    await linha.focus()
    await page.keyboard.press('Enter')
    await conferirRetomada(cartaoId, escolhida, `cartao-${tema}`)
    exigir(await page.evaluate(() => document.activeElement?.getAttribute('data-terminal-expand-trigger')) === cartaoId,
      'cartão: depois da escolha o foco não ficou na prévia do bloco', await focado())
    await conferirDetalhes(cartaoId, `cartao-${tema}`)

    // --- gaveta: conversa da própria pasta, sem confirmação ------------------
    const gavetaId = `conversas-gaveta-${tema}`
    await semear(gavetaId)
    await page.locator(`[data-terminal-expand-trigger="${gavetaId}"]`).first().focus()
    await page.keyboard.press('Enter')
    const gaveta = page.locator('[data-canvas-terminal-drawer] [data-terminal-resume-banner]')
    await gaveta.waitFor({ state: 'visible', timeout: timeoutMs })
    lista = await conferirLista(gaveta, `gaveta-${tema}`, '11px')

    let perguntou = ''
    const anotar = (dialogo) => {
      perguntou = dialogo.message()
      void dialogo.dismiss()
    }
    page.on('dialog', anotar)
    await lista.getByRole('button', { name: 'Conversa 2 ' }).focus()
    await page.keyboard.press('Enter')
    await conferirRetomada(gavetaId, aqui[1], `gaveta-${tema}`)
    page.off('dialog', anotar)
    exigir(perguntou === '', 'gaveta: a conversa da própria pasta pediu confirmação', perguntou)
    await esperar(`gaveta-${tema}: o foco chegar ao terminal`, async () => (await focado()).tag === 'TEXTAREA', focado)
    await capturar(`gaveta-${tema}-retomada`)
    await page.getByRole('button', { name: 'Fechar terminal' }).click()
  }

  await page.evaluate(() => window.felixo.canvas.clear())
}

module.exports = { CODEX_HOME, checarListaDeConversas }
