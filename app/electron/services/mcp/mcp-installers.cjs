'use strict'

/**
 * @module mcp-installers
 * Um instalador por tipo de pacote do catálogo. Todos instalam dentro de `pasta`,
 * sem shell, com prazo e cancelamento que encerram a árvore de processos, e
 * devolvem o que o agente executa: `{ comando, args, env }`.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const { extractWithSystemTar, fetchToFile } = require('../../core/managed-uv.cjs')
const { isTransientNetworkFailure, withNetworkRetry } = require('../../core/install-retry.cjs')
const { createManagedInstallEnv, readInstalledPackageVersion, runCommand: defaultRunCommand } = require('../managed-cli-installer.cjs')
const { ensureManagedCliRuntime } = require('../managed-cli-runtime.cjs')

const INSTALL_TIMEOUT_MS = 10 * 60_000

// Os lugares em que o Playwright procura os canais `msedge` e `chrome`, na ordem de preferência.
// O Edge só conta no Windows, onde já vem com o sistema.
const NAVEGADORES = [
  ['msedge', { win32: 'Microsoft\\Edge\\Application\\msedge.exe' }],
  ['chrome', {
    win32: 'Google\\Chrome\\Application\\chrome.exe',
    darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    linux: '/opt/google/chrome/chrome',
  }],
]

/** Navegador que o computador já tem (`msedge`, `chrome`) ou `null`; `canal` procura só aquele. */
function detectarNavegador({ platformName = process.platform, env = process.env, existe = fs.existsSync, canal } = {}) {
  const windows = platformName === 'win32'
  const pastas = windows ? [env.LOCALAPPDATA, env.PROGRAMFILES, env['PROGRAMFILES(X86)']].filter(Boolean) : ['']
  const achado = NAVEGADORES.filter(([nome]) => !canal || nome === canal).find(([, caminhos]) =>
    pastas.some((pasta) => caminhos[platformName] && existe(windows ? path.win32.join(pasta, caminhos[platformName]) : caminhos[platformName])),
  )
  return achado?.[0] ?? null
}

function createMcpInstallers({ userData, uv, nodeExecutable, npmCliPath, spawn, fetchImpl, runCommand = defaultRunCommand, platformName = process.platform, sleep }) {
  const windows = platformName === 'win32'

  /**
   * Roda um passo e repete enquanto a falha for de rede (a mesma regra das CLIs). Download que falha
   * antes do comando chega como erro lançado: vira resultado para passar pela mesma regra.
   */
  async function comRede(passo, { signal, onLog } = {}) {
    const result = await withNetworkRetry(
      async () => {
        try {
          return await passo()
        } catch (error) {
          return { ok: false, message: error.message, output: String(error.cause?.message ?? '') }
        }
      },
      { signal, ...(sleep ? { sleep } : {}), onRetry: ({ retry, retries }) => onLog?.(`A rede falhou; tentativa ${retry + 1} de ${retries + 1}…\n`) },
    )
    if (result.ok) return
    const tail = result.output?.trim().split('\n').slice(-3).join(' ')
    if (isTransientNetworkFailure(result)) {
      throw new Error(`A internet falhou durante a instalação, mesmo tentando de novo. Confira a conexão (ou o proxy). Detalhe: ${tail || result.message}`)
    }
    throw new Error(tail ? `${result.message} ${tail}` : result.message)
  }

  /** Python: ambiente próprio pelo `uv`, só com a árvore travada e conferida por hash. */
  async function pypi({ plano, pasta, catalogDir, signal, onLog }) {
    const step = (args, failureMessage) =>
      comRede(() => uv.run(args, { signal, onLog, timeoutMs: INSTALL_TIMEOUT_MS, failureMessage }), { signal, onLog })
    await step(['venv', pasta, '--python', plano.python], `Não foi possível preparar o Python ${plano.python}.`)
    // Entrada curada traz a árvore travada; um pacote vindo do registro é travado agora, antes de instalar.
    let lock = plano.arvoreTravada ? path.join(catalogDir, plano.arvoreTravada) : null
    if (!lock) {
      const pedido = path.join(pasta, 'pedido.txt')
      lock = path.join(pasta, 'requisitos.txt')
      fs.writeFileSync(pedido, `${plano.pacote}==${plano.versao}
`)
      await step(
        ['pip', 'compile', pedido, '--generate-hashes', '--python-version', plano.python, '--only-binary', ':all:', '-o', lock],
        `Não foi possível resolver as dependências de ${plano.pacote} ${plano.versao}.`,
      )
    }
    await step(
      ['pip', 'install', '--python', pasta, '--require-hashes', '--only-binary', ':all:', '-r', lock],
      `Não foi possível instalar ${plano.pacote} ${plano.versao}.`,
    )
    const comando = windows ? path.join(pasta, 'Scripts', `${plano.comando}.exe`) : path.join(pasta, 'bin', plano.comando)
    if (!fs.existsSync(comando)) throw new Error(`O pacote ${plano.pacote} não trouxe o programa "${plano.comando}".`)
    return { comando, args: plano.args ?? [], env: {} }
  }

  /** npm: o Node e o npm do próprio app. Scripts de pós-instalação não rodam. */
  async function npm({ plano, pasta, signal, onLog }) {
    if (!npmCliPath) throw new Error('Esta cópia do app não tem o npm embutido.')
    const layout = {
      root: pasta,
      nodeModules: windows ? path.join(pasta, 'node_modules') : path.join(pasta, 'lib', 'node_modules'),
      runtimeBin: path.join(pasta, 'runtime-bin'),
    }
    ensureManagedCliRuntime({ layout, nodeExecutable, npmCliPath, platformName })
    // Com `integridade`, o app baixa o pacote, confere e só então entrega o arquivo ao npm.
    const baixado = plano.integridade ? path.join(pasta, 'pacote.tgz') : null
    if (baixado) {
      const url = `https://registry.npmjs.org/${plano.pacote}/-/${plano.pacote.split('/').pop()}-${plano.versao}.tgz`
      await fetchToFile(url, baixado, { fetchImpl, signal, what: 'o pacote' })
      if (`sha512-${crypto.createHash('sha512').update(fs.readFileSync(baixado)).digest('base64')}` !== plano.integridade) {
        throw new Error('O pacote baixado não confere com a assinatura esperada (integrity). Nada foi instalado.')
      }
    }
    await comRede(
      () => runCommand({
        command: nodeExecutable,
        args: [
          npmCliPath, 'install', '--global', '--prefix', pasta, '--no-audit', '--no-fund', '--ignore-scripts=true',
          '--cache', path.join(userData, 'mcp', 'npm-cache'), baixado ?? `${plano.pacote}@${plano.versao}`,
        ],
        env: createManagedInstallEnv({ layout, platformName }),
        cwd: pasta,
        signal,
        onLog,
        spawn,
        timeoutMs: INSTALL_TIMEOUT_MS,
        platformName,
        successMessage: 'Instalado.',
        failureMessage: `Não foi possível instalar ${plano.pacote} ${plano.versao}.`,
      }),
      { signal, onLog },
    )
    const installed = readInstalledPackageVersion(layout, plano.pacote)
    if (installed !== plano.versao) {
      throw new Error(`O npm instalou a versão ${installed ?? 'nenhuma'} no lugar da ${plano.versao}.`)
    }
    const packageDir = path.join(layout.nodeModules, ...plano.pacote.split('/'))
    const { bin } = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'))
    const relative = typeof bin === 'string' ? bin : (bin?.[plano.comando] ?? Object.values(bin ?? {})[0])
    const script = relative ? path.join(packageDir, relative) : null
    if (!script || !script.startsWith(packageDir + path.sep) || !fs.existsSync(script)) {
      throw new Error(`O pacote ${plano.pacote} não traz o programa "${plano.comando}".`)
    }
    if (baixado) fs.unlinkSync(baixado)
    if (plano.complemento) await complementar(plano.complemento, [path.join(packageDir, 'node_modules'), layout.nodeModules], signal)
    return { comando: nodeExecutable, args: [script, ...(plano.args ?? [])], env: { ELECTRON_RUN_AS_NODE: '1' } }
  }

  /** Programa nativo de uma dependência: o script que o baixaria fica desligado e não conferiria nada. */
  async function complementar(complemento, bases, signal) {
    const modulo = bases.map((base) => path.join(base, complemento.modulo)).find((dir) => fs.existsSync(path.join(dir, 'package.json')))
    if (!modulo) throw new Error(`O pacote não trouxe o componente "${complemento.modulo}".`)
    const arquivo = path.join(modulo, 'complemento.tar.gz')
    const calculado = await fetchToFile(complemento.pacote, arquivo, { fetchImpl, signal, what: 'o componente do pacote' })
    if (calculado !== complemento.sha256) throw new Error('O componente baixado não confere com a assinatura esperada (SHA-256). Nada foi executado.')
    await extractWithSystemTar({
      archive: arquivo, destination: modulo, platformName, env: process.env, runCommand, spawn, signal,
      failureMessage: 'Não foi possível abrir o componente baixado.',
    })
    fs.unlinkSync(arquivo)
  }

  /**
   * Executável avulso, ou dentro de um .zip/.tar.gz (as releases do GitHub): só entra se o SHA-256
   * da entrada bater, e o pacote só é aberto depois disso.
   */
  async function binario({ plano, pasta, signal }) {
    if (!/^https:\/\//.test(plano.pacote)) throw new Error('O executável precisa vir de um endereço https.')
    const nome = `${path.basename(plano.comando)}${windows ? '.exe' : ''}`.replace(/\.exe\.exe$/, '.exe')
    const comando = path.join(pasta, nome)
    const arquivoDoPacote = path.basename(new URL(plano.pacote).pathname)
    const empacotado = /\.(zip|tar\.gz)$/i.test(arquivoDoPacote)
    const partial = empacotado ? path.join(pasta, arquivoDoPacote) : `${comando}.baixando`
    const actual = await fetchToFile(plano.pacote, partial, { fetchImpl, signal, what: 'o programa' })
    if (actual !== plano.sha256) throw new Error('O arquivo baixado não confere com a assinatura esperada (SHA-256). Nada foi executado.')
    if (empacotado) {
      const aberto = path.join(pasta, 'pacote')
      fs.mkdirSync(aberto, { recursive: true })
      await extractWithSystemTar({
        archive: partial, destination: aberto, platformName, env: process.env, runCommand, spawn, signal,
        failureMessage: 'Não foi possível abrir o pacote baixado.',
      })
      // Há release que embrulha o programa numa pasta: `comando` diz o caminho dentro do pacote.
      const dentro = path.join(aberto, path.dirname(plano.comando), nome)
      if (!fs.existsSync(dentro)) throw new Error(`O pacote não trouxe o programa "${nome}".`)
      fs.renameSync(dentro, comando)
      fs.rmSync(aberto, { recursive: true, force: true })
      fs.rmSync(partial, { force: true })
    } else {
      fs.renameSync(partial, comando)
    }
    if (!windows) fs.chmodSync(comando, 0o755)
    return { comando, args: plano.args ?? [], env: {} }
  }

  /** Pacote fora do PyPI: conferido por SHA-256 antes de qualquer passo, com as dependências da árvore travada num ambiente próprio. */
  async function baixarComAmbiente({ plano, pasta, catalogDir, signal, onLog }) {
    const arquivo = path.join(pasta, path.basename(new URL(plano.pacote).pathname))
    const actual = await fetchToFile(plano.pacote, arquivo, { fetchImpl, signal, what: 'o pacote' })
    if (actual !== plano.sha256) throw new Error('O arquivo baixado não confere com a assinatura esperada (SHA-256). Nada foi executado.')
    const ambiente = path.join(pasta, 'ambiente')
    const step = (args) =>
      comRede(() => uv.run(args, { signal, onLog, timeoutMs: INSTALL_TIMEOUT_MS, failureMessage: `Não foi possível instalar ${plano.comando}.` }), { signal, onLog })
    await step(['venv', ambiente, '--python', plano.python])
    await step(['pip', 'install', '--python', ambiente, '--require-hashes', '--only-binary', ':all:', '-r', path.join(catalogDir, plano.arvoreTravada)])
    const programa = (nome) => (windows ? path.join(ambiente, 'Scripts', `${nome}.exe`) : path.join(ambiente, 'bin', nome))
    return { arquivo, ambiente, step, programa }
  }

  /**
   * Wheel fora do PyPI, ou o código-fonte de um commit no GitHub, instalado sobre a árvore travada e
   * sem resolver mais nada. O código-fonte é montado com o que a árvore trouxe (`hatchling`): sem
   * `--no-build-isolation` o uv baixaria essa ferramenta sem trava.
   */
  async function wheel(pedido) {
    const { plano } = pedido
    const { arquivo, ambiente, step, programa } = await baixarComAmbiente(pedido)
    // Fora do cache comum: desinstalar não deixa lá uma cópia deste pacote.
    await step(['pip', 'install', '--no-cache', '--python', ambiente, '--no-deps', '--no-build-isolation', arquivo])
    const comando = programa(plano.comando)
    if (!fs.existsSync(comando)) throw new Error(`O pacote não trouxe o programa "${plano.comando}".`)
    return { comando, args: plano.args ?? [], env: {} }
  }

  /**
   * Computador sem Edge nem Chrome: o Chromium do Playwright, baixado pelo próprio pacote instalado
   * para dentro da pasta desta instalação (sai junto na desinstalação).
   */
  async function chromium({ launch, pasta, signal, onLog }) {
    const env = { PLAYWRIGHT_BROWSERS_PATH: path.join(pasta, 'navegadores') }
    await comRede(
      () => runCommand({
        command: launch.comando,
        args: [launch.args[0], 'install-browser', 'chromium', '--no-shell'],
        env: { ...process.env, ...launch.env, ...env },
        cwd: pasta,
        signal,
        onLog,
        spawn,
        timeoutMs: INSTALL_TIMEOUT_MS,
        platformName,
        successMessage: 'Navegador baixado.',
        failureMessage: 'Não foi possível baixar o Chromium.',
      }),
      { signal, onLog },
    )
    return env
  }

  /**
   * .mcpb com o código Python dentro (o servidor oficial do Blender): é um zip, aberto pelo Python
   * do ambiente e rodado como módulo. `comando` é o nome do módulo.
   */
  async function mcpb(pedido) {
    const { plano, pasta, signal, onLog } = pedido
    const { arquivo, programa } = await baixarComAmbiente(pedido)
    const python = programa('python')
    const codigo = path.join(pasta, 'codigo')
    await comRede(
      () => runCommand({
        command: python, args: ['-I', '-m', 'zipfile', '-e', arquivo, codigo], env: process.env, cwd: pasta,
        signal, onLog, spawn, timeoutMs: INSTALL_TIMEOUT_MS, platformName,
        successMessage: 'Aberto.', failureMessage: 'Não foi possível abrir o pacote baixado.',
      }),
      { signal, onLog },
    )
    if (!fs.existsSync(path.join(codigo, plano.comando, '__main__.py'))) throw new Error(`O pacote não trouxe o programa "${plano.comando}".`)
    fs.unlinkSync(arquivo)
    // -P: a pasta do projeto do agente não entra no caminho de importação do servidor.
    return { comando: python, args: ['-P', '-m', plano.comando, ...(plano.args ?? [])], env: { PYTHONPATH: codigo } }
  }

  return { pypi, npm, binario, wheel, mcpb, chromium }
}

module.exports = { createMcpInstallers, detectarNavegador }
