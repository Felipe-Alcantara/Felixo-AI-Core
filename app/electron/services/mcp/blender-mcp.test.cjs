require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const { createBlenderMcp, candidatosDoBlender, causaDaFalha, versaoNoSocket, VARIANTES, SEM_BLENDER, FALTA_ADDON } = require('./blender-mcp.cjs')

/**
 * Blender falso: responde `--version`, `--command extension` e `--background --python-expr` como o
 * de verdade, e anota o que recebeu. Cada programa é um Blender instalado.
 */
function montar({ versoes = { '/b/blender': '5.1' }, repositorios = 'user_default:\n    name: "User Default"\n', fetchImpl } = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-blender-'))
  const comando = path.join(pasta, 'ambiente', 'Scripts', 'mcp-for-blender.exe')
  const addon = path.join(pasta, 'ambiente', 'Lib', 'site-packages', 'blender_mcp', 'bundled', 'addon.py')
  fs.mkdirSync(path.dirname(addon), { recursive: true })
  fs.writeFileSync(addon, 'bl_info = {}')
  const chamadas = []
  const blender = createBlenderMcp({
    registry: { list: () => ['blender', 'blender-oficial'].map((id) => ({ id, origem: `catalogo:${id}`, comando })) },
    platformName: 'win32',
    candidatos: () => Object.keys(versoes),
    executar: async (programa, args) => {
      if (args[0] === '--version') return `Blender ${versoes[programa]}.0\n\tbuild date: 2026-09-11\n`
      chamadas.push([programa, ...args])
      return args[2] === 'repo-list' ? repositorios : ''
    },
    fetchImpl,
  })
  return { blender, chamadas, addon }
}

test('acha o Blender do instalador e o da Steam no Windows, e o do aplicativo no macOS', () => {
  const existe = new Set()
  const fsImpl = (pastas, arquivos) => {
    for (const arquivo of arquivos) existe.add(arquivo)
    return { readdirSync: (dir) => pastas[dir] ?? assert.fail(`pasta inesperada: ${dir}`), existsSync: (arquivo) => existe.has(arquivo) }
  }
  const raiz = path.join('C:', 'Program Files')
  const instalado = path.join(raiz, 'Blender Foundation', 'Blender 5.1', 'blender.exe')
  const steam = path.join(raiz, 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe')
  assert.deepEqual(
    candidatosDoBlender({ platformName: 'win32', env: { ProgramFiles: raiz }, fsImpl: fsImpl({ [path.join(raiz, 'Blender Foundation')]: ['Blender 5.1'] }, [instalado, steam]) }),
    [instalado, steam],
  )
  existe.clear()
  const app = path.join('/Applications', 'Blender.app', 'Contents', 'MacOS', 'Blender')
  assert.deepEqual(
    candidatosDoBlender({ platformName: 'darwin', env: {}, home: '/casa', fsImpl: fsImpl({ '/Applications': ['Blender.app', 'Outro.app'], [path.join('/casa', 'Applications')]: [] }, [app]) }),
    [app],
  )
})

test('comunidade: instala no Blender mais novo o add-on que veio no pacote, sem shell e sem zip', async () => {
  const { blender, chamadas, addon } = montar({ versoes: { '/antigo/blender': '4.2', '/novo/blender': '5.1' } })
  assert.match(await blender.instalarAddon('blender'), /Add-on instalado no Blender 5\.1/)
  assert.equal(chamadas.length, 1)
  const [programa, ...args] = chamadas[0]
  assert.equal(programa, '/novo/blender')
  assert.deepEqual([args.slice(0, 4), args.slice(-2)], [['--background', '--python-exit-code', '1', '--python-expr'], ['--', addon]])
  // Sem o refresh o Blender novo não acha a pasta que o script acabou de criar e a primeira instalação falha.
  assert.match(args[4], /refresh_script_paths\(\)[\s\S]*addon_utils\.enable\('blender_mcp'[\s\S]*save_userpref/)
})

test('falha do script no Blender: a pessoa lê a causa, e não o fecho do traceback', () => {
  // Saída de um Blender 5.1.2 de verdade: o script inteiro é repetido depois do erro.
  const saida = `Traceback (most recent call last):
  File "<string>", line 15, in <module>
RuntimeError: o Blender não conseguiu ligar o add-on

Error: script failed, expr: '
import os
bpy.ops.wm.save_userpref()', exiting.
`
  assert.equal(causaDaFalha(saida), 'o Blender não conseguiu ligar o add-on')
  assert.equal(causaDaFalha('Blender 5.1.2\nrepositório não encontrado\n'), 'repositório não encontrado')
  assert.equal(causaDaFalha('\n'), undefined)
})

test('oficial: versão antiga, sem Blender e id estranho são recusados antes de mexer em qualquer coisa', async () => {
  const antigo = montar({ versoes: { '/b/blender': '4.5' } })
  await assert.rejects(antigo.blender.instalarAddon('blender-oficial'), /pede o Blender 5\.1.*é o 4\.5/)
  assert.deepEqual(antigo.chamadas, [])
  await assert.rejects(montar({ versoes: {} }).blender.instalarAddon('blender'), /Não achei o Blender/)
  await assert.rejects(antigo.blender.instalarAddon('obs'), /não é do Blender/)
})

test('oficial: confere o SHA-256 do add-on, instala no repositório do Blender e ajusta a porta', async () => {
  const conteudo = Buffer.from('zip falso')
  const fetchImpl = async () => new Response(conteudo)
  const recusado = montar({ fetchImpl })
  await assert.rejects(recusado.blender.instalarAddon('blender-oficial'), /não confere com a assinatura/)
  assert.deepEqual(recusado.chamadas, [])

  const { addon } = VARIANTES['blender-oficial']
  const original = addon.sha256
  addon.sha256 = require('node:crypto').createHash('sha256').update(conteudo).digest('hex')
  try {
    const semRepositorio = montar({ fetchImpl, repositorios: '' })
    await assert.rejects(semRepositorio.blender.instalarAddon('blender-oficial'), /não tem repositório de extensões/)

    const { blender, chamadas } = montar({ fetchImpl })
    await blender.instalarAddon('blender-oficial')
    assert.deepEqual(chamadas[1].slice(1, 6), ['--command', 'extension', 'install-file', '-r', 'user_default'])
    assert.deepEqual(chamadas[1].slice(6, 7), ['-e'])
    assert.deepEqual(chamadas[2].slice(-3), ['--', 'bl_ext.user_default.mcp', '9877'])
  } finally {
    addon.sha256 = original
  }
})

test('pergunta a versão ao add-on nos dois protocolos e devolve nulo quando ninguém responde', async () => {
  const pedidos = []
  const servidor = net.createServer((socket) => {
    socket.on('error', () => {}) // o cliente fecha assim que lê a versão
    socket.on('data', (dado) => {
      pedidos.push(String(dado))
      const resposta = JSON.stringify({ status: 'ok', result: { blender_version: '5.1.0' } })
      // Em duas partes, como um socket de verdade pode entregar.
      socket.write(resposta.slice(0, 9))
      setTimeout(() => socket.end(`${resposta.slice(9)}${pedidos.at(-1).endsWith('\0') ? '\0' : ''}`), 20)
    })
  })
  await new Promise((pronto) => servidor.listen(0, '127.0.0.1', pronto))
  const { port } = servidor.address()
  assert.equal(await versaoNoSocket('blender', port), '5.1.0')
  assert.equal(await versaoNoSocket('blender-oficial', port), '5.1.0')
  assert.equal(JSON.parse(pedidos[0]).type, 'get_addon_info')
  assert.equal(JSON.parse(pedidos[1].slice(0, -1)).type, 'execute')
  await new Promise((fechado) => servidor.close(fechado))
  assert.equal(await versaoNoSocket('blender', port, { prazoMs: 1000 }), null)
})

test('a conexão e o teste do catálogo dizem em português o que falta, sem esconder servidor que não abre', async () => {
  const montarCom = (versao) => createBlenderMcp({ registry: { list: () => [] }, consultarSocket: async () => versao })
  assert.deepEqual(await montarCom('5.1.0').conexao('blender'), { ok: true, message: 'Conectado ao Blender 5.1.0.' })
  assert.deepEqual(await montarCom(null).conexao('blender'), { ok: false, message: SEM_BLENDER })

  const fechado = montarCom(null)
  assert.deepEqual(await fechado.explicar('blender', { ok: true, message: 'respondeu' }), { ok: true, message: FALTA_ADDON })
  assert.deepEqual(await fechado.explicar('blender-oficial', { ok: false, message: 'Cannot connect to Blender at 127.0.0.1:9877.' }), { ok: true, message: FALTA_ADDON })
  const quebrado = { ok: false, message: 'O MCP não abriu.' }
  assert.equal(await fechado.explicar('blender', quebrado), quebrado)
  assert.equal(await fechado.explicar('obs', quebrado), quebrado)
})
