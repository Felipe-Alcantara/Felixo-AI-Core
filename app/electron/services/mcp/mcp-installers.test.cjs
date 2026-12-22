require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpInstallers, detectarNavegador } = require('./mcp-installers.cjs')

const PACOTE = Buffer.from('conteúdo do zip')
const SHA = crypto.createHash('sha256').update(PACOTE).digest('hex')

function montar({ platformName = 'win32', dentro = ['github-mcp-server.exe', 'LICENSE'] } = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-binario-'))
  const comandos = []
  const installers = createMcpInstallers({
    userData: pasta,
    platformName,
    fetchImpl: async () => new Response(PACOTE),
    spawn: () => assert.fail('o teste não sobe processo'),
    // O bsdtar de verdade não entra no teste: o falso abre o "pacote" onde o instalador mandou.
    runCommand: async (opcoes) => {
      comandos.push(opcoes)
      for (const nome of dentro) fs.writeFileSync(path.join(opcoes.cwd, nome), 'programa')
      return { ok: true, output: '' }
    },
  })
  return { pasta, comandos, installers }
}

const plano = (extra = {}) => ({
  pacote: 'https://github.com/github/github-mcp-server/releases/download/v2.4.1/github-mcp-server_Windows_x86_64.zip',
  sha256: SHA,
  comando: 'github-mcp-server',
  args: ['stdio', '--read-only'],
  ...extra,
})

test('binário dentro de um zip: confere o hash, abre o pacote e deixa só o programa', async () => {
  const { pasta, comandos, installers } = montar()
  const lancamento = await installers.binario({ plano: plano(), pasta, signal: new AbortController().signal })

  assert.deepEqual(lancamento, { comando: path.join(pasta, 'github-mcp-server.exe'), args: ['stdio', '--read-only'], env: {} })
  assert.equal(fs.readFileSync(lancamento.comando, 'utf8'), 'programa')
  assert.deepEqual(fs.readdirSync(pasta), ['github-mcp-server.exe'], 'nem o pacote baixado nem a pasta aberta podem sobrar')
  assert.equal(comandos.length, 1)
  assert.deepEqual(comandos[0].args.slice(0, 1), ['-xf'])
  assert.match(comandos[0].args[1], /github-mcp-server_Windows_x86_64\.zip$/)
})

test('hash errado: nada é aberto nem executado e o pacote não vira programa', async () => {
  const { pasta, comandos, installers } = montar()
  await assert.rejects(
    installers.binario({ plano: plano({ sha256: 'a'.repeat(64) }), pasta, signal: new AbortController().signal }),
    /não confere com a assinatura/,
  )
  assert.equal(comandos.length, 0)
  assert.ok(!fs.existsSync(path.join(pasta, 'github-mcp-server.exe')))
})

test('pacote sem o programa esperado é recusado', async () => {
  const { pasta, installers } = montar({ dentro: ['LICENSE'] })
  await assert.rejects(
    installers.binario({ plano: plano(), pasta, signal: new AbortController().signal }),
    /não trouxe o programa "github-mcp-server\.exe"/,
  )
})

test('fora do Windows o programa fica executável e sem extensão', async () => {
  const { pasta, installers } = montar({ platformName: 'linux', dentro: ['github-mcp-server'] })
  const url = 'https://github.com/github/github-mcp-server/releases/download/v2.4.1/github-mcp-server_Linux_x86_64.tar.gz'
  const { comando } = await installers.binario({ plano: plano({ pacote: url }), pasta, signal: new AbortController().signal })
  assert.equal(comando, path.join(pasta, 'github-mcp-server'))
  if (process.platform !== 'win32') assert.equal(fs.statSync(comando).mode & 0o111, 0o111)
})

test('navegador: Edge no Windows antes do Chrome; só o Chrome nos outros; sem nenhum, null', () => {
  const env = { LOCALAPPDATA: 'C:\\Local', PROGRAMFILES: 'C:\\PF', 'PROGRAMFILES(X86)': 'C:\\PF86' }
  const com = (...instalados) => (caminho) => instalados.includes(caminho)
  const edge = 'C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe'
  const chrome = 'C:\\Local\\Google\\Chrome\\Application\\chrome.exe'
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const detectar = (platformName, existe) => detectarNavegador({ platformName, env, existe })
  assert.equal(detectar('win32', com(edge, chrome)), 'msedge')
  assert.equal(detectar('win32', com(chrome)), 'chrome')
  assert.equal(detectar('win32', com()), null)
  assert.equal(detectar('darwin', com(mac)), 'chrome')
  assert.equal(detectar('linux', com('/opt/google/chrome/chrome')), 'chrome')
  assert.equal(detectar('linux', com(mac)), null)
})

test('navegador: o Chromium é baixado pelo pacote instalado, para dentro da pasta da instalação', async () => {
  const comandos = []
  const { chromium } = createMcpInstallers({
    userData: os.tmpdir(),
    runCommand: async (pedido) => (comandos.push(pedido), { ok: true }),
  })
  const pasta = path.join(os.tmpdir(), 'instalacao')
  const env = await chromium({ launch: { comando: 'node', args: ['cli.js', '--isolated'], env: { ELECTRON_RUN_AS_NODE: '1' } }, pasta })
  assert.deepEqual(env, { PLAYWRIGHT_BROWSERS_PATH: path.join(pasta, 'navegadores') })
  assert.deepEqual(comandos[0].args, ['cli.js', 'install-browser', 'chromium', '--no-shell'])
  assert.equal(comandos[0].env.PLAYWRIGHT_BROWSERS_PATH, env.PLAYWRIGHT_BROWSERS_PATH)
  assert.equal(comandos[0].env.ELECTRON_RUN_AS_NODE, '1')
})

test('executável avulso (sem pacote) segue como antes', async () => {
  const { pasta, comandos, installers } = montar()
  const { comando } = await installers.binario({
    plano: plano({ pacote: 'https://exemplo.org/downloads/servidor-mcp.exe', comando: 'servidor-mcp' }),
    pasta,
    signal: new AbortController().signal,
  })
  assert.equal(fs.readFileSync(comando).toString('utf8'), PACOTE.toString('utf8'))
  assert.equal(comandos.length, 0)
})
