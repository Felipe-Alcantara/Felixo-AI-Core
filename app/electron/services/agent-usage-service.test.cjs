'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { esperarAte } = require('../../scripts/test-support/esperar-ate.cjs')
const { createStorageDatabase } = require('./storage/sqlite-database.cjs')
const { createAgentUsageRepository } = require('./storage/agent-usage-repository.cjs')
const {
  createIdentityFingerprint,
} = require('./agent-usage-model.cjs')
const {
  listAgentUsageSources,
} = require('./agent-usage-sources.cjs')
const {
  COMMAND_TIMEOUT_MS,
  LOGIN_TIMEOUT_MS,
  checkAccountAuth,
  collectProviderSnapshot,
  createAgentUsageService,
} = require('./agent-usage-service.cjs')

test(
  'agent usage service keeps two Codex accounts isolated and aggregates Claude',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-service-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const nowValue = { value: Date.parse('2026-08-28T12:00:00.000Z') }
    const catalog = listAgentUsageSources().map((source) => ({
      id: source.id,
      name: source.name,
      provider: source.provider,
      command: source.command,
      detected: true,
      version: 'test',
    }))
    const calls = []
    const alice = createIdentityFingerprint('codex', 'alice@example.com')
    const bob = createIdentityFingerprint('codex', 'bob@example.com')
    const claude = createIdentityFingerprint('claude', 'claude@example.com')

    repository.createAccount({
      id: 'codex-alice',
      providerId: 'codex',
      label: 'Codex Alice',
      identityKey: alice.identityKey,
      identityDisplay: alice.identityDisplay,
      identitySource: 'manual',
    })
    repository.createAccount({
      id: 'codex-bob',
      providerId: 'codex',
      label: 'Codex Bob',
      identityKey: bob.identityKey,
      identityDisplay: bob.identityDisplay,
      identitySource: 'manual',
    })
    repository.createAccount({
      id: 'claude-account',
      providerId: 'claude',
      label: 'Claude principal',
      identityKey: claude.identityKey,
      identityDisplay: claude.identityDisplay,
      identitySource: 'manual',
    })

    const service = createAgentUsageService({
      repository,
      // Sem stub, o probe leria o ~/.codex da máquina que roda o teste.
      probe: () => null,
      now: () => nowValue.value,
      listCatalog: async () => catalog,
      runCommand: async ({ command, args }) => {
        calls.push({ command, args })
        if (command === 'codex') {
          return {
            ok: true,
            stdout: [
              'Logged in using ChatGPT',
              'Account: alice@example.com',
              JSON.stringify({
                rate_limits: {
                  five_hour: { used_percentage: 0, resets_at: 1_800_000_000 },
                },
              }),
            ].join('\n'),
            stderr: '',
          }
        }

        return {
          ok: true,
          stdout: JSON.stringify({
            loggedIn: true,
            email: 'claude@example.com',
            rate_limits: {
              five_hour: { used_percentage: 25, resets_at: '2026-09-01T12:00:00Z' },
            },
          }),
          stderr: '',
        }
      },
      // A sessão do sistema só autentica como alice. Os resets bancados são
      // dela: não podem aparecer sob a conta do bob, cadastrada à mão.
      queryResetCredits: async () => ({
        ok: true,
        availableCount: 1,
        credits: [
          {
            id: 'credit-alice',
            title: 'Full reset (Weekly + 5 hr)',
            description: 'Reset da alice',
            status: 'available',
            grantedAt: '2026-08-20T00:00:00.000Z',
            expiresAt: '2026-09-20T00:00:00.000Z',
          },
        ],
      }),
    })

    try {
      const result = await service.refresh()
      assert.equal(result.ok, true)
      // Codex e Claude já tinham conta; Openia foi descoberto agora e entrou
      // na rodada com dois comandos (auth e `statusline`), e a Antigravity com
      // dois (`agy models`, o login, e `agy --version`, que aqui não traz uma
      // versão: o `agy usage` não roda). Gemini não consulta nada porque não
      // tem comando de auth no painel.
      assert.equal(calls.length, 6)
      const externalMetrics = service.getExternalOperationMetrics()
      assert.equal(externalMetrics.processesStarted, calls.length + 1)
      assert.equal(externalMetrics.providerRequestsStarted, 2)
      assert.equal(externalMetrics.inFlight, 0)
      service.resetExternalOperationMetrics()
      assert.equal(service.getExternalOperationMetrics().processesStarted, 0)
      assert.equal(service.getExternalOperationMetrics().providerRequestsStarted, 0)

      const accounts = new Map(result.accounts.map((account) => [account.id, account]))

      // A descoberta cria uma conta por CLI instalada e não duplica as que já
      // existiam — o Codex continua com as duas contas cadastradas na mão.
      assert.deepEqual(
        countAccountsByProvider(result.accounts),
        { codex: 2, claude: 1, gemini: 1, antigravity: 1, openia: 1 },
      )
      assert.equal(accounts.get('codex-alice').latestSample.status, 'current')
      assert.equal(accounts.get('codex-alice').latestSample.metrics[0].used, 0)
      assert.equal(accounts.get('codex-bob').latestSample, null, 'o bob não está em login nenhum: nada a dizer dele')
      assert.deepEqual(accounts.get('codex-bob').logins, [])
      assert.equal(accounts.get('claude-account').latestSample.status, 'current')
      assert.equal(accounts.get('claude-account').latestSample.metrics[0].used, 25)

      assert.equal(
        accounts.get('codex-alice').latestSample.metadata.statusDetails?.usageCredits
          ?.availableCount,
        1,
      )

      nowValue.value += 16 * 60 * 1000
      const stale = await service.list()
      const staleAlice = stale.accounts.find((account) => account.id === 'codex-alice')
      assert.equal(staleAlice.latestSample.status, 'stale')
      assert.equal(staleAlice.lastKnownSample.metrics[0].used, 0)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'agent usage service deduplicates simultaneous refreshes',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-dedupe-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    repository.createAccount({
      id: 'dedupe-account',
      providerId: 'codex',
      label: 'Codex',
    })
    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    let calls = 0
    const service = createAgentUsageService({
      repository,
      // Sem stub, o probe leria o ~/.codex da máquina que roda o teste.
      probe: () => null,
      listCatalog: async () => [],
      runCommand: async () => {
        calls += 1
        await gate
        return { ok: true, stdout: 'Logged in using ChatGPT', stderr: '' }
      },
    })

    try {
      const first = service.refresh()
      const second = service.refresh()
      await new Promise((resolve) => setImmediate(resolve))
      assert.equal(calls, 1)
      release()
      await Promise.all([first, second])
      assert.equal(calls, 1)
    } finally {
      release()
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'agent usage service keeps last known values when the CLI goes offline',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-offline-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const identity = createIdentityFingerprint('codex', 'offline@example.com')
    repository.createAccount({
      id: 'offline-account',
      providerId: 'codex',
      label: 'Codex offline',
      identityKey: identity.identityKey,
      identityDisplay: identity.identityDisplay,
    })

    let online = true
    const service = createAgentUsageService({
      repository,
      // Sem stub, o probe leria o ~/.codex da máquina que roda o teste.
      probe: () => null,
      listCatalog: async () => [],
      runCommand: async () =>
        online
          ? {
              ok: true,
              stdout: [
                'Logged in using ChatGPT',
                'Account: offline@example.com',
                JSON.stringify({
                  rate_limits: {
                    five_hour: { used_percentage: 12, resets_at: 1_800_000_000 },
                  },
                }),
              ].join('\n'),
              stderr: '',
            }
          : {
              ok: false,
              stdout: '',
              stderr: 'Authorization: Bearer sk-never-return-this',
            },
    })

    try {
      const first = await service.refresh()
      assert.equal(first.accounts[0].latestSample.status, 'current')
      assert.equal(first.accounts[0].lastKnownSample.metrics[0].used, 12)

      online = false
      const second = await service.refresh()
      assert.equal(second.accounts[0].latestSample.status, 'error')
      assert.equal(second.accounts[0].lastKnownSample.metrics[0].used, 12)
      assert.doesNotMatch(JSON.stringify(second), /sk-never-return-this/)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'duas linhas antigas sem identidade: o número do login do sistema fica numa só, e a que não guarda nada sai da lista',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-ambiguous-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    repository.createAccount({
      id: 'ambiguous-one',
      providerId: 'codex',
      label: 'Codex 1',
    })
    repository.createAccount({
      id: 'ambiguous-two',
      providerId: 'codex',
      label: 'Codex 2',
    })

    const service = createAgentUsageService({
      repository,
      // Sem stub, o probe leria o ~/.codex da máquina que roda o teste.
      probe: () => null,
      listCatalog: async () => [],
      runCommand: async () => ({
        ok: true,
        stdout: [
          'Logged in using ChatGPT',
          'Account: someone@example.com',
          JSON.stringify({ quota: { requests: { used: 1, limit: 3, remaining: 2 } } }),
        ].join('\n'),
        stderr: '',
      }),
    })

    try {
      const result = await service.refresh()
      assert.deepEqual(result.accounts.map((account) => account.id), ['ambiguous-one'])
      assert.equal(result.accounts[0].identityDisplay, 'someone@example.com')
      assert.equal(result.accounts[0].latestSample.metrics[0].used, 1)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'agent usage service keeps history isolated after the CLI account changes',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-switch-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const alice = createIdentityFingerprint('codex', 'switch-alice@example.com')
    const bob = createIdentityFingerprint('codex', 'switch-bob@example.com')
    repository.createAccount({
      id: 'switch-alice',
      providerId: 'codex',
      label: 'Alice',
      identityKey: alice.identityKey,
      identityDisplay: alice.identityDisplay,
    })
    repository.createAccount({
      id: 'switch-bob',
      providerId: 'codex',
      label: 'Bob',
      identityKey: bob.identityKey,
      identityDisplay: bob.identityDisplay,
    })

    let activeAccount = 'switch-alice@example.com'
    const service = createAgentUsageService({
      repository,
      // Sem stub, o probe leria o ~/.codex da máquina que roda o teste.
      probe: () => null,
      listCatalog: async () => [],
      runCommand: async () => ({
        ok: true,
        stdout: [
          'Logged in using ChatGPT',
          `Account: ${activeAccount}`,
          JSON.stringify({
            quota: { requests: { used: activeAccount.startsWith('switch-a') ? 2 : 7, limit: 10 } },
          }),
        ].join('\n'),
        stderr: '',
      }),
    })

    try {
      const first = await service.refresh()
      assert.equal(first.accounts.find((account) => account.id === 'switch-alice').latestSample.status, 'current')
      assert.equal(first.accounts.find((account) => account.id === 'switch-bob').latestSample, null)

      activeAccount = 'switch-bob@example.com'
      const second = await service.refresh()
      const accounts = new Map(second.accounts.map((account) => [account.id, account]))
      assert.equal(accounts.get('switch-alice').label, 'Alice')
      assert.deepEqual(accounts.get('switch-alice').logins, [], 'o login do sistema agora é do Bob')
      assert.equal(accounts.get('switch-bob').latestSample.status, 'current')
      assert.equal(accounts.get('switch-bob').latestSample.metrics[0].used, 7)
      assert.equal(accounts.get('switch-alice').lastKnownSample.metrics[0].used, 2)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'CLI sem sessão aparece como indisponível, não como erro',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-logout-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)

    repository.createAccount({
      id: 'openia-account',
      providerId: 'openia',
      label: 'Openia',
    })

    const service = createAgentUsageService({
      repository,
      probe: () => null,
      listCatalog: async () => [],
      runCommand: async ({ args }) =>
        args.includes('statusline')
          ? { ok: true, stdout: 'openia: sem chave', stderr: '' }
          : {
              ok: true,
              stdout: JSON.stringify({ configured: false, active: null, storedKeys: 0 }),
              stderr: '',
            },
    })

    try {
      const result = await service.refresh()
      const sample = result.accounts[0].latestSample

      // Não estar logado é ausência de dado, não falha: um selo de erro aqui
      // faria a pessoa procurar defeito onde só falta entrar na conta.
      assert.equal(sample.status, 'unavailable')
      assert.match(sample.errorMessage, /não há uma sessão autenticada/)
      assert.deepEqual(sample.metrics, [])
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'conta única fica com a métrica mesmo quando a CLI não publica identidade',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-anonima-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)

    repository.createAccount({
      id: 'openia-unica',
      providerId: 'openia',
      label: 'Openia',
    })

    const service = createAgentUsageService({
      repository,
      probe: () => null,
      listCatalog: async () => [],
      // O launcher lê a chave do ambiente: informa que está configurado, mas
      // não tem nome de conta para publicar.
      runCommand: async ({ args }) =>
        args.includes('statusline')
          ? {
              ok: true,
              stdout: 'OpenRouter  usado $0.4210  ·  resta $4.58  (de $5.00)',
              stderr: '',
            }
          : {
              ok: true,
              stdout: JSON.stringify({ configured: true, active: null, storedKeys: 0 }),
              stderr: '',
            },
    })

    try {
      const result = await service.refresh()
      const sample = result.accounts[0].latestSample

      assert.equal(sample.status, 'current')
      assert.equal(sample.metrics[0].used, 0.421)
      assert.equal(sample.metrics[0].limit, 5)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'conta gravada com identificador abreviado passa a mostrar o e-mail inteiro',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-display-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const identity = createIdentityFingerprint('claude', 'alice@example.com')

    // Como as contas nasciam antes: fingerprint certo, exibição abreviada.
    repository.createAccount({
      id: 'claude-antiga',
      providerId: 'claude',
      label: 'Claude',
      identityKey: identity.identityKey,
      identityDisplay: 'a***@example.com',
      identitySource: 'cli',
    })

    const service = createAgentUsageService({
      repository,
      probe: () => null,
      listCatalog: async () => [],
      runCommand: async () => ({
        ok: true,
        stdout: JSON.stringify({ loggedIn: true, email: 'alice@example.com' }),
        stderr: '',
      }),
    })

    try {
      const result = await service.refresh()

      assert.equal(result.accounts[0].identityDisplay, 'alice@example.com')
      // O fingerprint não muda: é a mesma conta, só o texto exibido mudou.
      assert.equal(result.accounts[0].identityKey, identity.identityKey)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'cada conta com login próprio mostra a quota da pasta dela',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-usage-perfis-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)

    // Duas contas com login próprio, cada uma com um número diferente.
    const perfis = [
      { id: 'conta-pessoal', providerId: 'codex', label: 'pessoal', probeOptions: { codexHome: '/perfis/pessoal' } },
      { id: 'conta-trabalho', providerId: 'codex', label: 'trabalho', probeOptions: { codexHome: '/perfis/trabalho' } },
    ]
    const porPasta = {
      '/perfis/pessoal': 11,
      '/perfis/trabalho': 77,
    }

    const service = createAgentUsageService({
      repository,
      listCatalog: async () => [],
      listProfiles: () => perfis,
      probe: (_id, options) => {
        const usado = porPasta[options?.codexHome]

        if (usado === undefined) {
          return null
        }

        return {
          ok: true,
          collectedAt: '2026-08-30T00:00:00.000Z',
          metrics: [
            {
              key: 'primary',
              label: 'Últimas 5 h',
              used: usado,
              limit: 100,
              remaining: 100 - usado,
              unit: '%',
              precision: 'reported',
              resetAt: null,
            },
          ],
          identity: null,
          plan: 'plus',
          message: null,
        }
      },
      runCommand: async () => ({ ok: true, stdout: 'Logged in using ChatGPT', stderr: '' }),
    })

    try {
      const resultado = await service.refresh()
      const porConta = new Map(resultado.accounts.map((c) => [c.id, c]))

      // O número de cada linha vem da pasta daquela conta — sem adivinhar
      // identidade, porque a origem da amostra já diz de quem ela é.
      assert.equal(porConta.get('conta-pessoal').latestSample.metrics[0].used, 11)
      assert.equal(porConta.get('conta-trabalho').latestSample.metrics[0].used, 77)
      assert.equal(porConta.get('conta-pessoal').label, 'pessoal')

      // A linha do login do sistema não pode virar "identidade ambígua" só
      // porque existem contas de perfil sem identidade ao lado dela.
      const doSistema = resultado.accounts.find(
        (c) => c.providerId === 'codex' && !c.id.startsWith('conta-'),
      )
      assert.notEqual(doSistema?.latestSample?.status, 'error')
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'consulta o /status ao vivo e conserva os detalhes em cada perfil Claude',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-usage-claude-live-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const perfis = [
      {
        id: 'claude-pessoal',
        providerId: 'claude',
        label: 'Claude pessoal',
        profileEnv: { CLAUDE_CONFIG_DIR: '/perfis/pessoal' },
      },
      {
        id: 'claude-trabalho',
        providerId: 'claude',
        label: 'Claude trabalho',
        profileEnv: { CLAUDE_CONFIG_DIR: '/perfis/trabalho' },
      },
    ]
    const liveCalls = []
    const clock = {
      value: Date.parse('2026-08-30T19:00:00.000Z'),
    }
    const liveTimestamp = () => new Date(clock.value).toISOString()

    const service = createAgentUsageService({
      repository,
      now: () => clock.value,
      probe: () => null,
      listCatalog: async () => [
        {
          id: 'claude',
          name: 'Claude Code CLI',
          provider: 'Anthropic',
          command: 'claude',
          detected: true,
          version: '2.1.251',
        },
      ],
      listProfiles: () => perfis,
      runCommand: async ({ env }) => ({
        ok: true,
        stdout: JSON.stringify({
          loggedIn: true,
          email: env.CLAUDE_CONFIG_DIR.endsWith('pessoal')
            ? 'pessoal@example.com'
            : 'trabalho@example.com',
          subscriptionType: 'pro',
        }),
        stderr: '',
      }),
      queryLiveUsage: async ({ env }) => {
        const pessoal = env.CLAUDE_CONFIG_DIR.endsWith('pessoal')
        liveCalls.push(env.CLAUDE_CONFIG_DIR)
        return {
          ok: true,
          collectedAt: liveTimestamp(),
          measuredAt: liveTimestamp(),
          metrics: [
            {
              key: 'rate_limits.seven_day',
              label: 'Janela de 7 dias',
              used: pessoal ? 31 : 88,
              limit: 100,
              remaining: pessoal ? 69 : 12,
              unit: '%',
              precision: 'percentage',
              resetAt: '2026-09-02T05:00:00.000Z',
            },
          ],
          details: {
            status: {
              email: pessoal ? 'pessoal@example.com' : 'trabalho@example.com',
              model: 'sonnet (claude-sonnet-5)',
            },
            usage: {
              currentWeek: {
                used: pessoal ? 31 : 88,
                resetAt: '2026-09-02T05:00:00.000Z',
              },
              lines: [pessoal ? 'perfil pessoal' : 'perfil trabalho'],
            },
          },
          message: null,
        }
      },
    })

    try {
      const result = await service.refresh()
      const accounts = new Map(result.accounts.map((account) => [account.id, account]))

      assert.deepEqual(liveCalls.sort(), ['/perfis/pessoal', '/perfis/trabalho'])
      assert.equal(accounts.get('claude-pessoal').latestSample.status, 'current')
      assert.equal(accounts.get('claude-pessoal').latestSample.metrics[0].used, 31)
      assert.equal(accounts.get('claude-trabalho').latestSample.metrics[0].used, 88)
      assert.equal(
        accounts.get('claude-pessoal').latestSample.metadata.statusDetails.status.email,
        'pessoal@example.com',
      )
      assert.equal(
        accounts.get('claude-trabalho').latestSample.metadata.statusDetails.usage.currentWeek.used,
        88,
      )

      // A leitura ao vivo é atual no momento controlado da coleta; o mesmo
      // sample precisa envelhecer quando o relógio avança além da janela.
      clock.value += 16 * 60 * 1000
      const staleResult = await service.list()
      const staleAccounts = new Map(
        staleResult.accounts.map((account) => [account.id, account]),
      )

      assert.equal(staleAccounts.get('claude-pessoal').latestSample.status, 'stale')
      assert.equal(staleAccounts.get('claude-trabalho').latestSample.status, 'stale')
      assert.equal(staleAccounts.get('claude-pessoal').lastKnownSample.metrics[0].used, 31)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'consulta ao vivo cada provider que declara uma fonte, não só o Claude',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-usage-all-live-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const liveCalls = []
    const failures = []

    for (const [id, providerId, label] of [
      ['codex-live', 'codex', 'Codex ao vivo'],
      ['claude-live', 'claude', 'Claude ao vivo'],
      ['openia-live', 'openia', 'Openia ao vivo'],
    ]) {
      repository.createAccount({ id, providerId, label })
    }

    const service = createAgentUsageService({
      repository,
      now: () => Date.parse('2026-09-11T12:00:00.000Z'),
      probe: () => null,
      listCatalog: async () => [
        { id: 'codex', name: 'Codex CLI', provider: 'OpenAI', command: 'codex', detected: true },
        { id: 'claude', name: 'Claude Code CLI', provider: 'Anthropic', command: 'claude', detected: true },
        { id: 'openia', name: 'Openia', provider: 'OpenRouter', command: 'openia', detected: true },
      ],
      runCommand: async ({ command, args }) => {
        if (command === 'openia' && args.includes('statusline')) {
          return {
            ok: true,
            stdout: 'OpenRouter  usado $1.25  ·  resta $3.75  (de $5.00)',
            stderr: '',
          }
        }

        if (command === 'openia') {
          return { ok: true, stdout: JSON.stringify({ configured: true, active: 'principal' }), stderr: '' }
        }

        if (command === 'claude') {
          return { ok: true, stdout: JSON.stringify({ loggedIn: true, email: 'claude@example.com' }), stderr: '' }
        }

        return { ok: true, stdout: 'Logged in using ChatGPT', stderr: '' }
      },
      queryLiveUsage: {
        'codex-rate-limits': async () => {
          liveCalls.push('codex')
          return {
            ok: true,
            collectedAt: '2026-09-11T12:00:00.000Z',
            measuredAt: '2026-09-11T12:00:00.000Z',
            metrics: [
              {
                key: 'rate_limits.primary',
                label: 'Últimas 5 h',
                used: 12,
                limit: 100,
                remaining: 88,
                unit: '%',
                precision: 'reported',
                resetAt: '2026-09-11T17:00:00.000Z',
              },
            ],
            details: { usageCredits: { availableCount: 1, credits: [] } },
            message: null,
          }
        },
        'claude-status': async () => {
          liveCalls.push('claude')
          return {
            ok: true,
            collectedAt: '2026-09-11T12:00:00.000Z',
            measuredAt: '2026-09-11T12:00:00.000Z',
            metrics: [
              {
                key: 'rate_limits.seven_day',
                label: 'Janela de 7 dias',
                used: 21,
                limit: 100,
                remaining: 79,
                unit: '%',
                precision: 'reported',
                resetAt: '2026-09-18T12:00:00.000Z',
              },
            ],
            details: null,
            message: null,
          }
        },
      },
      onLiveQueryFailure: (failure) => failures.push(failure),
    })

    try {
      const result = await service.refresh()
      const accounts = new Map(result.accounts.map((account) => [account.id, account]))

      assert.deepEqual(liveCalls.sort(), ['claude', 'codex'])
      assert.deepEqual(failures, [])
      assert.equal(accounts.get('codex-live').latestSample.status, 'current')
      assert.equal(accounts.get('codex-live').latestSample.sourceKind, 'live-query')
      assert.equal(accounts.get('codex-live').latestSample.metrics[0].used, 12)
      assert.equal(accounts.get('claude-live').latestSample.status, 'current')
      assert.equal(accounts.get('claude-live').latestSample.sourceKind, 'live-query')
      assert.equal(accounts.get('claude-live').latestSample.metrics[0].used, 21)
      assert.equal(accounts.get('openia-live').latestSample.status, 'current')
      assert.equal(accounts.get('openia-live').latestSample.sourceKind, 'live-query')
      assert.equal(accounts.get('openia-live').latestSample.metrics[0].remaining, 3.75)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'falha de consulta ao vivo do Openia também chega ao observador genérico',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-usage-openia-live-fail-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const failures = []
    repository.createAccount({ id: 'openia-live-fail', providerId: 'openia', label: 'Openia' })

    const service = createAgentUsageService({
      repository,
      probe: () => null,
      listCatalog: async () => [
        { id: 'openia', name: 'Openia', provider: 'OpenRouter', command: 'openia', detected: true },
      ],
      runCommand: async ({ args }) => {
        if (args.includes('statusline')) {
          return {
            ok: false,
            stdout: '',
            stderr: 'HTTP 429 rate limit; Retry-After: 27m; token=private-value',
          }
        }
        return { ok: true, stdout: JSON.stringify({ configured: true }), stderr: '' }
      },
      onLiveQueryFailure: (failure) => failures.push(failure),
    })

    try {
      const result = await service.refresh()
      const account = result.accounts.find((item) => item.id === 'openia-live-fail')

      assert.equal(failures.length, 1)
      assert.equal(failures[0].providerId, 'openia')
      assert.equal(failures[0].targetAccountId, 'openia-live-fail')
      assert.match(failures[0].message, /Openia/)
      assert.equal(account.latestSample.status, 'error')
      assert.equal(account.latestSample.metadata.rateLimited, true)
      assert.equal(account.latestSample.metadata.retryAfterMs, 27 * 60_000)
      assert.equal(JSON.stringify(account.latestSample).includes('private-value'), false)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'consulta ao vivo falhando aciona onLiveQueryFailure com a mensagem, sem derrubar a coleta',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    // Task Limites — corrigir inconsistência do Claude no monitor de limites
    // (mais comum no Mac): o sintoma "às vezes falha, sem motivo aparente"
    // não deixava rastro nenhum. Este teste trava que uma falha da consulta
    // ao vivo sempre soa o observador — é o que vira log de QA em produção.
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-usage-claude-live-fail-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const falhas = []

    const service = createAgentUsageService({
      repository,
      now: () => Date.parse('2026-09-11T12:00:00.000Z'),
      probe: () => null,
      listCatalog: async () => [
        {
          id: 'claude',
          name: 'Claude Code CLI',
          provider: 'Anthropic',
          command: 'claude',
          detected: true,
          version: '2.1.251',
        },
      ],
      listProfiles: () => [
        {
          id: 'claude-pessoal',
          providerId: 'claude',
          label: 'Claude pessoal',
          profileEnv: { CLAUDE_CONFIG_DIR: '/perfis/pessoal' },
        },
      ],
      runCommand: async () => ({
        ok: true,
        stdout: JSON.stringify({ loggedIn: true, email: 'pessoal@example.com', subscriptionType: 'pro' }),
        stderr: '',
      }),
      queryLiveUsage: async () => ({
        ok: false,
        collectedAt: null,
        measuredAt: null,
        metrics: [],
        details: null,
        message: 'A consulta ao /status do Claude excedeu o tempo limite.',
      }),
      onLiveQueryFailure: (info) => falhas.push(info),
    })

    try {
      const result = await service.refresh()
      const conta = result.accounts.find((account) => account.id === 'claude-pessoal')

      // A rodada consulta o provider 'claude' duas vezes — uma pra conta do
      // sistema (sem `targetAccountId`) e uma pra conta de perfil — e as duas
      // usam a consulta ao vivo, então as duas disparam o observador.
      assert.equal(falhas.length, 2)
      const doPerfil = falhas.find((falha) => falha.targetAccountId === 'claude-pessoal')
      assert.ok(doPerfil, 'esperava uma falha registrada pra conta de perfil')
      assert.equal(doPerfil.providerId, 'claude')
      assert.equal(doPerfil.message, 'A consulta ao /status do Claude excedeu o tempo limite.')
      assert.equal(typeof doPerfil.platform, 'string')

      // A falha do observador de log nunca pode ser confundida com a falha
      // da coleta em si: a conta continua reportando o estado real (erro),
      // não vira exceção não tratada.
      assert.equal(conta?.latestSample?.status, 'error')
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'onLiveQueryFailure quebrando não derruba a coleta',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-usage-claude-live-fail-observer-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)

    const service = createAgentUsageService({
      repository,
      now: () => Date.parse('2026-09-11T12:00:00.000Z'),
      probe: () => null,
      listCatalog: async () => [
        {
          id: 'claude',
          name: 'Claude Code CLI',
          provider: 'Anthropic',
          command: 'claude',
          detected: true,
          version: '2.1.251',
        },
      ],
      listProfiles: () => [
        {
          id: 'claude-pessoal',
          providerId: 'claude',
          label: 'Claude pessoal',
          profileEnv: { CLAUDE_CONFIG_DIR: '/perfis/pessoal' },
        },
      ],
      runCommand: async () => ({
        ok: true,
        stdout: JSON.stringify({ loggedIn: true, email: 'pessoal@example.com', subscriptionType: 'pro' }),
        stderr: '',
      }),
      queryLiveUsage: async () => ({
        ok: false,
        collectedAt: null,
        measuredAt: null,
        metrics: [],
        details: null,
        message: 'falha simulada',
      }),
      onLiveQueryFailure: () => {
        throw new Error('logger quebrado')
      },
    })

    try {
      const result = await service.refresh()
      const conta = result.accounts.find((account) => account.id === 'claude-pessoal')
      assert.equal(conta?.latestSample?.status, 'error')
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'consulta os resets bancados só para a fonte declarada e os preserva nos detalhes seguros',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-usage-reset-credits-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const resetCalls = []

    repository.createAccount({
      id: 'codex-reset-account',
      providerId: 'codex',
      label: 'Codex com reset',
    })

    const service = createAgentUsageService({
      repository,
      now: () => Date.parse('2026-09-11T12:00:00.000Z'),
      probe: () => null,
      listCatalog: async () => [
        {
          id: 'codex',
          name: 'Codex CLI',
          provider: 'OpenAI',
          command: 'codex',
          detected: true,
          version: '0.154.0',
        },
      ],
      runCommand: async () => ({
        ok: true,
        stdout: 'Logged in using ChatGPT',
        stderr: '',
      }),
      queryResetCredits: async (options) => {
        resetCalls.push(options)
        return {
          ok: true,
          availableCount: 2,
          credits: [
            {
              id: 'credit-1',
              title: 'Full reset (Weekly + 5 hr)',
              description: 'Crédito de teste',
              status: 'available',
              grantedAt: '2026-09-11T10:00:00.000Z',
              expiresAt: '2026-10-11T10:00:00.000Z',
            },
          ],
        }
      },
    })

    try {
      const result = await service.refresh()
      const sample = result.accounts[0].latestSample

      assert.equal(resetCalls.length, 1)
      assert.equal(resetCalls[0].timeoutMs, 30_000)
      assert.equal(sample.metadata.statusDetails.usageCredits.availableCount, 2)
      assert.equal(
        sample.metadata.statusDetails.usageCredits.credits[0].title,
        'Full reset (Weekly + 5 hr)',
      )
      assert.equal(sample.status, 'unavailable')
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'usa o reset da conta correta e relê a quantidade depois do consumo',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-usage-consume-reset-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const resetReads = []
    const consumeCalls = []

    repository.createAccount({
      id: 'codex-consume-account',
      providerId: 'codex',
      label: 'Codex principal',
    })

    const service = createAgentUsageService({
      repository,
      now: () => Date.parse('2026-09-11T12:00:00.000Z'),
      probe: () => null,
      listCatalog: async () => [
        {
          id: 'codex',
          name: 'Codex CLI',
          provider: 'OpenAI',
          command: 'codex',
          detected: true,
          version: '0.154.0',
        },
      ],
      runCommand: async () => ({
        ok: true,
        stdout: 'Logged in using ChatGPT',
        stderr: '',
      }),
      queryResetCredits: async () => {
        resetReads.push(true)
        return resetReads.length === 1
          ? {
              ok: true,
              availableCount: 1,
              credits: [
                {
                  id: 'credit-for-principal',
                  status: 'available',
                  title: 'Full reset',
                  grantedAt: '2026-09-11T10:00:00.000Z',
                  expiresAt: '2026-10-11T10:00:00.000Z',
                },
              ],
            }
          : { ok: true, availableCount: 0, credits: [] }
      },
      consumeResetCreditQuery: async (options) => {
        consumeCalls.push(options)
        return {
          ok: true,
          consumed: true,
          outcome: 'reset',
          message: 'Reset aplicado com sucesso.',
        }
      },
    })

    try {
      await service.refresh()
      const result = await service.consumeResetCredit({
        accountId: 'codex-consume-account',
        creditId: 'credit-for-principal',
      })

      assert.equal(result.ok, true)
      assert.equal(result.consumed, true)
      assert.equal(consumeCalls.length, 1)
      assert.deepEqual(consumeCalls[0], {
        env: {},
        creditId: 'credit-for-principal',
        timeoutMs: 30_000,
      })
      assert.equal(
        result.dashboard.accounts[0].latestSample.metadata.statusDetails.usageCredits.availableCount,
        0,
      )
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

function countAccountsByProvider(accounts) {
  return accounts.reduce((total, account) => {
    total[account.providerId] = (total[account.providerId] ?? 0) + 1
    return total
  }, {})
}

function hasNodeSqlite() {
  try {
    require('node:sqlite')
    return true
  } catch {
    return false
  }
}

test('login da conta com perfil é conferido sem a chave de API herdada; o login do sistema fica igual', async (t) => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'sentinela-openai-do-ambiente'
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previous
  })
  const authEnvs = []
  const runCommand = async ({ args, env }) => {
    if (args[0] === 'login') authEnvs.push(env)
    return { ok: true, stdout: 'Logged in using ChatGPT', stderr: '' }
  }
  const common = {
    providerId: 'codex',
    runCommand,
    now: () => Date.parse('2026-09-28T12:00:00.000Z'),
    probe: () => null,
    queryLiveUsage: async () => ({ ok: false, message: 'sem consulta ao vivo no teste' }),
  }

  const perfil = await collectProviderSnapshot({
    ...common,
    profileEnv: { CODEX_HOME: '/perfis/codex-pessoal' },
    targetAccountId: 'codex-pessoal',
  })
  await collectProviderSnapshot(common)

  assert.equal(perfil.auth.authStatus, 'logged_in')
  assert.equal(authEnvs[0].CODEX_HOME, '/perfis/codex-pessoal')
  assert.equal(authEnvs[0].OPENAI_API_KEY, undefined)
  assert.equal(authEnvs[1].OPENAI_API_KEY, 'sentinela-openai-do-ambiente')
})

test('checagem de uma conta com perfil não herda as credenciais do app; a do login do sistema herda', async () => {
  // Antes: createCommandEnv juntava process.env inteiro, e o `claude auth
  // status` de uma conta com perfil lia a chave de API (ou o Bedrock) do app.
  const herdadas = { ANTHROPIC_API_KEY: 'sk-ant-herdada', CLAUDE_CODE_USE_BEDROCK: '1' }
  const anteriores = Object.fromEntries(Object.keys(herdadas).map((nome) => [nome, process.env[nome]]))
  Object.assign(process.env, herdadas)
  try {
    const ambientes = []
    const runCommand = async ({ env }) => {
      ambientes.push(env)
      return { ok: true, stdout: JSON.stringify({ loggedIn: true }), stderr: '' }
    }
    const base = { providerId: 'claude', runCommand, now: () => 0, probe: () => null }

    await collectProviderSnapshot({ ...base, profileEnv: { CLAUDE_CONFIG_DIR: '/perfis/pessoal' } })
    await collectProviderSnapshot({ ...base, profileEnv: {} })

    const [perfil, sistema] = ambientes
    assert.equal(perfil.CLAUDE_CONFIG_DIR, '/perfis/pessoal')
    assert.equal(Object.hasOwn(perfil, 'ANTHROPIC_API_KEY'), false)
    assert.equal(Object.hasOwn(perfil, 'CLAUDE_CODE_USE_BEDROCK'), false)
    assert.equal(sistema.ANTHROPIC_API_KEY, 'sk-ant-herdada', 'o login do sistema continua intacto')
    assert.equal(sistema.CLAUDE_CODE_USE_BEDROCK, '1')
  } finally {
    for (const [nome, valor] of Object.entries(anteriores)) {
      if (valor === undefined) delete process.env[nome]
      else process.env[nome] = valor
    }
  }
})

/**
 * Serviço com uma conta do Claude cuja consulta ao vivo é controlada pelo
 * teste. Reproduz a task "reconectar o monitor quando o Claude dessincroniza":
 * uma consulta que nunca resolve prendia `refreshPromise` até o app morrer.
 */
function criarServicoComConsultaControlada({ queryLiveUsage, refreshDeadlineMs, onLiveQueryFailure = null }) {
  const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-reconectar-'))
  const database = createStorageDatabase({ databaseDir })
  const repository = createAgentUsageRepository(database)
  repository.createAccount({ id: 'claude-sistema', providerId: 'claude', label: 'Claude' })
  const service = createAgentUsageService({
    repository,
    probe: () => null,
    listCatalog: async () => [
      { id: 'claude', name: 'Claude Code CLI', provider: 'Anthropic', command: 'claude', detected: true, version: '2.1.285' },
    ],
    runCommand: async () => ({
      ok: true,
      stdout: JSON.stringify({ loggedIn: true, email: 'pessoa@example.com', subscriptionType: 'max' }),
      stderr: '',
    }),
    queryLiveUsage,
    refreshDeadlineMs,
    onLiveQueryFailure,
  })
  return {
    service,
    repository,
    limpar: () => {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    },
  }
}

const consultaOk = () => ({
  ok: true,
  collectedAt: new Date().toISOString(),
  measuredAt: new Date().toISOString(),
  metrics: [{ key: 'rate_limits.seven_day', label: 'Janela de 7 dias', used: 40, limit: 100, remaining: 60, unit: '%', precision: 'percentage', resetAt: null }],
  details: null,
})

test(
  'consulta ao vivo que nunca responde não prende o Atualizar: a rodada estoura o teto e cancela a consulta',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    let sinalRecebido = null
    const falhasObservadas = []
    const { service, repository, limpar } = criarServicoComConsultaControlada({
      refreshDeadlineMs: 200,
      // O observador é o que grava no QA Logger persistido em disco: a falha
      // precisa sobreviver ao restart que antes era a única saída.
      onLiveQueryFailure: (falha) => falhasObservadas.push(falha),
      queryLiveUsage: ({ signal }) => {
        sinalRecebido = signal
        return new Promise(() => {})
      },
    })
    try {
      const inicio = Date.now()
      const dashboard = await service.refresh()
      assert.ok(Date.now() - inicio < 2_000, 'a rodada travada deveria sair pelo teto')
      assert.equal(dashboard.ok, true)
      assert.equal(sinalRecebido?.aborted, true, 'a consulta travada deveria receber o cancelamento')
      const amostra = repository.getLatestSample('claude-sistema')
      assert.equal(amostra.status, 'error')
      assert.match(amostra.errorMessage, /não respondeu/)
      assert.equal(falhasObservadas.length, 1)
      assert.match(falhasObservadas[0].message, /não respondeu em 0 s|não respondeu/)
    } finally {
      limpar()
    }
  },
)

test(
  'Reconectar abandona a rodada travada e refaz do zero, sem reiniciar o app',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    let chamadas = 0
    const { service, repository, limpar } = criarServicoComConsultaControlada({
      // Teto alto: quem destrava aqui é o Reconectar, não o tempo.
      refreshDeadlineMs: 60_000,
      queryLiveUsage: () => {
        chamadas += 1
        return chamadas === 1 ? new Promise(() => {}) : Promise.resolve(consultaOk())
      },
    })
    try {
      const travada = service.refresh()
      // Reconectar antes de a primeira consulta começar entregaria a ele a
      // promessa que nunca resolve: o teste ficaria preso.
      await esperarAte(() => chamadas === 1, 'a primeira consulta começou')
      const dashboard = await service.reconnect()
      assert.equal(dashboard.ok, true)
      assert.equal(chamadas, 2)
      const amostra = repository.getLatestSample('claude-sistema')
      assert.equal(amostra.status === 'error', false)
      assert.equal(amostra.metrics[0].remaining, 60)
      // A rodada abandonada também termina, e não sobrescreve a nova.
      await travada
      assert.equal(repository.getLatestSample('claude-sistema').metrics[0].remaining, 60)
    } finally {
      limpar()
    }
  },
)

test(
  'catálogo de CLIs lido há menos de 5 min vale para o list(); a coleta (refresh) sempre lê de novo',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    // O catálogo roda o `--version` de cada CLI: ~3 s medidos em 15/10/2026,
    // pagos a cada abertura do painel mesmo quando a coleta recente é
    // reaproveitada (decisão do Felipe: reaproveitar por 5 min).
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-catalogo-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const nowValue = { value: Date.parse('2026-10-15T14:00:00.000Z') }
    const catalog = listAgentUsageSources().map((source) => ({
      id: source.id,
      name: source.name,
      provider: source.provider,
      command: source.command,
      detected: true,
      version: 'test',
    }))
    let leituras = 0
    const service = createAgentUsageService({
      repository,
      probe: () => null,
      now: () => nowValue.value,
      listCatalog: async () => {
        leituras += 1
        return catalog
      },
      runCommand: async () => ({ ok: false, stdout: '', stderr: '' }),
      queryLiveUsage: {},
    })

    try {
      await service.list()
      assert.equal(leituras, 1)
      await service.list()
      assert.equal(leituras, 1, 'a segunda abertura reaproveita o catálogo')

      nowValue.value += 5 * 60_000 - 1
      await service.list()
      assert.equal(leituras, 1, 'ainda dentro dos 5 min')

      nowValue.value += 1
      await service.list()
      assert.equal(leituras, 2, 'com 5 min o catálogo é lido de novo')
      await new Promise((resolve) => setImmediate(resolve))

      await service.refresh()
      assert.equal(leituras, 3, 'o Atualizar sempre lê o catálogo de novo')
      await service.list()
      assert.equal(leituras, 3, 'e o list() seguinte usa o catálogo da coleta')
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'leituras repetidas da status line confirmam a última amostra em vez de gravar outra, e o measuredAt avança',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    // Medido em 15/10/2026: 96% das amostras do Claude repetiam a anterior, porque o script grava um
    // `measuredAt` novo a cada execução e a comparação exigia o mesmo horário.
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-confirm-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const catalog = listAgentUsageSources().map((source) => ({
      id: source.id,
      name: source.name,
      provider: source.provider,
      command: source.command,
      detected: true,
      version: 'test',
    }))
    repository.createAccount({ id: 'claude-account', providerId: 'claude', label: 'Claude' })
    const metric = (used) => ({
      key: 'five_hour',
      label: 'Janela de 5 horas',
      used,
      limit: 100,
      remaining: 100 - used,
      unit: '%',
      precision: 'percentage',
      resetAt: null,
    })
    let reading = { metrics: [metric(40)], identity: null, collectedAt: '2026-11-11T12:00:00.000Z' }
    const service = createAgentUsageService({
      repository,
      probe: (name) => (name === 'claude-statusline' ? reading : null),
      now: () => Date.parse('2026-11-11T12:10:00.000Z'),
      listCatalog: async () => catalog,
      runCommand: async () => ({ ok: false, stdout: '', stderr: '' }),
    })
    const rows = () => repository.listSamples('claude-account', { limit: 200 })

    try {
      assert.deepEqual(await service.refreshLocal('claude'), { ok: true, kind: 'sample', accountId: 'claude-account', relinked: false })

      for (let index = 1; index <= 50; index += 1) {
        reading = { ...reading, collectedAt: new Date(Date.parse('2026-11-11T12:00:00.000Z') + index * 1_000).toISOString() }
        assert.deepEqual(await service.refreshLocal('claude'), { ok: true, kind: 'confirmed', accountId: 'claude-account' })
      }
      // O mesmo arquivo relido sem medição nova não faz nada.
      assert.equal(await service.refreshLocal('claude'), null)

      assert.equal(rows().length, 1)
      assert.equal(repository.getLatestSample('claude-account').metadata.measuredAt, '2026-11-11T12:00:50.000Z')
      const described = await service.describeAccount('claude-account')
      assert.equal(described.id, 'claude-account')
      assert.equal(described.latestSample.metadata.measuredAt, '2026-11-11T12:00:50.000Z')
      assert.equal(described.latestSample.status, 'current')

      reading = { ...reading, metrics: [metric(41)], collectedAt: '2026-11-11T12:01:00.000Z' }
      assert.deepEqual(await service.refreshLocal('claude'), { ok: true, kind: 'sample', accountId: 'claude-account', relinked: false })
      assert.equal(rows().length, 2)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'leitura por terminal grava na conta do terminal, mesmo com duas contas do Claude, e ignora leitura mais velha',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-terminal-'))
    const database = createStorageDatabase({ databaseDir })
    const repository = createAgentUsageRepository(database)
    const catalog = listAgentUsageSources().map((source) => ({
      id: source.id,
      name: source.name,
      provider: source.provider,
      command: source.command,
      detected: true,
      version: 'test',
    }))
    repository.createAccount({ id: 'claude-a', providerId: 'claude', label: 'A' })
    repository.createAccount({ id: 'claude-b', providerId: 'claude', label: 'B' })
    const metric = (used) => ({
      key: 'five_hour',
      label: 'Janela de 5 horas',
      used,
      limit: 100,
      remaining: 100 - used,
      unit: '%',
      precision: 'percentage',
      resetAt: null,
    })
    const reading = (used, collectedAt) => ({ ok: true, metrics: [metric(used)], identity: null, collectedAt })
    const service = createAgentUsageService({
      repository,
      probe: () => null,
      now: () => Date.parse('2026-11-17T12:10:00.000Z'),
      listCatalog: async () => catalog,
      runCommand: async () => ({ ok: false, stdout: '', stderr: '' }),
    })

    try {
      assert.deepEqual(
        await service.refreshLocal('claude', { accountId: 'claude-b', reading: reading(30, '2026-11-17T12:00:00.000Z') }),
        { ok: true, kind: 'sample', accountId: 'claude-b', relinked: false },
      )
      assert.equal(repository.getLatestSample('claude-a'), null)
      assert.equal(repository.getLatestSample('claude-b').metrics[0].used, 30)

      // Terminal parado que acorda com medição mais velha não regrava a conta.
      assert.equal(
        await service.refreshLocal('claude', { accountId: 'claude-b', reading: reading(10, '2026-11-17T11:00:00.000Z') }),
        null,
      )
      assert.equal(repository.getLatestSample('claude-b').metrics[0].used, 30)

      // Conta de outro provider ou desconhecida não recebe a leitura.
      assert.equal(await service.refreshLocal('claude', { accountId: 'nao-existe', reading: reading(5, '2026-11-17T12:05:00.000Z') }), null)
      // Sem conta no terminal (login do sistema) e com duas contas: sem dono, como antes.
      assert.equal(await service.refreshLocal('claude', { accountId: null, reading: reading(5, '2026-11-17T12:05:00.000Z') }), null)

      // A única conta tem login próprio: a leitura do login do sistema não é dela.
      const comPerfil = createAgentUsageService({
        repository: { ...repository, listAccounts: () => repository.listAccounts().filter((account) => account.id === 'claude-b') },
        listProfiles: () => [{ id: 'claude-b', providerId: 'claude' }],
        probe: () => null,
        now: () => Date.parse('2026-11-17T12:10:00.000Z'),
        listCatalog: async () => catalog,
        runCommand: async () => ({ ok: false, stdout: '', stderr: '' }),
      })
      assert.equal(await comPerfil.refreshLocal('claude', { accountId: null, reading: reading(7, '2026-11-17T12:06:00.000Z') }), null)
      assert.equal(repository.getLatestSample('claude-b').metrics[0].used, 30)
    } finally {
      database.close()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'Antigravity: a quota vem do `agy usage` só na CLI que o tem, e só os números chegam ao banco',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const usage = JSON.stringify({
      email: 'pessoa@example.com',
      status: 'SUCCESS',
      response: 'TEXTO-LIVRE-DA-CLI',
      command: { name: 'usage', data: { description: 'TEXTO-LIVRE-DA-CLI', groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.8 }] }] } },
    })

    // Antes da 1.5.22 "usage" poderia virar mensagem ao modelo: o comando nem é chamado.
    for (const [version, comandos, status, restam] of [
      ['1.5.21', ['models', '--version'], 'unavailable', []],
      ['1.5.22', ['models', '--version', 'usage --json'], 'current', [80]],
    ]) {
      const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-usage-agy-'))
      const database = createStorageDatabase({ databaseDir })
      const calls = []
      const service = createAgentUsageService({
        repository: createAgentUsageRepository(database),
        probe: () => null,
        listCatalog: async () => [{ id: 'antigravity', name: 'Antigravity CLI', command: 'agy', detected: true, version }],
        runCommand: async ({ args }) => {
          calls.push(args.join(' '))
          if (args[0] === '--version') return { ok: true, stdout: `${version}\n`, stderr: '' }
          if (args[0] === 'usage') return { ok: true, stdout: usage, stderr: '' }
          return { ok: true, stdout: 'gemini-3.8-flash-high\tGemini 3.8 Flash (High)', stderr: '' }
        },
      })
      try {
        const [account] = (await service.refresh()).accounts
        assert.deepEqual(calls, comandos)
        assert.equal(account.latestSample.status, status)
        assert.deepEqual(account.latestSample.metrics.map((metric) => metric.remaining), restam)
        if (status === 'unavailable') assert.match(account.latestSample.errorMessage, /1\.5\.22.*agy update/)
        const gravado = JSON.stringify(database.connection.prepare('SELECT * FROM agent_usage_samples').all())
        assert.doesNotMatch(gravado, /pessoa@example|TEXTO-LIVRE-DA-CLI/)
      } finally {
        database.close()
        fs.rmSync(databaseDir, { recursive: true, force: true })
      }
    }
  },
)

test(
  'a consulta ao vivo do Claude tem prazo próprio: o /usage lê o histórico local antes de responder',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    let prazo = null
    const { service, limpar } = criarServicoComConsultaControlada({
      queryLiveUsage: async ({ timeoutMs }) => {
        prazo = timeoutMs
        return { ok: false, message: 'sem consulta ao vivo no teste' }
      },
    })
    try {
      await service.refresh()
      // Medido em 22/12/2026: até 59 s com 3,8 GB de histórico, e menos que os 90 s da rodada.
      assert.equal(prazo, 75_000)
    } finally {
      limpar()
    }
  },
)

test('o login tem prazo mais curto que a consulta ao vivo; a Antigravity usa o da própria fonte', async () => {
  // Medido em 13/11/2026: `agy models` passou dos 30 s com o painel consultando
  // as outras CLIs ao mesmo tempo, e a amostra virou erro de tempo esgotado.
  const prazos = {}
  const runCommand = async (request) => {
    prazos[request.command] = request.timeoutMs
    return { ok: true, stdout: 'gemini-3.8-flash-high\tGemini 3.8 Flash (High)', stderr: '' }
  }

  const agy = await checkAccountAuth({ providerId: 'antigravity', runCommand, probe: () => null })
  await checkAccountAuth({ providerId: 'codex', runCommand, probe: () => null })
  await checkAccountAuth({ providerId: 'claude', runCommand, probe: () => null })

  assert.equal(prazos.agy, 60_000)
  assert.equal(prazos.codex, LOGIN_TIMEOUT_MS)
  assert.equal(prazos.claude, LOGIN_TIMEOUT_MS)
  // Uma CLI travada no login segura uma das vias do Atualizar; e o prazo não desce
  // dos 12 s que o plano estimava para a checagem na máquina de 2c/4t.
  assert.ok(LOGIN_TIMEOUT_MS > 12_000 && LOGIN_TIMEOUT_MS < COMMAND_TIMEOUT_MS)
  assert.equal(agy.auth.authStatus, 'logged_in')
})
