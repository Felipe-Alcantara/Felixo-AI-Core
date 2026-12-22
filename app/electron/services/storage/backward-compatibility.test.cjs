'use strict'
require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const {
  createStorageDatabase,
  getAppliedStorageMigrations,
} = require('./sqlite-database.cjs')
const { listStorageMigrations } = require('./migration-loader.cjs')
const { createAgentUsageRepository } = require('./agent-usage-repository.cjs')
const { syncUsageLogins, groupUsageLogins } = require('../agent-usage-accounts.cjs')
const { createAccountChainRepository } = require('./account-chain-repository.cjs')
const { createAutomationsRepository } = require('./automations-repository.cjs')

/**
 * Os testes de repositorio abrem sempre um banco novo, entao provam que o
 * schema atual funciona — nao que um banco JA EXISTENTE sobrevive a uma
 * atualizacao. Essa e a garantia que interessa a quem ja usa o app: instalar
 * uma versao nova nao pode custar os projetos e as conversas de quem estava
 * na versao anterior.
 *
 * O cenario aqui e literalmente esse: instala numa versao antiga, usa, e
 * depois atualiza para a lista completa de migrations.
 */

function contarAplicadas(connection) {
  const aplicadas = getAppliedStorageMigrations(connection)
  return aplicadas.size === undefined ? aplicadas.length : aplicadas.size
}

function comDiretorioTemporario(executar) {
  const diretorio = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-compat-'))
  try {
    return executar(diretorio)
  } finally {
    fs.rmSync(diretorio, { recursive: true, force: true })
  }
}

test('um banco de uma versao anterior migra para a atual sem perder dado', () => {
  comDiretorioTemporario((diretorio) => {
    const todas = listStorageMigrations()
    assert.ok(todas.length > 5, 'o cenario precisa de migrations depois da 5')
    const antigas = todas.slice(0, 5)
    const agora = new Date().toISOString()

    // 1. A instalacao antiga: so as primeiras migrations existiam.
    const antigo = createStorageDatabase({ databaseDir: diretorio, migrations: antigas })
    assert.equal(contarAplicadas(antigo.connection), antigas.length)

    // 2. A pessoa usou o app e gravou coisas.
    antigo.connection
      .prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('projeto-antigo', 'Projeto da versao anterior', '/trabalho/projeto', agora, agora)
    antigo.connection
      .prepare('INSERT INTO chats (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run('conversa-antiga', 'Conversa da versao anterior', agora, agora)
    antigo.close()

    // 3. A atualizacao: o MESMO arquivo, agora com todas as migrations.
    const atualizado = createStorageDatabase({ databaseDir: diretorio, migrations: todas })

    assert.equal(
      contarAplicadas(atualizado.connection),
      todas.length,
      'a atualizacao deveria aplicar as migrations que faltavam',
    )
    assert.equal(
      atualizado.connection.prepare('SELECT COUNT(*) AS total FROM projects').get().total,
      1,
      'o projeto gravado antes da atualizacao sumiu',
    )
    assert.equal(
      atualizado.connection.prepare('SELECT COUNT(*) AS total FROM chats').get().total,
      1,
      'a conversa gravada antes da atualizacao sumiu',
    )
    assert.equal(
      atualizado.connection.prepare('SELECT name FROM projects WHERE id = ?').get('projeto-antigo').name,
      'Projeto da versao anterior',
      'o conteudo do registro antigo foi alterado pela migracao',
    )

    atualizado.close()
  })
})

test('reabrir um banco ja atualizado nao reaplica migration nem duplica dado', () => {
  comDiretorioTemporario((diretorio) => {
    const todas = listStorageMigrations()
    const agora = new Date().toISOString()

    const primeiro = createStorageDatabase({ databaseDir: diretorio, migrations: todas })
    primeiro.connection
      .prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('projeto', 'Projeto', '/p', agora, agora)
    primeiro.close()

    // Abrir de novo e o caso comum: toda vez que o app inicia.
    const segundo = createStorageDatabase({ databaseDir: diretorio, migrations: todas })
    assert.equal(contarAplicadas(segundo.connection), todas.length)
    assert.equal(
      segundo.connection.prepare('SELECT COUNT(*) AS total FROM projects').get().total,
      1,
      'reabrir o banco duplicou ou apagou registro',
    )
    segundo.close()
  })
})

test('a migration 017 (cadeia de contas) sobre um banco na versao 16 com dados: nada some e a cadeia nasce desligada', () => {
  comDiretorioTemporario((diretorio) => {
    const todas = listStorageMigrations()
    const ate16 = todas.filter((migration) => migration.version <= 16)
    assert.ok(todas.some((migration) => migration.version === 17), 'a migration 017 precisa existir')
    const agora = new Date().toISOString()

    // 1. Quem estava na versao 16 ja tinha contas medidas no painel e perfis do navegador.
    const antigo = createStorageDatabase({ databaseDir: diretorio, migrations: ate16 })
    antigo.connection
      .prepare('INSERT INTO agent_usage_accounts (id, provider_id, label, identity_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('conta-pessoal', 'codex', 'Pessoal', 'fp-pessoal', agora, agora)
    antigo.connection
      .prepare('INSERT INTO webview_profiles (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run('trabalho-ab12', 'Trabalho', agora, agora)
    antigo.close()

    // 2. A atualizacao aplica a 017 no mesmo arquivo.
    const atualizado = createStorageDatabase({ databaseDir: diretorio, migrations: todas })
    try {
      assert.equal(contarAplicadas(atualizado.connection), todas.length)
      assert.equal(
        atualizado.connection.prepare('SELECT label FROM agent_usage_accounts WHERE id = ?').get('conta-pessoal').label,
        'Pessoal',
        'a conta medida antes da atualizacao sumiu ou mudou',
      )
      assert.equal(atualizado.connection.prepare('SELECT COUNT(*) AS total FROM webview_profiles').get().total, 1)

      const tabelas = atualizado.connection
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'account_%' ORDER BY name")
        .all()
        .map((linha) => linha.name)
      assert.deepEqual(tabelas, [
        'account_chain_members',
        'account_chain_settings',
        'account_cooldowns',
        'account_login_checks',
        'account_switch_events',
      ])

      // Ausencia da linha de settings = cadeia DESLIGADA: atualizar nunca liga nada sozinho.
      const cadeia = createAccountChainRepository(atualizado)
      assert.equal(cadeia.readSettings().enabled, false)
      assert.deepEqual(cadeia.listMembers(), [])
    } finally {
      atualizado.close()
    }
  })
})

test('a migration 021 (fim alternativo da espera) sobre um banco na versao 20 com uma espera: a linha fica e o alternativo nasce vazio', () => {
  comDiretorioTemporario((diretorio) => {
    const todas = listStorageMigrations()
    assert.ok(todas.some((migration) => migration.version === 21), 'a migration 021 precisa existir')
    const ate20 = todas.filter((migration) => migration.version <= 20)

    const antigo = createStorageDatabase({ databaseDir: diretorio, migrations: ate20 })
    antigo.connection
      .prepare(
        `INSERT INTO account_cooldowns (account_id, provider_id, failure_class, detected_at, until_at, until_source)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run('conta-pessoal', 'codex', 'limit', '2026-11-12T12:00:00.000Z', '2026-11-12T15:00:00.000Z', 'texto')
    antigo.close()

    const atualizado = createStorageDatabase({ databaseDir: diretorio, migrations: todas })
    try {
      const espera = createAccountChainRepository(atualizado).getCooldown('conta-pessoal')
      assert.equal(espera.untilAt, '2026-11-12T15:00:00.000Z', 'a espera de antes da atualizacao mudou')
      assert.deepEqual([espera.alternativeUntilAt, espera.alternativeUntilSource], [null, null])
    } finally {
      atualizado.close()
    }
  })
})

// Queixa de 22/08/2026: "prompts personalizados somem ao atualizar o app". A 009 recria a tabela inteira e a 027 mexe nela.
for (const versao of [2, 8, 9, 26]) {
  test(`prompts personalizados de um perfil na versao ${versao} do banco chegam a atual com texto, topico e exclusao`, () => {
    comDiretorioTemporario((diretorio) => {
      const todas = listStorageMigrations()
      const antigo = createStorageDatabase({
        databaseDir: diretorio,
        migrations: todas.filter((migration) => migration.version <= versao),
      })
      const inserir = antigo.connection.prepare(
        `INSERT INTO automations (id, name, description, prompt, scope, is_default, created_at, updated_at, archived_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      )
      const criado = '2026-06-01T12:00:00.000Z'
      const editado = '2026-06-02T12:00:00.000Z'
      const topicos = ['chat', 'code', 'docs', 'git', 'planning', ...(versao >= 9 ? ['notion', 'security'] : [])]
      for (const topico of topicos) {
        inserir.run(`meu-${topico}`, `Meu ${topico}`, 'descrição', `texto\ncom acento de ${topico}`, topico, criado, editado, null)
      }
      // Edição de um prompt do catálogo: mesmo id do preset, e o texto da pessoa vence.
      inserir.run('default-code-review', 'Revisar do meu jeito', '', 'texto editado do catálogo', 'git', criado, editado, null)
      inserir.run('apagado', 'Apagado', '', 'não pode voltar', 'chat', criado, editado, editado)
      antigo.close()

      const atualizado = createStorageDatabase({ databaseDir: diretorio, migrations: todas })
      try {
        const porId = new Map(createAutomationsRepository(atualizado).list().map((item) => [item.id, item]))
        assert.deepEqual([...porId.keys()].sort(), [...topicos.map((topico) => `meu-${topico}`), 'default-code-review'].sort())
        for (const topico of topicos) {
          assert.deepEqual(porId.get(`meu-${topico}`), {
            id: `meu-${topico}`,
            name: `Meu ${topico}`,
            description: 'descrição',
            prompt: `texto\ncom acento de ${topico}`,
            scope: topico,
            isDefault: false,
            createdAt: criado,
            updatedAt: editado,
          })
        }
        assert.deepEqual([porId.get('default-code-review').prompt, porId.get('default-code-review').scope], ['texto editado do catálogo', 'git'])
      } finally {
        atualizado.close()
      }
    })
  })
}

test('a migration 029 (logins) sobre um banco com contas repetidas e cadeia configurada: a conta aparece uma vez e nada medido nem da cadeia se perde', () => {
  comDiretorioTemporario((diretorio) => {
    const todas = listStorageMigrations()
    const fp = (letra) => letra.repeat(64)
    const ids = (linhas) => linhas.map((linha) => linha.id)
    const antigo = createStorageDatabase({ databaseDir: diretorio, migrations: todas.filter((migration) => migration.version <= 28) })
    const conta = antigo.connection.prepare(
      'INSERT INTO agent_usage_accounts (id, provider_id, label, identity_key, identity_display, identity_source, created_at, updated_at, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    const criar = (id, label, letra, dia, arquivada = null) =>
      conta.run(id, 'codex', label, letra && fp(letra), letra && `${letra}@exemplo.com`, letra && 'cli', `2026-09-0${dia}T00:00:00.000Z`, `2026-09-0${dia}T00:00:00.000Z`, arquivada)
    const amostra = antigo.connection.prepare(
      "INSERT INTO agent_usage_samples (id, account_id, status, source_kind, source_label, collected_at, metrics_json, observed_identity_key, observed_identity_display, error_message, metadata_json) VALUES (?, ?, ?, 'live-query', 'teste', ?, ?, ?, ?, ?, '{\"plan\":\"plus\"}')",
    )
    const medir = (id, accountId, letra, hora, uso) =>
      amostra.run(id, accountId, 'current', `2026-12-01T${hora}:00:00.000Z`, JSON.stringify([{ key: 'p', label: 'Janela de 5 horas', used: uso, limit: 100, remaining: 100 - uso, unit: '%', precision: 'reported', resetAt: null }]), fp(letra), `${letra}@exemplo.com`, null)

    // O login do sistema foi amarrado à conta "e" e depois passou a ser a "a", que tem perfil: erro a cada rodada.
    criar('sistema', 'Conta desta máquina', 'e', 1)
    criar('perfil-a', 'Trabalho', 'a', 2)
    criar('perfil-b', 'Pessoal', 'b', 3)
    criar('perfil-b2', 'Pessoal 2', null, 4)
    criar('perfil-e', 'Reserva', null, 5)
    criar('perfil-novo', 'Nunca entrou', null, 6)
    criar('arquivada', 'Antiga', null, 7, '2026-10-01T00:00:00.000Z')
    medir('s-velha', 'sistema', 'e', '01', 10)
    for (let i = 0; i < 3; i += 1) {
      amostra.run(`s-erro-${i}`, 'sistema', 'error', `2026-12-01T1${i}:00:00.000Z`, '[]', fp('a'), 'a@exemplo.com', 'A CLI informou outra conta; nenhuma métrica foi copiada para esta conta.')
    }
    medir('a1', 'perfil-a', 'a', '12', 20)
    medir('b1', 'perfil-b', 'b', '12', 30)
    medir('b2', 'perfil-b2', 'b', '13', 31)
    medir('e1', 'perfil-e', 'e', '12', 40)
    antigo.connection.exec("INSERT INTO account_chain_settings (id, enabled, strategy, updated_at) VALUES (1, 1, 'manual', '2026-10-01T00:00:00.000Z')")
    ;['perfil-b2', 'perfil-a'].forEach((id, posicao) =>
      antigo.connection
        .prepare("INSERT INTO account_chain_members (account_id, provider_id, position, enabled, created_at, updated_at) VALUES (?, 'codex', ?, 1, '2026-10-01', '2026-10-01')")
        .run(id, posicao),
    )
    antigo.close()

    const perfis = ['perfil-a', 'perfil-b', 'perfil-b2', 'perfil-e', 'perfil-novo']
    const nomes = { 'perfil-a': 'Trabalho', 'perfil-b': 'Pessoal', 'perfil-b2': 'Pessoal 2', 'perfil-e': 'Reserva', 'perfil-novo': 'Nunca entrou' }
    const naMaquina = { 'perfil-a': 'a', 'perfil-b': 'b', 'perfil-b2': 'b', 'perfil-e': 'e', sistema: 'a' }
    const abrir = () => {
      const banco = createStorageDatabase({ databaseDir: diretorio, migrations: todas })
      const repository = createAgentUsageRepository(banco)
      const isProfile = (id) => perfis.includes(id)
      const { rows, readings } = syncUsageLogins({
        catalog: [{ id: 'codex', detected: true }],
        repository,
        nowIso: '2026-12-21T00:00:00.000Z',
        profiles: perfis.map((id) => ({ id, providerId: 'codex', label: nomes[id], probeOptions: { id } })),
        // Sem o arquivo local da CLI só a migração trabalha; o login do sistema se acerta na primeira consulta.
        readIdentity: () => null,
      })
      return { banco, repository, contas: groupUsageLogins({ rows, readings, repository, isProfile }) }
    }

    const { banco, repository, contas } = abrir()
    assert.deepEqual(repository.listAccounts().map((linha) => [linha.id, linha.identityDisplay]), [
      ['sistema', 'e@exemplo.com'],
      ['perfil-a', 'a@exemplo.com'],
      ['perfil-b', 'b@exemplo.com'],
      ['perfil-b2', 'b@exemplo.com'],
      ['perfil-e', 'e@exemplo.com'],
      ['perfil-novo', null],
    ])
    assert.deepEqual(
      contas.map((item) => [item.id, ids(item.logins), item.latestSample?.metrics[0].used ?? null]),
      [
        ['perfil-e', ['sistema', 'perfil-e'], 40],
        ['perfil-a', ['perfil-a'], 20],
        ['perfil-b', ['perfil-b', 'perfil-b2'], 31],
        ['perfil-novo', ['perfil-novo'], null],
      ],
    )
    const medidas = banco.connection.prepare("SELECT id FROM agent_usage_samples WHERE metrics_json != '[]' ORDER BY id")
    assert.deepEqual(ids(medidas.all()), ['a1', 'b1', 'b2', 'e1', 's-velha'], 'nenhuma medição sai do banco')
    const cadeia = createAccountChainRepository(banco)
    assert.equal(cadeia.readSettings().enabled, true)
    assert.deepEqual(cadeia.listMembers().map((membro) => membro.accountId), ['perfil-b2', 'perfil-a'])

    // Segunda vez, inclusive com o SQL da migração repetido à mão: nada muda.
    const linhas = () => JSON.stringify([banco.connection.prepare('SELECT * FROM agent_usage_accounts ORDER BY id').all(), banco.connection.prepare('SELECT * FROM agent_usage_samples ORDER BY id').all()])
    const antes = linhas()
    banco.connection.exec(todas.find((migration) => migration.version === 29).sql)
    assert.equal(linhas(), antes)
    banco.close()
    const outraVez = abrir()
    assert.deepEqual(outraVez.contas.map((item) => item.id), contas.map((item) => item.id))

    // Com o arquivo da CLI à mão, o login do sistema vai para a conta "a" sem erro e sem consulta.
    const { rows, readings } = syncUsageLogins({
      catalog: [],
      repository: outraVez.repository,
      nowIso: '2026-12-21T00:00:00.000Z',
      profiles: perfis.map((id) => ({ id, providerId: 'codex', label: nomes[id], probeOptions: { id } })),
      readIdentity: (_provider, options) => {
        const letra = naMaquina[options?.id ?? 'sistema']
        return letra ? { identity: `${letra}@exemplo.com`, plan: 'plus' } : null
      },
    })
    const agrupadas = groupUsageLogins({ rows, readings, repository: outraVez.repository, isProfile: (id) => perfis.includes(id) })
    assert.deepEqual(agrupadas.map((item) => ids(item.logins)), [['sistema', 'perfil-a'], ['perfil-b', 'perfil-b2'], ['perfil-e'], ['perfil-novo']])
    outraVez.banco.close()
  })
})
