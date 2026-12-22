require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const crossSpawn = require('cross-spawn')

const { resolveNpmCliPath } = require('../../core/node-runtime.cjs')
const { MODELO, VERSAO, createRemotionProjeto } = require('./remotion-projeto.cjs')
const entrada = require('../../../resources/mcp-catalogo/remotion.json')

/** Processo falso do Studio: o teste escreve a saída dele. */
function filho(pid) {
  return Object.assign(new EventEmitter(), { pid, stdout: new EventEmitter(), stderr: new EventEmitter() })
}

function montar({ resultados = [], platformName = 'linux', arch = 'x64' } = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-remotion-'))
  const userData = path.join(raiz, 'dados')
  const escolhida = path.join(raiz, 'Vídeos')
  fs.mkdirSync(escolhida)
  const comandos = []
  const filhos = []
  const encerrados = []
  const abertas = []
  const opcoes = {
    userData,
    platformName,
    arch,
    env: {},
    nodeExecutable: '/app/felixo',
    npmCliPath: '/app/npm/bin/npm-cli.js',
    openPath: async (pasta) => (abertas.push(pasta), ''),
    spawn: (...chamada) => {
      const processo = filho(100 + filhos.length)
      filhos.push({ processo, chamada })
      return processo
    },
    killTree: async ({ pid }) => void encerrados.push(pid),
    // O npm e o Remotion falsos: o "install" deixa a CLI no lugar em que a de verdade ficaria.
    run: async (comando) => {
      comandos.push(comando)
      if (comando.args.includes('install')) {
        const cli = path.join(comando.cwd, 'node_modules', '@remotion', 'cli')
        fs.mkdirSync(cli, { recursive: true })
        fs.writeFileSync(path.join(cli, 'remotion-cli.js'), '')
      }
      return resultados[comandos.length - 1] ?? { ok: true, output: '' }
    },
  }
  return { raiz, userData, escolhida, comandos, filhos, encerrados, abertas, opcoes, remotion: createRemotionProjeto(opcoes) }
}

test('cria o projeto com versões fixas, baixa o navegador e testa 1 segundo de vídeo', async () => {
  const { remotion, escolhida, userData, comandos, opcoes } = montar()
  const avisos = []
  const pasta = path.join(escolhida, 'video-remotion')

  assert.deepEqual(await remotion.criar(escolhida, { onLog: (texto) => avisos.push(texto) }), { pasta, message: `Remotion ${VERSAO} pronto.` })

  assert.equal(entrada.version, VERSAO, 'a vitrine anuncia a versão que o app instala')
  const pacote = JSON.parse(fs.readFileSync(path.join(pasta, 'package.json'), 'utf8'))
  assert.deepEqual(pacote.dependencies, { '@remotion/cli': VERSAO, remotion: VERSAO, react: '19.3.1', 'react-dom': '19.3.1' })
  for (const nome of Object.keys(MODELO)) assert.ok(fs.existsSync(path.join(pasta, nome)), nome)
  const cli = path.join(pasta, 'node_modules', '@remotion', 'cli', 'remotion-cli.js')
  assert.deepEqual(comandos.map((comando) => comando.args.slice(0, 3)), [
    ['/app/npm/bin/npm-cli.js', 'install', '--no-audit'],
    [cli, 'browser', 'ensure'],
    [cli, 'render', 'Titulo'],
  ])
  assert.ok(comandos.every((comando) => comando.command === '/app/felixo' && comando.cwd === pasta && comando.env.ELECTRON_RUN_AS_NODE === '1'))
  assert.ok(!/latest/i.test(JSON.stringify([MODELO, comandos.map((comando) => comando.args)])), 'nada pede "a mais nova"')
  assert.equal(avisos.length, 3)
  assert.equal(remotion.estado().pasta, pasta)
  assert.ok(fs.existsSync(path.join(userData, 'clis', 'runtime-bin', 'npx')), 'o agente ganha o npx')
  // Reaberto, o app continua sabendo onde está o projeto.
  assert.equal(createRemotionProjeto(opcoes).estado().pasta, pasta)

  await remotion.abrirPasta()
})

test('não escreve numa pasta com arquivos de outra coisa, e repetir não desfaz o que foi mudado', async () => {
  const { remotion, escolhida, comandos } = montar()
  const pasta = path.join(escolhida, 'video-remotion')
  fs.mkdirSync(pasta)
  fs.writeFileSync(path.join(pasta, 'package.json'), '{"name":"video-remotion"}')

  await assert.rejects(remotion.criar(escolhida), /Escolha outro lugar/)
  assert.deepEqual([comandos.length, fs.readdirSync(pasta)], [0, ['package.json']])

  fs.unlinkSync(path.join(pasta, 'package.json'))
  await remotion.criar(escolhida)
  const titulo = path.join(pasta, 'src', 'Titulo.tsx')
  fs.writeFileSync(titulo, 'do agente')
  // Escolher a própria pasta do projeto também vale.
  await remotion.criar(pasta)
  assert.equal(fs.readFileSync(titulo, 'utf8'), 'do agente')
})

test('falha num passo conta a causa e não dá o projeto como pronto; no Windows ARM nem começa', async () => {
  const falho = montar({ resultados: [{ ok: true }, { ok: false, message: 'Não foi possível baixar o navegador do Remotion.', output: 'getaddrinfo ENOTFOUND' }] })
  await assert.rejects(falho.remotion.criar(falho.escolhida), /baixar o navegador do Remotion\. getaddrinfo ENOTFOUND/)
  assert.deepEqual([falho.remotion.estado().pasta, falho.remotion.estado().criando], [null, false])

  const arm = montar({ platformName: 'win32', arch: 'arm64' })
  assert.equal(arm.remotion.estado().renderiza, false)
  await assert.rejects(arm.remotion.criar(arm.escolhida), /Windows ARM/)
  assert.equal(arm.comandos.length, 0)
})

test('a prévia sobe presa neste computador, é reaproveitada e encerra a árvore ao parar', async () => {
  const { remotion, escolhida, filhos, encerrados } = montar()
  await assert.rejects(remotion.abrirStudio(), /Crie o projeto/)
  const { pasta } = await remotion.criar(escolhida)

  const abrindo = remotion.abrirStudio()
  const [{ processo, chamada }] = filhos
  assert.deepEqual(chamada[1].slice(0, 2), ['-r', path.join(pasta, 'so-neste-computador.cjs')])
  assert.deepEqual(chamada[1].slice(3), ['studio', '--no-open'])
  assert.equal(chamada[2].cwd, pasta)
  processo.stdout.emit('data', 'Server ready - Local: http://localhost:3001, Network: http://192.168.0.2:3001')

  assert.deepEqual(await abrindo, { url: 'http://127.0.0.1:3001' })
  assert.deepEqual(await remotion.abrirStudio(), { url: 'http://127.0.0.1:3001' })
  assert.equal(filhos.length, 1)
  remotion.pararStudio()
  assert.deepEqual([encerrados, remotion.estado().studio], [[100], null])

  const quebrando = remotion.abrirStudio()
  filhos[1].processo.stderr.emit('data', 'Cannot find module')
  filhos[1].processo.emit('close', 1)
  await assert.rejects(quebrando, /A prévia não abriu\. Cannot find module/)
})

test('o preload prende em 127.0.0.1 o servidor que pediria a rede inteira', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-remotion-local-'))
  const preload = path.join(pasta, 'so-neste-computador.cjs')
  fs.writeFileSync(preload, MODELO['so-neste-computador.cjs'])
  const codigo = `const net = require('net')
    for (const args of [[0], [0, '::'], [{ port: 0, host: '0.0.0.0' }]]) {
      const servidor = net.createServer()
      servidor.listen(...args, () => { console.log(servidor.address().address); servidor.close() })
    }`
  const saida = crossSpawn.sync(process.execPath, ['-r', preload, '-e', codigo], { encoding: 'utf8' })
  assert.deepEqual(saida.stdout.trim().split(/\r?\n/), ['127.0.0.1', '127.0.0.1', '127.0.0.1'], saida.stderr)
})

test('o atalho npx do app responde de verdade numa pasta com acento', async () => {
  const { userData, escolhida, opcoes } = montar({ platformName: process.platform })
  const npmCliPath = resolveNpmCliPath()
  const remotion = createRemotionProjeto({ ...opcoes, userData: path.join(userData, 'João'), arch: 'x64', nodeExecutable: process.execPath, npmCliPath })
  await remotion.criar(escolhida)

  const atalho = path.join(userData, 'João', 'clis', 'runtime-bin', process.platform === 'win32' ? 'npx.cmd' : 'npx')
  const saida = crossSpawn.sync(atalho, ['--version'], { encoding: 'utf8' })
  const npm = require(path.join(path.dirname(npmCliPath), '..', 'package.json'))
  assert.equal(saida.stdout.trim(), npm.version, saida.stderr)
})
