'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { removeTreeSync } = require('../../../scripts/build-output.cjs')
const { createMcpInjection } = require('./mcp-injection.cjs')
const { detectarStorybook, estadoDoStorybook, situacaoDoStorybook } = require('./storybook-mcp.cjs')

const ADDON = '@storybook/addon-mcp'

/** Projeto de exemplo numa pasta temporária. */
async function comProjeto({ script = 'storybook dev -p 6006', addon = true, main = addon, pacote } = {}, usar) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-storybook-'))
  try {
    const projeto = path.join(raiz, 'projeto')
    fs.mkdirSync(path.join(projeto, '.storybook'), { recursive: true })
    fs.mkdirSync(path.join(projeto, 'src'))
    fs.writeFileSync(
      path.join(projeto, 'package.json'),
      JSON.stringify(pacote ?? { scripts: { storybook: script }, devDependencies: { storybook: '10.6.2', ...(addon ? { [ADDON]: '10.6.2' } : {}) } }),
    )
    fs.writeFileSync(path.join(projeto, '.storybook', 'main.ts'), `export default { addons: [${main ? `'${ADDON}'` : ''}] }\n`)
    fs.writeFileSync(path.join(projeto, 'src', 'Botao.stories.tsx'), '')
    await usar({ projeto, raiz })
  } finally {
    removeTreeSync(raiz)
  }
}

test('reconhece o addon e a porta do script, também a partir de uma subpasta', async () => {
  await comProjeto({}, ({ projeto }) => {
    assert.deepEqual(detectarStorybook(path.join(projeto, 'src')), { pasta: projeto, addon: true, porta: 6006 })
  })
  await comProjeto({ script: 'storybook dev --port=6123 --no-open' }, ({ projeto }) => {
    assert.equal(detectarStorybook(projeto).porta, 6123)
  })
})

test('sem o addon nas dependências ou no main não há MCP; sem Storybook não há nada', async () => {
  await comProjeto({ addon: false }, ({ projeto }) => assert.equal(detectarStorybook(projeto).addon, false))
  await comProjeto({ main: false }, ({ projeto }) => assert.equal(detectarStorybook(projeto).addon, false))
  await comProjeto({ pacote: { scripts: { dev: 'vite' } } }, ({ projeto, raiz }) => {
    assert.equal(detectarStorybook(projeto), null)
    assert.equal(detectarStorybook(raiz), null)
  })
})

test('a porta que o Storybook anunciou no terminal vale mais que a do script', async () => {
  const banner = '\x1b[32m Storybook 10.6.2 for react-vite started\x1b[0m\r\n│    Local:\x1b[3C\x1b[36mhttp://localhost:6007/\x1b[0m │'
  await comProjeto({}, ({ projeto }) => {
    assert.equal(detectarStorybook(projeto, { saidas: () => [banner] }).porta, 6007)
    assert.equal(detectarStorybook(projeto, { saidas: () => ['VITE ready\n  Local: http://localhost:6999/'] }).porta, 6006)
  })
})

// Trecho gravado de um terminal com o Storybook 11.1.0: ele anuncia 127.0.0.1, não localhost.
const AVISO_DO_11 = [
  '\x1b[90m│\x1b[39m \x1b[38;2;255;71;133m│\x1b[39m   Storybook ready!                                                           \x1b[38;2;255;71;133m│\x1b[39m',
  '\x1b[90m│\x1b[39m \x1b[38;2;255;71;133m│\x1b[39m                                                                              \x1b[38;2;255;71;133m│\x1b[39m',
  '\x1b[90m│\x1b[39m \x1b[38;2;255;71;133m│\x1b[39m   - Local:                http://127.0.0.1:6007/                             \x1b[38;2;255;71;133m│\x1b[39m',
].join('\r\n')

test('lê a porta do aviso do Storybook 11, que usa 127.0.0.1', async () => {
  await comProjeto({}, ({ projeto }) => {
    assert.equal(detectarStorybook(projeto, { saidas: () => [AVISO_DO_11] }).porta, 6007)
  })
})

test('porta fora da faixa não vira endereço: um package.json alheio não aponta o agente para outro serviço local', async () => {
  await comProjeto({ script: 'storybook dev -p 8000' }, ({ projeto }) => {
    assert.equal(detectarStorybook(projeto, { saidas: () => ['Storybook\nLocal: http://localhost:8000/'] }).porta, 6006)
  })
})

test('só o agente aberto na pasta do projeto recebe o servidor, no Claude e no Codex, sem cadastro', async () => {
  await comProjeto({}, ({ projeto, raiz }) => {
    const build = createMcpInjection({ registry: { resolve: () => [] }, userData: path.join(raiz, 'userData') })
    const claude = build({ ids: [], providerId: 'claude', sessionId: 'a', env: {}, cwd: projeto })
    assert.deepEqual(JSON.parse(fs.readFileSync(claude.args[1], 'utf8')).mcpServers, {
      storybook: { type: 'http', url: 'http://localhost:6006/mcp', headers: {} },
    })
    const codex = build({ ids: [], providerId: 'codex', sessionId: 'b', env: { CODEX_HOME: path.join(raiz, 'codex') }, cwd: projeto })
    assert.deepEqual(codex.args, ['-c', 'mcp_servers.storybook.url="http://localhost:6006/mcp"'])
    assert.equal(build({ ids: ['storybook'], providerId: 'claude', sessionId: 'c', env: {}, cwd: raiz }), null)
  })
  await comProjeto({ addon: false }, ({ projeto, raiz }) => {
    const build = createMcpInjection({ registry: { resolve: () => [] }, userData: path.join(raiz, 'userData') })
    assert.equal(build({ ids: [], providerId: 'claude', sessionId: 'a', env: {}, cwd: projeto }), null)
  })
})

test('no ar, recusado, sem resposta e porta de outro projeto', async () => {
  await comProjeto({}, async ({ projeto }) => {
    let responder
    const server = http.createServer((request, response) => responder(request, response))
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
    const porta = server.address().port
    const fetchImpl = (url, opcoes) => fetch(url.replace('localhost', '127.0.0.1'), opcoes)
    const estado = (opcoes) => estadoDoStorybook({ pasta: projeto, porta }, { fetchImpl, ...opcoes })
    const indice = (importPath) => (_, response) => response.end(JSON.stringify({ v: 5, entries: { a: { importPath } } }))
    try {
      responder = indice('./src/Botao.stories.tsx')
      assert.equal(await estado(), 'pronto')
      responder = indice('./src/DeOutroProjeto.stories.tsx')
      assert.equal(await estado(), 'porta-ocupada')
      responder = (_, response) => response.writeHead(404).end()
      assert.equal(await estado(), 'porta-ocupada')
      responder = () => {}
      assert.equal(await estado({ prazoMs: 50 }), 'fechado')
    } finally {
      server.closeAllConnections()
      await new Promise((ok) => server.close(ok))
    }
    assert.equal(await estado(), 'fechado')
  })
  await comProjeto({ addon: false }, async ({ projeto }) => {
    assert.equal((await situacaoDoStorybook(projeto)).estado, 'sem-addon')
  })
})
