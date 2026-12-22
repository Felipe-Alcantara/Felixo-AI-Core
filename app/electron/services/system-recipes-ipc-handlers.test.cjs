'use strict'

require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { executar } = require('../cli/felixo.cjs')
const { criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')
const { createRecipes } = require('./system-recipes/recipes.cjs')
const { createSystemRecipeService } = require('./system-recipes/service.cjs')
const { registerSystemRecipeIpcHandlers } = require('./system-recipes-ipc-handlers.cjs')

/** Fluxo inteiro: `felixo sistema` de um lado, o app do outro, e um tema GNOME de mentira no meio. */
function montar(t) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-sistema-ipc-'))
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }))
  const sistema = { esquema: 'default' }
  const run = async (arquivo, args) => {
    if (args[0] === 'set') sistema.esquema = args.at(-1)
    return `'${sistema.esquema}'\n`
  }
  const servico = () =>
    createSystemRecipeService({ userData: pasta, recipes: createRecipes({ platform: 'linux', env: { XDG_CURRENT_DESKTOP: 'GNOME' }, run }) })
  const pedidos = criarRepositorioDePedidos({ pasta: path.join(pasta, 'pedidos') })
  const canais = new Map()
  const app = registerSystemRecipeIpcHandlers({
    getMainWindow: () => undefined,
    appPaths: { agentRequests: path.join(pasta, 'pedidos') },
    service: servico(),
    dependencies: {
      ipcMain: { handle: (canal, handler) => canais.set(canal, handler) },
      observeRequests: () => null,
    },
  })
  const chamar = (canal, params) => canais.get(canal)(null, params)
  /** `pessoa` é o que acontece no app enquanto o comando espera. */
  const cli = (argumentos, pessoa = async () => {}) =>
    executar(argumentos, {
      criarPedidos: () => pedidos,
      criarServicoDoSistema: servico,
      diretorioAtual: () => '/proj',
      esperar: pessoa,
      esperaMaximaMs: 1000,
    })
  const pendentes = async () => (await chamar('canvas:list-system-requests')).requests
  const clicar = (aceitar) => async () => {
    const [pedido] = await pendentes()
    if (pedido) await chamar('canvas:decide-system-request', { id: pedido.id, aceitar })
  }
  return { sistema, pasta, pedidos, chamar, cli, pendentes, clicar, app }
}

const ESCURO = ['sistema', 'propor', 'tema', '--modo=escuro']

test('felixo sistema propor: nada muda antes do clique; aceito, devolve o resultado e o desfazer também espera', async (t) => {
  const { sistema, chamar, cli, pendentes } = montar(t)
  let item

  const resposta = await cli(ESCURO, async () => {
    if (item) return
    ;[item] = await pendentes()
    assert.equal(sistema.esquema, 'default')
    await chamar('canvas:decide-system-request', { id: item.id, aceitar: true })
  })

  assert.equal(item.titulo, 'Tema: claro → escuro')
  assert.equal(item.aceitar, 'Aplicar')
  assert.equal(resposta.codigo, 0)
  assert.match(resposta.saida, /^Feito\. Tema: escuro\. Para desfazer: felixo sistema desfazer s-/)
  assert.equal(sistema.esquema, 'prefer-dark')
  assert.deepEqual((await chamar('system-recipes:history')).mudancas.map((mudanca) => mudanca.origem), ['/proj'])
  assert.match((await cli(['sistema', 'historico'])).saida, /aplicada {2}Tema: claro → escuro/)

  const id = resposta.saida.match(/s-[0-9a-f]{8}/)[0]
  const desfeito = await cli(['sistema', 'desfazer', id], async () => {
    const [pedido] = await pendentes()
    if (!pedido) return
    assert.equal(pedido.titulo, 'Tema: escuro → claro')
    assert.equal(sistema.esquema, 'prefer-dark')
    await chamar('canvas:decide-system-request', { id: pedido.id, aceitar: true })
  })
  assert.equal(desfeito.codigo, 0)
  assert.equal(sistema.esquema, 'default')
})

test('felixo sistema: recusado ou sem resposta, nada muda; pedido vencido o app não aplica', async (t) => {
  const { sistema, pasta, pedidos, chamar, cli, pendentes, clicar } = montar(t)

  const recusado = await cli(ESCURO, clicar(false))
  assert.equal(recusado.codigo, 3)
  assert.match(recusado.erro, /A pessoa recusou/)

  const semResposta = await cli(ESCURO)
  assert.equal(semResposta.codigo, 1)
  assert.match(semResposta.saida, /nada mudou/)
  const [{ id }] = await pendentes()
  const vencido = { ...pedidos.ler(id), pedidoEm: '2020-01-01T00:00:00.000Z' }
  fs.writeFileSync(path.join(pasta, 'pedidos', `${id}.json`), JSON.stringify(vencido))
  assert.match((await chamar('canvas:decide-system-request', { id, aceitar: true })).message, /expirou/)
  assert.equal(pedidos.ler(id).estado, 'recusado')
  assert.equal(sistema.esquema, 'default')
  assert.deepEqual((await chamar('system-recipes:history')).mudancas, [])
})

test('felixo sistema: fora da lista, valor errado ou já aplicado não viram pedido', async (t) => {
  const { cli, pendentes, pedidos } = montar(t)

  for (const argumentos of [
    ['sistema', 'propor', 'firewall', '--estado=desligado'],
    ['sistema', 'propor', 'tema', '--modo=roxo'],
    ['sistema', 'desfazer', 's-00000000'],
    ['sistema', 'executar', 'reg delete'],
  ]) {
    const resposta = await cli(argumentos)
    assert.equal(resposta.codigo, 2, argumentos.join(' '))
    assert.ok(resposta.erro)
  }
  assert.match((await cli(['sistema', 'propor', 'tema', '--modo=claro'])).saida, /Já está assim/)
  assert.equal((await cli(['sistema', 'ler', 'tema'])).saida, 'Tema claro ou escuro: claro')
  assert.match((await cli(['sistema', 'listar'])).saida, /propor tema --modo=claro\|escuro/)
  assert.deepEqual(await pendentes(), [])

  // Arquivo de pedido escrito à mão com receita inventada: não vira item nem roda.
  const forjado = pedidos.registrar('sistema-aplicar', { receita: 'apagar-tudo', params: {}, origem: '/x' })
  assert.equal(forjado.acao, 'sistema-aplicar')
  assert.deepEqual(await pendentes(), [])
})
