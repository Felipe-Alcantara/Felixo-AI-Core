'use strict'

require('./test-support/pasta-do-teste.cjs')

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

/**
 * A política do renderer existe por causa do que o parser de URL do Chromium faz
 * e o do Node não: os testes em Node não enxergam isso. Aqui ela roda numa
 * página do Electron do projeto, contra o `.cjs` no Node do mesmo Electron.
 */
test('política de URL no Chromium: tabela, fuzz de xn-- e IDN contra o processo principal', { timeout: 240000 }, (t) => {
  // O Electron precisa de servidor gráfico; o job de testes do Linux não tem (só o do smoke usa xvfb).
  // A prova roda no Windows e no macOS do CI e em qualquer Linux com $DISPLAY.
  if (process.platform === 'linux' && !process.env.DISPLAY) {
    t.skip('sem servidor gráfico ($DISPLAY) neste Linux')
    return
  }
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  // No Linux do CI o helper SUID do sandbox não está configurado; a página é em branco e só roda a política.
  const sandboxArgs = process.platform === 'linux' ? ['--no-sandbox'] : []
  let run
  // O Chromium sobe devagar (ou trava) em máquina ocupada: até 3 tentativas.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    run = spawnSync(
      require('electron'),
      [...sandboxArgs, path.join(__dirname, 'test-support', 'external-url-policy-electron.cjs')],
      { encoding: 'utf8', timeout: 70000, env, windowsHide: true },
    )
    if (run.status === 0) break
  }
  assert.equal(run.status, 0, `electron saiu com ${run.status}: ${run.stderr}`)
  const line = run.stdout.split('\n').find((text) => text.startsWith('RESULT:'))
  assert.ok(line, `sem resultado: ${run.stdout} ${run.stderr}`)
  const { versoes, tabela, fuzz, idn, naoCanonicos } = JSON.parse(line.slice('RESULT:'.length))
  t.diagnostic(
    `Chrome ${versoes.chrome}, Node ${versoes.node}: ${tabela.total} casos da tabela, ${fuzz.total} entradas de fuzz, ` +
      `${fuzz.aprovadosNoChromium} aprovadas no Chromium, ${fuzz.soOMain.total} que só o main aceita`,
  )

  assert.deepEqual(tabela.renderer, [], 'casos da tabela que o Chromium decide diferente')
  assert.deepEqual(tabela.main, [], 'casos da tabela que o Node do Electron decide diferente')
  assert.deepEqual(fuzz.recusadosPeloMain, [], 'o Chromium aprovou e o main recusa')
  assert.ok(fuzz.semTabelaNoNode < 50, `${fuzz.semTabelaNoNode} hosts com caractere que só o Chromium conhece`)
  // Sem isto, um carregador que recusasse tudo passaria.
  assert.ok(fuzz.aprovadosNoChromium > 1000, `só ${fuzz.aprovadosNoChromium} aprovadas no Chromium`)
  assert.deepEqual(idn.divergente, [], 'IDN legítimo precisa ser aprovado pelos dois, com a mesma URL')
  assert.deepEqual(naoCanonicos, [{ entrada: 'https://xn---sor.com/', renderer: false, main: true }])
})
