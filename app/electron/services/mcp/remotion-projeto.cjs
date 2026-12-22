'use strict'

/**
 * @module remotion-projeto
 * Remotion sem MCP (entrada `remotion` do catálogo): o app cria o projeto na pasta que a pessoa
 * escolhe, com versões fixas, baixa o navegador de render, testa 1 segundo de vídeo e abre o Studio.
 * O `create-video` não é usado: mesmo com a versão fixada, ele baixa o modelo do GitHub sem versão,
 * grava o Remotion mais novo no projeto e exige Git.
 * Nada do código do Remotion vai no app (licença própria): ele é baixado para o projeto da pessoa.
 */

const fs = require('node:fs')
const path = require('node:path')
const crossSpawn = require('cross-spawn')

const { getManagedCliLayout } = require('../../core/managed-cli-paths.cjs')
const { createNodeEnv, getNodeExecutable, resolveNpmCliPath } = require('../../core/node-runtime.cjs')
const { killProcessTree } = require('../../core/process-tree.cjs')
const { INSTALL_TIMEOUT_MS, runCommand } = require('../managed-cli-installer.cjs')
const { ensureManagedCliRuntime } = require('../managed-cli-runtime.cjs')

const VERSAO = '4.0.550'
const REACT = '19.3.1'
const PASTA = 'video-remotion'
const PRELOAD = 'so-neste-computador.cjs'
const PRAZO_STUDIO_MS = 90_000

// O Studio do Remotion atende a rede inteira e não tem opção para mudar isso: este preload prende
// todo servidor do processo em 127.0.0.1.
const SO_LOCAL = `// Gerado pelo Felixo AI Core: faz a prévia atender só este computador, nunca a rede.
const net = require('node:net')
const listen = net.Server.prototype.listen
net.Server.prototype.listen = function (...args) {
  if (typeof args[0] === 'number') args.splice(1, typeof args[1] === 'string' ? 1 : 0, '127.0.0.1')
  else if (args[0] && typeof args[0] === 'object' && 'port' in args[0]) args[0] = { ...args[0], host: '127.0.0.1' }
  return listen.apply(this, args)
}
`

/** O projeto de partida: um título animado de 5 segundos. */
const MODELO = {
  'package.json': `${JSON.stringify(
    {
      name: PASTA,
      private: true,
      felixo: { modelo: 'remotion' },
      scripts: {
        studio: `node -r ./${PRELOAD} node_modules/@remotion/cli/remotion-cli.js studio --no-open`,
        render: 'remotion render Titulo out/video.mp4',
      },
      dependencies: { '@remotion/cli': VERSAO, remotion: VERSAO, react: REACT, 'react-dom': REACT },
    },
    null,
    2,
  )}\n`,
  'tsconfig.json': `${JSON.stringify({ compilerOptions: { jsx: 'react-jsx', module: 'esnext', moduleResolution: 'bundler', target: 'es2022', strict: true } }, null, 2)}\n`,
  '.gitignore': 'node_modules\nout\n.env\n',
  [PRELOAD]: SO_LOCAL,
  'src/index.ts': `import { registerRoot } from 'remotion'
import { RemotionRoot } from './Root'

registerRoot(RemotionRoot)
`,
  'src/Root.tsx': `import { Composition } from 'remotion'
import { Titulo } from './Titulo'

export const RemotionRoot = () => (
  <Composition id="Titulo" component={Titulo} durationInFrames={150} fps={30} width={1920} height={1080} />
)
`,
  'src/Titulo.tsx': `import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion'

export const Titulo = () => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const entrada = spring({ frame, fps })
  return (
    <AbsoluteFill style={{ backgroundColor: '#111827', justifyContent: 'center', alignItems: 'center' }}>
      <h1 style={{ color: 'white', fontFamily: 'sans-serif', fontSize: 120, opacity: entrada, transform: \`translateY(\${(1 - entrada) * 60}px)\` }}>
        Seu título
      </h1>
    </AbsoluteFill>
  )
}
`,
}

const cliDe = (pasta) => path.join(pasta, 'node_modules', '@remotion', 'cli', 'remotion-cli.js')
const ultimasLinhas = (texto) => String(texto ?? '').trim().split('\n').slice(-3).join(' ')

function createRemotionProjeto({
  userData,
  openPath,
  nodeExecutable = getNodeExecutable(),
  npmCliPath = resolveNpmCliPath(),
  spawn = crossSpawn,
  run = runCommand,
  killTree = killProcessTree,
  platformName = process.platform,
  arch = process.arch,
  env = process.env,
  prazoStudioMs = PRAZO_STUDIO_MS,
  logger = console,
}) {
  const estadoEm = path.join(userData, 'mcp', 'remotion.json')
  // Não há compositor do Remotion para Windows ARM.
  const renderiza = !(platformName === 'win32' && arch === 'arm64')
  let criando = null
  let studio = null

  function pastaGuardada() {
    try {
      return String(JSON.parse(fs.readFileSync(estadoEm, 'utf8')).pasta || '') || null
    } catch {
      return null
    }
  }

  function prontaOuNula() {
    const pasta = pastaGuardada()
    return pasta && fs.existsSync(cliDe(pasta)) ? pasta : null
  }

  function exigirProjeto() {
    const pasta = prontaOuNula()
    if (!pasta) throw new Error('Crie o projeto de vídeo primeiro.')
    return pasta
  }

  const estado = () => ({
    pasta: prontaOuNula(),
    renderiza,
    criando: criando !== null,
    studio: studio?.url ?? null,
  })

  /** As skills do Remotion mandam `npx`, que numa máquina sem Node não existe. */
  function instalarNpx() {
    if (!npmCliPath) return
    const layout = getManagedCliLayout({ userData, platformName, env })
    ensureManagedCliRuntime({ layout, nodeExecutable, npmCliPath, platformName })
    const escrever = (nome, conteudo) => fs.writeFileSync(path.join(layout.runtimeBin, nome), conteudo, { mode: 0o755 })
    // O caminho do npm vai num .cjs: num .cmd, um acento nele quebraria na página de código.
    escrever('npx.cjs', `require(${JSON.stringify(path.join(path.dirname(npmCliPath), 'npx-cli.js'))})\n`)
    if (platformName === 'win32') {
      escrever('npx.cmd', '@"%~dp0node.cmd" "%~dp0npx.cjs" %*\r\n')
      escrever('npx', '#!/bin/sh\nexec "$(dirname "$0")/npx.cmd" "$@"\n') // Git Bash
    } else {
      escrever('npx', '#!/bin/sh\nexec "$(dirname "$0")/node" "$(dirname "$0")/npx.cjs" "$@"\n')
    }
  }

  /** Nunca escreve numa pasta com arquivos que não são deste projeto. */
  function destinoEm(escolhida) {
    const destino = path.basename(escolhida) === PASTA ? escolhida : path.join(escolhida, PASTA)
    if (!fs.existsSync(destino) || fs.readdirSync(destino).length === 0) return destino
    let nosso = false
    try {
      nosso = JSON.parse(fs.readFileSync(path.join(destino, 'package.json'), 'utf8')).felixo?.modelo === 'remotion'
    } catch {
      nosso = false
    }
    if (!nosso) throw new Error(`Já existe uma pasta "${PASTA}" com outros arquivos ali. Escolha outro lugar.`)
    return destino
  }

  function escreverModelo(destino) {
    for (const [nome, conteudo] of Object.entries(MODELO)) {
      const arquivo = path.join(destino, nome)
      fs.mkdirSync(path.dirname(arquivo), { recursive: true })
      try {
        // `wx`: criar de novo na mesma pasta não desfaz o que a pessoa ou o agente mudou.
        fs.writeFileSync(arquivo, conteudo, { flag: 'wx' })
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
  }

  async function criar(escolhida, { onLog = () => {} } = {}) {
    if (!renderiza) throw new Error('O Remotion não renderiza vídeo no Windows ARM.')
    if (criando) throw new Error('O projeto já está sendo criado.')
    if (!npmCliPath) throw new Error('Esta cópia do app não tem o npm embutido.')
    const destino = destinoEm(escolhida)
    pararStudio()
    const controller = new AbortController()
    criando = controller
    try {
      escreverModelo(destino)
      const passo = async (aviso, args, falha) => {
        onLog(`${aviso}\n`)
        const resultado = await run({
          command: nodeExecutable,
          args,
          cwd: destino,
          env: createNodeEnv(env),
          signal: controller.signal,
          onLog,
          spawn,
          timeoutMs: INSTALL_TIMEOUT_MS,
          platformName,
          successMessage: 'Pronto.',
          failureMessage: falha,
        })
        if (resultado.ok) return
        if (resultado.cancelled) throw new Error('Criação cancelada. Clique em criar e escolha o mesmo lugar para continuar.')
        throw new Error(`${resultado.message} ${ultimasLinhas(resultado.output)}`.trim())
      }
      await passo(
        'Baixando os pacotes do Remotion…',
        [npmCliPath, 'install', '--no-audit', '--no-fund', '--ignore-scripts=true', '--cache', path.join(userData, 'mcp', 'npm-cache')],
        'Não foi possível instalar os pacotes do Remotion.',
      )
      await passo('Baixando o navegador que desenha os quadros…', [cliDe(destino), 'browser', 'ensure'], 'Não foi possível baixar o navegador do Remotion.')
      const teste = path.join(destino, 'out', 'teste-do-app.mp4')
      await passo('Testando com um vídeo de 1 segundo…', [cliDe(destino), 'render', 'Titulo', teste, '--frames=0-29'], 'O vídeo de teste não saiu.')
      if (fs.existsSync(teste)) fs.unlinkSync(teste)
      fs.mkdirSync(path.dirname(estadoEm), { recursive: true })
      fs.writeFileSync(estadoEm, `${JSON.stringify({ pasta: destino })}\n`)
      instalarNpx()
      return { pasta: destino, message: `Remotion ${VERSAO} pronto.` }
    } finally {
      criando = null
    }
  }

  const cancelar = () => criando?.abort()

  async function abrirStudio() {
    const pasta = exigirProjeto()
    if (studio) return { url: await studio.pronto }
    const preload = path.join(pasta, PRELOAD)
    // Reescrito a cada abertura: é o que impede a prévia de ficar aberta para a rede.
    fs.writeFileSync(preload, SO_LOCAL)
    const child = spawn(nodeExecutable, ['-r', preload, cliDe(pasta), 'studio', '--no-open'], {
      cwd: pasta,
      env: createNodeEnv(env),
      windowsHide: true,
      // No POSIX, grupo próprio: é por ele que a árvore inteira é encerrada.
      detached: platformName !== 'win32',
    })
    const atual = { child, url: null }
    studio = atual
    atual.pronto = new Promise((resolve, reject) => {
      let saida = ''
      const falhar = (motivo) => {
        clearTimeout(prazo)
        if (studio === atual) studio = null
        reject(new Error(`A prévia não abriu. ${motivo}`.trim()))
      }
      const prazo = setTimeout(() => {
        void killTree({ pid: child.pid, platformName })
        falhar('Ela demorou demais para responder.')
      }, prazoStudioMs)
      const ler = (pedaco) => {
        if (atual.url) return
        saida = `${saida}${pedaco}`.slice(-4000)
        const porta = /localhost:(\d+)/.exec(saida)?.[1]
        if (!porta) return
        clearTimeout(prazo)
        atual.url = `http://127.0.0.1:${porta}`
        resolve(atual.url)
      }
      child.stdout.on('data', ler)
      child.stderr.on('data', ler)
      child.once('error', (error) => falhar(error.message))
      child.once('close', () => {
        if (studio === atual) studio = null
        if (!atual.url) falhar(ultimasLinhas(saida))
      })
    })
    return { url: await atual.pronto }
  }

  function pararStudio() {
    const atual = studio
    studio = null
    if (atual?.child.pid) void killTree({ pid: atual.child.pid, platformName })
  }

  /** "Abrir a pasta do vídeo": o MP4 sai em `out/`. */
  async function abrirPasta() {
    const saida = path.join(exigirProjeto(), 'out')
    fs.mkdirSync(saida, { recursive: true })
    const falha = await openPath(saida)
    if (falha) throw new Error(falha)
  }

  function encerrar() {
    cancelar()
    pararStudio()
  }

  // O app pode ter mudado de lugar numa atualização: o atalho é reescrito a cada abertura.
  if (prontaOuNula()) {
    try {
      instalarNpx()
    } catch (error) {
      logger.warn?.(`[felixo] não foi possível criar o atalho npx: ${error.message}`)
    }
  }

  return { estado, criar, cancelar, abrirStudio, pararStudio, abrirPasta, encerrar }
}

module.exports = { MODELO, VERSAO, createRemotionProjeto }
