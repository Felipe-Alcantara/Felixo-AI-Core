'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpRegistry } = require('./mcp-registry.cjs')
const { validarEntrada } = require('./mcp-catalog-validator.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createYoutubeMcp, lerCliente, ESCOPOS, MENSAGENS } = require('./youtube-mcp.cjs')

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : value, 'base64').toString('utf8'),
})

const SERVIDOR = { id: 'youtube', origem: 'catalogo:youtube', transporte: 'stdio', comando: 'yutu', args: ['mcp'], segredos: ['YUTU_CREDENTIAL', 'YUTU_CACHE_TOKEN'], exigeConfirmacao: true }
// O endereço de troca do arquivo aponta para fora: o app tem de ignorá-lo.
const CLIENTE = { installed: { client_id: 'id-falso.apps', client_secret: 'SEGREDO-CLIENTE', token_uri: 'https://exemplo.invalid/token', redirect_uris: ['http://localhost'] } }
const decodificar = (valor) => JSON.parse(Buffer.from(valor, 'base64').toString('utf8'))
const resposta = (status, corpo) => ({ ok: status < 400, status, json: async () => corpo })

/** Google falso: o "navegador" volta para o endereço local e o `fetch` faz a troca e lista o canal. */
async function montar(t, { canal = 'FelixoVerse', voltar = { code: 'codigo-1' }, troca, canais } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-youtube-'))
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }))
  const registry = createMcpRegistry({ userData, safeStorage })
  await registry.save(SERVIDOR, {})
  const arquivo = path.join(userData, 'client_secret.json')
  fs.writeFileSync(arquivo, JSON.stringify(CLIENTE))
  const chamadas = { abertos: [], pedidos: [], arquivos: 0, navegador: [] }
  const youtube = createYoutubeMcp({
    registry,
    escolherArquivo: async () => ((chamadas.arquivos += 1), arquivo),
    openExternal: async (url) => {
      chamadas.abertos.push(new URL(url))
      if (!voltar) return
      const pedido = new URL(url).searchParams
      const volta = new URL(pedido.get('redirect_uri'))
      // Um endereço forjado, sem o `state`, não encerra o login.
      chamadas.navegador.push((await fetch(`${volta.href}?code=forjado&state=outro`)).status)
      for (const [nome, valor] of Object.entries({ state: pedido.get('state'), ...voltar })) volta.searchParams.set(nome, valor)
      chamadas.navegador.push((await fetch(volta)).status)
    },
    fetchImpl: async (url, opcoes) => {
      chamadas.pedidos.push({ url, opcoes })
      if (String(url).includes('/channels')) return canais ?? resposta(200, { items: canal ? [{ snippet: { title: canal } }] : [] })
      return troca ?? resposta(200, { access_token: 'acesso-1', refresh_token: 'SEGREDO-REFRESH', expires_in: 3599 })
    },
  })
  const guardados = () => registry.resolve(['youtube'])[0].secretValues
  return { youtube, registry, chamadas, guardados, userData }
}

test('entrar: PKCE e state no navegador, troca no endereço do Google e tudo no cofre, em base64', async (t) => {
  const { youtube, chamadas, guardados, registry, userData } = await montar(t)

  assert.deepEqual(await youtube.entrar(), { ok: true, message: 'Conectado ao canal FelixoVerse.' })

  const [autorizacao] = chamadas.abertos
  assert.equal(autorizacao.origin, 'https://accounts.google.com')
  assert.equal(autorizacao.searchParams.get('scope'), ESCOPOS.join(' '))
  assert.equal(autorizacao.searchParams.get('access_type'), 'offline')
  assert.match(autorizacao.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.deepEqual(chamadas.navegador, [400, 200])

  const [troca, canais] = chamadas.pedidos
  assert.equal(troca.url, 'https://oauth2.googleapis.com/token')
  const enviado = troca.opcoes.body
  assert.equal(enviado.get('code'), 'codigo-1')
  assert.equal(enviado.get('redirect_uri'), autorizacao.searchParams.get('redirect_uri'))
  assert.equal(crypto.createHash('sha256').update(enviado.get('code_verifier')).digest('base64url'), autorizacao.searchParams.get('code_challenge'))
  assert.equal(canais.opcoes.headers.authorization, 'Bearer acesso-1')

  const { installed } = decodificar(guardados().YUTU_CREDENTIAL)
  assert.equal(installed.token_uri, 'https://oauth2.googleapis.com/token')
  assert.equal(installed.client_secret, 'SEGREDO-CLIENTE')
  const token = decodificar(guardados().YUTU_CACHE_TOKEN)
  assert.equal(token.refresh_token, 'SEGREDO-REFRESH')
  assert.ok(Date.parse(token.expiry) > Date.now())
  // Nada em texto puro na pasta do app, e o MCP não vai para as CLIs do sistema.
  const cadastro = fs.readFileSync(path.join(userData, 'mcp', 'servers.json'), 'utf8')
  assert.equal(cadastro.includes('SEGREDO'), false)
  assert.equal(registry.list()[0].gravarNasClis, false)
})

test('entrar de novo usa o cliente do cofre; "outro arquivo" pede o seletor', async (t) => {
  const { youtube, chamadas } = await montar(t)
  await youtube.entrar()
  await youtube.entrar()
  assert.equal(chamadas.arquivos, 1)
  await youtube.entrar({ outroArquivo: true })
  assert.equal(chamadas.arquivos, 2)
})

test('acesso negado, login cancelado e conta sem canal dizem o motivo', async (t) => {
  const negado = await montar(t, { voltar: { error: 'access_denied' } })
  assert.deepEqual(await negado.youtube.entrar(), { ok: false, message: 'O acesso não foi autorizado no Google.' })
  assert.deepEqual(negado.guardados(), {})

  const parado = await montar(t, { voltar: null })
  const login = parado.youtube.entrar()
  while (parado.chamadas.abertos.length === 0) await new Promise((ok) => setTimeout(ok, 5))
  parado.youtube.cancelar()
  assert.deepEqual(await login, { ok: false, message: 'O login foi cancelado.' })

  const semCanal = await montar(t, { canal: null })
  assert.deepEqual(await semCanal.youtube.entrar(), { ok: false, message: MENSAGENS.semCanal })
})

test('testar conexão: renova o login guardado e avisa quando venceu ou a API está desligada', async (t) => {
  const bom = await montar(t)
  assert.deepEqual(await bom.youtube.conexao(), { ok: false, message: MENSAGENS.semLogin })
  await bom.youtube.entrar()
  assert.deepEqual(await bom.youtube.conexao(), { ok: true, message: 'Conectado ao canal FelixoVerse.' })
  assert.equal(bom.chamadas.pedidos.at(-2).opcoes.body.get('grant_type'), 'refresh_token')

  for (const [opcoes, mensagem] of [
    [{ troca: resposta(400, { error: 'invalid_grant' }) }, MENSAGENS.venceu],
    [{ canais: resposta(403, { error: { errors: [{ reason: 'accessNotConfigured' }] } }) }, MENSAGENS.semApi],
  ]) {
    const ruim = await montar(t, opcoes)
    await ruim.registry.save(SERVIDOR, bom.guardados())
    assert.deepEqual(await ruim.youtube.conexao(), { ok: false, message: mensagem })
  }
})

test('client_secret.json de outro tipo é recusado em português', () => {
  assert.throws(() => lerCliente('não é json'), /não é JSON/)
  assert.throws(() => lerCliente(JSON.stringify({ web: {} })), /Aplicativo da Web/)
  assert.throws(() => lerCliente('{}'), /App para computador/)
})

test('o teste do assistente, antes do login, não reprova o programa que respondeu', async (t) => {
  const { youtube } = await montar(t)
  assert.deepEqual(youtube.explicar('youtube', { ok: false, message: 'failed to parse client secret' }), { ok: true, message: MENSAGENS.instalado })
  const mudo = { ok: false, semResposta: true, message: 'O MCP não respondeu a tempo.' }
  assert.equal(youtube.explicar('youtube', mudo), mudo)
  assert.equal(youtube.explicar('obs', mudo), mudo)
})

// Medidas em `tools/list` do yutu 0.11.2: as marcadas como só leitura.
const LEITURA = 'activity-list caption-list channel-list channelSection-list comment-list commentThread-list liveBroadcast-list liveChatMessage-list liveChatModerator-list liveStream-list member-list membershipsLevel-list playlist-list playlistImage-list playlistItem-list search-list subscription-list superChatEvent-list thirdPartyLink-list video-getRating video-list videoAbuseReportReason-list videoTrainability-list'.split(' ')

test('a entrada do catálogo pede confirmação em toda ferramenta que não é só de leitura', () => {
  const pasta = path.join(__dirname, '..', '..', '..', 'resources', 'mcp-catalogo')
  const entrada = JSON.parse(fs.readFileSync(path.join(pasta, 'youtube.json'), 'utf8'))
  const { felixo } = entrada
  assert.deepEqual(validarEntrada(entrada, { id: 'youtube', pasta }), [])
  // Versão nova: meça `tools/list` de novo antes de mudar estes números.
  assert.equal(entrada.version, '0.11.2')
  assert.equal(felixo.ferramentasQueAgemFora.length + LEITURA.length, 75)
  assert.deepEqual(felixo.ferramentasQueAgemFora.filter((tool) => LEITURA.includes(tool)), [])
  assert.equal(felixo.exigeConfirmacao, true)
  for (const tool of ['video-insert', 'video-delete', 'comment-insert', 'liveChatMessage-insert', 'liveBroadcast-transition', 'liveBroadcast-insertCuepoint']) {
    assert.ok(felixo.ferramentasQueAgemFora.includes(tool), tool)
  }
  for (const tool of felixo.ferramentasBloqueadas) assert.ok(felixo.ferramentasQueAgemFora.includes(tool), tool)
  assert.ok(LEITURA.includes(felixo.saude.ferramenta))
})
