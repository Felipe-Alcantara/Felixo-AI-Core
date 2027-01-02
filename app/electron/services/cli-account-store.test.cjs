'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createCliAccountStore } = require('./cli-account-store.cjs')
const { applyProfileEnv } = require('./cli-account-profiles.cjs')
const { assincrono, comPedidoAberto } = require('../__fixtures__/safe-storage.cjs')

/** `safeStorage` de mentira, com o backend configurável pelo teste. */
function fakeSafeStorage(backend = 'kwallet') {
  return assincrono({
    isEncryptionAvailable: () => backend !== 'indisponivel' && backend !== 'basic_text',
    getSelectedStorageBackend: () => backend,
    // Cifra de brinquedo: o teste só precisa distinguir "guardado" de "texto".
    encryptString: (texto) => Buffer.from(`cifrado:${texto}`, 'utf8'),
    decryptString: (buffer) => buffer.toString('utf8').replace(/^cifrado:/, ''),
  })
}

/** Remoção confirmada, sem terminal vivo na conta. */
const CONFIRMADO = Object.freeze({ confirmed: true })

function createEnvironment({
  backend = 'kwallet',
  comHome = false,
  fileSystem = fs,
  listLiveSessions,
  forgetChainAccount,
  mirror,
} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-contas-'))
  const userData = path.join(root, 'userData')
  const homeDir = path.join(root, 'home')

  fs.mkdirSync(userData, { recursive: true })
  fs.mkdirSync(homeDir, { recursive: true })

  if (comHome) {
    fs.writeFileSync(path.join(homeDir, '.gitconfig'), '[user]\n  name = Pessoa\n', 'utf8')
    fs.mkdirSync(path.join(homeDir, '.ssh'), { recursive: true })
    fs.writeFileSync(path.join(homeDir, '.ssh', 'config'), 'Host *\n', 'utf8')
    fs.writeFileSync(path.join(homeDir, '.ssh', 'known_hosts'), 'host ssh-ed25519 AAAA\n', 'utf8')
    fs.writeFileSync(path.join(homeDir, '.ssh', 'id_ed25519'), 'CHAVE-PRIVADA-SINTETICA', 'utf8')
  }

  return {
    root,
    userData,
    homeDir,
    store: createCliAccountStore({
      userData,
      homeDir,
      fileSystem,
      safeStorage: fakeSafeStorage(backend),
      listLiveSessions,
      forgetChainAccount,
      mirror,
    }),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  }
}

test('cada conta ganha a própria pasta de login, vazia', () => {
  const env = createEnvironment()

  try {
    const pessoal = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const trabalho = env.store.create({ providerId: 'codex', label: 'trabalho' })

    const dirPessoal = path.join(env.userData, 'cli-profiles', 'codex', pessoal.id)
    const dirTrabalho = path.join(env.userData, 'cli-profiles', 'codex', trabalho.id)

    assert.equal(fs.existsSync(dirPessoal), true)
    assert.equal(fs.existsSync(dirTrabalho), true)
    assert.notEqual(dirPessoal, dirTrabalho)
    // Vazia de propósito: o login é feito pela CLI, no terminal.
    assert.deepEqual(fs.readdirSync(dirPessoal), [])
  } finally {
    env.cleanup()
  }
})

test('o ambiente do terminal aponta para a conta escolhida', () => {
  const env = createEnvironment()

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const outra = env.store.create({ providerId: 'codex', label: 'trabalho' })

    assert.notEqual(
      env.store.buildEnv(conta.id).CODEX_HOME,
      env.store.buildEnv(outra.id).CODEX_HOME,
    )
    assert.match(env.store.buildEnv(conta.id).CODEX_HOME, new RegExp(conta.id))
  } finally {
    env.cleanup()
  }
})

test('conta inexistente não força ambiente nenhum', () => {
  const env = createEnvironment()

  try {
    assert.deepEqual(env.store.buildEnv('nao-existe'), {})
    // O terminal sem conta continua usando o login do sistema, mesmo quando
    // o PTY já inferiu o provedor do comando.
    assert.deepEqual(env.store.buildEnv(undefined, 'claude'), {})
  } finally {
    env.cleanup()
  }
})

test('valida a conta contra o provedor antes de montar o ambiente', () => {
  const env = createEnvironment()

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })

    assert.deepEqual(env.store.validateAccount(conta.id, 'codex'), {
      ok: true,
      account: conta,
    })
    assert.deepEqual(env.store.validateAccount(conta.id, 'claude'), {
      ok: false,
      message: 'A conta selecionada pertence a outro provedor.',
    })
    assert.throws(
      () => env.store.buildEnv(conta.id, 'claude'),
      /outro provedor/,
    )
  } finally {
    env.cleanup()
  }
})

test('perfil com HOME próprio recebe o git, mas nunca copia o .ssh', () => {
  // A chave privada duplicada na pasta de dados do app vazaria por backup.
  const env = createEnvironment({ comHome: true })

  try {
    const conta = env.store.create({ providerId: 'gemini', label: 'pessoal' })
    const dir = path.join(env.userData, 'cli-profiles', 'gemini', conta.id)

    assert.equal(fs.existsSync(path.join(dir, '.gitconfig')), true)
    assert.equal(fs.existsSync(path.join(dir, '.ssh')), false)
    assert.equal(env.store.buildEnv(conta.id).HOME, dir)
    // O git por ssh continua funcionando: aponta para a pasta real.
    const comando = env.store.buildEnv(conta.id).GIT_SSH_COMMAND
    const real = path.join(env.homeDir, '.ssh').split(path.sep).join('/')
    assert.match(comando, new RegExp(`-F "${real}/config"`))
    assert.match(comando, new RegExp(`UserKnownHostsFile="${real}/known_hosts"`))
    assert.match(comando, new RegExp(`-i "${real}/id_ed25519"`))
  } finally {
    env.cleanup()
  }
})

test('ao abrir, apaga a cópia de .ssh deixada em perfis antigos, só dentro do perfil', () => {
  const env = createEnvironment({ comHome: true })

  try {
    const conta = env.store.create({ providerId: 'gemini', label: 'pessoal' })
    const dir = path.join(env.userData, 'cli-profiles', 'gemini', conta.id)
    // Como versões antigas deixavam: cópia recursiva, chave privada inclusa.
    fs.cpSync(path.join(env.homeDir, '.ssh'), path.join(dir, '.ssh'), { recursive: true })
    assert.equal(fs.existsSync(path.join(dir, '.ssh', 'id_ed25519')), true)

    createCliAccountStore({
      userData: env.userData,
      homeDir: env.homeDir,
      safeStorage: fakeSafeStorage('kwallet'),
    })

    assert.equal(fs.existsSync(path.join(dir, '.ssh')), false)
    assert.equal(fs.existsSync(path.join(dir, '.gitconfig')), true)
    // A pasta real não é tocada.
    assert.equal(fs.readFileSync(path.join(env.homeDir, '.ssh', 'id_ed25519'), 'utf8'), 'CHAVE-PRIVADA-SINTETICA')
  } finally {
    env.cleanup()
  }
})

test('no Windows, a conta que troca a pasta pessoal nasce com o AppData que o navegador procura', () => {
  const env = createEnvironment()

  try {
    const windows = createCliAccountStore({ userData: env.userData, homeDir: env.homeDir, platformName: 'win32' })
    const gemini = windows.create({ providerId: 'gemini', label: 'pessoal' })
    const codex = windows.create({ providerId: 'codex', label: 'pessoal' })
    const casa = windows.buildEnv(gemini.id).USERPROFILE

    for (const pasta of ['Local', 'Roaming']) assert.equal(fs.existsSync(path.join(casa, 'AppData', pasta)), true)
    assert.equal(fs.existsSync(path.join(windows.buildEnv(codex.id).CODEX_HOME, 'AppData')), false)
  } finally {
    env.cleanup()
  }
})

test('a limpeza do .ssh antigo remove o link e preserva o destino', () => {
  const env = createEnvironment({ comHome: true })

  try {
    const conta = env.store.create({ providerId: 'gemini', label: 'pessoal' })
    const dir = path.join(env.userData, 'cli-profiles', 'gemini', conta.id)
    fs.symlinkSync(path.join(env.homeDir, '.ssh'), path.join(dir, '.ssh'), 'junction')

    createCliAccountStore({ userData: env.userData, homeDir: env.homeDir, safeStorage: fakeSafeStorage('kwallet') })

    assert.equal(fs.existsSync(path.join(dir, '.ssh')), false)
    assert.equal(fs.existsSync(path.join(env.homeDir, '.ssh', 'id_ed25519')), true)
  } finally {
    env.cleanup()
  }
})

test('remover a conta apaga a pasta de login junto', async () => {
  // Deixar pasta órfã com token válido é pior que perder o login.
  const env = createEnvironment()

  try {
    const conta = env.store.create({ providerId: 'claude', label: 'pessoal' })
    const dir = path.join(env.userData, 'cli-profiles', 'claude', conta.id)
    fs.writeFileSync(path.join(dir, '.credentials.json'), '{"token":"x"}', 'utf8')

    assert.equal((await env.store.remove(conta.id, CONFIRMADO)).removed, true)
    assert.equal(fs.existsSync(dir), false)
    assert.deepEqual(env.store.list('claude'), [])
  } finally {
    env.cleanup()
  }
})

test('falha ao apagar o perfil preserva conta e chave para nova tentativa', async () => {
  let falhar = true
  const fileSystem = {
    ...fs,
    rmSync(...args) {
      if (falhar) {
        const error = new Error('EACCES: permission denied, /caminho/privado')
        error.code = 'EACCES'
        throw error
      }

      return fs.rmSync(...args)
    },
  }
  const env = createEnvironment({ fileSystem })

  try {
    const conta = env.store.create({ providerId: 'openia', label: 'pessoal' })
    await env.store.setSecret(conta.id, 'sk-chave-preservada')
    const dir = path.join(env.userData, 'cli-profiles', 'openia', conta.id)

    await assert.rejects(
      () => env.store.remove(conta.id, CONFIRMADO),
      (error) => {
        assert.equal(error.code, 'CLI_ACCOUNT_PROFILE_REMOVE_FAILED')
        assert.equal(
          error.message,
          'Não foi possível apagar a pasta de login da conta. A conta e a credencial foram preservadas; corrija o bloqueio e tente novamente.',
        )
        assert.doesNotMatch(error.message, /EACCES|privado|sk-chave-preservada/)
        return true
      },
    )

    assert.equal(fs.existsSync(dir), true)
    assert.deepEqual(env.store.list('openia'), [
      { ...conta, secretConfigured: true },
    ])
    assert.equal(
      env.store.buildEnv(conta.id).OPENROUTER_API_KEY,
      'sk-chave-preservada',
    )

    falhar = false
    assert.equal((await env.store.remove(conta.id, CONFIRMADO)).removed, true)
    assert.equal(fs.existsSync(dir), false)
    assert.deepEqual(env.store.list('openia'), [])
  } finally {
    env.cleanup()
  }
})

test('pasta ausente com ENOENT continua permitindo a remoção', async () => {
  const fileSystem = {
    ...fs,
    rmSync(...args) {
      fs.rmSync(...args)
      const error = new Error('a pasta sumiu durante a remoção')
      error.code = 'ENOENT'
      throw error
    },
  }
  const env = createEnvironment({ fileSystem })

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })

    assert.equal((await env.store.remove(conta.id, CONFIRMADO)).removed, true)
    assert.deepEqual(env.store.list('codex'), [])
  } finally {
    env.cleanup()
  }
})

test('a chave do Openia é guardada cifrada e chega ao ambiente', async () => {
  const env = createEnvironment()

  try {
    const conta = env.store.create({ providerId: 'openia', label: 'pessoal' })
    await env.store.setSecret(conta.id, 'sk-or-chave-de-teste')

    assert.equal(
      env.store.buildEnv(conta.id).OPENROUTER_API_KEY,
      'sk-or-chave-de-teste',
    )

    // No disco não pode haver a chave em texto.
    const bruto = fs.readFileSync(
      path.join(env.userData, 'config', 'cli-account-secrets.bin'),
      'utf8',
    )
    assert.doesNotMatch(bruto, /^sk-or-chave-de-teste$/m)
    assert.match(bruto, /^cifrado:/)
  } finally {
    env.cleanup()
  }
})

test('lista somente o estado da chave do Openia, nunca a chave', async () => {
  const env = createEnvironment()

  try {
    const comChave = env.store.create({ providerId: 'openia', label: 'com chave' })
    const semChave = env.store.create({ providerId: 'openia', label: 'sem chave' })
    await env.store.setSecret(comChave.id, 'sk-or-segredo-da-conta')

    const contas = env.store.list('openia')
    assert.equal(contas.find((conta) => conta.id === comChave.id)?.secretConfigured, true)
    assert.equal(contas.find((conta) => conta.id === semChave.id)?.secretConfigured, false)
    assert.doesNotMatch(JSON.stringify(contas), /sk-or-segredo-da-conta/)
  } finally {
    env.cleanup()
  }
})

test('a barreira aceita Openia com chave e recusa conta sem chave', async () => {
  const env = createEnvironment()

  try {
    const semChave = env.store.create({ providerId: 'openia', label: 'sem chave' })
    const comChave = env.store.create({ providerId: 'openia', label: 'com chave' })

    assert.deepEqual(env.store.validateAccount(semChave.id, 'openia'), {
      ok: false,
      message: 'A conta do Openia não tem uma chave configurada.',
    })

    await env.store.setSecret(comChave.id, 'sk-or-chave-de-teste')
    assert.deepEqual(env.store.validateAccount(comChave.id, 'openia'), {
      ok: true,
      account: comChave,
    })
  } finally {
    env.cleanup()
  }
})

test('sem chaveiro real, gravar a chave é recusado em vez de salvar em texto', async () => {
  for (const backend of ['basic', 'basic_text']) await semChaveiroRecusa(backend)
})

async function semChaveiroRecusa(backend) {
  const env = createEnvironment({ backend })

  try {
    const conta = env.store.create({ providerId: 'openia', label: 'pessoal' })

    assert.equal((await env.store.canStoreSecret()).ok, false)
    await assert.rejects(
      () => env.store.setSecret(conta.id, 'sk-or-chave'),
      /chaveiro/,
    )
    assert.equal(
      fs.existsSync(path.join(env.userData, 'config', 'cli-account-secrets.bin')),
      false,
    )
  } finally {
    env.cleanup()
  }
}

test('remover a conta do Openia esquece a chave dela', async () => {
  const env = createEnvironment()

  try {
    const conta = env.store.create({ providerId: 'openia', label: 'pessoal' })
    const outra = env.store.create({ providerId: 'openia', label: 'trabalho' })
    await env.store.setSecret(conta.id, 'sk-uma')
    await env.store.setSecret(outra.id, 'sk-outra')

    await env.store.remove(conta.id, CONFIRMADO)

    assert.deepEqual(env.store.buildEnv(conta.id), {})
    // A chave da outra conta continua valendo.
    assert.equal(env.store.buildEnv(outra.id).OPENROUTER_API_KEY, 'sk-outra')
  } finally {
    env.cleanup()
  }
})

test('chaves gravadas ao mesmo tempo ficam todas, e a conta criada durante uma remoção não some', async () => {
  // A cópia no cofre roda no meio da remoção, entre a leitura e a gravação do registro.
  let noMeio = null
  const env = createEnvironment({ mirror: () => noMeio?.() })

  try {
    const contas = ['a', 'b', 'c'].map((label) => env.store.create({ providerId: 'openia', label }))
    await Promise.all(contas.map((conta) => env.store.setSecret(conta.id, `sk-${conta.label}`)))
    assert.deepEqual(env.store.list('openia').map((conta) => conta.secretConfigured), [true, true, true])

    let nova
    noMeio = () => {
      noMeio = null
      nova = env.store.create({ providerId: 'openia', label: 'nova' })
    }
    assert.equal((await env.store.remove(contas[0].id, CONFIRMADO)).removed, true)

    assert.deepEqual(env.store.list('openia').map((conta) => conta.id), [contas[1].id, contas[2].id, nova.id])
    assert.equal(env.store.buildEnv(contas[2].id).OPENROUTER_API_KEY, 'sk-c')
  } finally {
    env.cleanup()
  }
})

test('CLI sem suporte a perfil recusa criar conta', () => {
  const env = createEnvironment()

  try {
    assert.throws(
      () => env.store.create({ providerId: 'inexistente', label: 'x' }),
      /não aceita mais de uma conta/,
    )
    assert.throws(
      () => env.store.create({ providerId: 'codex', label: '  ' }),
      /Informe um nome/,
    )
  } finally {
    env.cleanup()
  }
})

test('não permite duas contas do mesmo provedor com rótulos equivalentes', () => {
  const env = createEnvironment()

  try {
    const primeira = env.store.create({
      providerId: 'codex',
      label: '  ContaBackup@example.com  ',
    })
    const profileRoot = path.join(env.userData, 'cli-profiles', 'codex')

    assert.throws(
      () => env.store.create({ providerId: 'codex', label: 'contabackup@example.com' }),
      (error) => {
        assert.equal(error.code, 'CLI_ACCOUNT_DUPLICATE')
        assert.match(error.message, /Já existe uma conta/)
        return true
      },
    )

    assert.deepEqual(env.store.list('codex'), [primeira])
    assert.deepEqual(fs.readdirSync(profileRoot), [primeira.id])

    assert.doesNotThrow(() =>
      env.store.create({ providerId: 'claude', label: 'contabackup@example.com' }),
    )
  } finally {
    env.cleanup()
  }
})

test('na atualização, deduplica contas legadas, preserva o perfil e mantém ids antigos funcionando', () => {
  const env = createEnvironment()

  try {
    const canonical = env.store.create({
      providerId: 'codex',
      label: 'ContaBackup@example.com',
    })
    const duplicate = env.store.create({ providerId: 'codex', label: 'outra conta' })
    const duplicateDir = path.join(env.userData, 'cli-profiles', 'codex', duplicate.id)
    fs.writeFileSync(path.join(duplicateDir, 'auth.json'), '{"token":"preservar"}', 'utf8')

    const stored = JSON.parse(fs.readFileSync(env.store.storePath, 'utf8'))
    stored.accounts.find((account) => account.id === duplicate.id).label = ' contabackup@example.com '
    fs.writeFileSync(env.store.storePath, `${JSON.stringify(stored)}\n`, 'utf8')

    const migrated = createCliAccountStore({
      userData: env.userData,
      homeDir: env.homeDir,
      safeStorage: fakeSafeStorage(),
    })

    assert.deepEqual(migrated.list('codex'), [
      { ...canonical, legacyAccountIds: [duplicate.id] },
    ])
    assert.equal(migrated.resolveAccountId(duplicate.id), canonical.id)
    assert.match(migrated.buildEnv(duplicate.id).CODEX_HOME, new RegExp(canonical.id))
    assert.equal(
      fs.readFileSync(
        path.join(env.userData, 'cli-profiles', 'codex', canonical.id, 'auth.json'),
        'utf8',
      ),
      '{"token":"preservar"}',
    )

    const migratedStore = JSON.parse(fs.readFileSync(migrated.storePath, 'utf8'))
    assert.deepEqual(migratedStore.accounts.map((account) => account.id), [canonical.id])
    assert.deepEqual(migratedStore.accountAliases, { [duplicate.id]: canonical.id })
    assert.equal(fs.existsSync(duplicateDir), false)
    assert.equal(
      fs.existsSync(path.join(env.userData, 'cli-account-duplicates', 'codex', duplicate.id)),
      true,
    )

    const reopened = createCliAccountStore({
      userData: env.userData,
      homeDir: env.homeDir,
      safeStorage: fakeSafeStorage(),
    })
    assert.deepEqual(reopened.list('codex'), migrated.list('codex'))
  } finally {
    env.cleanup()
  }
})

test('a migração de duplicata Openia transfere a chave e aceita o id antigo', async () => {
  const env = createEnvironment()

  try {
    const canonical = env.store.create({ providerId: 'openia', label: 'Router' })
    const duplicate = env.store.create({ providerId: 'openia', label: 'Outra conta' })
    await env.store.setSecret(duplicate.id, 'sk-chave-preservada')

    const stored = JSON.parse(fs.readFileSync(env.store.storePath, 'utf8'))
    stored.accounts.find((account) => account.id === duplicate.id).label = ' router '
    fs.writeFileSync(env.store.storePath, `${JSON.stringify(stored)}\n`, 'utf8')

    const migrated = createCliAccountStore({
      userData: env.userData,
      homeDir: env.homeDir,
      safeStorage: fakeSafeStorage(),
    })
    await migrated.pronto

    assert.deepEqual(migrated.list('openia'), [
      { ...canonical, legacyAccountIds: [duplicate.id], secretConfigured: true },
    ])
    assert.equal(migrated.buildEnv(duplicate.id).OPENROUTER_API_KEY, 'sk-chave-preservada')

    await migrated.pronto
    const secrets = JSON.parse(
      fs.readFileSync(path.join(env.userData, 'config', 'cli-account-secrets.bin'), 'utf8').replace(/^cifrado:/, ''),
    )
    assert.deepEqual(secrets, { [canonical.id]: 'sk-chave-preservada' })
  } finally {
    env.cleanup()
  }
})

test('criar a conta que falha ao gravar o registro não deixa pasta de perfil órfã (nem o ssh espelhado)', () => {
  let falhar = true
  const fileSystem = {
    ...fs,
    writeFileSync(caminho, ...resto) {
      if (falhar && String(caminho).includes('cli-accounts.json')) {
        const erro = new Error('ENOSPC: no space left on device')
        erro.code = 'ENOSPC'
        throw erro
      }
      return fs.writeFileSync(caminho, ...resto)
    },
  }
  const env = createEnvironment({ fileSystem, comHome: true })

  try {
    assert.throws(() => env.store.create({ providerId: 'gemini', label: 'pessoal' }), /ENOSPC/)
    // Sem conta registrada E sem pasta sobrando: o Gemini espelha .ssh para dentro dela.
    assert.deepEqual(env.store.list('gemini'), [])
    const base = path.join(env.userData, 'cli-profiles', 'gemini')
    assert.deepEqual(fs.existsSync(base) ? fs.readdirSync(base) : [], [])

    // Uma nova tentativa (o problema passou) funciona normalmente.
    falhar = false
    const conta = env.store.create({ providerId: 'gemini', label: 'pessoal' })
    assert.equal(env.store.list('gemini').length, 1)
    assert.equal(fs.existsSync(path.join(base, conta.id)), true)
  } finally {
    env.cleanup()
  }
})

test('se a limpeza do perfil também falhar, o erro que sobe continua sendo o da criação', () => {
  const fileSystem = {
    ...fs,
    writeFileSync(caminho, ...resto) {
      if (String(caminho).includes('cli-accounts.json')) throw Object.assign(new Error('ENOSPC original'), { code: 'ENOSPC' })
      return fs.writeFileSync(caminho, ...resto)
    },
    rmSync() {
      throw Object.assign(new Error('EBUSY na limpeza'), { code: 'EBUSY' })
    },
  }
  const env = createEnvironment({ fileSystem })

  try {
    assert.throws(() => env.store.create({ providerId: 'codex', label: 'x' }), /ENOSPC original/)
  } finally {
    env.cleanup()
  }
})

test('falha no meio da gravação preserva o registro anterior (escrita atômica)', () => {
  let falhar = false
  const fileSystem = {
    ...fs,
    // Simula o disco enchendo no meio: grava um pedaço e então falha.
    writeFileSync(caminho, dados, ...resto) {
      if (falhar && String(caminho).includes('cli-accounts.json')) {
        fs.writeFileSync(caminho, String(dados).slice(0, 12), ...resto)
        throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
      }
      return fs.writeFileSync(caminho, dados, ...resto)
    },
  }
  const env = createEnvironment({ fileSystem })

  try {
    const pessoal = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const antes = fs.readFileSync(env.store.storePath, 'utf8')

    falhar = true
    assert.throws(() => env.store.create({ providerId: 'codex', label: 'trabalho' }), /ENOSPC/)

    assert.equal(fs.readFileSync(env.store.storePath, 'utf8'), antes, 'o registro anterior foi truncado')
    assert.deepEqual(env.store.list('codex'), [pessoal], 'a conta que já existia sumiu')
    assert.deepEqual(
      fs.readdirSync(path.dirname(env.store.storePath)).filter((nome) => nome.endsWith('.tmp')),
      [],
      'o arquivo temporário ficou para trás',
    )
  } finally {
    env.cleanup()
  }
})

test('registro corrompido não é sobrescrito: criar e remover recusam, a barreira explica e o login do sistema segue', async () => {
  const env = createEnvironment()

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const corrompido = '{"accounts": [{"id": "' + conta.id + '", "providerId": "codex"'
    fs.writeFileSync(env.store.storePath, corrompido, 'utf8')
    const perfis = path.join(env.userData, 'cli-profiles', 'codex')
    const pastasAntes = fs.readdirSync(perfis).sort()

    const ilegivel = (error) => {
      assert.equal(error.code, 'CLI_ACCOUNTS_STORE_UNREADABLE')
      assert.match(error.message, /ilegível/)
      return true
    }
    assert.throws(() => env.store.create({ providerId: 'codex', label: 'trabalho' }), ilegivel)
    await assert.rejects(() => env.store.remove(conta.id, CONFIRMADO), ilegivel)
    assert.throws(() => env.store.list(), ilegivel, 'lista vazia faria a interface cair no login do sistema')
    assert.throws(() => env.store.buildEnv(conta.id, 'codex'), ilegivel)

    const barreira = env.store.validateAccount(conta.id, 'codex')
    assert.equal(barreira.ok, false)
    assert.match(barreira.message, /ilegível/)

    // O terminal sem conta não depende do registro.
    assert.deepEqual(env.store.buildEnv(undefined, 'codex'), {})
    assert.deepEqual(env.store.buildEnv('', 'claude'), {})

    assert.equal(fs.readFileSync(env.store.storePath, 'utf8'), corrompido, 'o arquivo corrompido foi sobrescrito')
    assert.deepEqual(fs.readdirSync(perfis).sort(), pastasAntes, 'a pasta de login foi criada ou apagada')
  } finally {
    env.cleanup()
  }
})

test('formato inesperado também é ilegível; arquivo ausente é lista vazia', () => {
  const env = createEnvironment()

  try {
    assert.deepEqual(env.store.list(), [])
    fs.mkdirSync(path.dirname(env.store.storePath), { recursive: true })
    fs.writeFileSync(env.store.storePath, '{"contas": []}', 'utf8')
    assert.throws(() => env.store.list(), { code: 'CLI_ACCOUNTS_STORE_UNREADABLE' })
    fs.writeFileSync(env.store.storePath, '', 'utf8')
    assert.throws(() => env.store.list(), { code: 'CLI_ACCOUNTS_STORE_UNREADABLE' })
  } finally {
    env.cleanup()
  }
})

// --- Remoção com terminal vivo (decisão 6: processo vivo nunca troca de conta)

/** Sessões como `listarSessoesVivas` devolve, com o que não pode vazar. */
function sessaoViva(sessionId, accountId, extra = {}) {
  return {
    sessionId,
    command: 'codex',
    args: ['--api-key', 'sk-nao-pode-sair'],
    cwd: '/projetos/felixo',
    startedAt: 1_000,
    accountId,
    providerId: 'codex',
    accountMode: 'pinned',
    ...extra,
  }
}

test('remover sem confirmação não apaga nada e lista só os terminais vivos da conta, sem argumento nem ambiente', async () => {
  let sessoes = []
  const esquecidas = []
  const env = createEnvironment({
    listLiveSessions: () => sessoes,
    forgetChainAccount: (accountId) => esquecidas.push(accountId),
  })

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const outra = env.store.create({ providerId: 'codex', label: 'trabalho' })
    const dir = path.join(env.userData, 'cli-profiles', 'codex', conta.id)
    sessoes = [
      sessaoViva('canvas:terminal-a', conta.id),
      sessaoViva('canvas:terminal-b', outra.id),
      sessaoViva('canvas:terminal-c', null),
      sessaoViva('canvas:terminal-d', conta.id, { cwd: undefined, startedAt: undefined }),
    ]

    const semConfirmar = await env.store.remove(conta.id)
    assert.deepEqual(semConfirmar, {
      removed: false,
      requiresConfirmation: true,
      sessions: [
        { sessionId: 'canvas:terminal-a', cwd: '/projetos/felixo', startedAt: 1_000 },
        { sessionId: 'canvas:terminal-d', cwd: '', startedAt: null },
      ],
    })
    assert.doesNotMatch(JSON.stringify(semConfirmar), /sk-nao-pode-sair|cli-profiles/)

    // `confirmed` precisa ser `true` estrito: string e número não confirmam.
    for (const confirmed of ['true', 1, undefined]) {
      assert.equal(
        (await env.store.remove(conta.id, {
          confirmed,
          acknowledgedSessionIds: ['canvas:terminal-a', 'canvas:terminal-d'],
        })).requiresConfirmation,
        true,
      )
    }

    assert.equal(fs.existsSync(dir), true)
    assert.deepEqual(env.store.list('codex').map((item) => item.id), [conta.id, outra.id])
    assert.deepEqual(esquecidas, [], 'a cadeia só é limpa quando a conta sai de fato')
  } finally {
    env.cleanup()
  }
})

test('confirmação que não viu um terminal aberto depois da pergunta é recusada; a que cobre todos remove e limpa a cadeia', async () => {
  let sessoes = []
  const esquecidas = []
  const env = createEnvironment({
    listLiveSessions: () => sessoes,
    forgetChainAccount: (accountId) => esquecidas.push(accountId),
  })

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const dir = path.join(env.userData, 'cli-profiles', 'codex', conta.id)
    sessoes = [sessaoViva('canvas:terminal-a', conta.id)]
    const vistos = (await env.store.remove(conta.id)).sessions.map((sessao) => sessao.sessionId)

    // Outro terminal abre na conta enquanto a pergunta está na tela.
    sessoes = [...sessoes, sessaoViva('canvas:terminal-novo', conta.id)]
    const atrasada = await env.store.remove(conta.id, { confirmed: true, acknowledgedSessionIds: vistos })
    assert.equal(atrasada.removed, false)
    assert.equal(atrasada.requiresConfirmation, true)
    assert.deepEqual(
      atrasada.sessions.map((sessao) => sessao.sessionId),
      ['canvas:terminal-a', 'canvas:terminal-novo'],
    )
    assert.equal(fs.existsSync(dir), true)

    const confirmada = await env.store.remove(conta.id, {
      confirmed: true,
      acknowledgedSessionIds: ['canvas:terminal-a', 'canvas:terminal-novo'],
    })
    assert.equal(confirmada.removed, true)
    assert.equal(confirmada.chainCleaned, true)
    assert.equal(fs.existsSync(dir), false)
    assert.deepEqual(env.store.list('codex'), [])
    assert.deepEqual(esquecidas, [conta.id])
  } finally {
    env.cleanup()
  }
})

test('sem saber quem está na conta, nada é removido', async () => {
  const env = createEnvironment({
    listLiveSessions: () => {
      throw new Error('gerenciador indisponível')
    },
  })

  try {
    const conta = env.store.create({ providerId: 'claude', label: 'pessoal' })

    await assert.rejects(() => env.store.remove(conta.id, CONFIRMADO), /gerenciador indisponível/)
    assert.deepEqual(env.store.list('claude').map((item) => item.id), [conta.id])
  } finally {
    env.cleanup()
  }
})

test('falha ao limpar a cadeia não desfaz a remoção e volta sinalizada', async () => {
  const env = createEnvironment({
    forgetChainAccount: () => {
      throw new Error('SQLITE_BUSY')
    },
  })

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })

    assert.deepEqual(await env.store.remove(conta.id, CONFIRMADO), {
      removed: true,
      sessions: [],
      chainCleaned: false,
    })
    assert.deepEqual(env.store.list('codex'), [])
  } finally {
    env.cleanup()
  }
})

test('remover a conta tira membro, espera e checagem da cadeia no SQLite e mantém o registro de trocas', async () => {
  const { createStorageDatabase } = require('./storage/sqlite-database.cjs')
  const { createAccountChainRepository } = require('./storage/account-chain-repository.cjs')
  const agora = '2026-09-28T12:00:00.000Z'
  const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-contas-cadeia-'))
  const database = createStorageDatabase({ databaseDir })
  const repo = createAccountChainRepository(database)
  const env = createEnvironment({
    forgetChainAccount: (accountId) => repo.forgetAccount(accountId, agora),
  })

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const outra = env.store.create({ providerId: 'codex', label: 'trabalho' })
    repo.replaceMembers({
      members: [
        { accountId: conta.id, providerId: 'codex', enabled: true },
        { accountId: outra.id, providerId: 'codex', enabled: true },
      ],
      expectedRevision: 0,
      nowIso: agora,
    })
    repo.upsertCooldown({
      accountId: conta.id,
      providerId: 'codex',
      failureClass: 'limit',
      detectedAt: agora,
      untilAt: '2026-09-28T16:40:00.000Z',
      untilSource: 'texto',
      evidence: 'You’ve hit your usage limit.',
      evidenceHash: 'abc123',
      sessionId: 'canvas:terminal-a',
    })
    repo.recordLoginCheck({
      accountId: conta.id,
      providerId: 'codex',
      status: 'logged_in',
      checkedAt: agora,
      source: 'checagem',
    })
    repo.insertSwitchEvent({
      id: 'troca-1',
      kind: 'continuation',
      state: 'declined',
      sourceSessionId: 'canvas:terminal-a',
      lineageId: 'linhagem-1',
      fromAccountId: conta.id,
      fromProviderId: 'codex',
      fromLabel: 'pessoal',
      toAccountId: outra.id,
      toProviderId: 'codex',
      toLabel: 'trabalho',
      failureClass: 'limit',
      reason: 'Limite de uso da conta pessoal',
      strategy: 'manual',
      chosenBy: 'chain',
      candidates: [{ accountId: outra.id, eligible: true }],
      detectedAt: agora,
      proposedAt: agora,
      expiresAt: '2026-09-28T12:30:00.000Z',
    })

    assert.equal((await env.store.remove(conta.id, CONFIRMADO)).chainCleaned, true)

    assert.deepEqual(repo.listMembers().map((item) => item.accountId), [outra.id])
    assert.equal(repo.getCooldown(conta.id), null)
    assert.equal(repo.getLoginCheck(conta.id), null)
    const troca = repo.getSwitchEvent('troca-1')
    assert.equal(troca.fromLabel, 'pessoal', 'o registro guarda o rótulo da conta que saiu')
    assert.equal(troca.fromAccountId, conta.id)
  } finally {
    env.cleanup()
    database.close()
    fs.rmSync(databaseDir, { recursive: true, force: true })
  }
})

test('arquivo de chaves ilegível não é regravado: gravar, esquecer e remover conta do Openia recusam', async () => {
  // Antes: readSecrets devolvia {} em silêncio, e setSecret(C) regravava o
  // arquivo só com C — as chaves de A e B sumiam.
  const env = createEnvironment()

  try {
    const a = env.store.create({ providerId: 'openia', label: 'a' })
    const b = env.store.create({ providerId: 'openia', label: 'b' })
    const c = env.store.create({ providerId: 'openia', label: 'c' })
    const codex = env.store.create({ providerId: 'codex', label: 'codex' })
    await env.store.setSecret(a.id, 'chave-a')
    await env.store.setSecret(b.id, 'chave-b')

    const secretsPath = path.join(env.userData, 'config', 'cli-account-secrets.bin')
    const ilegivel = Buffer.from('cifrado-por-outro-chaveiro\u0000\u0001', 'utf8')
    fs.writeFileSync(secretsPath, ilegivel)

    await assert.rejects(() => env.store.setSecret(c.id, 'chave-c'), (error) => {
      assert.equal(error.code, 'CLI_ACCOUNT_SECRETS_UNREADABLE')
      assert.match(error.message, /ilegível/)
      return true
    })
    await assert.rejects(() => env.store.forgetSecret(a.id), { code: 'CLI_ACCOUNT_SECRETS_UNREADABLE' })
    await assert.rejects(() => env.store.remove(b.id, { confirmed: true }), { code: 'CLI_ACCOUNT_SECRETS_UNREADABLE' })
    assert.deepEqual(fs.readFileSync(secretsPath), ilegivel, 'o arquivo de chaves foi regravado')
    assert.ok(env.store.list().some((conta) => conta.id === b.id), 'a conta do Openia sumiu sem apagar a chave')

    // Uma conta sem chave (Codex) continua removível, e a lista segue legível.
    assert.equal((await env.store.remove(codex.id, { confirmed: true })).removed, true)
    assert.equal(env.store.list().find((conta) => conta.id === a.id)?.secretConfigured, false)
  } finally {
    env.cleanup()
  }
})

test('conta do Claude por chave de API guarda a chave cifrada e põe ANTHROPIC_API_KEY no ambiente', async () => {
  const env = createEnvironment()
  try {
    const conta = env.store.create({ providerId: 'claude', label: 'API', authKind: 'api-key' })
    assert.equal(conta.authKind, 'api-key')

    // Sem chave, a barreira recusa: o processo nasceria sem credencial.
    const semChave = env.store.validateAccount(conta.id, 'claude')
    assert.equal(semChave.ok, false)
    assert.match(semChave.message, /chave de API/)

    await env.store.setSecret(conta.id, 'sk-ant-chave-de-teste')
    assert.equal(env.store.validateAccount(conta.id, 'claude').ok, true)
    assert.equal(env.store.isApiKeyAccount(conta.id), true)

    const ambiente = env.store.buildEnv(conta.id, 'claude')
    assert.equal(ambiente.ANTHROPIC_API_KEY, 'sk-ant-chave-de-teste')
    assert.equal(ambiente.CLAUDE_CONFIG_DIR, path.join(env.userData, 'cli-profiles', 'claude', conta.id))

    const [publica] = env.store.list('claude')
    assert.equal(publica.secretConfigured, true)
    assert.equal(publica.authKind, 'api-key')
    assert.equal(JSON.stringify(publica).includes('sk-ant'), false)

    const arquivo = fs.readFileSync(path.join(env.userData, 'config', 'cli-account-secrets.bin'), 'utf8')
    assert.match(arquivo, /^cifrado:/)
  } finally {
    env.cleanup()
  }
})

test('com o pedido do chaveiro na tela, a conta por chave não é dada como sem chave, e abre depois da resposta', async () => {
  const env = createEnvironment()
  try {
    const contas = [['openia'], ['claude', 'api-key'], ['gemini', 'gemini-api-key']].map(([providerId, authKind]) => env.store.create({ providerId, label: 'chave', authKind }))
    for (const { id } of contas) await env.store.setSecret(id, 'chave-de-teste')
    const semChave = env.store.create({ providerId: 'openia', label: 'sem chave' })

    const { safeStorage, responder } = comPedidoAberto(fakeSafeStorage())
    const reaberta = createCliAccountStore({ userData: env.userData, homeDir: env.homeDir, safeStorage })
    for (const { id, providerId } of contas) {
      const recusa = reaberta.validateAccount(id, providerId)
      assert.equal(recusa.ok, false)
      assert.match(recusa.message, /chaveiro do sistema não a liberou/)
    }

    responder(true)
    await reaberta.pronto
    for (const { id, providerId } of contas) assert.equal(reaberta.validateAccount(id, providerId).ok, true)
    assert.match(reaberta.validateAccount(semChave.id, 'openia').message, /não tem uma chave configurada/)
  } finally {
    env.cleanup()
  }
})

test('conta do Claude com login não recebe chave nem ANTHROPIC_API_KEY', async () => {
  const env = createEnvironment()
  try {
    const conta = env.store.create({ providerId: 'claude', label: 'Max' })
    assert.equal(conta.authKind, undefined)
    assert.equal(env.store.isApiKeyAccount(conta.id), false)
    await assert.rejects(() => env.store.setSecret(conta.id, 'sk-ant-x'), /não guarda chave/)
    assert.deepEqual(Object.keys(env.store.buildEnv(conta.id, 'claude')), ['CLAUDE_CONFIG_DIR'])
    const [publica] = env.store.list('claude')
    assert.equal('secretConfigured' in publica, false)
  } finally {
    env.cleanup()
  }
})

test('a chave do Gemini entra só na conta do Gemini por chave, e em nenhuma outra conta', async () => {
  const env = createEnvironment()
  try {
    const criar = (providerId, label, authKind) => env.store.create({ providerId, label, authKind })
    const porChave = criar('gemini', 'Chave', 'gemini-api-key')
    const vertex = criar('gemini', 'Vertex', 'vertex-ai')
    await env.store.setSecret(porChave.id, 'chave-falsa-gemini')
    await env.store.setSecret(vertex.id, 'chave-falsa-vertex')
    const semChave = [criar('gemini', 'Google'), criar('claude', 'Max'), criar('codex', 'Trabalho')]

    // O app tem credenciais próprias no ambiente: nenhuma passa para a conta do Gemini.
    const doApp = { PATH: '/usr/bin', GEMINI_API_KEY: 'do-app', GOOGLE_API_KEY: 'do-app', GOOGLE_GENAI_USE_VERTEXAI: 'true' }
    const terminal = ({ id, providerId }) =>
      applyProfileEnv(doApp, { providerId, profileEnv: env.store.buildEnv(id, providerId) }, 'linux')

    const gemini = terminal(porChave)
    assert.equal(gemini.GEMINI_API_KEY, 'chave-falsa-gemini')
    assert.equal(gemini.GOOGLE_API_KEY, undefined)
    assert.equal(gemini.GOOGLE_GENAI_USE_VERTEXAI, undefined)
    const doVertex = terminal(vertex)
    assert.equal(doVertex.GOOGLE_API_KEY, 'chave-falsa-vertex')
    assert.equal(doVertex.GOOGLE_GENAI_USE_VERTEXAI, 'true')
    assert.equal(doVertex.GEMINI_API_KEY, undefined)
    for (const conta of semChave) {
      assert.equal(JSON.stringify(terminal(conta)).includes('chave-falsa'), false, conta.label)
    }
    assert.equal(terminal(semChave[0]).GEMINI_API_KEY, undefined)

    // O tipo de login já vai escolhido: a CLI não abre o campo de chave dela, que grava no cofre do sistema.
    const pasta = (conta) => env.store.buildEnv(conta.id).HOME
    const escolhido = (conta) =>
      JSON.parse(fs.readFileSync(path.join(pasta(conta), '.gemini', 'settings.json'), 'utf8')).security.auth.selectedType
    assert.equal(escolhido(porChave), 'gemini-api-key')
    assert.equal(escolhido(vertex), 'vertex-ai')
    assert.equal(fs.existsSync(path.join(pasta(semChave[0]), '.gemini')), false)

    const lista = env.store.list('gemini')
    assert.equal(lista.find((conta) => conta.id === porChave.id).secretConfigured, true)
    assert.equal(JSON.stringify(lista).includes('chave-falsa'), false)
    assert.equal(env.store.isApiKeyAccount(porChave.id), false, 'a conta do Gemini por chave abre terminal')

    const vazia = criar('gemini', 'Sem chave', 'gemini-api-key')
    const recusa = env.store.validateAccount(vazia.id, 'gemini')
    assert.equal(recusa.ok, false)
    assert.match(recusa.message, /não tem uma chave/)
    assert.equal(env.store.validateAccount(porChave.id, 'gemini').ok, true)
  } finally {
    env.cleanup()
  }
})

test('tipo de conta por chave é só o do próprio provedor', () => {
  const env = createEnvironment()
  try {
    assert.throws(
      () => env.store.create({ providerId: 'codex', label: 'X', authKind: 'api-key' }),
      /não existe para esta CLI/,
    )
    assert.throws(
      () => env.store.create({ providerId: 'claude', label: 'Y', authKind: 'outro' }),
      /não existe para esta CLI/,
    )
    assert.throws(
      () => env.store.create({ providerId: 'gemini', label: 'Z', authKind: 'api-key' }),
      /não existe para esta CLI/,
    )
    assert.throws(
      () => env.store.create({ providerId: 'claude', label: 'W', authKind: 'vertex-ai' }),
      /não existe para esta CLI/,
    )
    assert.throws(
      () => env.store.create({ providerId: 'openia', label: 'V', authKind: 'api-key' }),
      /não existe para esta CLI/,
    )
    assert.deepEqual(env.store.list(), [])
  } finally {
    env.cleanup()
  }
})

test('remover a conta do Claude por chave esquece a chave dela', async () => {
  const env = createEnvironment()
  try {
    const conta = env.store.create({ providerId: 'claude', label: 'API', authKind: 'api-key' })
    const outra = env.store.create({ providerId: 'openia', label: 'OR' })
    await env.store.setSecret(conta.id, 'sk-ant-uma')
    await env.store.setSecret(outra.id, 'sk-or-outra')
    await env.store.remove(conta.id, CONFIRMADO)
    assert.equal(env.store.buildEnv(outra.id, 'openia').OPENROUTER_API_KEY, 'sk-or-outra')
    const arquivo = fs.readFileSync(path.join(env.userData, 'config', 'cli-account-secrets.bin'), 'utf8')
    assert.equal(arquivo.includes('sk-ant-uma'), false)
  } finally {
    env.cleanup()
  }
})

test('update grava só dados inertes da sessão do GitHub e devolve a conta pública', () => {
  const env = createEnvironment()
  try {
    const conta = env.store.create({ providerId: 'github', label: 'GitHub (entrando…)' })
    assert.equal(env.store.buildEnv(conta.id).GH_CONFIG_DIR, path.join(env.userData, 'cli-profiles', 'github', conta.id))

    const publica = env.store.update(conta.id, {
      label: 'felipe',
      githubLogin: 'felipe',
      githubId: 42,
      githubName: 'Felipe',
      avatarUrl: 'https://avatars.githubusercontent.com/u/42',
      commitName: 'Felipe',
      commitEmail: '42+felipe@users.noreply.github.com',
    })

    assert.equal(publica.id, conta.id)
    assert.equal(publica.githubLogin, 'felipe')
    assert.equal(env.store.list('github')[0].commitEmail, '42+felipe@users.noreply.github.com')
  } finally {
    env.cleanup()
  }
})

test('update recusa provedor que não é github e campo fora da lista', () => {
  const env = createEnvironment()
  try {
    const codex = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const github = env.store.create({ providerId: 'github', label: 'gh' })

    assert.throws(() => env.store.update(codex.id, { label: 'novo' }), /GitHub/)
    assert.throws(() => env.store.update(github.id, { providerId: 'codex' }), /não pode ser alterado/)
    assert.throws(() => env.store.update(github.id, { id: 'outro' }), /não pode ser alterado/)
    assert.throws(() => env.store.update(github.id, { token: 'ghp_x' }), /não pode ser alterado/)
    assert.throws(() => env.store.update('nao-existe', { label: 'x' }), /não existe/)
    assert.equal(env.store.list('github')[0].providerId, 'github')
  } finally {
    env.cleanup()
  }
})

test('renomear troca só o nome, sem mexer na pasta de login', () => {
  const env = createEnvironment()

  try {
    const conta = env.store.create({ providerId: 'codex', label: 'pessoal' })
    const pasta = path.join(env.userData, 'cli-profiles', 'codex', conta.id)

    const renomeada = env.store.rename(conta.id, '  casa  ')

    assert.equal(renomeada.label, 'casa')
    assert.equal(renomeada.id, conta.id)
    assert.equal(env.store.list('codex')[0].label, 'casa')
    assert.equal(fs.existsSync(pasta), true)
  } finally {
    env.cleanup()
  }
})

test('renomear recusa nome vazio, nome repetido no mesmo provedor, conta inexistente e sessão do GitHub', () => {
  const env = createEnvironment()

  try {
    const pessoal = env.store.create({ providerId: 'codex', label: 'pessoal' })
    env.store.create({ providerId: 'codex', label: 'trabalho' })
    env.store.create({ providerId: 'claude', label: 'casa' })
    const github = env.store.create({ providerId: 'github', label: 'octocat' })

    assert.throws(() => env.store.rename(pessoal.id, '   '), /Informe um nome/)
    assert.throws(() => env.store.rename(pessoal.id, 'TRABALHO'), /já/i)
    assert.throws(() => env.store.rename('nao-existe', 'x'), /não existe/)
    assert.throws(() => env.store.rename(github.id, 'x'), /GitHub/)
    // O mesmo nome em outro provedor não é repetido.
    assert.equal(env.store.rename(pessoal.id, 'casa').label, 'casa')
  } finally {
    env.cleanup()
  }
})

test('a chave de uma conta é copiada ao guardar e sai da cópia quando a conta é removida', async () => {
  const copias = []
  const env = createEnvironment({ mirror: (antes, depois) => copias.push([Object.keys(antes), depois]) })

  try {
    const conta = env.store.create({ providerId: 'openia', label: 'chave' })
    await env.store.setSecret(conta.id, 'sk-segredo')
    await env.store.remove(conta.id, { confirmed: true })

    assert.deepEqual(copias, [
      [[], { [conta.id]: 'sk-segredo' }],
      [[conta.id], {}],
    ])
  } finally {
    env.cleanup()
  }
})
