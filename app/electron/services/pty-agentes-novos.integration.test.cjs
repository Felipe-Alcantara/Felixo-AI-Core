'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * OpenCode e Hermes no terminal do canvas, com PTY real e CLI falsa (nenhuma das
 * duas precisa estar instalada): o comando é achado pelo PATH, sobe na pasta do
 * projeto com os argumentos do lançamento e lê o texto digitado no bloco.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { PtyProcessManager } = require('./pty-process-manager.cjs')

const TEMPO_LIMITE_MS = 20_000

function criarCliFalsa(pasta, comando) {
  const roteiro = path.join(pasta, `${comando}-falso.cjs`)
  fs.writeFileSync(
    roteiro,
    [
      "process.stdout.write('ARGS=' + JSON.stringify(process.argv.slice(2)) + '\\n')",
      "process.stdout.write('PASTA=' + require('node:path').basename(process.cwd()) + '\\n')",
      "process.stdin.on('data', (texto) => { process.stdout.write('LIDO=' + String(texto).trim() + '\\n', () => process.exit(0)) })",
      '',
    ].join('\n'),
  )
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(pasta, `${comando}.cmd`), `@"${process.execPath}" "${roteiro}" %*\r\n`)
  } else {
    fs.writeFileSync(path.join(pasta, comando), `#!/bin/sh\nexec "${process.execPath}" "${roteiro}" "$@"\n`, { mode: 0o755 })
  }
}

for (const [comando, args, esperados] of [
  ['opencode', ['--auto'], ['--standalone', '--auto']],
  ['hermes', ['--yolo'], ['--yolo']],
]) {
  test(`${comando}: sobe na pasta do projeto com ${esperados.join(' ')} e recebe o texto digitado`, async () => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo agente novo '))
    const projeto = path.join(raiz, 'projeto-falso')
    fs.mkdirSync(projeto)
    criarCliFalsa(raiz, comando)

    const anterior = process.env.FELIXO_CLI_PATHS
    process.env.FELIXO_CLI_PATHS = raiz
    const manager = new PtyProcessManager({ getCliVersion: () => '2.6.7' })
    let saida = ''
    let digitado = false

    try {
      const evento = await new Promise((resolver, rejeitar) => {
        const timer = setTimeout(
          () => rejeitar(new Error(`${comando} não respondeu; saída: ${JSON.stringify(saida.slice(-500))}`)),
          TEMPO_LIMITE_MS,
        )
        manager.spawn(`teste-${comando}`, {
          command: comando,
          args,
          cwd: projeto,
          cols: 400,
          onData: (texto) => {
            saida += texto
            if (!digitado && saida.includes('PASTA=')) {
              digitado = true
              manager.write(`teste-${comando}`, 'contexto do bloco\r')
            }
          },
          onExit: (fim) => {
            clearTimeout(timer)
            resolver(fim)
          },
        })
      })

      assert.equal(evento.exitCode, 0, saida)
      assert.ok(saida.includes(`ARGS=${JSON.stringify(esperados)}`), saida)
      assert.ok(saida.includes('PASTA=projeto-falso'), saida)
      assert.ok(saida.includes('LIDO=contexto do bloco'), saida)
    } finally {
      manager.killAll({ force: true })
      if (anterior === undefined) delete process.env.FELIXO_CLI_PATHS
      else process.env.FELIXO_CLI_PATHS = anterior
    }
  })
}
