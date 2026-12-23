'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { transcribeAudio } = require('../electron/services/speech/speech-transcription.cjs')

const PYTHON = ['python3', 'python'].find((comando) => spawnSync(comando, ['--version']).status === 0)

// faster-whisper de mentira: devolve como texto o modelo e o idioma que o servidor pediu, sem baixar nada.
const FASTER_WHISPER_FALSO = `
class _Info:
    duration = 1.0
class _Trecho:
    def __init__(self, text):
        self.text = text
class WhisperModel:
    def __init__(self, nome, **_):
        self.nome = nome
    def transcribe(self, _audio, language=None, **_):
        return [_Trecho(f"{self.nome}|{language}")], _Info()
`

function portaLivre() {
  return new Promise((resolve) => {
    const sonda = net.createServer()
    sonda.listen(0, '127.0.0.1', () => {
      const { port } = sonda.address()
      sonda.close(() => resolve(port))
    })
  })
}

test('o servidor local atende o pedido do app: whisper-1 e gpt-transcribe são o --padrao, e o idioma chega', { skip: !PYTHON && 'sem Python nesta máquina' }, async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-servidor-'))
  fs.writeFileSync(path.join(pasta, 'faster_whisper.py'), FASTER_WHISPER_FALSO)
  const porta = await portaLivre()
  const servidor = spawn(
    PYTHON,
    [path.join(__dirname, 'servidor-transcricao-local.py'), '--porta', String(porta), '--padrao', 'tiny', '--registro', path.join(pasta, 'registro.jsonl')],
    { env: { ...process.env, PYTHONPATH: pasta, PYTHONDONTWRITEBYTECODE: '1' } },
  )
  const saiu = new Promise((resolve) => servidor.once('exit', resolve))
  try {
    await new Promise((resolve, reject) => {
      let erro = ''
      servidor.stderr.on('data', (dado) => (erro += dado))
      servidor.stdout.on('data', (dado) => String(dado).includes('ouvindo') && resolve())
      saiu.then((codigo) => reject(new Error(`o servidor saiu com ${codigo}: ${erro}`)))
    })
    for (const [model, language, esperado] of [
      ['gpt-transcribe', 'pt', 'tiny|pt'],
      ['whisper-1', 'pt', 'tiny|pt'],
      ['base', 'en', 'base|en'],
      ['gpt-transcribe', '', 'tiny|None'],
    ]) {
      const config = { baseUrl: `http://127.0.0.1:${porta}/v1`, model, language }
      const resultado = await transcribeAudio({ audio: new Uint8Array(4096), mimeType: 'audio/webm', config, apiKey: '' })
      assert.deepEqual(resultado, { ok: true, text: esperado }, `${model} com idioma "${language}"`)
    }
  } finally {
    servidor.kill()
    await saiu
  }
})
