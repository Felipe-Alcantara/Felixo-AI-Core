require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createManagedUv, createUvEnv, UV_ARTIFACTS, UV_VERSION } = require('./managed-uv.cjs')

const CONTEUDO = Buffer.from('pacote falso do uv')
const HASH = crypto.createHash('sha256').update(CONTEUDO).digest('hex')

function montar({ hash = HASH, resposta, extrair, pasta = 'ação do uv' } = {}) {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), `felixo-${pasta}-`))
  const baixados = []
  const comandos = []
  const uv = createManagedUv({
    baseDir,
    platformName: 'linux',
    arch: 'x64',
    env: { PATH: '/usr/bin', UV_INDEX_URL: 'http://da-pessoa', PIP_INDEX_URL: 'x', PYTHONPATH: 'y' },
    artifacts: { 'linux-x64': ['uv-teste.tar.gz', hash] },
    fetchImpl: async (url) => {
      baixados.push(url)
      return resposta ? resposta() : new Response(CONTEUDO)
    },
    extract:
      extrair ??
      (async ({ archive, destination }) => {
        assert.deepEqual(fs.readFileSync(archive), CONTEUDO)
        fs.mkdirSync(path.join(destination, 'uv-teste'))
        fs.writeFileSync(path.join(destination, 'uv-teste', 'uv'), 'binario')
      }),
    runCommand: async (options) => (comandos.push(options), { ok: true, output: 'uv 0' }),
    spawn: () => assert.fail('o teste não sobe processo'),
  })
  return { baseDir, uv, baixados, comandos }
}

const restos = (baseDir) => {
  const dir = path.join(baseDir, 'uv')
  return fs.existsSync(dir) ? fs.readdirSync(dir) : []
}

test('baixa a versão fixa uma vez, confere o hash e instala na pasta do app', async () => {
  const { baseDir, uv, baixados, comandos } = montar()
  const [primeiro, segundo] = await Promise.all([uv.ensureUv(), uv.ensureUv()])
  assert.equal(primeiro, segundo)
  assert.equal(primeiro, path.join(baseDir, 'uv', UV_VERSION, 'uv'))
  assert.equal(fs.readFileSync(primeiro, 'utf8'), 'binario')
  assert.deepEqual(baixados, [`https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-teste.tar.gz`])
  assert.deepEqual(restos(baseDir), [UV_VERSION], 'a pasta de download não pode sobrar')

  await uv.run(['--version'])
  assert.equal(baixados.length, 1)
  assert.equal(comandos[0].command, primeiro)
  assert.equal(comandos[0].env.UV_PYTHON_INSTALL_DIR, path.join(baseDir, 'python'))
})

test('hash diferente: nada é extraído nem instalado', async () => {
  const { baseDir, uv, comandos } = montar({ hash: '0'.repeat(64), extrair: () => assert.fail('não pode extrair') })
  await assert.rejects(uv.run(['--version']), /não confere com a assinatura/)
  assert.deepEqual(restos(baseDir), [])
  assert.equal(comandos.length, 0)
})

test('sem rede ou com erro do servidor, a mensagem diz o que fazer e não sobra arquivo', async () => {
  for (const [resposta, mensagem] of [
    [() => Promise.reject(new TypeError('fetch failed')), /internet/],
    [() => new Response('não', { status: 404 }), /resposta 404/],
  ]) {
    const { baseDir, uv } = montar({ resposta })
    await assert.rejects(uv.ensureUv(), mensagem)
    assert.deepEqual(restos(baseDir), [])
    // A próxima tentativa recomeça do zero, em vez de repetir a falha guardada.
    await assert.rejects(uv.ensureUv(), mensagem)
  }
})

test('cancelar no meio do download não deixa resto', async () => {
  const controle = new AbortController()
  const { baseDir, uv } = montar({
    resposta: () =>
      new Response(
        new ReadableStream({
          pull(destino) {
            destino.enqueue(new Uint8Array([1]))
            controle.abort()
          },
        }),
      ),
  })
  await assert.rejects(uv.ensureUv({ signal: controle.signal }))
  assert.deepEqual(restos(baseDir), [])
})

test('sistema sem pacote publicado é recusado antes de baixar', async () => {
  const uv = createManagedUv({ baseDir: os.tmpdir(), platformName: 'sunos', arch: 'x64', fetchImpl: () => assert.fail('não baixa'), runCommand: () => {}, spawn: () => {} })
  await assert.rejects(uv.ensureUv(), /não tem o uv para este sistema/)
})

test('o ambiente do uv isola a pasta do app e ignora a configuração da pessoa', () => {
  const env = createUvEnv('/app', { PATH: '/usr/bin', uv_index_url: 'x', UV_PYTHON: '3.9', PIP_TARGET: 'x', PYTHONHOME: 'x', VIRTUAL_ENV: 'x' })
  assert.deepEqual(Object.keys(env).filter((key) => /index|^UV_PYTHON$|^PIP_|PYTHONHOME|VIRTUAL/i.test(key)), [])
  assert.equal(env.PATH, '/usr/bin')
  assert.equal(env.UV_NO_CONFIG, '1')
  assert.equal(env.UV_PYTHON_PREFERENCE, 'only-managed')
  assert.equal(env.UV_PYTHON_INSTALL_BIN, '0')
  assert.equal(env.UV_PYTHON_INSTALL_REGISTRY, '0')
})

test('cada pacote publicado tem nome do uv e hash completo', () => {
  assert.equal(Object.keys(UV_ARTIFACTS).length, 6)
  for (const [file, hash] of Object.values(UV_ARTIFACTS)) {
    assert.match(file, /^uv-[a-z0-9_-]+\.(zip|tar\.gz)$/)
    assert.match(hash, /^[a-f0-9]{64}$/)
  }
})
