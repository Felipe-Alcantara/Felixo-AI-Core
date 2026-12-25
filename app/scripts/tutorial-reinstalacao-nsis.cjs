'use strict'

/**
 * Reinstalação real pelo NSIS e o tutorial do canvas (RELEASE_CHECKLIST, seção 9).
 *
 * Instala o app, APAGA o perfil de verdade (%APPDATA%\felixo-ai-core) e reinstala:
 * só roda numa máquina descartável do GitHub Actions, sem Felixo nem perfil antes.
 *
 *   node scripts/tutorial-reinstalacao-nsis.cjs --base <instalador.exe> --novo <instalador.exe> --saida <pasta>
 *
 * O app abre como o de uma pessoa (sem FELIXO_DEVTOOLS_PORT, que desligaria o
 * tutorial automático); a porta de depuração vai só na linha de comando.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { setTimeout: esperar } = require('node:timers/promises')
const { parseArgs } = require('node:util')
const { removeTreeSync } = require('./build-output.cjs')

const NOME = 'Felixo AI Core'
const PORTA = 9333
const CARD = '.felixo-onboarding-card'
// Folga sobre o primeiro uso, em que o card aparece em poucos segundos (vai no relatório).
const ESPERA_SEM_CARD_MS = 20_000

const pastasDoApp = (env) => ({
  perfil: path.win32.join(env.APPDATA ?? '', 'felixo-ai-core'),
  instalado: path.win32.join(env.LOCALAPPDATA ?? '', 'Programs', NOME),
  paraTodos: path.win32.join(env.ProgramFiles ?? '', NOME),
})

/** `null` quando é seguro rodar; senão, o motivo. */
function motivoParaRecusar({ plataforma = process.platform, env = process.env, existe = fs.existsSync } = {}) {
  if (plataforma !== 'win32') return 'o instalador NSIS só existe no Windows'
  if (env.GITHUB_ACTIONS !== 'true') {
    return 'este roteiro apaga o perfil e reinstala o app: só numa máquina descartável do GitHub Actions'
  }
  const achado = Object.values(pastasDoApp(env)).find((pasta) => existe(pasta))
  return achado ? `já existe ${achado}: a máquina não está limpa` : null
}

const versaoDoInstalador = (arquivo) => {
  const achado = path.basename(arquivo).match(/-(\d+\.\d+\.\d+)-win-x64\.exe$/)
  assert.ok(achado, `nome de instalador inesperado: ${path.basename(arquivo)}`)
  return achado[1]
}

async function ate(descricao, limiteMs, tentar) {
  const fim = Date.now() + limiteMs
  let ultimo
  while (Date.now() < fim) {
    try {
      const valor = await tentar()
      if (valor) return valor
    } catch (error) {
      ultimo = error
    }
    await esperar(500)
  }
  throw new Error(`${descricao} não aconteceu em ${limiteMs} ms${ultimo ? `: ${ultimo.message}` : ''}`)
}

function instalar(instalador, executavel) {
  console.log(`[tutorial-nsis] instalando ${path.basename(instalador)}`)
  const resultado = spawnSync(instalador, ['/S', '/currentuser'], { stdio: 'inherit', timeout: 600_000 })
  assert.equal(resultado.status, 0, `o instalador saiu com ${resultado.status ?? resultado.error?.code}`)
  assert.ok(fs.existsSync(executavel), `sem ${executavel} depois de instalar`)
}

/** Abre o app instalado, roda `acao` na janela principal e fecha. */
async function comAppAberto(executavel, saida, rotulo, acao) {
  const { chromium } = require('playwright-core')
  const env = { ...process.env, FELIXO_AUTO_INSTALL_CLIS: '0', FELIXO_DISABLE_AUTO_UPDATE: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  console.log(`[tutorial-nsis] ${rotulo}: abrindo o app`)
  const app = spawn(executavel, [`--remote-debugging-port=${PORTA}`], { stdio: 'ignore', env })
  const saiu = new Promise((resolve) =>
    app.once('exit', (codigo) => {
      console.log(`[tutorial-nsis] ${rotulo}: o app saiu (${codigo})`)
      resolve(true)
    }),
  )
  let browser
  let page
  try {
    browser = await ate('a porta de depuração responder', 90_000, () => chromium.connectOverCDP(`http://127.0.0.1:${PORTA}`))
    // A janela certa é a que monta o canvas: no primeiro boot há uma escondida, de vida
    // curta, que copia o armazenamento da origem antiga (renderer-origin-migration).
    page = await ate('o canvas montar', 150_000, async () => {
      for (const pagina of browser.contexts().flatMap((contexto) => contexto.pages())) {
        if (await pagina.locator('.react-flow').count()) return pagina
      }
    })
    return await acao(page)
  } catch (error) {
    // Aqui, e não só no fim: se o fechamento travar, o motivo já está no log.
    console.error(`[tutorial-nsis] ${rotulo}: ${error.message}`)
    throw error
  } finally {
    await page?.screenshot({ path: path.join(saida, `${rotulo}.png`) }).catch(() => {})
    // Fechar como a pessoa fecha, para o app gravar o que tem; matar só se não sair.
    // Sem `await`: o app fecha antes de responder, e a resposta pode não chegar nunca.
    browser?.newBrowserCDPSession().then((sessao) => sessao.send('Browser.close')).catch(() => {})
    if (!(await Promise.race([saiu, esperar(20_000, false, { ref: false })]))) {
      console.warn(`[tutorial-nsis] ${rotulo}: o app não saiu sozinho; encerrando`)
      spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' })
      await saiu
    }
    // Com o app já fora, `close` pode nunca responder e o Node sairia calado.
    await Promise.race([browser?.close().catch(() => {}), esperar(5_000)])
  }
}

async function ler(page) {
  const leitura = await page.evaluate(() => window.felixo.onboarding.read())
  assert.equal(leitura.ok, true, `leitura do tutorial falhou: ${leitura.message}`)
  // Sem isto, "não abriu" não provaria nada: a instância de automação nunca abre.
  assert.deepEqual(leitura.automation, { autoOpen: true, reason: 'produto' })
  return leitura
}

const lerQuando = (page, status) =>
  ate(`o estado "${status}" ser gravado`, 15_000, async () => {
    const leitura = await ler(page)
    return leitura.value?.tours?.inicial?.status === status && leitura
  })

async function esperarCard(page) {
  const inicio = Date.now()
  await page.locator(CARD).waitFor({ timeout: 60_000 })
  return Date.now() - inicio
}

async function exigirSemCard(page) {
  const fim = Date.now() + ESPERA_SEM_CARD_MS
  while (Date.now() < fim) {
    assert.equal(await page.locator(CARD).count(), 0, 'o tutorial reabriu sozinho')
    await esperar(500)
  }
}

async function concluirTutorial(page) {
  const concluir = page.locator(`${CARD} [data-felixo-onboarding-action="concluir"]`)
  // Só o build que pergunta o perfil tem este botão; o instalador base pode ser anterior.
  const pergunta = page.locator(`${CARD} [data-felixo-onboarding-action="pular-pergunta"]`)
  if (await pergunta.count()) await pergunta.click()
  for (let passo = 0; passo < 30 && (await concluir.count()) === 0; passo += 1) {
    await page.locator(`${CARD} [data-felixo-onboarding-action="proximo"]`).click()
  }
  await concluir.click()
}

const resumo = ({ appVersion, value }) => ({
  versao: appVersion,
  origem: value.origin,
  status: value.tours.inicial.status,
  vezesMostrado: value.tours.inicial.timesShown,
  concluidoEm: value.tours.inicial.completedAt,
  versaoNoEstado: value.appVersion,
  estadoCriadoEm: value.createdAt,
})

async function rodar({ base, novo, saida, executavel, perfil }, registrar) {
  const antes = versaoDoInstalador(base)
  const depois = versaoDoInstalador(novo)

  instalar(base, executavel)
  const concluido = await comAppAberto(executavel, saida, '1-primeiro-uso', async (page) => {
    const cardEmMs = await esperarCard(page)
    await concluirTutorial(page)
    const estado = resumo(await lerQuando(page, 'concluido'))
    assert.equal(estado.versao, antes)
    assert.equal(estado.origem, 'primeiro-uso')
    registrar('versão anterior, primeiro uso: o tutorial abre e é concluído', { cardEmMs, ...estado })
    return estado
  })
  assert.ok(fs.existsSync(perfil), `o app não gravou o perfil em ${perfil}`)

  instalar(novo, executavel)
  await comAppAberto(executavel, saida, '2-por-cima', async (page) => {
    await exigirSemCard(page)
    const estado = resumo(await ler(page))
    assert.equal(estado.versao, depois)
    for (const campo of ['status', 'vezesMostrado', 'concluidoEm', 'estadoCriadoEm']) {
      assert.equal(estado[campo], concluido[campo], `${campo} mudou na reinstalação`)
    }
    registrar('reinstalado por cima com o perfil: o tutorial não reabre', estado)
  })

  removeTreeSync(perfil)
  assert.ok(!fs.existsSync(perfil), 'o perfil não foi apagado')
  instalar(novo, executavel)
  const pulado = await comAppAberto(executavel, saida, '3-perfil-apagado', async (page) => {
    const cardEmMs = await esperarCard(page)
    const aberto = resumo(await ler(page))
    assert.equal(aberto.origem, 'primeiro-uso')
    assert.notEqual(aberto.estadoCriadoEm, concluido.estadoCriadoEm)
    await page.screenshot({ path: path.join(saida, '3-card-aberto.png') })
    await page.locator(`${CARD} [data-felixo-onboarding-action="pular"]`).click()
    const estado = resumo(await lerQuando(page, 'dispensado'))
    registrar('perfil apagado e reinstalado: o tutorial abre como primeiro uso (e é pulado)', { cardEmMs, ...estado })
    return estado
  })

  instalar(novo, executavel)
  await comAppAberto(executavel, saida, '4-abre-uma-vez', async (page) => {
    await exigirSemCard(page)
    const estado = resumo(await ler(page))
    assert.equal(estado.status, 'dispensado')
    assert.equal(estado.vezesMostrado, pulado.vezesMostrado)
    registrar('reinstalado por cima depois de pular: não abre de novo', estado)
  })
}

async function main() {
  const { values } = parseArgs({ options: { base: { type: 'string' }, novo: { type: 'string' }, saida: { type: 'string' } } })
  assert.ok(values.base && values.novo && values.saida, 'uso: --base <exe> --novo <exe> --saida <pasta>')
  const recusa = motivoParaRecusar()
  if (recusa) throw new Error(recusa)

  const { perfil, instalado } = pastasDoApp(process.env)
  const saida = path.resolve(values.saida)
  fs.mkdirSync(saida, { recursive: true })
  const relatorio = { resultado: 'FAIL', antes: versaoDoInstalador(values.base), depois: versaoDoInstalador(values.novo), passos: [] }
  const registrar = (passo, dados) => {
    relatorio.passos.push({ passo, ...dados })
    console.log(`[tutorial-nsis] PASS ${passo} ${JSON.stringify(dados)}`)
  }
  try {
    await rodar(
      {
        base: path.resolve(values.base),
        novo: path.resolve(values.novo),
        saida,
        executavel: path.join(instalado, `${NOME}.exe`),
        perfil,
      },
      registrar,
    )
    relatorio.resultado = 'PASS'
  } catch (error) {
    relatorio.erro = error.message
    throw error
  } finally {
    fs.writeFileSync(path.join(saida, 'relatorio.json'), `${JSON.stringify(relatorio, null, 2)}\n`)
    console.log(`[tutorial-nsis] ${relatorio.resultado}: ${relatorio.antes} -> ${relatorio.depois}`)
  }
}

if (require.main === module) {
  // Só vira 0 no fim: uma promessa que nunca responde esvazia o laço e o Node sai sem avisar.
  process.exitCode = 1
  main().then(
    () => {
      process.exitCode = 0
    },
    (error) => console.error(`[tutorial-nsis] ${error.stack}`),
  )
}

module.exports = { motivoParaRecusar }
