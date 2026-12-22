'use strict'

/** Monta o catálogo com as peças reais do app: uv, npm embutido, processos e saúde. */

const path = require('node:path')
const crossSpawn = require('cross-spawn')

const { createManagedUv } = require('../../core/managed-uv.cjs')
const { getNodeExecutable, resolveNpmCliPath } = require('../../core/node-runtime.cjs')
const { runCommand } = require('../managed-cli-installer.cjs')
const { createMcpCatalog, getBundledMcpCatalogDir } = require('./mcp-catalog.cjs')
const { createMcpInstallers } = require('./mcp-installers.cjs')
const { entrarComCodigo } = require('./ms365-login.cjs')
const { checkMcpHealth } = require('./mcp-health.cjs')
const { createOfficialRegistry } = require('./mcp-official-registry.cjs')

function createBundledMcpCatalog({ userData, registry, isPackaged, fetchImpl = fetch }) {
  const uv = createManagedUv({ baseDir: path.join(userData, 'mcp', 'ferramentas'), runCommand, spawn: crossSpawn, fetchImpl })
  return createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir({ isPackaged }),
    userData,
    registry,
    installers: createMcpInstallers({
      userData,
      uv,
      nodeExecutable: getNodeExecutable(),
      npmCliPath: resolveNpmCliPath(),
      spawn: crossSpawn,
      fetchImpl,
    }),
    health: (server, saude, signal) => checkMcpHealth({ server, saude, signal, spawn: crossSpawn, fetchImpl }),
    officialRegistry: createOfficialRegistry({ fetchImpl }),
    // Hoje só o `microsoft-365` entra por código.
    login: (opcoes) => entrarComCodigo({ ...opcoes, runCommand, spawn: crossSpawn }),
  })
}

module.exports = { createBundledMcpCatalog }
