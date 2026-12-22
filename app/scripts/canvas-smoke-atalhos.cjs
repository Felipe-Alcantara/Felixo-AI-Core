'use strict'

/**
 * Sessão N: pular entre agentes pelo teclado com 12 agentes de mentira (store de terminais real sobre a CLI
 * roteirizada; nenhuma CLI real roda). Alt+1..9 e Alt+Q abrem o #N com o foco no terminal, inclusive de dentro
 * de outro terminal, e o Alt+N segue a urgência dos avisos (falhou, precisa de resposta, terminou) mesmo quando
 * o mais urgente é o mais novo.
 */

const { esperarAte } = require('./canvas-smoke-wait.cjs')
const { SMOKE_CRASH_TRIGGER, SMOKE_PERMISSION_TRIGGER } = require('../electron/services/devtools-fake-cli-pty.cjs')

const NUMEROS = Array.from({ length: 12 }, (_, index) => index + 1)
const IDS = NUMEROS.map((numero) => `atalho-${numero}`)
const VIEWPORT = { width: 1600, height: 1000 }
const HISTORICO_DE_AVISOS = 'felixo:notification-history'
const SEM_PENDENTE = 'Ninguém esperando você'

async function checarAtalhosDosAgentes(deps) {
  const { page, checarMontagem, timeoutMs } = deps
  const log = deps.log ?? ((mensagem) => console.log(`[canvas-smoke:atalhos] ${mensagem}`))
  /** `idDoNumero[7]` é o bloco cujo cartão mostra #7; preenchido depois de montar. */
  const idDoNumero = {}

  const atividades = () => page.evaluate((ids) => ids.map((id) =>
    document.querySelector(`.react-flow__node[data-id="${id}"] [data-activity]`)?.getAttribute('data-activity') ?? null), IDS)
  const naoLidos = () => page.evaluate((chave) => JSON.parse(localStorage.getItem(chave) ?? '[]')
    .filter((aviso) => aviso.readAt === null)
    .map((aviso) => ({ id: aviso.nodeId, estado: aviso.snapshot.activity, codigo: aviso.snapshot.exitCode })), HISTORICO_DE_AVISOS)
  /** A sessão do terminal que está com o foco do teclado, ou `null`. */
  const comFoco = () => page.evaluate(() => {
    const ativo = document.activeElement
    if (!ativo?.closest('.xterm')) return null
    return ativo.closest('[data-felixo-terminal-pane]')?.getAttribute('data-felixo-terminal-pane') ?? null
  })
  const selos = () => page.evaluate(() => [...document.querySelectorAll('[data-terminal-numbers] span')]
    .map((selo) => Number(selo.textContent)).sort((a, b) => a - b))

  async function esperar(passo, descricao, check) {
    if (await esperarAte(check, { timeoutMs })) return
    const estado = await Promise.all([atividades(), naoLidos(), comFoco()]).catch(() => null)
    throw new Error(`[canvas-smoke:atalhos] ${passo}: ${descricao} não aconteceu em ${timeoutMs} ms ${JSON.stringify(estado)}`)
  }

  const focoNo = (passo, numero) => esperar(passo, `o foco no terminal do agente #${numero}`, async () =>
    (await comFoco()) === `canvas:${idDoNumero[numero]}`)

  async function alt(passo, tecla, numero) {
    await page.keyboard.press(`Alt+${tecla}`)
    await focoNo(passo, numero)
  }

  async function enquadrar(passo) {
    // Bloco fora da tela não é montado, e sem montar o terminal não abre nem ganha selo.
    await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
    await esperar(passo, 'os doze agentes montados e sem trabalhar', async () =>
      (await atividades()).every((atividade) => atividade === 'idle'))
  }

  async function prepararCanvas() {
    const passo = 'N0 canvas'
    const nodes = IDS.map((id, index) => ({
      id,
      type: 'terminal',
      position: { x: (index % 4) * 560, y: Math.floor(index / 4) * 400 },
      width: 520,
      height: 360,
      data: { label: `Agente ${index + 1}`, command: 'claude', args: [], cwd: '', launchMode: 'agent' },
    }))
    const falha = await page.evaluate(async (fixture) => {
      await window.felixo.canvas.clear()
      for (const node of fixture) {
        const salvo = await window.felixo.canvas.save(node)
        if (!salvo?.ok) return salvo?.message ?? node.id
      }
      return null
    }, nodes)
    if (falha) throw new Error(`[canvas-smoke:atalhos] ${passo}: o canvas não foi gravado (${falha})`)
    await page.setViewportSize(VIEWPORT)
    await page.reload()
    await checarMontagem(page)
    await enquadrar(passo)
    for (const id of IDS) {
      const texto = await page.locator(`.react-flow__node[data-id="${id}"] .felixo-node-index`).textContent()
      idDoNumero[Number(texto.replace('#', ''))] = id
    }
    const semDono = NUMEROS.filter((numero) => !idDoNumero[numero])
    if (semDono.length > 0) throw new Error(`[canvas-smoke:atalhos] ${passo}: nenhum cartão com o número ${semDono.join(', ')}`)
    await esperar(passo, 'o aviso de "terminou" dos doze', async () => (await naoLidos()).length === NUMEROS.length)
  }

  /** Alt+1..9: do segundo em diante, a tecla sai de dentro do terminal do anterior. */
  async function pularPeloNumero() {
    for (const numero of NUMEROS.slice(0, 9)) await alt('N1 Alt+1..9', numero, numero)
    log('N1 Alt+1..9 abrem o #1 ao #9 com o foco no terminal: ok')
  }

  /** Alt+Q: os doze selos, Esc dispensa, e do #10 em diante o número tem dois dígitos. */
  async function pularPeloSelo() {
    const passo = 'N2 Alt+Q'
    await page.getByRole('button', { name: 'Fechar terminal' }).dispatchEvent('click')
    await esperar(passo, 'a gaveta fechar', async () => (await page.locator('[data-canvas-terminal-drawer]').count()) === 0)
    await enquadrar(passo)
    await page.keyboard.press('Alt+KeyQ')
    await esperar(passo, 'os doze selos', async () => (await selos()).join() === NUMEROS.join())
    await page.keyboard.press('Escape')
    await esperar(passo, 'os selos sumirem com o Esc', async () => (await selos()).length === 0)
    for (const numero of NUMEROS.slice(9)) {
      await page.keyboard.press('Alt+KeyQ')
      await page.keyboard.type(String(numero))
      await focoNo(passo, numero)
    }
    log('N2 Alt+Q mostra doze selos e abre o #10, o #11 e o #12: ok')
  }

  /** Alt+N: os avisos nascem do menos para o mais urgente, e o atalho os percorre ao contrário. */
  async function pularPelaUrgencia() {
    const passo = 'N3 Alt+N'
    const semPendente = async () => {
      await page.keyboard.press('Alt+KeyN')
      await esperar(passo, `o recado "${SEM_PENDENTE}"`, async () =>
        (await page.getByRole('status').filter({ hasText: SEM_PENDENTE }).count()) === 1)
    }
    // Os doze já foram abertos: não sobra aviso por ler.
    await esperar(passo, 'nenhum aviso por ler', async () => (await naoLidos()).length === 0)
    await semPendente()

    const casos = [
      { numero: 3, envio: 'resuma o que fez', estado: 'idle' },
      { numero: 9, envio: SMOKE_PERMISSION_TRIGGER, estado: 'waiting_approval' },
      { numero: 5, envio: SMOKE_CRASH_TRIGGER, estado: 'exited', codigo: 1 },
    ]
    for (const { numero, envio, estado, codigo } of casos) {
      await alt(passo, numero, numero)
      await page.keyboard.type(envio)
      await page.keyboard.press('Enter')
      // Manda e vai para outro agente, que é quando o aviso serve.
      await alt(passo, 1, 1)
      await esperar(passo, `o aviso "${estado}" do #${numero}`, async () =>
        (await naoLidos()).some((aviso) => aviso.id === idDoNumero[numero] && aviso.estado === estado && aviso.codigo === codigo))
    }
    for (const numero of [5, 9, 3]) await alt(passo, 'KeyN', numero)
    await semPendente()
    log('N3 Alt+N vai a quem falhou, depois a quem pede resposta, depois a quem terminou: ok')
  }

  await prepararCanvas()
  await pularPeloNumero()
  await pularPeloSelo()
  await pularPelaUrgencia()
}

module.exports = { checarAtalhosDosAgentes }
