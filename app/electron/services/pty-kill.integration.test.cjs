'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * Encerramento de uma PTY nativa, executado pelo runner do próprio SO.
 *
 * No Windows, o `kill()` do node-pty 1.1.0 bifurcava um auxiliar que chamava
 * `AttachConsole` depois de o console já ter sido fechado ("Error: AttachConsole
 * failed" no stderr e 5 s de espera). Na 1.2 o auxiliar não faz mais ruído, mas o
 * app segue sem bifurcá-lo (ver `./node-pty-windows-kill.cjs`). E a `conpty.dll`
 * ainda não fecha o leitor da saída sozinha.
 *
 * O teste roda o encerramento num processo filho, porque o ruído é escrito no
 * stderr herdado e o tempo só aparece no momento em que o processo sai sozinho.
 * Sem skip por plataforma: onde o defeito não existe, o teste prova que nada
 * piorou. Rode com `node --test electron/services/pty-kill.integration.test.cjs`;
 * o workflow `pty-kill-windows.yml` o repete no runner Windows.
 *
 * Com `FELIXO_PTY_KILL_SEM_CORRECAO=1` e `FELIXO_PTY_KILL_DLL=1` o filho não sai
 * sozinho: é o controle da correção da DLL.
 */

const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const path = require('node:path')
const { test } = require('node:test')

const FIXTURE = path.join(__dirname, '..', '__fixtures__', 'pty-kill-and-exit.cjs')
const FIXTURE_EM_LOTE = path.join(__dirname, '..', '__fixtures__', 'pty-kill-em-lote.cjs')
const FIXTURE_SAIR = path.join(__dirname, '..', '__fixtures__', 'pty-sair-com-terminais.cjs')

// O timer do node-pty é de 5 s a partir do kill(); com a correção o processo sai
// em cerca de 1 s. 4,5 s separa os dois com folga para um runner lento.
const LIMITE_DEPOIS_DO_KILL_MS = 4_500
const TEMPO_LIMITE_DO_FILHO_MS = 30_000

function executarFixture(ambiente = {}, fixture = FIXTURE) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [fixture],
      { env: { ...process.env, ...ambiente }, timeout: TEMPO_LIMITE_DO_FILHO_MS, encoding: 'utf8', windowsHide: true },
      (erro, stdout, stderr) => resolve({ erro, stdout, stderr }),
    )
  })
}

test('encerrar uma PTY nativa não imprime AttachConsole nem segura o processo depois do kill', async () => {
  const { erro, stdout, stderr } = await executarFixture()

  assert.equal(erro, null, `o filho não saiu sozinho em ${TEMPO_LIMITE_DO_FILHO_MS} ms: ${erro?.message}\n${stderr}`)
  assert.doesNotMatch(
    stderr,
    /AttachConsole|conpty_console_list_agent/i,
    `o auxiliar de lista do console do node-pty voltou a rodar no kill():\n${stderr}`,
  )

  const relatorio = JSON.parse(stdout.trim().split(/\r?\n/).pop())
  assert.equal(typeof relatorio.onExitEmMs, 'number', 'o evento de saída da PTY nunca chegou')
  assert.ok(
    relatorio.saiuEmMs - relatorio.killEmMs < LIMITE_DEPOIS_DO_KILL_MS,
    `o processo levou ${relatorio.saiuEmMs - relatorio.killEmMs} ms para sair depois do kill() ` +
      `(limite ${LIMITE_DEPOIS_DO_KILL_MS} ms; o timer do node-pty é de 5 s)`,
  )
})

// Os terminais do Claude: sem fechar o leitor de saída, o processo não saía nunca (a trava de 09/2026).
test('com a conpty.dll o processo sai sozinho, fechando a PTY viva ou já encerrada', { skip: process.platform !== 'win32' }, async () => {
  for (const sozinha of ['', '1']) {
    const { erro, stdout, stderr } = await executarFixture({ FELIXO_PTY_KILL_DLL: '1', FELIXO_PTY_KILL_SOZINHA: sozinha })

    assert.equal(erro, null, `o filho travou ou caiu (sozinha=${sozinha}): ${erro?.message}\n${stderr}`)
    const relatorio = JSON.parse(stdout.trim().split(/\r?\n/).pop())
    assert.equal(typeof relatorio.usouEmMs, 'number', 'o eco da PTY nunca chegou')
    assert.equal(typeof relatorio.onExitEmMs, 'number', 'o evento de saída da PTY nunca chegou')
    assert.ok(relatorio.saiuEmMs - relatorio.killEmMs < LIMITE_DEPOIS_DO_KILL_MS, JSON.stringify(relatorio))
  }
})

// Sair com um Claude e outro terminal abertos abortava o app (0xC0000409) em vez de encerrar.
test('sair logo depois de encerrar os terminais espera o fim de cada shell', { skip: process.platform !== 'win32' }, async () => {
  for (let vez = 1; vez <= 5; vez += 1) {
    const { erro, stderr } = await executarFixture({}, FIXTURE_SAIR)
    assert.equal(erro, null, `vez ${vez}: o filho saiu com ${erro?.code}\n${stderr}`)
  }
})

// No Windows o vigia de 5 s do node-pty 1.2 vencia antes de a resposta ser lida, e o terminal morria sem abrir.
// No macOS o sistema descartava a saída de quem já tinha terminado (ver `node-pty-unix-exit.cjs`).
test('terminal aberto com o app ocupado por 6 s abre do mesmo jeito', async () => {
  const { createNodePtySpawn } = require('./node-pty-windows-kill.cjs')
  const pty = createNodePtySpawn(require('node-pty'))(process.execPath, ['-e', 'console.log("abriu")'], { cols: 80, rows: 24, cwd: __dirname, env: process.env })
  let saida = ''
  pty.onData((dados) => (saida += dados))
  const fim = new Promise((resolve) => pty.onExit(resolve))
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 6_000)

  assert.equal((await fim).exitCode, 0)
  assert.match(saida, /abriu/)
})

// Cada PTY é um `node` que sai por conta própria, todas no mesmo instante. No node-pty
// 1.1.0 isso corrompia a lista nativa de sessões e derrubava o processo inteiro.
test('várias PTYs terminando juntas não derrubam o processo', { skip: process.platform !== 'win32' }, async () => {
  for (const comDll of ['', '1']) {
    const { erro, stdout, stderr } = await new Promise((resolve) => {
      execFile(
        process.execPath,
        [FIXTURE_EM_LOTE, '20', '3'],
        {
          env: { ...process.env, FELIXO_PTY_KILL_SOZINHAS: '1', FELIXO_PTY_KILL_DLL: comDll },
          timeout: TEMPO_LIMITE_DO_FILHO_MS * 2,
          encoding: 'utf8',
          windowsHide: true,
        },
        (erro, stdout, stderr) => resolve({ erro, stdout, stderr }),
      )
    })

    assert.equal(erro, null, `o filho caiu ou travou (dll=${comDll}): ${erro?.message}\n${stderr}`)
    assert.equal(stdout.trim().split(/\r?\n/).length, 3, stdout)
  }
})
