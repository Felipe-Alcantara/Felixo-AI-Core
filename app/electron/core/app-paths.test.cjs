require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const { describe, it, after } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')

const {
  getAppPaths,
  ensureDir,
  initAppPaths,
  getCacheBase,
  APP_NAME,
  USER_DATA_ENV_KEY,
  resolveDefaultUserData,
  resolveDevUserDataOverride,
} = require('./app-paths.cjs')

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-paths-'))

function createMockApp(overrides = {}) {
  return {
    isPackaged: overrides.isPackaged ?? false,
    getPath(name) {
      const paths = {
        userData: mockUserData,
        logs: path.join(mockUserData, 'logs'),
        sessionData: path.join(mockUserData, 'sessionData'),
      }
      if (paths[name]) return paths[name]
      throw new Error(`Unknown path: ${name}`)
    },
  }
}

describe('app-paths', () => {
  after(() => {
    fs.rmSync(mockUserData, { recursive: true, force: true })
  })

  describe('getAppPaths()', () => {
    it('returns all expected path keys', () => {
      const paths = getAppPaths({ electronApp: createMockApp() })
      const expectedKeys = [
        'userData', 'config', 'logs', 'cache', 'temp',
        'database', 'exports', 'notes', 'reports', 'canvasFiles', 'contextFiles',
        'assets', 'appRoot', 'isPackaged', 'platform',
      ]
      for (const key of expectedKeys) {
        assert.ok(key in paths, `Missing key: ${key}`)
      }
    })

    it('returns absolute paths', () => {
      const paths = getAppPaths({ electronApp: createMockApp() })
      const pathKeys = ['userData', 'config', 'logs', 'cache', 'temp', 'database', 'exports', 'notes', 'reports', 'canvasFiles', 'contextFiles', 'assets', 'appRoot']
      for (const key of pathKeys) {
        assert.ok(path.isAbsolute(paths[key]), `${key} is not absolute: ${paths[key]}`)
      }
    })

    it('reports correct isPackaged value', () => {
      const paths = getAppPaths({ electronApp: createMockApp({ isPackaged: false }) })
      assert.strictEqual(paths.isPackaged, false)

      const pathsProd = getAppPaths({ electronApp: createMockApp({ isPackaged: true }) })
      assert.strictEqual(pathsProd.isPackaged, true)
    })

    it('reports correct platform', () => {
      const paths = getAppPaths({ electronApp: createMockApp() })
      assert.strictEqual(paths.platform, process.platform)
    })

    it('config is inside userData', () => {
      const paths = getAppPaths({ electronApp: createMockApp() })
      assert.ok(paths.config.startsWith(paths.userData))
    })

    it('database is inside userData', () => {
      const paths = getAppPaths({ electronApp: createMockApp() })
      assert.ok(paths.database.startsWith(paths.userData))
    })

    it('works without electronApp (fallback mode)', () => {
      const paths = getAppPaths()
      assert.ok(path.isAbsolute(paths.userData))
      assert.strictEqual(paths.isPackaged, false)
    })

    it('uses the main process userData passed to a standalone agent command', () => {
      const userData = path.join(mockUserData, 'profile-with-spaces')
      const paths = getAppPaths({
        electronApp: null,
        environment: { [USER_DATA_ENV_KEY]: userData },
      })

      assert.equal(paths.userData, userData)
      assert.equal(paths.agentRequests, path.join(userData, 'agent-requests'))
      assert.equal(paths.bin, path.join(userData, 'bin'))
    })

    it('leva os logs junto com o perfil isolado nos três sistemas', () => {
      const userData = '/perfil/isolado'
      const logsDoSistema = '/Users/alguem/Library/Logs/felixo-ai-core'
      // No macOS o Electron responde `logs` fora do userData, mesmo depois do `setPath`.
      const electronApp = {
        isPackaged: true,
        getPath: (name) => (name === 'logs' ? logsDoSistema : userData),
      }

      for (const platformName of ['darwin', 'linux', 'win32']) {
        const platformPath = platformName === 'win32' ? path.win32 : path.posix
        const paths = getAppPaths({ electronApp, platformName, environment: { [USER_DATA_ENV_KEY]: userData } })
        assert.equal(paths.logs, platformPath.join(userData, 'logs'))
      }
      // Sem o pedido (ou em branco), o app de sempre continua no log do sistema.
      for (const environment of [{}, { [USER_DATA_ENV_KEY]: '  ' }]) {
        assert.equal(getAppPaths({ electronApp, platformName: 'darwin', environment }).logs, logsDoSistema)
      }
    })

    it('resolves the native fallback layout for Linux, macOS and Windows', () => {
      assert.equal(
        resolveDefaultUserData({ platformName: 'linux', homeDir: '/home/alguem', environment: {} }),
        '/home/alguem/.config/felixo-ai-core',
      )
      assert.equal(
        resolveDefaultUserData({ platformName: 'linux', homeDir: '/home/alguem', environment: { XDG_CONFIG_HOME: '/dados/config' } }),
        '/dados/config/felixo-ai-core',
      )
      assert.equal(
        resolveDefaultUserData({ platformName: 'darwin', homeDir: '/Users/alguem', environment: {} }),
        '/Users/alguem/Library/Application Support/felixo-ai-core',
      )
      assert.equal(
        resolveDefaultUserData({ platformName: 'win32', homeDir: 'C:\\Users\\alguem', environment: {} }),
        'C:\\Users\\alguem\\AppData\\Roaming\\felixo-ai-core',
      )
      assert.equal(
        resolveDefaultUserData({ platformName: 'win32', homeDir: 'C:\\Users\\alguem', environment: { APPDATA: 'D:\\AppData' } }),
        'D:\\AppData\\felixo-ai-core',
      )
    })

    it('applies the native fallback to getAppPaths when Electron is unavailable', () => {
      const paths = getAppPaths({
        electronApp: null,
        platformName: 'darwin',
        homeDir: '/Users/alguem',
        environment: {},
      })

      assert.equal(paths.platform, 'darwin')
      assert.equal(paths.userData, '/Users/alguem/Library/Application Support/felixo-ai-core')
      assert.equal(
        paths.contextFiles,
        '/Users/alguem/Library/Application Support/felixo-ai-core/context-deliveries',
      )
    })
  })

  describe('ensureDir()', () => {
    it('creates directory if it does not exist', () => {
      const testDir = path.join(mockUserData, 'ensure-test', 'nested')
      ensureDir(testDir)
      assert.ok(fs.existsSync(testDir))
      fs.rmSync(path.join(mockUserData, 'ensure-test'), { recursive: true, force: true })
    })

    it('does not throw if directory already exists', () => {
      const testDir = path.join(mockUserData, 'ensure-existing')
      fs.mkdirSync(testDir, { recursive: true })
      assert.doesNotThrow(() => ensureDir(testDir))
      fs.rmSync(testDir, { recursive: true, force: true })
    })

    it('throws for empty string', () => {
      assert.throws(() => ensureDir(''), /non-empty string/)
    })

    it('returns the same path', () => {
      const testDir = path.join(mockUserData, 'ensure-return')
      const result = ensureDir(testDir)
      assert.strictEqual(result, testDir)
      fs.rmSync(testDir, { recursive: true, force: true })
    })
  })

  describe('initAppPaths()', () => {
    it('creates all user-data directories', () => {
      const paths = initAppPaths({ electronApp: createMockApp() })
      assert.ok(fs.existsSync(paths.config))
      assert.ok(fs.existsSync(paths.logs))
      assert.ok(fs.existsSync(paths.database))
      assert.ok(fs.existsSync(paths.exports))
      assert.ok(fs.existsSync(paths.notes))
      assert.ok(fs.existsSync(paths.reports))
      assert.ok(fs.existsSync(paths.canvasFiles))
      assert.ok(fs.existsSync(paths.contextFiles))
    })
  })

  describe('getCacheBase()', () => {
    it('returns a non-empty string', () => {
      const cacheBase = getCacheBase()
      assert.ok(typeof cacheBase === 'string')
      assert.ok(cacheBase.length > 0)
    })

    it('returns an absolute path', () => {
      const cacheBase = getCacheBase()
      assert.ok(path.isAbsolute(cacheBase))
    })
  })

  describe('APP_NAME', () => {
    it('is felixo-ai-core', () => {
      assert.strictEqual(APP_NAME, 'felixo-ai-core')
    })
  })

  describe('resolveDevUserDataOverride()', () => {
    const DEFAULT = 'C:\\Users\\alguem\\AppData\\Roaming\\felixo-ai-core'

    it('isola o modo dev numa pasta irmã com sufixo -dev', () => {
      // Sem isto, `npm run dev` e o app instalado apontam para a mesma pasta
      // — o Electron calcula `userData` só a partir de `app.name`, sem olhar
      // `isPackaged` — e os dois processos brigam pelo mesmo felixo.sqlite.
      const result = resolveDevUserDataOverride({
        isPackaged: false,
        defaultUserData: DEFAULT,
        environment: {},
      })

      assert.strictEqual(result, `${DEFAULT}-dev`)
    })

    it('não mexe no app empacotado — é ele quem deve usar a pasta real', () => {
      const result = resolveDevUserDataOverride({
        isPackaged: true,
        defaultUserData: DEFAULT,
        environment: {},
      })

      assert.strictEqual(result, null)
    })

    it('respeita FELIXO_USER_DATA_DIR mesmo no app empacotado, quando pedido explicitamente', () => {
      // Regressão medida ao vivo: `felixo devtools launch --packaged` pede
      // exatamente este isolamento, mas o código antigo voltava `null` cedo
      // demais para `isPackaged: true` e nunca chegava a olhar `environment`
      // — uma sessão "isolada" abria o perfil REAL de quem rodou o comando.
      const escolhido = 'C:\\perfil\\isolado-do-devtools'
      const result = resolveDevUserDataOverride({
        isPackaged: true,
        defaultUserData: DEFAULT,
        environment: { [USER_DATA_ENV_KEY]: escolhido },
      })

      assert.strictEqual(result, escolhido)
    })

    it('não duplica isolamento do smoke test de release, que já tem o dele', () => {
      const result = resolveDevUserDataOverride({
        isPackaged: false,
        isReleaseSmoke: true,
        defaultUserData: DEFAULT,
        environment: {},
      })

      assert.strictEqual(result, null)
    })

    it('respeita FELIXO_USER_DATA_DIR quando alguém pede um lugar específico', () => {
      const escolhido = 'C:\\lugar\\especifico'
      const result = resolveDevUserDataOverride({
        isPackaged: false,
        defaultUserData: DEFAULT,
        environment: { [USER_DATA_ENV_KEY]: escolhido },
      })

      assert.strictEqual(result, escolhido)
    })

    it('ignora FELIXO_USER_DATA_DIR em branco e cai no sufixo -dev', () => {
      const result = resolveDevUserDataOverride({
        isPackaged: false,
        defaultUserData: DEFAULT,
        environment: { [USER_DATA_ENV_KEY]: '   ' },
      })

      assert.strictEqual(result, `${DEFAULT}-dev`)
    })

    it('reclama sem defaultUserData quando precisa dele de verdade', () => {
      assert.throws(() =>
        resolveDevUserDataOverride({ isPackaged: false, defaultUserData: '', environment: {} }),
      )
    })
  })
})
