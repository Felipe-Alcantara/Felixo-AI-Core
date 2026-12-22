'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

const handlers = new Map()
const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return {
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    }
  }
  return originalLoad.call(this, request, parent, isMain)
}
const {
  registerCliAutoInstallHandlers,
  hasManagedBinary,
} = require('./cli-auto-install.cjs')
Module._load = originalLoad
const { __setDiskStoreForTests } = require('./qa-logger.cjs')
const { getManagedCliLayout } = require('../core/managed-cli-paths.cjs')
const { readSystemNpmInstall } = require('./system-cli-update.cjs')
const { abortActiveInstalls } = require('../core/active-installs.cjs')
const {
  getManagedCliManifestEntry,
  getPinnedInstallTarget,
} = require('../core/managed-cli-manifest.cjs')
const {
  NPM_PLACEHOLDER_STUB,
  buildExecutableFor,
  buildPe,
} = require('../__fixtures__/native-executables.cjs')

const GEMINI_PINNED = getPinnedInstallTarget('gemini')

/** Máquina sem npm global: a fase do sistema não encontra nada para atualizar. */
const SEM_INSTALACAO_DO_SISTEMA = {
  resolveGlobalRoot: async () => null,
  readInstall: () => null,
  install: async () => {
    throw new Error('a fase do sistema não deveria instalar nada neste teste')
  },
}

/** Máquina sem instalação fora do npm: nenhum gerenciador real é consultado nem executado. */
const SEM_INSTALACAO_FORA_DO_NPM = {
  discover: async () => [],
  update: async () => {
    throw new Error('a fase fora do npm não deveria atualizar nada neste teste')
  },
}

/**
 * Monta um perfil isolado com o layout que o app usa em disco.
 *
 * Usa `getManagedCliLayout` — o mesmo cálculo do código de produção — em vez
 * de montar a pasta na mão: no Windows os executáveis ficam direto em
 * `clis`, não em `clis/bin`, e um fixture que ignorasse isso pulava o cenário
 * real em vez de testá-lo (era o que os quatro testes abaixo faziam).
 *
 * `managedClis` são as CLIs cujo executável já está lá — a prova de que a
 * instalação anterior continua valendo.
 */
function createProfile({ managedClis = [], managedVersions = {}, state = {} } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-auto-install-'))
  const layout = getManagedCliLayout({ userData })
  fs.mkdirSync(layout.packagesBin, { recursive: true })
  fs.mkdirSync(path.join(userData, 'config'), { recursive: true })

  for (const cli of managedClis) {
    fs.writeFileSync(path.join(layout.packagesBin, cli), '#!/bin/sh\n', 'utf8')
  }

  for (const [providerId, version] of Object.entries(managedVersions)) {
    const entry = getManagedCliManifestEntry(providerId)
    if (!entry) continue
    writePackage(layout, entry.npmPackage, version)
    if (providerId === 'claude') {
      writeClaudeExecutable(layout, buildExecutableFor(process.platform, process.arch))
    }
  }

  fs.writeFileSync(
    path.join(userData, 'config', 'cli-auto-install.json'),
    JSON.stringify(state),
    'utf8',
  )

  return {
    userData,
    appPaths: { userData, config: path.join(userData, 'config') },
    cleanup: () => fs.rmSync(userData, { recursive: true, force: true }),
  }
}

function createRunner(
  profile,
  {
    detect,
    appVersion = '0.1.103',
    installPackage,
    resolveLatestPackage,
    verifyInstallation,
    platformName = process.platform,
    arch = process.arch,
    describePath,
    userName,
    setTimeoutFn,
    clearTimeoutFn,
    // Por padrão nenhum teste toca no npm global da máquina que roda a suíte:
    // sem isto, a fase do sistema atualizaria CLIs de verdade.
    systemCli = SEM_INSTALACAO_DO_SISTEMA,
    externalCli = SEM_INSTALACAO_FORA_DO_NPM,
    // Sem espera de verdade entre as tentativas de rede: o teste que repete
    // injeta o `sleep`; os outros nunca chegam a esperar.
    networkRetry = { sleep: async () => {} },
  },
) {
  const installed = []

  const service = registerCliAutoInstallHandlers(() => null, {
    appPaths: profile.appPaths,
    appVersion,
    isPackaged: true,
    detect,
    platformName,
    arch,
    systemCli,
    externalCli,
    networkRetry,
    ...(verifyInstallation ? { verifyInstallation } : {}),
    ...(describePath ? { describePath } : {}),
    ...(userName !== undefined ? { userName } : {}),
    ...(setTimeoutFn ? { setTimeoutFn } : {}),
    ...(clearTimeoutFn ? { clearTimeoutFn } : {}),
    resolveLatestPackage:
      resolveLatestPackage ??
      (async ({ npmPackage }) => {
        const entry = ['codex', 'claude', 'gemini']
          .map((id) => getManagedCliManifestEntry(id))
          .find((candidate) => candidate?.npmPackage === npmPackage)
        return entry
          ? {
              ok: true,
              npmPackage,
              version: entry.version,
              integrity: entry.integrity,
              message: 'fixture latest',
              output: '',
            }
          : { ok: false, message: 'fixture sem latest', output: '' }
      }),
    installPackage:
      installPackage ??
      (async ({ npmPackage }) => {
        installed.push(npmPackage)
        return { ok: true, message: `${npmPackage} instalado.`, output: '' }
      }),
  })

  return { service, installed }
}

/**
 * Garante que a rodada chegou a planejar.
 *
 * Sem npm resolvido o serviço sai cedo com erro e nada é instalado — um
 * "não instalou" que passaria nos testes pelo motivo errado.
 */
function assertPlanned(status) {
  assert.notEqual(
    status.state,
    'error',
    `a rodada terminou em erro: ${status.message}`,
  )
  assert.ok(status.clis.length > 0, 'a rodada não chegou a planejar nenhuma CLI')
}

/** Só o que importa para o plano; o resto do catálogo não é usado aqui. */
function detectedOnly(ids) {
  return async (cli) => ({ detected: ids.includes(cli.id), version: '1.0.0' })
}

/** O `bin/claude.exe` que o `postinstall` deixa (ou o placeholder, quando ele não rodou). */
function writeClaudeExecutable(layout, content) {
  const binDir = path.join(layout.nodeModules, '@anthropic-ai', 'claude-code', 'bin')
  fs.mkdirSync(binDir, { recursive: true })
  fs.writeFileSync(path.join(binDir, 'claude.exe'), content)
}

function writePackage(layout, packageName, version) {
  const packageDir = path.join(layout.nodeModules, ...packageName.split('/'))
  fs.mkdirSync(packageDir, { recursive: true })
  fs.writeFileSync(
    path.join(packageDir, 'package.json'),
    JSON.stringify(version ? { version } : {}),
    'utf8',
  )
}

test(
  'atualizar o app não faz reinstalar a CLI que já foi instalada',
  async () => {
    // O caso relatado: o app publica uma versão por push, então o registro de
    // sucesso amarrado à versão nunca valia na abertura seguinte.
    const profile = createProfile({
      managedClis: ['claude', 'gemini'],
      managedVersions: {
        claude: getManagedCliManifestEntry('claude').version,
        gemini: getManagedCliManifestEntry('gemini').version,
      },
      state: {
        claude: { version: '0.1.55', ok: true, message: 'instalado' },
        gemini: { version: '0.1.86', ok: true, message: 'instalado' },
      },
    })

    try {
      const { service, installed } = createRunner(profile, {
        detect: detectedOnly(['codex']),
        appVersion: '0.1.103',
      })

      assertPlanned(await service.run('startup'))
      service.stop()

      assert.deepEqual(installed, [])
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'abrir o app atualiza uma CLI gerenciada antiga mesmo quando ela e detectada',
  async () => {
    const profile = createProfile({
      managedClis: ['gemini'],
      managedVersions: { gemini: '0.58.0' },
      state: {
        gemini: { version: '0.1.86', ok: true, message: 'instalado' },
      },
    })

    try {
      const { service, installed } = createRunner(profile, {
        detect: detectedOnly(['codex', 'claude', 'gemini']),
      })

      const status = await service.run('startup')
      service.stop()

      assertPlanned(status)
      assert.deepEqual(installed, [getPinnedInstallTarget('gemini')])
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'o Claude com o placeholder do npm no bin/claude.exe é reinstalado na abertura, mesmo com a versão em dia',
  async () => {
    // O caso relatado em 15/11/2026 ("não é compatível com a versão do Windows"):
    // o npm terminou com sucesso sem rodar o `postinstall` (`ignore-scripts=true`
    // no .npmrc) e o estado ficou "instalado". A versão no package.json era a do
    // alvo e o atalho existia, então a abertura pulava a CLI para sempre.
    const claude = getManagedCliManifestEntry('claude')
    const profile = createProfile({
      managedClis: ['claude'],
      managedVersions: { claude: claude.version },
      state: { claude: { version: '0.1.102', ok: true, message: 'instalado' } },
    })
    const layout = getManagedCliLayout({ userData: profile.userData })
    writeClaudeExecutable(layout, NPM_PLACEHOLDER_STUB)

    try {
      const { service, installed } = createRunner(profile, {
        // O stub falha no `claude --version`, então a detecção não acha o Claude.
        detect: detectedOnly(['codex', 'gemini']),
        installPackage: async ({ npmPackage }) => {
          installed.push(npmPackage)
          // A reinstalação explícita roda o `postinstall` de novo (medido com o
          // npm 11.21.2: "changed 2 packages") e o binário volta.
          writeClaudeExecutable(layout, buildExecutableFor(process.platform, process.arch))
          return { ok: true, message: `${npmPackage} instalado.`, output: '' }
        },
      })

      const status = await service.run('startup')
      service.stop()

      assertPlanned(status)
      assert.deepEqual(installed, [getPinnedInstallTarget('claude')])
      assert.equal(status.clis.find((item) => item.id === 'claude').state, 'installed')
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'usa o fallback versionado quando o registry nao responde',
  async () => {
    const profile = createProfile()

    try {
      const { service, installed } = createRunner(profile, {
        detect: detectedOnly([]),
        platformName: 'linux',
        // O alvo é o assunto aqui; a conferência do executável tem testes próprios.
        verifyInstallation: () => ({ ok: true }),
        resolveLatestPackage: async () => ({
          ok: false,
          message: 'registry indisponivel',
          output: '',
        }),
      })

      const status = await service.run('startup')
      service.stop()

      assert.equal(status.state, 'done')
      assert.deepEqual(installed, [
        getPinnedInstallTarget('codex'),
        getPinnedInstallTarget('claude'),
        getPinnedInstallTarget('gemini'),
      ])
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'uma detecção que falha e acerta na segunda tentativa não gera instalação',
  async () => {
    // A detecção roda logo depois da abertura e uma CLI lenta estoura o tempo
    // limite; sem a segunda chance ela passava por ausente e era reinstalada.
    const profile = createProfile()
    const seen = new Set()

    try {
      const { service, installed } = createRunner(profile, {
        detect: async (cli) => {
          const first = !seen.has(cli.id)
          seen.add(cli.id)
          return { detected: !first, version: '1.0.0' }
        },
      })

      assertPlanned(await service.run('startup'))
      service.stop()

      assert.deepEqual(installed, [])
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'detecta o Codex incompleto e repete a instalação automaticamente',
  async () => {
    const profile = createProfile({
      // O executável existe e o estado anterior diz que deu certo, mas a
      // optionalDependency nativa não existe: esse é o estado observado no
      // Windows quando o npm termina com código 0 cedo demais.
      managedClis: ['codex.cmd'],
      state: {
        codex: { version: '0.1.102', ok: true, message: 'Codex instalado' },
      },
    })
    const codexPackage = '@openai/codex-win32-x64'
    let installCount = 0

    try {
      const { service, installed } = createRunner(profile, {
        detect: detectedOnly(['claude', 'gemini']),
        platformName: 'win32',
        arch: 'x64',
        installPackage: async ({ npmPackage, layout }) => {
          installed.push(npmPackage)
          installCount += 1

          if (installCount === 2) {
            writePackage(layout, codexPackage)
            const vendorBin = path.join(
              layout.nodeModules,
              ...codexPackage.split('/'),
              'vendor',
              'x86_64-pc-windows-msvc',
              'bin',
            )
            fs.mkdirSync(vendorBin, { recursive: true })
            fs.writeFileSync(path.join(vendorBin, 'codex.exe'), buildPe())
            fs.writeFileSync(path.join(layout.packagesBin, 'codex.cmd'), '', 'utf8')
          }

          return {
            ok: true,
            message: `${npmPackage} instalado (tentativa ${installCount}).`,
            output: '',
          }
        },
      })

      const status = await service.run('startup')
      service.stop()

      assert.equal(status.state, 'done')
      assert.deepEqual(installed, [
        getPinnedInstallTarget('codex'),
        getPinnedInstallTarget('codex'),
      ])
      assert.match(
        status.clis.find((item) => item.id === 'codex').message,
        /reinstalação automática/,
      )
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'mostra o erro real quando a reinstalação do Codex continua incompleta',
  async () => {
    const profile = createProfile({
      managedClis: ['codex.cmd'],
      state: {
        codex: { version: '0.1.102', ok: true, message: 'Codex instalado' },
      },
    })

    try {
      const { service, installed } = createRunner(profile, {
        detect: detectedOnly(['claude', 'gemini']),
        platformName: 'win32',
        arch: 'x64',
      })

      const status = await service.run('startup')
      service.stop()

      assert.equal(status.state, 'error')
      assert.equal(installed.length, 2)
      assert.match(status.message, /^Não foi possível instalar: Codex CLI\. A instalação veio sem o programa do Codex/)
      assert.match(status.message, /Confira a internet e clique em "Tentar de novo"\.$/)
      assert.doesNotMatch(status.message, /Missing|Reinstall/)
      assert.match(
        status.clis.find((item) => item.id === 'codex').message,
        /instalação continua incompleta/,
      )
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'reinstala quando o executável que instalamos sumiu do disco',
  async () => {
    const profile = createProfile({
      managedClis: [],
      state: { gemini: { version: '0.1.86', ok: true, message: 'instalado' } },
    })

    try {
      const { service, installed } = createRunner(profile, {
        detect: detectedOnly(['codex', 'claude']),
      })

      assertPlanned(await service.run('startup'))
      service.stop()

      assert.deepEqual(installed, [GEMINI_PINNED])
    } finally {
      profile.cleanup()
    }
  },
)

test('reconhece o binário instalado pelo alias que o contrato declara (.ps1 incluído)', () => {
  // A openia declara .ps1 em `windowsAliases` porque o launcher instala assim
  // no Windows; sem ler o alias do catálogo, o app achava que sumiu e
  // reinstalava uma CLI que já estava lá.
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-alias-'))
  const layout = getManagedCliLayout({ userData })
  fs.mkdirSync(layout.packagesBin, { recursive: true })
  fs.writeFileSync(path.join(layout.packagesBin, 'openia.ps1'), '', 'utf8')

  const cli = { command: 'openia', windowsAliases: ['openia.exe', 'openia.cmd', 'openia.ps1'] }

  assert.equal(hasManagedBinary(layout, cli), true)

  fs.rmSync(userData, { recursive: true, force: true })
})

test(
  'a falha registrada continua valendo só para a versão em que aconteceu',
  async () => {
    const profile = createProfile({
      state: { gemini: { version: '0.1.103', ok: false, message: 'sem rede' } },
    })

    try {
      const mesmaVersao = createRunner(profile, {
        detect: detectedOnly(['codex', 'claude']),
        appVersion: '0.1.103',
      })
      assertPlanned(await mesmaVersao.service.run('startup'))
      mesmaVersao.service.stop()
      assert.deepEqual(mesmaVersao.installed, [])

      const versaoNova = createRunner(profile, {
        detect: detectedOnly(['codex', 'claude']),
        appVersion: '0.1.104',
      })
      assertPlanned(await versaoNova.service.run('startup'))
      versaoNova.service.stop()
      assert.deepEqual(versaoNova.installed, [GEMINI_PINNED])
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'a falha de instalação é redigida antes de ir para o status e para o disco',
  async () => {
    // O npm pode ecoar URL de registry com credencial e o caminho do usuário;
    // o estado em disco e o status vão para a interface e para suporte.
    const profile = createProfile()
    const segredo = 'npm_SEGREDO_MUITO_SECRETO_123'

    try {
      const { service } = createRunner(profile, {
        detect: detectedOnly(['codex', 'claude']),
        installPackage: async () => ({
          ok: false,
          message: `falhou em https://usuario:${segredo}@registry.exemplo/pkg?token=${segredo} (${os.homedir()})`,
          output: `//registry.exemplo/:_authToken=${segredo}`,
        }),
      })

      const status = await service.run('startup')
      service.stop()
      // Instalação que falha termina a rodada em `error` — é o resultado
      // esperado aqui, então o helper `assertPlanned` não serve.
      assert.ok(status.clis.length > 0, 'a rodada não chegou a planejar nenhuma CLI')
      assert.ok(status.clis.some((item) => item.state === 'failed'))

      const persisted = fs.readFileSync(
        path.join(profile.userData, 'config', 'cli-auto-install.json'),
        'utf8',
      )
      for (const surface of [persisted, JSON.stringify(status)]) {
        assert.equal(surface.includes(segredo), false, 'o segredo vazou')
        assert.equal(surface.includes('registry.exemplo/pkg'), false, 'a URL vazou')
        assert.equal(surface.includes(os.homedir()), false, 'o home vazou')
      }
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'clis:diagnose só lê: separa ausente de invisível e nunca instala',
  async () => {
    const profile = createProfile({ managedClis: ['gemini'] })

    try {
      const { service, installed } = createRunner(profile, {
        detect: async (cli) => ({
          detected: cli.id === 'codex',
          version: cli.id === 'codex' ? '1.0.0' : null,
          path: null,
          reason: cli.id === 'codex' ? null : 'not-found',
          attempts: [],
        }),
        platformName: 'linux',
        verifyInstallation: () => ({ ok: true }),
      })

      const { ok, diagnoses, supportText } = await handlers.get('clis:diagnose')()
      service.stop()

      assert.equal(ok, true)
      const byId = Object.fromEntries(diagnoses.map((item) => [item.id, item]))
      assert.equal(byId.codex.recommendInstall, false, 'binário válido não recomenda instalar')
      assert.equal(byId.gemini.cause, 'path', 'instalada pelo app mas invisível é PATH')
      assert.equal(byId.gemini.recommendInstall, false)
      assert.equal(byId.claude.cause, 'not-installed')
      assert.equal(byId.claude.recommendInstall, true)
      assert.match(supportText, /próxima ação:/)
      assert.deepEqual(installed, [], 'diagnosticar não pode instalar')
    } finally {
      profile.cleanup()
    }
  },
)

test(
  'clis:diagnose devolve o PATH efetivo minimizado e acha nele a pasta gerenciada',
  async () => {
    const profile = createProfile({ managedClis: ['gemini'] })
    const { packagesBin } = getManagedCliLayout({ userData: profile.userData })

    try {
      const { service } = createRunner(profile, {
        detect: async () => ({
          detected: false,
          version: null,
          path: null,
          reason: 'not-found',
          attempts: [],
        }),
        platformName: process.platform,
        verifyInstallation: () => ({ ok: true }),
        userName: 'conta-teste',
        describePath: () => [
          { position: 1, origin: 'usuario', path: path.join(os.homedir(), '.local', 'bin') },
          { position: 2, origin: 'processo', path: path.join(path.sep, 'opt', 'conta-teste', 'bin') },
          { position: 3, origin: 'gerenciada', path: packagesBin },
        ],
      })

      const { effectivePath, diagnoses, supportText } = await handlers.get('clis:diagnose')()
      service.stop()

      assert.deepEqual(
        effectivePath.slice(0, 2),
        [
          { position: 1, origin: 'usuario', path: path.join('~', '.local', 'bin') },
          { position: 2, origin: 'processo', path: path.join(path.sep, 'opt', '<usuario>', 'bin') },
        ],
      )
      const gemini = diagnoses.find((item) => item.id === 'gemini')
      assert.equal(gemini.cause, 'path')
      assert.equal(gemini.managedDir.position, 3)
      assert.match(supportText, /PATH que o app enxerga \(3 pastas/)
      for (const surface of [supportText, JSON.stringify(effectivePath)]) {
        assert.equal(surface.includes('conta-teste'), false, 'o nome da conta vazou')
        assert.equal(surface.includes(os.homedir()), false, 'o home vazou')
      }
    } finally {
      profile.cleanup()
    }
  },
)

/** npm global falso, com estado: a versão no disco muda depois de instalar. */
function sistemaFalso({ versoes, instalar = 'ok', executaveis = {} }) {
  const atuais = { ...versoes }
  const shims = { ...executaveis }
  const instalados = []
  return {
    instalados,
    systemCli: {
      resolveGlobalRoot: async () => path.join(os.tmpdir(), 'npm-global-falso'),
      readInstall: ({ npmPackage }) =>
        npmPackage in atuais
          ? {
              version: atuais[npmPackage],
              packageDir: path.join(os.tmpdir(), 'npm-global-falso', npmPackage),
              ...(npmPackage in shims ? { executableReady: shims[npmPackage] } : {}),
            }
          : null,
      install: async ({ npmPackage }) => {
        instalados.push(npmPackage)
        const at = npmPackage.lastIndexOf('@')
        if (instalar === 'rede-uma-vez' && instalados.length === 1) {
          return { ok: false, busy: false, message: 'O npm falhou.', output: 'npm error code ECONNRESET' }
        }
        if (instalar === 'ok' || instalar === 'rede-uma-vez') {
          atuais[npmPackage.slice(0, at)] = npmPackage.slice(at + 1)
          shims[npmPackage.slice(0, at)] = true
        }
        if (instalar === 'em-uso') return { ok: false, busy: true, message: 'EBUSY', output: 'npm error code EBUSY' }
        return { ok: true, busy: false, message: 'instalado', output: '' }
      },
    },
  }
}

test('repara o shim ausente de uma CLI global mesmo quando a versao do pacote ja esta em dia', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const sistema = sistemaFalso({
    versoes: { [claude.npmPackage]: claude.version },
    executaveis: { [claude.npmPackage]: false },
  })

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      systemCli: sistema.systemCli,
    })
    const status = await service.run('startup')
    service.stop()

    assert.deepEqual(sistema.instalados, [`${claude.npmPackage}@${claude.version}`])
    assert.equal(status.systemUpdates.find((item) => item.id === 'claude').action, 'updated')
    assert.match(status.systemUpdates.find((item) => item.id === 'claude').message, /reparada/)
  } finally {
    profile.cleanup()
  }
})

test('atualiza a CLI do npm global do sistema para o mesmo alvo e avisa no status', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const sistema = sistemaFalso({ versoes: { [claude.npmPackage]: '2.1.200' } })

  try {
    const { service, installed } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      systemCli: sistema.systemCli,
    })
    const status = await service.run('startup')
    service.stop()

    assertPlanned(status)
    assert.deepEqual(installed, [])
    assert.deepEqual(sistema.instalados, [`${claude.npmPackage}@${claude.version}`])
    assert.deepEqual(status.updates, [
      { id: 'claude', name: status.updates[0].name, scope: 'sistema', from: '2.1.200', to: claude.version },
    ])
    assert.equal(status.state, 'done')
  } finally {
    profile.cleanup()
  }
})

/** Instalações fora do npm falsas: o gerenciador "atualiza" devolvendo o resultado que o teste manda. */
function foraDoNpmFalso({ instalacoes, resultado }) {
  const chamadas = []
  return {
    chamadas,
    externalCli: {
      discover: async ({ cli }) => (cli.id === 'claude' ? instalacoes : []),
      update: async (options) => {
        chamadas.push(`${options.install.origin} ${options.to}`)
        return resultado(options)
      },
    },
  }
}

const HOMEBREW = { origin: 'homebrew', label: 'Homebrew', path: '/brew/bin/claude', version: '2.1.200' }

function readAttempts(profile) {
  return JSON.parse(fs.readFileSync(path.join(profile.userData, 'config', 'cli-auto-install.json'), 'utf8'))
}

test('atualiza o Claude do Homebrew e do Volta e avisa com a origem e o canal', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const fora = foraDoNpmFalso({
    instalacoes: [HOMEBREW, { ...HOMEBREW, origin: 'volta', label: 'Volta' }],
    resultado: ({ install, to }) =>
      install.origin === 'homebrew'
        ? { ok: true, busy: false, message: '', output: '', version: '2.1.250', note: 'o canal do Homebrew esta na 2.1.250' }
        : { ok: true, busy: false, message: '', output: '', version: to },
  })

  try {
    const { service } = createRunner(profile, { detect: detectedOnly(['codex', 'claude', 'gemini']), externalCli: fora.externalCli })
    const status = await service.run('startup')
    service.stop()

    assertPlanned(status)
    assert.deepEqual(fora.chamadas, [`homebrew ${claude.version}`, `volta ${claude.version}`])
    assert.deepEqual(
      status.updates.map(({ scope, origin, from, to, note }) => ({ scope, origin, from, to, note })),
      [
        { scope: 'sistema', origin: 'Homebrew', from: '2.1.200', to: '2.1.250', note: 'o canal do Homebrew esta na 2.1.250' },
        { scope: 'sistema', origin: 'Volta', from: '2.1.200', to: claude.version, note: undefined },
      ],
    )
    assert.equal(status.state, 'done')
  } finally {
    profile.cleanup()
  }
})

test('fora do npm, a busca e o comando enxergam o PATH da detecção, depois do da pessoa', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const anterior = process.env.FELIXO_CLI_PATHS
  process.env.FELIXO_CLI_PATHS = profile.userData
  const recebidos = []

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      externalCli: {
        discover: async ({ cli, env }) => {
          recebidos.push(env)
          return cli.id === 'claude' ? [HOMEBREW] : []
        },
        update: async ({ env, to }) => {
          recebidos.push(env)
          return { ok: true, busy: false, message: '', output: '', version: to }
        },
      },
    })
    await service.run('startup')
    service.stop()

    assert.equal(recebidos.length, 4)
    for (const env of recebidos) {
      const pastas = (env.PATH ?? env.Path).split(path.delimiter)
      assert.ok(pastas.includes(profile.userData))
      assert.equal(pastas[0], (process.env.PATH ?? process.env.Path).split(path.delimiter)[0])
    }
  } finally {
    if (anterior === undefined) delete process.env.FELIXO_CLI_PATHS
    else process.env.FELIXO_CLI_PATHS = anterior
    profile.cleanup()
  }
})

test('quem desligou a atualização do Claude não é atualizado e a mensagem avisa', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const fora = foraDoNpmFalso({
    instalacoes: [{ ...HOMEBREW, locked: 'DISABLE_UPDATES está ligado em settings.json' }],
    resultado: () => {
      throw new Error('nao deveria atualizar')
    },
  })

  try {
    const { service } = createRunner(profile, { detect: detectedOnly(['codex', 'claude', 'gemini']), externalCli: fora.externalCli })
    const status = await service.run('startup')
    service.stop()

    assertPlanned(status)
    assert.deepEqual(fora.chamadas, [])
    assert.deepEqual(status.updates, [])
    assert.match(status.message, /desligada na configuração do Claude \(DISABLE_UPDATES está ligado em settings\.json\); o app não mexeu/)
    assert.equal(readAttempts(profile)['externo:homebrew:claude'], undefined)
  } finally {
    profile.cleanup()
  }
})

test('o gerenciador que não trouxe versão nova registra a falha e não tenta de novo na abertura seguinte', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const fora = foraDoNpmFalso({
    instalacoes: [HOMEBREW],
    resultado: () => ({ ok: false, busy: false, message: 'Homebrew não trouxe versão nova.', output: '', version: '2.1.200' }),
  })

  try {
    const first = createRunner(profile, { detect: detectedOnly(['codex', 'claude', 'gemini']), externalCli: fora.externalCli })
    const status = await first.service.run('startup')
    first.service.stop()
    assert.equal(status.systemUpdates[0].action, 'failed')
    assert.deepEqual(status.updates, [])

    const second = createRunner(profile, { detect: detectedOnly(['codex', 'claude', 'gemini']), externalCli: fora.externalCli })
    const again = await second.service.run('startup')
    second.service.stop()
    assert.equal(again.systemUpdates[0].action, 'skipped')
    assert.equal(fora.chamadas.length, 1)
  } finally {
    profile.cleanup()
  }
})

test('arquivo em uso numa instalação fora do npm vira adiamento, sem registrar falha', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const fora = foraDoNpmFalso({
    instalacoes: [HOMEBREW],
    resultado: () => ({ ok: false, busy: true, message: 'EBUSY', output: 'EBUSY', version: '2.1.200' }),
  })

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      externalCli: fora.externalCli,
      setTimeoutFn: () => ({ unref() {} }),
      clearTimeoutFn: () => {},
    })
    const status = await service.run('startup')
    service.stop()

    assert.equal(status.systemUpdates[0].action, 'deferred')
    assert.match(status.message, /nova tentativa em 5 min/)
    assert.equal(readAttempts(profile)['externo:homebrew:claude'], undefined)
  } finally {
    profile.cleanup()
  }
})

test('o npm global que terminou sem trocar a versão no disco conta como falha', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const sistema = sistemaFalso({ versoes: { [claude.npmPackage]: '2.1.200' }, instalar: 'sem-efeito' })

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      systemCli: sistema.systemCli,
    })
    const status = await service.run('startup')
    service.stop()

    assert.equal(status.systemUpdates[0].action, 'failed')
    assert.deepEqual(status.updates, [])
  } finally {
    profile.cleanup()
  }
})

test('arquivo em uso no npm global vira adiamento com nova tentativa, sem registrar falha', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const sistema = sistemaFalso({ versoes: { [claude.npmPackage]: '2.1.200' }, instalar: 'em-uso' })

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      systemCli: sistema.systemCli,
    })
    const status = await service.run('startup')
    service.stop()

    assert.equal(status.systemUpdates[0].action, 'deferred')
    assert.match(status.message, /nova tentativa em 5 min/)
    const state = JSON.parse(fs.readFileSync(path.join(profile.userData, 'config', 'cli-auto-install.json'), 'utf8'))
    assert.equal(state['sistema:claude'], undefined)
  } finally {
    profile.cleanup()
  }
})

test('instala o alvo confirmado no registry com a lista de versões revalidada, e o do manifesto pelo cache', async () => {
  const rodar = async (resolveLatestPackage) => {
    const profile = createProfile()
    const opcoes = []
    try {
      const { service } = createRunner(profile, {
        detect: detectedOnly(['claude', 'gemini']),
        verifyInstallation: () => ({ ok: true }),
        ...(resolveLatestPackage ? { resolveLatestPackage } : {}),
        installPackage: async (options) => {
          opcoes.push(options)
          return { ok: true, message: `${options.npmPackage} instalado.`, output: '' }
        },
      })
      assertPlanned(await service.run('startup'))
      service.stop()
      return opcoes
    } finally {
      profile.cleanup()
    }
  }

  const doRegistry = await rodar()
  const doManifesto = await rodar(async () => ({ ok: false, message: 'registry fora do ar', output: '' }))

  assert.deepEqual(doRegistry.map((options) => options.preferOnline), [true])
  assert.deepEqual(doManifesto.map((options) => options.preferOnline), [false])
  // O cache continua sendo usado nos dois casos: só a lista de versões é revalidada.
  assert.ok(doRegistry[0].cacheDir)
  assert.ok(doManifesto[0].cacheDir)
})

test('com o registry fora do ar, repara a cópia incompleta sem voltar para a versão do manifesto', async () => {
  const rodar = async (instalada, { ok = true } = {}) => {
    const profile = createProfile({ managedVersions: { codex: instalada } })
    const pedidos = []
    try {
      const { service } = createRunner(profile, {
        detect: detectedOnly(['claude', 'gemini']),
        verifyInstallation: () => ({ ok: true }),
        resolveLatestPackage: async () => ({ ok: false, message: 'registry indisponivel', output: '' }),
        installPackage: async ({ npmPackage, expectedIntegrity }) => {
          pedidos.push({ npmPackage, comHash: Boolean(expectedIntegrity) })
          return { ok, message: ok ? 'instalado' : 'falhou', output: '' }
        },
      })
      const status = await service.run('startup')
      // A nova tentativa de minutos depois não repete o mesmo alvo que falhou.
      if (!ok) await service.run('retry')
      service.stop()
      return { pedidos, updates: status.updates }
    } finally {
      profile.cleanup()
    }
  }

  // Mais nova que a do manifesto: repara ela mesma, sem o hash que é de outra versão.
  const reparo = await rodar('999.0.0-alpha.6')
  assert.deepEqual(reparo.pedidos, [{ npmPackage: '@openai/codex@999.0.0-alpha.6', comHash: false }])
  assert.deepEqual(reparo.updates, [], 'reparar não é mudar de versão')
  assert.equal((await rodar('999.0.0-alpha.6', { ok: false })).pedidos.length, 1)
  // Mais antiga: segue para a do manifesto, conferida pelo hash.
  const antiga = await rodar('0.1.0')
  assert.deepEqual(antiga.pedidos, [{ npmPackage: getPinnedInstallTarget('codex'), comHash: true }])
})

// Falha de rede na instalação: antes só existia retry para "instalou mas a verificação falhou".
// Uma queda de conexão na abertura do app marcava a CLI como "já tentou nesta versão" e ela
// só voltava a instalar numa atualização do app ou no "Tentar de novo" manual.
const SAIDA_DE_REDE = 'npm error code ENOTFOUND\nnpm error network This is a problem related to network connectivity.'
const SAIDA_DE_PACOTE_INEXISTENTE = 'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/pacote-que-nao-existe'

test('uma falha ao consultar o registry agenda nova verificacao mesmo sem instalacao pendente', async () => {
  const versions = Object.fromEntries(
    ['codex', 'claude', 'gemini'].map((id) => [id, getManagedCliManifestEntry(id).version]),
  )
  const profile = createProfile({ managedClis: ['codex', 'claude', 'gemini'], managedVersions: versions })
  const timers = []

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      resolveLatestPackage: async () => ({ ok: false, message: 'registry indisponivel', output: '' }),
      setTimeoutFn: (callback, delayMs) => {
        const timer = { callback, delayMs, unref: () => {} }
        timers.push(timer)
        return timer
      },
      clearTimeoutFn: () => {},
    })
    const status = await service.run('startup')
    service.stop()

    assert.match(status.message, /Registry indisponível; nova verificação em 5 min\./)
    assert.ok(timers.some((timer) => timer.delayMs === 5 * 60 * 1000), 'a nova verificacao nao foi agendada')
  } finally {
    profile.cleanup()
  }
})

test('o log guarda o fim do que o npm escreveu quando a consulta estoura, sem o caminho da pessoa', async () => {
  const profile = createProfile()
  const gravados = []
  __setDiskStoreForTests({ append: async (entry) => gravados.push(entry) })
  const npm = Array.from({ length: 20 }, (_, n) => `npm verbose linha ${n} C:\\Users\\Ana\\npm-cache`).join('\n')

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      resolveLatestPackage: async ({ npmPackage }) =>
        npmPackage === getManagedCliManifestEntry('codex').npmPackage
          ? { ok: false, message: 'A instalacao passou do tempo limite.', stderr: npm }
          : {
              ok: true,
              version: '9.9.9',
              integrity: 'sha512-x',
              retried: true,
              stalledLog: npm,
            },
      installPackage: async () => ({ ok: true, message: 'instalado.', output: '' }),
      verifyInstallation: () => ({ ok: true }),
    })
    await service.run('startup')
    service.stop()

    const consultas = gravados.filter((entry) => entry.message.startsWith('Registry '))
    assert.equal(consultas.length, 3)
    for (const { details } of consultas) {
      assert.equal(details.npm.length, 12)
      assert.match(details.npm.at(-1), /linha 19/)
      assert.doesNotMatch(details.npm.join('\n'), /Ana/)
    }
  } finally {
    __setDiskStoreForTests(null)
    profile.cleanup()
  }
})

test('uma queda de rede na instalação é repetida sozinha e a CLI acaba instalada', async () => {
  const profile = createProfile()
  const tentativas = []
  const esperas = []

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'gemini']),
      verifyInstallation: () => ({ ok: true }),
      networkRetry: { delaysMs: [7, 9], sleep: async (ms) => esperas.push(ms) },
      installPackage: async ({ npmPackage }) => {
        tentativas.push(npmPackage)
        return tentativas.length < 3
          ? { ok: false, message: 'Nao foi possivel instalar.', output: SAIDA_DE_REDE }
          : { ok: true, message: `${npmPackage} instalado.`, output: '' }
      },
    })
    const status = await service.run('startup')
    service.stop()

    assertPlanned(status)
    assert.equal(tentativas.length, 3, 'a primeira tentativa e as duas novas')
    assert.deepEqual(esperas, [7, 9])
    assert.equal(status.clis.find((item) => item.id === 'claude').state, 'installed')
    const state = JSON.parse(fs.readFileSync(path.join(profile.userData, 'config', 'cli-auto-install.json'), 'utf8'))
    assert.equal(state.claude.ok, true)
  } finally {
    profile.cleanup()
  }
})

test('o status e o log dizem que a rede falhou enquanto a instalação espera para tentar de novo', async () => {
  const profile = createProfile()
  const mensagens = []
  const janela = { webContents: { isDestroyed: () => false, send: (_canal, status) => mensagens.push(status.message) } }

  try {
    const service = registerCliAutoInstallHandlers(() => janela, {
      appPaths: profile.appPaths,
      appVersion: '0.1.103',
      detect: detectedOnly(['codex', 'gemini']),
      systemCli: SEM_INSTALACAO_DO_SISTEMA,
      verifyInstallation: () => ({ ok: true }),
      networkRetry: { delaysMs: [0], retries: 1, sleep: async () => {} },
      resolveLatestPackage: async () => ({ ok: false, message: 'fixture sem latest', output: '' }),
      installPackage: (() => {
        let chamadas = 0
        return async ({ npmPackage }) => {
          chamadas += 1
          return chamadas === 1
            ? { ok: false, message: 'Nao foi possivel instalar.', output: SAIDA_DE_REDE }
            : { ok: true, message: `${npmPackage} instalado.`, output: '' }
        }
      })(),
    })
    await service.run('startup')
    service.stop()

    assert.ok(
      mensagens.some((mensagem) => /Sem resposta da rede.*tentando de novo \(1 de 1\)/.test(mensagem)),
      `nenhuma mensagem de nova tentativa em: ${JSON.stringify(mensagens)}`,
    )
  } finally {
    profile.cleanup()
  }
})

test('falha que a rede não explica (pacote inexistente) não é repetida', async () => {
  const profile = createProfile()
  let tentativas = 0

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'gemini']),
      verifyInstallation: () => ({ ok: true }),
      installPackage: async () => {
        tentativas += 1
        return { ok: false, message: 'Nao foi possivel instalar.', output: SAIDA_DE_PACOTE_INEXISTENTE }
      },
    })
    const status = await service.run('startup')
    service.stop()

    assert.equal(tentativas, 1)
    assert.equal(status.clis.find((item) => item.id === 'claude').state, 'failed')
  } finally {
    profile.cleanup()
  }
})

/** O registry de volta, oferecendo a mesma versão que o manifesto do release já fixava. */
async function latestDoManifesto({ npmPackage }) {
  const entry = ['codex', 'claude', 'gemini']
    .map((id) => getManagedCliManifestEntry(id))
    .find((candidate) => candidate.npmPackage === npmPackage)
  return { ok: true, npmPackage, version: entry.version, integrity: entry.integrity, output: '' }
}

test('sem rede a repetição não roda o npm, e o registry de volta instala sozinho a mesma versão', async () => {
  // O Codex do app abre, mas está atrás; o Claude falta.
  const profile = createProfile({ managedClis: ['codex.cmd'], managedVersions: { codex: '0.1.0' } })
  let online = false
  const pedidos = []

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['gemini']),
      verifyInstallation: () => ({ ok: true }),
      setTimeoutFn: () => ({ unref() {} }),
      clearTimeoutFn: () => {},
      resolveLatestPackage: async (options) =>
        online ? latestDoManifesto(options) : { ok: false, message: 'sem rede', output: '' },
      installPackage: async ({ npmPackage }) => {
        pedidos.push(npmPackage)
        return online
          ? { ok: true, message: `${npmPackage} instalado.`, output: '' }
          : { ok: false, message: 'Nao foi possivel instalar.', output: SAIDA_DE_REDE }
      },
    })
    const abertura = await service.run('startup')
    const naAbertura = pedidos.length
    const primeira = await service.run('retry')
    await new Promise((resolve) => setTimeout(resolve, 5))
    const segunda = await service.run('retry')

    assert.equal(abertura.state, 'error')
    assert.equal(pedidos.length, naAbertura, 'sem registry a repetição não roda o npm')
    assert.equal(primeira.state, 'error')
    assert.equal(primeira.clis.find((item) => item.id === 'codex').state, 'skipped', 'o Codex que abre não vira falha')
    assert.match(primeira.message, /Claude Code CLI\. Sem rede; o app tenta de novo quando a conexão voltar\./)
    assert.doesNotMatch(primeira.message, /Tentar de novo/)
    assert.equal(segunda.updatedAt, primeira.updatedAt, 'o aviso que a pessoa fechou não volta a cada 5 min')

    online = true
    const volta = await service.run('retry')
    service.stop()

    assert.deepEqual(pedidos.slice(naAbertura), [getPinnedInstallTarget('codex'), getPinnedInstallTarget('claude')])
    assert.equal(volta.state, 'done')
  } finally {
    profile.cleanup()
  }
})

test('com o registry respondendo, o download que falha por rede só é repetido na próxima abertura', async () => {
  const profile = createProfile()
  let tentativas = 0

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'gemini']),
      verifyInstallation: () => ({ ok: true }),
      installPackage: async () => {
        tentativas += 1
        return { ok: false, message: 'Nao foi possivel instalar.', output: SAIDA_DE_REDE }
      },
    })
    await service.run('startup')
    // A repetição pode vir por outro motivo (arquivo travado de outra CLI).
    const repetida = await service.run('retry')
    service.stop()

    assert.equal(tentativas, 3, 'só as da abertura')
    assert.equal(repetida.state, 'error')
    assert.match(repetida.message, /A rede falhou nas 3 tentativas.*Tentar de novo/)

    const reabertura = createRunner(profile, {
      detect: detectedOnly(['codex', 'gemini']),
      verifyInstallation: () => ({ ok: true }),
    })
    await reabertura.service.run('startup')
    reabertura.service.stop()

    assert.deepEqual(reabertura.installed, [getPinnedInstallTarget('claude')])
  } finally {
    profile.cleanup()
  }
})

test('com a rede fora o tempo todo, desiste depois das tentativas e registra a falha da versão', async () => {
  const profile = createProfile()
  let tentativas = 0

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'gemini']),
      verifyInstallation: () => ({ ok: true }),
      installPackage: async () => {
        tentativas += 1
        return { ok: false, message: 'Nao foi possivel instalar.', output: SAIDA_DE_REDE }
      },
    })
    const status = await service.run('startup')
    service.stop()

    assert.equal(tentativas, 3, 'a primeira tentativa e as duas novas, nunca mais que isso')
    const claude = status.clis.find((item) => item.id === 'claude')
    assert.equal(claude.state, 'failed')
    assert.match(claude.message, /A rede falhou nas 3 tentativas/)
    const state = JSON.parse(fs.readFileSync(path.join(profile.userData, 'config', 'cli-auto-install.json'), 'utf8'))
    assert.equal(state.claude.ok, false)
    // Fica no estado para o diagnóstico, mas não vale como "já tentei nesta versão".
    assert.equal(state.claude.network, true)
  } finally {
    profile.cleanup()
  }
})

/** Instalação que só termina quando o app, fechando, manda parar. */
function instalacaoQueEspera() {
  const pedidos = []
  let avisar
  const comecou = new Promise((resolve) => (avisar = resolve))
  const instalar = ({ npmPackage, signal }) => {
    pedidos.push(npmPackage)
    avisar()
    return new Promise((resolve) => {
      signal.addEventListener('abort', () =>
        resolve({ ok: false, cancelled: true, message: 'A instalacao foi cancelada.', output: '' }),
      )
    })
  }
  return { pedidos, comecou, instalar }
}

test('fechar o app no meio da rodada para o npm, não registra falha e não passa à próxima CLI', async () => {
  const profile = createProfile()
  const { pedidos, comecou, instalar } = instalacaoQueEspera()
  const agendados = []

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly([]),
      // Sem registry, uma rodada completa agendaria nova verificação.
      resolveLatestPackage: async () => ({ ok: false, message: 'sem rede' }),
      installPackage: instalar,
      setTimeoutFn: (callback) => agendados.push(callback),
      clearTimeoutFn: () => {},
    })
    const rodada = service.run('startup')
    await comecou
    await abortActiveInstalls()
    await rodada

    assert.equal(pedidos.length, 1, 'a próxima CLI não pode começar')
    assert.equal(agendados.length, 1, 'só o timer da abertura')
    const state = JSON.parse(fs.readFileSync(path.join(profile.userData, 'config', 'cli-auto-install.json'), 'utf8'))
    assert.deepEqual(state, {}, 'a próxima abertura precisa tentar de novo')
  } finally {
    profile.cleanup()
  }
})

test('fechar o app no meio da atualização do npm do sistema também para o npm, sem registrar falha', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const { pedidos, comecou, instalar } = instalacaoQueEspera()
  // Pasta que não existe: a guarda da versão anterior fica de fora e só a chamada importa.
  const packageDir = path.join(profile.userData, 'sem-global', 'claude-code')

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      verifyInstallation: () => ({ ok: true }),
      systemCli: {
        resolveGlobalRoot: async () => path.dirname(packageDir),
        readInstall: ({ npmPackage }) =>
          npmPackage === claude.npmPackage
            ? { version: '2.1.200', packageDir, executablePath: path.join(packageDir, 'claude'), executableReady: true }
            : null,
        install: instalar,
      },
    })
    const rodada = service.run('startup')
    await comecou
    await abortActiveInstalls()
    await rodada
    service.stop()

    assert.equal(pedidos.length, 1)
    const state = JSON.parse(fs.readFileSync(path.join(profile.userData, 'config', 'cli-auto-install.json'), 'utf8'))
    assert.deepEqual(state, {})
  } finally {
    profile.cleanup()
  }
})

test('a atualização do npm global do sistema também repete quando a rede cai', async () => {
  const claude = getManagedCliManifestEntry('claude')
  const profile = createProfile({ managedClis: ['claude'], managedVersions: { claude: claude.version } })
  const sistema = sistemaFalso({ versoes: { [claude.npmPackage]: '2.1.200' }, instalar: 'rede-uma-vez' })

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      systemCli: sistema.systemCli,
    })
    const status = await service.run('startup')
    service.stop()

    assertPlanned(status)
    assert.equal(sistema.instalados.length, 2, 'a primeira tentativa e uma nova')
    assert.equal(status.systemUpdates[0].action, 'updated')
  } finally {
    profile.cleanup()
  }
})

test('os atalhos node e npm que apontam para a pasta antiga do app são regravados já na abertura', () => {
  const profile = createProfile()
  const { runtimeBin } = getManagedCliLayout({ userData: profile.appPaths.userData })
  const atalho = path.join(runtimeBin, process.platform === 'win32' ? 'node.cmd' : 'node')
  fs.mkdirSync(runtimeBin, { recursive: true })
  fs.writeFileSync(atalho, 'pasta-antiga')
  try {
    createRunner(profile, { detect: detectedOnly([]) }).service.stop()
    assert.match(fs.readFileSync(atalho, 'utf8'), new RegExp(process.execPath.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')))
  } finally {
    profile.cleanup()
  }
})

/** Claude completo num layout do npm: serve para a cópia do app e para o npm global do sistema. */
function escreverClaude(layout, version, executavel = buildExecutableFor(process.platform, process.arch)) {
  fs.mkdirSync(layout.packagesBin, { recursive: true })
  fs.rmSync(path.join(layout.nodeModules, '@anthropic-ai', 'claude-code'), { recursive: true, force: true })
  writePackage(layout, '@anthropic-ai/claude-code', version)
  writeClaudeExecutable(layout, executavel)
  fs.writeFileSync(path.join(layout.packagesBin, 'claude'), '#!/bin/sh\n', 'utf8')
}

test('a atualização que termina incompleta devolve a versão anterior, no app e no npm do sistema', async () => {
  // 22/12/2026: o npm terminou com código 0 sem o binário e as duas cópias ficaram sem abrir.
  const { npmPackage, version: alvo } = getManagedCliManifestEntry('claude')
  const profile = createProfile()
  const app = getManagedCliLayout({ userData: profile.userData })
  const sistema = getManagedCliLayout({ userData: path.join(profile.userData, 'sistema') })
  escreverClaude(app, '2.1.200')
  escreverClaude(sistema, '2.1.200')
  const npmSemBinario = (layout) => async (options) => {
    escreverClaude(layout, options.npmPackage.split('@').at(-1), NPM_PLACEHOLDER_STUB)
    return { ok: true, busy: false, message: 'instalado', output: '' }
  }

  try {
    const { service } = createRunner(profile, {
      detect: detectedOnly(['codex', 'claude', 'gemini']),
      installPackage: npmSemBinario(app),
      systemCli: {
        resolveGlobalRoot: async () => sistema.nodeModules,
        readInstall: readSystemNpmInstall,
        install: npmSemBinario(sistema),
      },
    })
    const status = await service.run('startup')
    service.stop()

    for (const [onde, layout] of Object.entries({ app, sistema })) {
      const install = readSystemNpmInstall({ globalRoot: layout.nodeModules, npmPackage, command: 'claude' })
      assert.deepEqual([install.version, install.executableReady], ['2.1.200', true], `a cópia do ${onde} não voltou`)
    }
    assert.equal(fs.existsSync(`${app.root}-anterior`), false)
    const claude = status.clis.find((item) => item.id === 'claude')
    assert.equal(claude.restored, true)
    assert.equal(
      status.message,
      `${claude.name} não foi atualizada para a ${alvo}. A versão 2.1.200 voltou e continua funcionando. Você não precisa fazer nada: o app tenta de novo quando sair outra versão.`,
    )
    assert.equal(status.systemUpdates[0].action, 'failed')
    assert.match(status.systemUpdates[0].message, /do sistema não foi atualizada.*2\.1\.200 voltou/)
  } finally {
    profile.cleanup()
  }
})

test('a cópia quebrada é consertada na próxima abertura, mesmo com a falha registrada para o mesmo alvo', async () => {
  const { version } = getManagedCliManifestEntry('claude')
  const estragos = {
    'sem o programa': (layout) => writeClaudeExecutable(layout, NPM_PLACEHOLDER_STUB),
    // Task de 17/11/2026: o pacote estava lá, o atalho do npm não.
    'sem o atalho': (layout) => fs.rmSync(path.join(layout.packagesBin, 'claude')),
  }

  for (const [estrago, estragar] of Object.entries(estragos)) {
    const profile = createProfile({
      state: { claude: { version: '0.1.694', targetVersion: version, ok: false, message: 'incompleta' } },
    })
    const layout = getManagedCliLayout({ userData: profile.userData })
    escreverClaude(layout, version)
    estragar(layout)

    try {
      const { service, installed } = createRunner(profile, {
        appVersion: '0.1.694',
        // A do sistema abre: antes ela fazia a cópia do app passar por "presente".
        detect: detectedOnly(['codex', 'claude', 'gemini']),
        installPackage: async ({ npmPackage }) => {
          installed.push(npmPackage)
          escreverClaude(layout, version)
          return { ok: true, message: `${npmPackage} instalado.`, output: '' }
        },
      })
      const status = await service.run('startup')

      assert.deepEqual(installed, [getPinnedInstallTarget('claude')], estrago)
      assert.equal(status.state, 'done', estrago)
      assert.equal(service.inspectManaged('claude').complete, true, estrago)
      assert.equal(readAttempts(profile).claude.ok, true, estrago)
      service.stop()
    } finally {
      profile.cleanup()
    }
  }
})

test('enquanto o fabricante publica, não há erro nem troca: só uma nova verificação, por no máximo uma hora', async () => {
  const profile = createProfile()
  const layout = getManagedCliLayout({ userData: profile.userData })
  const { integrity } = getManagedCliManifestEntry('claude')
  const timers = []
  const resolver = (respostas) => async ({ npmPackage }) =>
    npmPackage === '@anthropic-ai/claude-code'
      ? { ok: true, npmPackage, integrity, message: 'ainda sem o binário', output: '', ...respostas }
      : { ok: true, npmPackage, version: '1.0.0', integrity, message: '', output: '' }

  try {
    // Na segunda volta a pessoa já tem a versão que o registry, atrasado, lista sem binário.
    for (const instalada of ['2.1.354', '2.1.355']) {
      escreverClaude(layout, instalada)
      timers.length = 0
      const { service, installed } = createRunner(profile, {
        detect: detectedOnly(['codex', 'claude', 'gemini']),
        resolveLatestPackage: resolver({ version: '2.1.354', publishingVersion: '2.1.355' }),
        setTimeoutFn: (callback, delayMs) => {
          timers.push(delayMs)
          return { unref: () => {} }
        },
        clearTimeoutFn: () => {},
      })
      timers.length = 0

      const status = await service.run('startup')
      assert.deepEqual([status.state, installed, status.updates], ['idle', [], []], instalada)
      assert.deepEqual(timers, [5 * 60 * 1000])

      for (let volta = 0; volta < 20; volta += 1) await service.run('retry')
      assert.equal(timers.length, 12, 'a verificação de 5 em 5 min precisa parar')
      service.stop()
    }
  } finally {
    profile.cleanup()
  }
})
