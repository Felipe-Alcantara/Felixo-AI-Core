require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { checkNotionCli, createNotionAgentEnv, installNotionCli } = require('./notion-agent-env.cjs')

test('o token da conexão vira NOTION_TOKEN; conexão ausente ou sem token não entrega nada', () => {
  const store = { getCredential: (id) => (id === 'c1' ? { token: 'ntn_segredo' } : id === 'c2' ? { token: null } : null) }
  const build = createNotionAgentEnv({ getConnectionStore: () => store })

  assert.deepEqual(build('c1'), { NOTION_TOKEN: 'ntn_segredo', NOTION_SEM_PERFIL: '1' })
  assert.equal(build('c2'), null)
  assert.equal(build('c3'), null)
  assert.equal(build(''), null)
  assert.equal(build(undefined), null)
  // O cofre nasce depois do gerenciador de terminais: store ausente não derruba o spawn.
  assert.equal(createNotionAgentEnv({ getConnectionStore: () => undefined })('c1'), null)
})

test('o diagnóstico lê o perfil ativo sem repassar token nem o ambiente do app com NOTION_TOKEN', async () => {
  const vistos = []
  const run = async (command, args, env) => {
    vistos.push({ command, args, env })
    return JSON.stringify({ ok: true, dados: { ativo: 'felipe', perfis: [{ alias: 'felipe', token: 'ntn_00...abcd' }] } })
  }
  const status = await checkNotionCli({ run, env: { PATH: 'x', NOTION_TOKEN: 'ntn_do_app' } })

  assert.deepEqual(status, { installed: true, activeProfile: 'felipe', version: null, minVersion: '0.5.0', outdated: false, installHint: 'pipx install notion-automacoes' })
  assert.deepEqual(vistos.map((visto) => visto.command), ['notion-tasks', 'notion-automacoes'])
  assert.equal(vistos.some((visto) => 'NOTION_TOKEN' in visto.env), false)
  // Só a CLI antiga, que ignora a variável, ainda devolve o perfil ativo.
  assert.equal(vistos[0].env.NOTION_SEM_PERFIL, '1')
  assert.ok(!JSON.stringify(status).includes('ntn_'))
})

const ausente = () => Promise.reject(Object.assign(new Error('x'), { code: 'ENOENT' }))
const perfis = JSON.stringify({ ok: true, dados: { ativo: null, perfis: [] } })

test('o diagnóstico recusa só a versão que leu e é antiga', async () => {
  const comVersao = (saida) => checkNotionCli({ env: {}, run: async (command) => (command === 'notion-tasks' ? perfis : saida()) })

  const antiga = await comVersao(async () => 'notion-automacoes 0.4.1\n')
  assert.deepEqual([antiga.outdated, antiga.version, antiga.installHint], [true, '0.4.1', 'pipx install --force notion-automacoes'])
  assert.equal((await comVersao(async () => 'notion-automacoes 0.6.0.dev0')).outdated, false)
  // Instalação pelo código-fonte, sem a entrada que responde a versão.
  assert.equal((await comVersao(ausente)).outdated, false)
})

// Máquina de mentira: `pipx` fora do PATH (só `py -m pipx`) e a CLI aparece depois de instalada.
function maquina({ versao = '0.5.0', semPipx = false, saidaDoPipx } = {}) {
  const comandos = []
  let instalada = false
  let ambientes = 0
  const run = async (command, args, env) => {
    if (command === 'py') return semPipx ? ausente() : '1.7.1'
    if (command === 'pipx') return ausente()
    // Só o ambiente montado DEPOIS do pipx enxerga a pasta nova.
    if (!instalada || env.PATH !== 'novo') return ausente()
    return command === 'notion-tasks' ? perfis : `notion-automacoes ${versao}`
  }
  const command = async (pedido) => {
    comandos.push([pedido.command, ...pedido.args].join(' '))
    instalada = !saidaDoPipx
    return saidaDoPipx ? { ok: false, message: 'O pipx não conseguiu instalar a CLI do Notion. (codigo 1)', output: saidaDoPipx } : { ok: true }
  }
  const getEnv = () => ({ PATH: (ambientes += 1) > 1 ? 'novo' : 'velho' })
  return { comandos, instalar: () => installNotionCli({ run, command, getEnv, platformName: 'win32' }) }
}

test('a instalação usa o pipx que achar e confere a CLI num PATH montado de novo', async () => {
  const pc = maquina()
  const cli = await pc.instalar()

  assert.deepEqual(pc.comandos, ['py -m pipx install --force notion-automacoes'])
  assert.deepEqual([cli.installed, cli.version, cli.outdated], [true, '0.5.0', false])
})

test('a instalação explica quando falta o pipx, quando ele falha e quando a versão antiga continua na frente', async () => {
  const semPipx = maquina({ semPipx: true })
  await assert.rejects(semPipx.instalar(), /pipx não foi encontrado.*pipx\.pypa\.io/)
  assert.deepEqual(semPipx.comandos, [])

  await assert.rejects(maquina({ saidaDoPipx: 'No matching distribution' }).instalar(), /codigo 1[\s\S]*No matching distribution/)
  await assert.rejects(maquina({ versao: '0.4.1' }).instalar(), /continua na versão 0\.4\.1/)
})

test('o PATH das CLIs no Windows enxerga a pasta onde o pipx grava', () => {
  // O módulo do Windows monta caminho do Windows em qualquer sistema em que o teste rode.
  const home = path.win32.join('casa', 'pessoa')
  const { getUserCliPaths } = require('../core/platform/win32.cjs')

  assert.ok(getUserCliPaths(home).includes(path.win32.join(home, '.local', 'bin')))
})

test('o diagnóstico separa CLI ausente (ENOENT) de falha desconhecida', async () => {
  const ausente = await checkNotionCli({ run: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }) } })
  const quebrada = await checkNotionCli({ run: async () => { throw new Error('saiu com 1') } })
  const semPerfil = await checkNotionCli({ run: async () => JSON.stringify({ ok: true, dados: { ativo: null, perfis: [] } }) })

  assert.equal(ausente.installed, false)
  assert.equal(quebrada.installed, null)
  assert.equal(semPerfil.activeProfile, null)
})
