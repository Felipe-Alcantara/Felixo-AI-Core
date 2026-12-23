'use strict'

/**
 * Sessão M do smoke do canvas: a retomada do workflow com o app DERRUBADO no
 * meio do trabalho. Seis agentes ligados em fluxo (Codex, com conversa
 * associada) rodam na CLI roteirizada do processo principal; o app é morto sem
 * aviso enquanto todos imprimem, e reaberto no mesmo perfil isolado. Nenhuma CLI
 * real roda.
 *
 * Confere: voltar do chat com os processos vivos não mostra o aviso; depois da
 * queda ele lista os agentes na ordem das ligações; Retomar workflow entrega o
 * pedido a cada um, 4 por vez; numa segunda queda, Agora não apaga os pontos de
 * salvamento e não envia nada; e, reaberto numa versão nova, os seis continuam
 * sem nenhum clique.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { esperarAte } = require('./canvas-smoke-wait.cjs')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')
const { SMOKE_STREAM_TRIGGER } = require('../electron/services/devtools-fake-cli-pty.cjs')

// A ordem de criação (a do disco) difere da das ligações: o aviso e o envio têm de seguir as ligações.
const CRIADOS = ['Ana', 'Bia', 'Caio', 'Duda', 'Eva', 'Fabio']
const LIGADOS = ['Caio', 'Ana', 'Fabio', 'Bia', 'Eva', 'Duda']
const POR_VEZ = 4
// Cada rajada do PTY roteirizado dura ~3 s: sobra trabalho em andamento na hora da queda.
const RAJADAS = 20
// Quem terminou só libera a vaga depois do silêncio que o app exige para dar "Ocioso" (1,5 s).
const ESPERA_MINIMA_DA_VAGA_MS = 1_400
const ENTREGA = 'CONTEXTO ENTREGUE EM ARQUIVOS SOMENTE LEITURA'
const idDe = (nome) => `retomada-${nome.toLowerCase()}`
const IDS = CRIADOS.map(idDe)

function fluxoDeAgentes(cwd) {
  const nodes = CRIADOS.map((nome, indice) => ({
    id: idDe(nome),
    type: 'terminal',
    position: { x: (indice % 3) * 460, y: Math.floor(indice / 3) * 360 },
    width: 420,
    height: 320,
    data: {
      label: nome,
      command: 'codex',
      args: [],
      cwd,
      launchMode: 'agent',
      agentSession: { version: 1, provider: 'codex', sessionId: randomUUID(), cwd, capturedAt: Date.now() },
    },
  }))
  const edges = LIGADOS.slice(1).map((nome, indice) => ({
    id: `retomada-ligacao-${indice}`,
    source: idDe(LIGADOS[indice]),
    target: idDe(nome),
  }))
  return { nodes, edges }
}

const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * @param {{
 *   page: import('playwright-core').Page,
 *   reabrir: () => Promise<import('playwright-core').Page>,
 *   estadoDaSessao: () => { userData: string },
 *   checarMontagem: (page: import('playwright-core').Page) => Promise<void>,
 *   timeoutMs: number,
 *   log?: (mensagem: string) => void,
 * }} deps `reabrir` mata o app sem aviso e devolve a página da nova instância, no mesmo perfil.
 */
async function checarRetomadaDepoisDaQueda(deps) {
  const { reabrir, estadoDaSessao, checarMontagem, timeoutMs } = deps
  const log = deps.log ?? ((mensagem) => console.log(`[canvas-smoke:retomada] ${mensagem}`))
  let page = deps.page

  // O mesmo aviso nos dois estados: antes da decisão e enquanto retoma.
  const aviso = () => page.getByRole('status').filter({ hasText: /Workflow interrompido|Retomando o workflow/ })
  const atividades = () => page.evaluate((ids) => ids.map((id) =>
    document.querySelector(`.react-flow__node[data-id="${id}"] [data-activity]`)?.getAttribute('data-activity') ?? null), IDS)
  const comPonto = () => page.evaluate(async (ids) => (await window.felixo.canvas.list()).nodes
    .filter((node) => ids.includes(node.id) && node.data?.workMark)
    .map((node) => node.id), IDS)
  const recebido = () => page.evaluate(() => window.__felixoRecebido)

  function exigir(condicao, passo, mensagem, detalhe) {
    if (condicao) return
    const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
    throw new Error(`[canvas-smoke:retomada] ${passo}: ${mensagem}${extra}`)
  }

  async function esperar(passo, descricao, check, estado) {
    if (await esperarAte(check, { timeoutMs })) return
    exigir(false, passo, `${descricao} não aconteceu em ${timeoutMs} ms`, await estado?.().catch(() => null))
  }

  async function enquadrar(passo) {
    await page.setViewportSize({ width: 1280, height: 800 })
    // Bloco fora da tela não é montado, e sem montar o terminal não abre.
    await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
    await esperar(passo, 'os seis agentes ficarem ociosos', async () =>
      (await atividades()).every((atividade) => atividade === 'idle'), atividades)
  }

  async function porParaTrabalhar(passo) {
    await page.evaluate(async ({ ids, entrada }) => {
      for (const id of ids) await window.felixo.pty.write({ sessionId: `canvas:${id}`, data: entrada })
    }, { ids: IDS, entrada: `${SMOKE_STREAM_TRIGGER}\r`.repeat(RAJADAS) })
    await esperar(passo, 'o ponto de salvamento dos seis agentes ser gravado', async () =>
      (await comPonto()).length === IDS.length, comPonto)
  }

  /** Guarda o que cada PTY devolve a partir daqui (a CLI roteirizada ecoa o que recebe). */
  async function ouvirOsTerminais() {
    await page.evaluate((marca) => {
      window.__felixoRecebido = {}
      window.felixo.pty.onData(({ sessionId, data }) => {
        const item = (window.__felixoRecebido[sessionId] ??= { texto: '', em: 0 })
        item.texto += data
        if (!item.em && item.texto.includes(marca)) item.em = Date.now()
      })
    }, ENTREGA)
  }

  async function derrubarEConferirAviso(passo) {
    page = await reabrir()
    await checarMontagem(page)
    await aviso().waitFor({ state: 'visible', timeout: timeoutMs })
    const nomes = `${LIGADOS.slice(0, POR_VEZ).join(', ')} e mais ${LIGADOS.length - POR_VEZ}`
    const texto = await aviso().innerText()
    exigir(texto.includes(`6 agentes estavam no meio do trabalho quando o app fechou: ${nomes}.`), passo,
      'o aviso não lista os agentes na ordem das ligações', texto)
    await enquadrar(passo)
    // O respawn passa por "Ocioso": isso não pode apagar o ponto antes de a pessoa decidir.
    exigir((await comPonto()).length === IDS.length, passo, 'o ponto de salvamento sumiu antes da decisão', await comPonto())
    await ouvirOsTerminais()
  }

  // --- R1: semear e pôr para trabalhar ---------------------------------------

  const cwd = apagarAoSair(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-smoke-retomada-')))
  await checarMontagem(page)
  await page.evaluate(async ({ nodes, edges }) => {
    const canvas = window.felixo.canvas
    const exigirOk = (resposta, o) => { if (!resposta?.ok) throw new Error(resposta?.message || `não gravou: ${o}`) }
    exigirOk(await canvas.clear(), 'limpeza')
    for (const node of nodes) exigirOk(await canvas.save(node), node.id)
    for (const edge of edges) exigirOk(await canvas.saveEdge(edge), edge.id)
  }, fluxoDeAgentes(cwd))
  await page.reload()
  await checarMontagem(page)
  await enquadrar('R1')
  // O perfil novo abre como "versão nova": sem dar a continuação por feita, a queda de R3 continuaria sozinha.
  await page.evaluate(() => window.felixo.agentsAfterUpdate.done())
  await porParaTrabalhar('R1')

  // --- R2: ida ao chat e volta, com os processos vivos ------------------------

  await page.getByRole('button', { name: 'Chat', exact: true }).click()
  await page.getByRole('button', { name: 'Canvas', exact: true }).click()
  await checarMontagem(page)
  await esperar('R2', 'os seis agentes voltarem com o ponto de salvamento', async () =>
    (await comPonto()).length === IDS.length, comPonto)
  await pausa(1_500)
  exigir((await aviso().count()) === 0, 'R2', 'voltar do chat mostrou o aviso, sem queda nenhuma')
  log('R2 voltar do chat com os seis trabalhando não mostra o aviso: ok')

  // --- R3: queda no meio do trabalho e Retomar workflow -----------------------

  await derrubarEConferirAviso('R3')
  log('R3 app morto no meio do trabalho: o aviso lista os agentes na ordem das ligações: ok')

  await aviso().getByRole('button', { name: 'Retomar workflow' }).click()
  const entregues = async () => Object.values(await recebido()).filter((item) => item.em > 0).length
  await esperar('R4', 'os seis terminais receberem o pedido', async () => (await entregues()) === IDS.length, recebido)
  await esperar('R4', 'o aviso sair ao fim da retomada', async () => (await aviso().count()) === 0)
  await esperar('R4', 'os pontos de salvamento sumirem com o fim dos turnos', async () =>
    (await comPonto()).length === 0, comPonto)

  const conferirPedidos = (passo, terminais, abertura) => {
    const pasta = path.join(estadoDaSessao().userData, 'context-deliveries')
    for (const id of IDS) {
      const { texto } = terminais[`canvas:${id}`]
      exigir(texto.split(ENTREGA).length === 2, passo, `${id} não recebeu o pedido exatamente uma vez`, texto)
      const arquivo = /- collaboration: "?([^\s"]+\.txt)/.exec(texto)?.[1]
      exigir(Boolean(arquivo), passo, `${id} recebeu a entrega sem o arquivo`, texto)
      const conteudo = fs.readFileSync(path.join(pasta, arquivo), 'utf8')
      exigir(conteudo.includes(abertura) && conteudo.includes('sem refazer o que foi concluído'), passo,
        `o arquivo de ${id} não traz o pedido de retomada`, conteudo)
    }
  }
  const terminais = await recebido()
  conferirPedidos('R4', terminais, 'O app fechou de repente enquanto você trabalhava')
  const chegada = LIGADOS.map((nome) => ({ nome, em: terminais[`canvas:${idDe(nome)}`].em })).sort((a, b) => a.em - b.em)
  const primeiros = chegada.slice(0, POR_VEZ).map((item) => item.nome).sort()
  exigir(primeiros.join() === LIGADOS.slice(0, POR_VEZ).sort().join(), 'R4',
    'os quatro primeiros pedidos não foram para o começo do fluxo', chegada)
  const esperaDoQuinto = chegada[POR_VEZ].em - chegada[0].em
  exigir(esperaDoQuinto >= ESPERA_MINIMA_DA_VAGA_MS, 'R4',
    `o quinto agente não esperou vaga (${POR_VEZ} por vez)`, chegada)
  log(`R4 Retomar workflow: seis pedidos entregues, ${POR_VEZ} por vez (o quinto ${esperaDoQuinto} ms depois do primeiro), pontos apagados: ok`)

  // --- R5: segunda queda e Agora não ------------------------------------------

  await porParaTrabalhar('R5')
  await derrubarEConferirAviso('R5')
  await aviso().getByRole('button', { name: 'Agora não' }).click()
  await esperar('R5', 'o aviso sair', async () => (await aviso().count()) === 0)
  await esperar('R5', 'os pontos de salvamento sumirem', async () => (await comPonto()).length === 0, comPonto)
  await pausa(3_000)
  const depois = Object.values(await recebido()).filter((item) => item.texto.includes(ENTREGA))
  exigir(depois.length === 0, 'R5', 'Agora não enviou pedido a um terminal', depois)
  log('R5 Agora não: aviso fechado, pontos apagados, nada enviado: ok')

  // --- R6: reaberto numa versão nova, continua sozinho ------------------------

  await porParaTrabalhar('R6')
  const banco = new DatabaseSync(path.join(estadoDaSessao().userData, 'database', 'felixo.sqlite'), { timeout: 5_000 })
  try {
    const { changes } = banco.prepare("UPDATE settings SET value_json = '\"0.0.1\"' WHERE key = 'app.lastVersion'").run()
    exigir(Number(changes) === 1, 'R6', 'o app não guardou a versão com que abriu')
  } finally {
    banco.close()
  }
  // Metade fora da tela (todos, o app levaria a vista até eles): precisam voltar sem ninguém ir até o bloco.
  const longe = IDS.slice(0, 3)
  await page.evaluate(async (ids) => {
    for (const node of (await window.felixo.canvas.list()).nodes) {
      if (ids.includes(node.id)) await window.felixo.canvas.save({ ...node, position: { x: node.position.x + 100_000, y: node.position.y } })
    }
  }, longe)
  page = await reabrir()
  await checarMontagem(page)
  await ouvirOsTerminais()
  const andamento = page.getByRole('status').filter({ hasText: 'App atualizado: continuando os agentes' })
  await esperar('R6', 'o aviso de que os agentes continuam sozinhos', async () => (await andamento.count()) === 1)
  await esperar('R6', 'os seis receberem o pedido sem nenhum clique', async () => (await entregues()) === IDS.length, recebido)
  await esperar('R6', 'os pontos de salvamento sumirem com o fim dos turnos', async () => (await comPonto()).length === 0, comPonto)
  conferirPedidos('R6', await recebido(), 'O Felixo AI Core foi atualizado e reabriu')
  await esperar('R6', 'os blocos afastados estarem mesmo fora da tela (não montados)', async () =>
    (await page.locator(longe.map((id) => `.react-flow__node[data-id="${id}"]`).join()).count()) === 0)
  log('R6 reaberto numa versão nova, com três blocos fora da tela: os seis continuam sem nenhum clique: ok')

  // --- R7: fechado logo depois de atualizar, a continuação não se perde -------

  await porParaTrabalhar('R7')
  page = await reabrir()
  await checarMontagem(page)
  await ouvirOsTerminais()
  await esperar('R7', 'os seis receberem o pedido de novo sem nenhum clique', async () => (await entregues()) === IDS.length, recebido)
  conferirPedidos('R7', await recebido(), 'O Felixo AI Core foi atualizado e reabriu')
  log('R7 fechado logo depois de atualizar: a abertura seguinte continua sozinha: ok')
}

module.exports = { CRIADOS, LIGADOS, checarRetomadaDepoisDaQueda, fluxoDeAgentes }
