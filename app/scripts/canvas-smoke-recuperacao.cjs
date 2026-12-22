'use strict'

/**
 * Sessão R do smoke do canvas: o safe mode depois de o app ser encerrado por
 * fora (`taskkill /F` no Windows, `SIGKILL` no grupo do processo no Linux e no
 * macOS). Só o app desta sessão morre, e tudo fica no perfil isolado dela.
 *
 * Confere: depois do encerramento, Modo Performance ligado, aviso e bloco
 * preservado; depois de fechar a janela (fechamento normal), nenhum aviso; o
 * modo desligado à mão continua desligado na abertura seguinte. Falta de
 * memória (OOM) real não é ensaiada aqui.
 */

const { isDeepStrictEqual } = require('node:util')
const { esperarAte } = require('./canvas-smoke-wait.cjs')

const BLOCO = {
  id: 'recuperacao-nota',
  type: 'note',
  position: { x: 60, y: 60 },
  width: 240,
  height: 180,
  data: { label: 'Nota da recuperação', text: 'não pode se perder' },
}
const AVISO = 'Modo Performance ativado'

async function checarSafeModeDepoisDoEncerramento(deps) {
  const { reabrir, checarMontagem, timeoutMs } = deps
  const log = deps.log ?? ((mensagem) => console.log(`[canvas-smoke:recuperacao] ${mensagem}`))
  let page = deps.page

  async function esperar(passo, esperado, ler) {
    let visto
    const chegou = await esperarAte(async () => isDeepStrictEqual((visto = await ler()), esperado), { timeoutMs })
    if (chegou) return
    throw new Error(`[canvas-smoke:recuperacao] ${passo}: esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(visto)}`)
  }

  // O canvas só monta depois de o renderer perguntar ao main se houve queda: montado, o aviso já está decidido.
  async function conferir(passo, { aviso, modo }) {
    await checarMontagem(page)
    const { type, position, data } = BLOCO
    const esperado = { aviso, modo, naTela: true, salvo: { type, position, ...data } }
    await esperar(passo, esperado, () => page.evaluate(async ({ id, titulo }) => {
      const no = (await window.felixo.canvas.list()).nodes.find((item) => item.id === id)
      return {
        aviso: [...document.querySelectorAll('[role="status"]')].some((el) => el.textContent.includes(titulo)),
        modo: document.documentElement.dataset.performanceMode,
        naTela: Boolean(document.querySelector(`.react-flow__node[data-id="${id}"]`)),
        salvo: no ? { type: no.type, position: no.position, label: no.data?.label, text: no.data?.text } : null,
      }
    }, { id: BLOCO.id, titulo: AVISO }))
  }

  // Como no X da janela: o app encerra sozinho (`window-all-closed`), também no macOS.
  const fecharNormalmente = () => reabrir(() => page.evaluate(() => { setTimeout(() => window.close(), 100) }))

  await checarMontagem(page)
  await page.evaluate(async (bloco) => {
    const resposta = await window.felixo.canvas.save(bloco)
    if (!resposta?.ok) throw new Error(resposta?.message || 'o bloco de fixture não foi gravado')
  }, BLOCO)
  await page.reload()
  await conferir('R1', { aviso: false, modo: 'off' })
  log('R1 primeiro início: sem aviso, modo desligado, bloco gravado: ok')

  page = await reabrir()
  await conferir('R2', { aviso: true, modo: 'on' })
  log(`R2 app encerrado por fora em ${process.platform}: Modo Performance ligado, aviso e bloco preservado: ok`)

  page = await fecharNormalmente()
  await conferir('R3', { aviso: false, modo: 'on' })
  log('R3 fechamento normal e novo início: sem aviso, modo continua ligado, bloco preservado: ok')

  await page.locator('nav.felixo-activity-rail').getByRole('button', { name: 'Configurações', exact: true }).click()
  const dialogo = page.locator('[data-felixo-settings-dialog]')
  await dialogo.getByRole('button', { name: 'Desempenho', exact: true }).click()
  await dialogo.locator('[data-settings-id="modo-performance"] [role="switch"]').click()
  await esperar('R4', 'off', () => page.evaluate(() => document.documentElement.dataset.performanceMode))

  page = await fecharNormalmente()
  await conferir('R4', { aviso: false, modo: 'off' })
  log('R4 desligado à mão: continua desligado e sem aviso na abertura seguinte: ok')
}

module.exports = { checarSafeModeDepoisDoEncerramento }
