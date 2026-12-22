'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { analisarDesktop, listarProcessosPrincipais, lerAmbiente, runtimeMaisNovo } = require('./linux-instalado-e2e.cjs')

test('o .desktop com os tipos repetidos é acusado, e o certo passa', () => {
  const repetido = analisarDesktop('[Desktop Entry]\nMimeType=a/x;b/y;c/z;a/x;b/y;c/z;\n')
  assert.equal(repetido.tipos.length, 6)
  assert.deepEqual(repetido.repetidos, ['a/x', 'b/y', 'c/z'])
  const certo = analisarDesktop('[Desktop Entry]\nMimeType=a/x;b/y;c/z;\n')
  assert.deepEqual({ linhas: certo.linhas, repetidos: certo.repetidos }, { linhas: 1, repetidos: [] })
})

test('só o processo principal do AppImage conta, sem os filhos do Chromium nem o AppRun', () => {
  const proc = fs.mkdtempSync(path.join(os.tmpdir(), 'proc-falso-'))
  const processo = (pid, argv, environ = '') => {
    fs.mkdirSync(path.join(proc, String(pid)))
    fs.writeFileSync(path.join(proc, String(pid), 'cmdline'), `${argv.join('\0')}\0`)
    fs.writeFileSync(path.join(proc, String(pid), 'environ'), environ)
  }
  try {
    const montagem = '/tmp/.mount_FelixoABC123'
    processo(10, [`${montagem}/felixo-ai-core`, '--no-sandbox'])
    processo(11, [`${montagem}/felixo-ai-core`, '--type=zygote'])
    processo(12, [`${montagem}/chrome_crashpad_handler`, '--database=x'])
    processo(13, [`${montagem}/AppRun`])
    processo(14, ['/tmp/appimage_extracted_9f/felixo-ai-core'], 'DRI_PRIME=1\0FELIXO_GPU_ENV_SANITIZED=1\0')
    processo(15, ['/usr/bin/bash'])
    processo(2, []) // thread do kernel ou zumbi: o /proc entrega o cmdline vazio
    // Os filhos do Chromium reescrevem o título: a linha inteira vira um argumento só.
    processo(16, [`${montagem}/felixo-ai-core --type=renderer --user-data-dir=/x`])
    // O shim `node` do app roda o mesmo executável como Node (instalação das CLIs).
    processo(17, [`${montagem}/felixo-ai-core`, 'install.js'], 'ELECTRON_RUN_AS_NODE=1\0')
    fs.mkdirSync(path.join(proc, 'self'))

    assert.deepEqual(listarProcessosPrincipais(proc).map((p) => p.pid).sort(), [10, 14])
    // O ambiente do relançado se lê no `.AppImage` reaberto, o mais novo (e não no antigo).
    processo(900, ['/r/Felixo.AppImage', '--no-sandbox'])
    processo(1000, ['/r/Felixo.AppImage', '--no-sandbox'])
    assert.equal(runtimeMaisNovo('/r/Felixo.AppImage', proc), 1000)
    assert.equal(runtimeMaisNovo('/r/Outro.AppImage', proc), null)
    assert.equal(lerAmbiente(14, proc).get('FELIXO_GPU_ENV_SANITIZED'), '1')
    assert.equal(lerAmbiente(14, proc).has('__NV_PRIME_RENDER_OFFLOAD'), false)
  } finally {
    fs.rmSync(proc, { recursive: true, force: true })
  }
})
