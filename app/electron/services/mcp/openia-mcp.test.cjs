require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpCatalog, getBundledMcpCatalogDir } = require('./mcp-catalog.cjs')
const { createMcpInjection } = require('./mcp-injection.cjs')
const { createMcpRegistry } = require('./mcp-registry.cjs')
const { createOpeniaMcp } = require('./openia-mcp.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')

const CHAVE = 'sk-or-v1-chave-de-mentira-0123456789'
const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(value.toString('utf8'), 'base64').toString('utf8'),
})

/** Servidor de mentira no lugar do `openia mcp`: diz o que recebeu no ambiente e espera o stdin fechar. */
const FALSO = `console.log(JSON.stringify({ chave: process.env.OPENROUTER_API_KEY, saida: process.env.OPENIA_MCP_SAIDA, bilhete: process.env.FELIXO_OPENIA_BILHETE ?? null })); process.stdin.resume()`

/** O Openia instalado pelo catálogo, com a chave no cofre e a injeção como o app a monta. */
async function instalado(t) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-openia-mcp-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  const catalog = createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir(),
    userData,
    registry,
    installers: { wheel: async ({ plano }) => ({ comando: process.execPath, args: ['-e', FALSO, ...plano.args], env: {} }) },
    health: async () => ({ ok: true, message: 'ok' }),
  })
  assert.deepEqual(await catalog.preparar('openia'), { ok: true })
  await assert.rejects(catalog.concluir('openia'), /Preencha: Chave do OpenRouter/)
  await catalog.concluir('openia', { segredos: { OPENROUTER_API_KEY: CHAVE } })
  const openia = createOpeniaMcp({ pastaDoBloco: (sessionId) => path.join(userData, 'generated-media', sessionId.replace('canvas:', '')) })
  t.after(() => openia.encerrar())
  const build = createMcpInjection({ registry, userData, entregarOpenia: openia.entregar })
  const abrir = (providerId, args = []) =>
    build({ ids: ['openia'], providerId, sessionId: 'canvas:terminal-1', args, env: { CLAUDE_CONFIG_DIR: userData, CODEX_HOME: userData, GEMINI_CLI_HOME: userData } })
  return { userData, registry, abrir }
}

/** Abre a ponte como o Claude abriria, pelo arquivo da sessão. */
function abrirServidor(t, injection) {
  const { command, args, env } = JSON.parse(fs.readFileSync(injection.args[1], 'utf8')).mcpServers.openia
  const processo = spawn(command, args, { env: { ...process.env, ...injection.env, ...env }, stdio: 'pipe' })
  t.after(() => processo.kill())
  let erro = ''
  processo.stderr.on('data', (parte) => (erro += parte))
  return { processo, args, erro: () => erro }
}

test('gerar imagem pede o sim no Claude, também no yolo, e o resto roda sem pergunta', async (t) => {
  const { abrir, registry } = await instalado(t)
  for (const args of [[], ['--dangerously-skip-permissions']]) {
    const injection = abrir('claude', args)
    const [regra] = injection.confirmar
    assert.ok(regra.ferramentas.includes('mcp__openia__gerar_imagem'))
    assert.match(regra.aviso, /custo_estimado_usd/)
    assert.deepEqual(regra.fechada.livres, ['listar_modelos_de_imagem', 'preco_do_modelo', 'consultar_saldo'])
    injection.dispose()
  }
  // O registro corta o aviso em 600: cortado, a pessoa leria meia frase na hora de aprovar.
  const { felixo } = require('../../../resources/mcp-catalogo/openia.json')
  assert.equal(registry.list()[0].confirmacao.aviso, felixo.confirmacao.aviso)
  assert.equal(registry.list()[0].gravarNasClis, false)
})

test('Codex e Gemini não recebem o Openia; e, se um dia receberem, vão sem gerar imagem e sem a chave', async (t) => {
  const { abrir, registry } = await instalado(t)
  for (const providerId of ['codex', 'gemini']) {
    const injection = abrir(providerId)
    assert.deepEqual([injection.args, injection.env], [[], {}])
    assert.match(injection.aviso, /Openia/)
  }
  const { segredosConfigurados: _nomes, ...server } = registry.list()[0]
  await registry.save({ ...server, agentesSemSuporte: [] })
  const codex = abrir('codex')
  assert.ok(codex.args.some((arg) => /^mcp_servers\.openia\.enabled_tools=/.test(arg) && !arg.includes('gerar_imagem')))
  assert.ok(codex.args.some((arg) => /^mcp_servers\.openia\.disabled_tools=.*"gerar_imagem"/.test(arg)))
  assert.equal(JSON.stringify([codex.args, codex.env]).includes(CHAVE), false)
  codex.dispose()
})

test('a chave chega ao servidor sem passar pelo ambiente, pelo arquivo nem pela linha de comando do agente', { timeout: 60_000 }, async (t) => {
  const { abrir, userData } = await instalado(t)
  const injection = abrir('claude')
  assert.equal(JSON.stringify([injection.args, injection.env]).includes(CHAVE), false)
  assert.equal(fs.readFileSync(injection.args[1], 'utf8').includes(CHAVE), false)

  const { processo, args } = abrirServidor(t, injection)
  assert.equal(args.join(' ').includes(CHAVE), false)
  const [recebido] = await once(processo.stdout, 'data')
  assert.deepEqual(JSON.parse(recebido), { chave: CHAVE, saida: path.join(userData, 'generated-media', 'terminal-1'), bilhete: null })

  // Com o servidor no ar, o bilhete que o agente enxerga não vale para mais ninguém.
  const segundo = abrirServidor(t, injection)
  assert.deepEqual(await once(segundo.processo, 'close'), [1, null])
  assert.match(segundo.erro(), /não entregou a chave/)
  assert.equal(segundo.erro().includes(CHAVE), false)

  // Reconectar no /mcp do Claude funciona: o anterior já saiu.
  processo.stdin.end()
  await once(processo, 'close')
  const terceiro = abrirServidor(t, injection)
  assert.equal(JSON.parse((await once(terceiro.processo.stdout, 'data'))[0]).chave, CHAVE)
  terceiro.processo.stdin.end()
  await once(terceiro.processo, 'close')

  // Terminal fechado: o bilhete morre com ele.
  const arquivo = fs.readFileSync(injection.args[1], 'utf8')
  injection.dispose()
  fs.writeFileSync(injection.args[1], arquivo)
  assert.deepEqual(await once(abrirServidor(t, injection).processo, 'close'), [1, null])
})

test('o sistema limpou o temporário com o app aberto: o próximo agente ainda recebe a chave', { timeout: 60_000, skip: process.platform === 'win32' && 'no Windows o canal não é arquivo' }, async (t) => {
  const { abrir } = await instalado(t)
  const canal = abrirServidor(t, abrir('claude')).args[1]
  fs.rmSync(canal)
  const { processo } = abrirServidor(t, abrir('claude'))
  assert.equal(JSON.parse((await once(processo.stdout, 'data'))[0]).chave, CHAVE)
})
