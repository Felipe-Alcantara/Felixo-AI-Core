'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const test = require('node:test')
const { createCliPluginsService, validateHttpsSource } = require('./cli-plugins-service.cjs')

/** CLI falsa: guarda cada chamada e responde pelo que o teste pedir. */
function setup(responder, accountEnv = { CLAUDE_CONFIG_DIR: 'temp-conta' }) {
  const calls = []
  const service = createCliPluginsService({
    resolveAccountEnv: (providerId, accountId) =>
      accountId === 'inexistente'
        ? { ok: false, message: 'A conta selecionada não existe mais.' }
        : { ok: true, env: { ...accountEnv, ANTHROPIC_API_KEY: 'segredo', PATH: 'x' } },
    runCommand: async (call) => {
      calls.push(call)
      return responder(call)
    },
  })
  return { service, calls }
}

const ok = (stdout) => ({ ok: true, stdout, stderr: '' })

test('claude: lista instalados e disponíveis, sem repetir o que já está instalado', async () => {
  const { service, calls } = setup(({ args }) =>
    args.includes('marketplace')
      ? ok(JSON.stringify([{ name: 'oficial', source: 'github', repo: 'anthropics/x' }]))
      : ok(
          JSON.stringify({
            installed: [{ id: 'a@oficial', version: '1.0.0', scope: 'user', enabled: false }],
            available: [
              { pluginId: 'a@oficial', name: 'a', marketplaceName: 'oficial' },
              {
                pluginId: 'b@oficial',
                name: 'b',
                description: 'Faz b\u0007',
                marketplaceName: 'oficial',
                version: '2',
                source: { source: 'git-subdir', url: 'https://github.com/o/r', path: 'p/b' },
              },
            ],
          }),
        ),
  )
  const result = await service.list({ providerId: 'claude', accountId: 'c1', includeAvailable: true })
  assert.equal(result.ok, true)
  assert.deepEqual(
    result.installed.map((p) => [p.id, p.enabled, p.scope]),
    [['a@oficial', false, 'user']],
  )
  assert.deepEqual(result.available.map((p) => p.id), ['b@oficial'])
  assert.equal(result.available[0].origin, 'https://github.com/o/r (p/b)')
  assert.equal(result.available[0].description, 'Faz b')
  assert.equal(result.marketplaces[0].name, 'oficial')
  assert.deepEqual(calls[0].args, ['plugin', 'list', '--json', '--available'])
  assert.equal(calls[0].env.CLAUDE_CONFIG_DIR, 'temp-conta')
  assert.equal('ANTHROPIC_API_KEY' in calls[0].env, false, 'a chave da conta não vai ao processo')
  assert.ok(calls[0].outputLimit > 1024 * 1024, 'a lista do marketplace passa de 2 MB')
})

test('claude: sem includeAvailable a lista é um array só de instalados', async () => {
  const { service, calls } = setup(({ args }) =>
    args.includes('marketplace')
      ? ok('[]')
      : ok(JSON.stringify([{ id: 'demo@mk', version: '0.1.0', scope: 'user', enabled: true }])),
  )
  const result = await service.list({ providerId: 'claude' })
  assert.equal(result.installed[0].name, 'demo')
  assert.equal(result.installed[0].marketplace, 'mk')
  assert.deepEqual(calls[0].args, ['plugin', 'list', '--json'])
})

test('codex: separa instalados e disponíveis e não oferece ligar nem atualizar', async () => {
  const { service } = setup(({ args }) =>
    args.includes('marketplace')
      ? ok(
          JSON.stringify({
            marketplaces: [
              { name: 'mk', root: 'raiz' },
              // Formato do Codex 0.180: a origem é o repositório, não a pasta de cache.
              { name: 'git', root: 'cache', marketplaceSource: { sourceType: 'git', source: 'https://github.com/o/mk.git' } },
            ],
          }),
        )
      : ok(
          JSON.stringify({
            installed: [],
            available: [
              { pluginId: 'demo@mk', name: 'demo', marketplaceName: 'mk', source: { source: 'local', path: 'p' } },
            ],
          }),
        ),
  )
  const result = await service.list({ providerId: 'codex', includeAvailable: true })
  assert.equal(result.available[0].id, 'demo@mk')
  assert.equal(result.capabilities.toggle, false)
  assert.deepEqual(result.marketplaces.map((m) => m.origin), ['raiz', 'https://github.com/o/mk.git'])
  const toggled = await service.setEnabled({
    providerId: 'codex',
    pluginId: 'demo@mk',
    enabled: true,
    confirmed: true,
  })
  assert.equal(toggled.ok, false)
})

// Saída real de `gemini extensions list -o json` (0.74.1; `<tmp>` no lugar da pasta): sai no stderr.
const LISTA_DO_GEMINI = `[
  {
    "name": "felixo-prova",
    "version": "1.0.0",
    "path": "<tmp>/home/.gemini/extensions/felixo-prova",
    "contextFiles": [
      "<tmp>/home/.gemini/extensions/felixo-prova/GEMINI.md"
    ],
    "installMetadata": {
      "source": "https://localhost:33553/felixo-prova.git",
      "type": "git"
    },
    "isActive": true,
    "id": "b83409ead7569951975f15fdf55b151a2e7a4046745fa184480270745cf09b21",
    "resolvedSettings": [],
    "skills": [],
    "agents": []
  }
]
`
const noStderr = (stderr) => ({ ok: true, stdout: '', stderr, message: 'Comando concluido.' })

test('gemini: lê a lista do stderr, usa o nome como identificador e roda na pasta da conta', async () => {
  // O aviso com `[` na frente não é o começo do JSON.
  const { service, calls } = setup(() => noStderr(`(node:1) [DEP0040] DeprecationWarning\n${LISTA_DO_GEMINI}`), {
    HOME: 'casa-da-conta',
    USERPROFILE: 'casa-da-conta',
  })
  const result = await service.list({ providerId: 'gemini', includeAvailable: true })
  assert.deepEqual(
    result.installed.map((p) => [p.id, p.name, p.version, p.enabled, p.origin]),
    [['felixo-prova', 'felixo-prova', '1.0.0', true, 'https://localhost:33553/felixo-prova.git']],
  )
  assert.deepEqual(calls.map((c) => c.args), [['extensions', 'list', '-o', 'json']])
  assert.equal(calls[0].cwd, 'casa-da-conta')
  assert.equal(calls[0].env.GEMINI_CLI_TRUST_WORKSPACE, 'true', 'sem gravar a pasta como confiável')

  const desligada = setup(() => noStderr(LISTA_DO_GEMINI.replace('"isActive": true', '"isActive": false')))
  assert.equal((await desligada.service.list({ providerId: 'gemini' })).installed[0].enabled, false)
  const vazio = setup(() => noStderr('[]\n'))
  assert.deepEqual((await vazio.service.list({ providerId: 'gemini' })).installed, [])

  const desligar = setup(() => noStderr('Extension "felixo-prova" successfully disabled for scope "User".\n'))
  const params = { providerId: 'gemini', pluginId: result.installed[0].id, enabled: false, confirmed: true }
  assert.deepEqual(await desligar.service.setEnabled(params), { ok: true, message: 'Concluído.' })
  assert.deepEqual(desligar.calls[0].args, ['extensions', 'disable', 'felixo-prova'])
})

test('gemini: atualizar responde a pergunta da CLI e só diz que deu certo quando ela confirma', async () => {
  const casos = [
    ['Extension "g" successfully updated: 1.0.0 → 1.1.0.\n', true, 'Extensão atualizada: 1.0.0 → 1.1.0.'],
    ['Extension "g" is already up to date.\n', true, 'A extensão já está na versão mais nova.'],
    ['  * Context files: `GEMINI.md` changed\nInstallation cancelled for "g".\n', false, 'Installation cancelled for "g".'],
    [
      'Failed to check for updates for extension "x": sem rede\nExtension "g" is already up to date.\n',
      false,
      'Failed to check for updates for extension "x": sem rede',
    ],
    ['', false, 'O Gemini não confirmou a atualização.'],
  ]
  for (const [saida, certo, mensagem] of casos) {
    const { service, calls } = setup(() => noStderr(saida))
    const result = await service.update({ providerId: 'gemini', pluginId: 'g', confirmed: true })
    assert.deepEqual(result, { ok: certo, message: mensagem })
    assert.equal(calls[0].input, 'y\n')
  }

  const claude = setup(() => ok('{}'))
  await claude.service.update({ providerId: 'claude', pluginId: 'a@mk', confirmed: true })
  assert.equal('input' in claude.calls[0], false, 'só o Gemini recebe resposta')
  assert.equal('cwd' in claude.calls[0], false)
  assert.equal('GEMINI_CLI_TRUST_WORKSPACE' in claude.calls[0].env, false)
})

test('lista que a CLI não entrega ou em formato desconhecido vira erro, não lista vazia', async () => {
  const falha = setup(() => ({
    ok: false,
    stdout: '',
    stderr: 'boom',
    message: 'claude encerrou com codigo 1: boom',
  }))
  assert.equal((await falha.service.list({ providerId: 'claude' })).ok, false)
  const torto = setup(() => ok('<html>'))
  const result = await torto.service.list({ providerId: 'claude' })
  assert.equal(result.ok, false)
  assert.match(result.message, /formato/)
})

test('nada instala, remove, liga, atualiza ou mexe em marketplace sem confirmed === true', async () => {
  const { service, calls } = setup(() => ok('{}'))
  for (const confirmed of [undefined, false, 'true', 1]) {
    for (const [action, params] of [
      ['install', { pluginId: 'a@mk' }],
      ['remove', { pluginId: 'a@mk' }],
      ['setEnabled', { pluginId: 'a@mk', enabled: true }],
      ['update', { pluginId: 'a@mk' }],
      ['addMarketplace', { source: 'dono/repo' }],
      ['removeMarketplace', { marketplace: 'mk' }],
    ]) {
      const result = await service[action]({ providerId: 'claude', confirmed, ...params })
      assert.equal(result.ok, false)
      assert.equal(result.requiresConfirmation, true)
    }
  }
  assert.equal(calls.length, 0)
})

test('claude: instala só no escopo user, sem -y, e usa a mensagem da CLI', async () => {
  const { service, calls } = setup(() =>
    ok('{"command":"install","outcome":"ok","message":"Successfully installed plugin: a@mk (scope: user)"}'),
  )
  const result = await service.install({ providerId: 'claude', accountId: 'c1', pluginId: 'a@mk', confirmed: true })
  assert.equal(result.ok, true)
  assert.match(result.message, /Successfully installed/)
  assert.deepEqual(calls[0].args, ['plugin', 'install', 'a@mk', '--scope', 'user', '--json'])
  assert.equal(calls[0].args.some((arg) => arg === '-y' || arg === '--yes' || arg.startsWith('--accept')), false)
})

test('outcome de erro no JSON conta como falha mesmo com código 0', async () => {
  const { service } = setup(() => ok('{"outcome":"error","message":"Command needs confirmation"}'))
  const result = await service.install({ providerId: 'claude', pluginId: 'a@mk', confirmed: true })
  assert.equal(result.ok, false)
  assert.match(result.message, /needs confirmation/)
})

test('o id do plugin é validado antes de virar argumento', async () => {
  const { service, calls } = setup(() => ok('{}'))
  for (const pluginId of ['--scope', '-y', 'a b', 'a;rm', '../x', '', 'a@@b', undefined, 'a@-x']) {
    const result = await service.install({ providerId: 'claude', pluginId, confirmed: true })
    assert.equal(result.ok, false, String(pluginId))
  }
  const noGemini = await service.install({ providerId: 'gemini', source: 'a@b', confirmed: true })
  assert.equal(noGemini.ok, false)
  assert.equal(calls.length, 0)
})

test('marketplace: adiciona e remove no escopo user da conta, por dono/repo ou https, sem -y', async () => {
  const { service, calls } = setup(() => ok('{"outcome":"ok","message":"Clonando...\\nSuccessfully added"}'))
  const base = { accountId: 'c1', confirmed: true }
  const added = await service.addMarketplace({ ...base, providerId: 'claude', source: 'dono/repo' })
  assert.deepEqual(added, { ok: true, message: 'Marketplace adicionado.' }, 'sem o log do clone na tela')
  await service.addMarketplace({ ...base, providerId: 'codex', source: 'https://git.exemplo.com/time/mk.git' })
  await service.removeMarketplace({ ...base, providerId: 'claude', marketplace: 'mk' })
  await service.removeMarketplace({ ...base, providerId: 'codex', marketplace: 'mk' })
  assert.deepEqual(
    calls.map((c) => c.args),
    [
      ['plugin', 'marketplace', 'add', 'dono/repo', '--scope', 'user', '--json'],
      ['plugin', 'marketplace', 'add', 'https://git.exemplo.com/time/mk.git', '--json'],
      ['plugin', 'marketplace', 'remove', 'mk', '--scope', 'user', '--json'],
      ['plugin', 'marketplace', 'remove', 'mk', '--json'],
    ],
  )
  assert.equal(calls[0].env.CLAUDE_CONFIG_DIR, 'temp-conta')
  assert.equal('ANTHROPIC_API_KEY' in calls[0].env, false)
})

test('marketplace: caminho local, opção disfarçada, credencial na URL e Gemini não chegam à CLI', async () => {
  const { service, calls } = setup(() => ok('{}'))
  const sources = [
    ...['./mk', '../mk', 'C:\\mk', 'C:/mk', '/srv/mk', '~/mk', 'mk', 'a/b/c', 'a/..', 'a b/c', '-y/x', '--sparse'],
    ...['file:///srv/mk', 'http://x/y', 'git@github.com:o/r.git', 'ssh://git@github.com/o/r', 'https://u:p@github.com/o/r'],
    ...['', undefined],
  ]
  for (const source of sources) {
    const result = await service.addMarketplace({ providerId: 'claude', source, confirmed: true })
    assert.equal(result.ok, false, String(source))
  }
  for (const marketplace of ['--scope', 'a b', 'a;rm', '../x', '', undefined]) {
    const result = await service.removeMarketplace({ providerId: 'codex', marketplace, confirmed: true })
    assert.equal(result.ok, false, String(marketplace))
  }
  const gemini = { providerId: 'gemini', source: 'o/r', marketplace: 'mk', confirmed: true }
  assert.equal((await service.addMarketplace(gemini)).ok, false)
  assert.equal((await service.removeMarketplace(gemini)).ok, false)
  assert.equal(calls.length, 0)
})

test('gemini instala só por URL https, com o consentimento dado pela confirmação do app', async () => {
  assert.equal(validateHttpsSource('http://github.com/o/g'), null)
  assert.equal(validateHttpsSource('C:\\pasta\\ext'), null)
  assert.equal(validateHttpsSource('https://u:p@github.com/o/g'), null)
  assert.equal(validateHttpsSource('https://github.com/o/g x'), null)
  const { service, calls } = setup(() => ok('instalada'))
  const result = await service.install({ providerId: 'gemini', source: 'https://github.com/o/g', confirmed: true })
  assert.equal(result.ok, true)
  assert.deepEqual(calls[0].args, ['extensions', 'install', 'https://github.com/o/g', '--consent', '--skip-settings'])
})

test('codex instala e remove com add/remove; claude liga e desliga no escopo user', async () => {
  const { service, calls } = setup(() => ok('{}'))
  await service.install({ providerId: 'codex', pluginId: 'demo@mk', confirmed: true })
  await service.remove({ providerId: 'codex', pluginId: 'demo@mk', confirmed: true })
  await service.setEnabled({ providerId: 'claude', pluginId: 'demo@mk', enabled: false, confirmed: true })
  assert.deepEqual(
    calls.map((c) => c.args),
    [
      ['plugin', 'add', 'demo@mk', '--json'],
      ['plugin', 'remove', 'demo@mk', '--json'],
      ['plugin', 'disable', 'demo@mk', '--scope', 'user', '--json'],
    ],
  )
})

test('conta inexistente não chega à CLI; duas alterações na mesma conta não se sobrepõem', async () => {
  const { service, calls } = setup(() => new Promise((resolve) => setTimeout(() => resolve(ok('{}')), 20)))
  assert.equal((await service.list({ providerId: 'claude', accountId: 'inexistente' })).ok, false)
  assert.equal(calls.length, 0)
  const params = { providerId: 'claude', accountId: 'c1', pluginId: 'a@mk', confirmed: true }
  const [first, second] = await Promise.all([service.install(params), service.update(params)])
  assert.equal(first.ok, true)
  assert.equal(second.ok, false)
  assert.match(second.message, /em andamento/)
})
