'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const { createObsMcp, consultarObs, lerConfig, caminhosDaConfig, MENSAGENS } = require('./obs-mcp.cjs')

const SENHA = 'senha-da-live'
const hash = (texto) => crypto.createHash('sha256').update(texto).digest('base64')

// Quadro curto de WebSocket (RFC 6455): o do servidor vai sem máscara, o do cliente vem com ela.
const quadro = (opcode, dados) => {
  const tamanho = dados.length < 126 ? [dados.length] : [126, dados.length >> 8, dados.length & 255]
  return Buffer.concat([Buffer.from([0x80 | opcode, ...tamanho]), dados])
}
function lerQuadros(buffer, aoReceber) {
  while (buffer.length >= 2) {
    const curto = buffer[1] & 127
    const inicio = curto === 126 ? 4 : 2
    if (buffer.length < inicio + 4) break
    const tamanho = curto === 126 ? buffer.readUInt16BE(2) : curto
    const fim = inicio + 4 + tamanho
    if (buffer.length < fim) break
    const mascara = buffer.subarray(inicio, inicio + 4)
    const dados = Buffer.from(buffer.subarray(inicio + 4, fim).map((byte, i) => byte ^ mascara[i % 4]))
    if ((buffer[0] & 15) === 1) aoReceber(JSON.parse(dados.toString()))
    buffer = buffer.subarray(fim)
  }
  return buffer
}

/** obs-websocket v5 falso, com senha. */
async function obsFalso(t, { senha = SENHA, cenas = 6, carregando = false } = {}) {
  const sockets = new Set()
  const server = http.createServer()
  server.on('upgrade', (request, socket) => {
    sockets.add(socket)
    socket.on('error', () => {})
    const aceite = crypto.createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceite}\r\n\r\n`)
    const enviar = (op, d) => socket.write(quadro(1, Buffer.from(JSON.stringify({ op, d }))))
    let buffer = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      buffer = lerQuadros(Buffer.concat([buffer, chunk]), ({ op, d }) => {
        if (op === 1) {
          if (d.authentication === hash(hash(`${senha}sal`) + 'desafio')) return enviar(2, { negotiatedRpcVersion: 1 })
          // 4009: falha de autenticação, como o OBS fecha.
          return socket.end(quadro(8, Buffer.from([4009 >> 8, 4009 & 255])))
        }
        const resposta = d.requestType === 'GetVersion' ? { obsVersion: '32.2.2' } : { scenes: Array.from({ length: cenas }, (_, i) => ({ sceneName: `Cena ${i}` })) }
        enviar(7, { requestId: d.requestId, requestStatus: { result: !carregando }, responseData: resposta })
      })
    })
    enviar(0, { rpcVersion: 1, authentication: { challenge: 'desafio', salt: 'sal' } })
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  const fechar = () => {
    for (const socket of sockets) socket.destroy()
    return new Promise((ok) => server.close(ok))
  }
  t.after(fechar)
  return { porta: server.address().port, fechar }
}

/** Uma porta em que ninguém escuta: é o OBS fechado. */
async function portaVazia(t) {
  const { porta, fechar } = await obsFalso(t)
  await fechar()
  return porta
}

function casaComObs(t, conteudo) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-obs-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const options = { platformName: 'win32', env: {}, home }
  const [arquivo] = caminhosDaConfig(options)
  if (conteudo !== undefined) {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true })
    fs.writeFileSync(arquivo, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
  }
  return options
}

const CONFIG = { server_enabled: true, auth_required: true, server_port: 4455, server_password: SENHA }

test('lê o config.json do obs-websocket: ligado, desligado, ausente e corrompido', (t) => {
  assert.deepEqual(lerConfig(casaComObs(t, CONFIG)), { estado: 'lido', ligado: true, exigeSenha: true, porta: 4455, senha: SENHA })
  const desligado = lerConfig(casaComObs(t, { ...CONFIG, server_enabled: false, server_port: 'x' }))
  assert.deepEqual([desligado.ligado, desligado.porta], [false, 4455])
  assert.deepEqual(lerConfig(casaComObs(t)), { estado: 'ausente' })
  assert.deepEqual(lerConfig(casaComObs(t, '{"server_password": "senha-da')), { estado: 'ilegivel' })
  assert.equal(caminhosDaConfig({ platformName: 'linux', env: {}, home: '/casa' }).length, 2, 'também o Flatpak')
  assert.match(caminhosDaConfig({ platformName: 'darwin', env: {}, home: '/casa' })[0], /Application Support/)
})

test('obs-websocket falso: versão e cenas com a senha certa; senha errada e OBS fechado dizem a causa', async (t) => {
  const { porta } = await obsFalso(t)
  assert.deepEqual(await consultarObs({ porta, senha: SENHA }), { ok: true, versao: '32.2.2', cenas: 6 })
  assert.deepEqual(await consultarObs({ porta, senha: 'velha' }), { ok: false, motivo: 'senha' })
  assert.deepEqual(await consultarObs({ porta: await portaVazia(t), senha: SENHA }), { ok: false, motivo: 'fechado' })
  const abrindo = await obsFalso(t, { carregando: true })
  assert.deepEqual(await consultarObs({ porta: abrindo.porta, senha: SENHA }), { ok: false, motivo: 'ocupado' })
})

test('com a permissão, a senha e a porta vêm do arquivo; sem ela nada é lido', (t) => {
  let leituras = 0
  const options = casaComObs(t, { ...CONFIG, server_port: 4460 })
  const obs = createObsMcp({ registry: null, ler: () => (leituras++, lerConfig(options)) })
  assert.deepEqual(obs.completar('obs', { OBS_PASSWORD: 'digitada' }, false), { segredos: { OBS_PASSWORD: 'digitada' }, ambiente: {}, permitido: false })
  assert.deepEqual(obs.completar('zernio', {}, true), { segredos: {}, ambiente: {}, permitido: false })
  assert.equal(leituras, 0)
  assert.deepEqual(obs.completar('obs', {}, true), { segredos: { OBS_PASSWORD: SENHA }, ambiente: { OBS_PORT: '4460' }, permitido: true })

  for (const [conteudo, mensagem] of [[undefined, MENSAGENS.ausente], ['{', MENSAGENS.ilegivel], [{ ...CONFIG, auth_required: false }, MENSAGENS.semSenha]]) {
    const casa = casaComObs(t, conteudo)
    assert.throws(() => createObsMcp({ registry: null, ler: () => lerConfig(casa) }).completar('obs', {}, true), { message: mensagem })
  }
})

test('o teste do MCP vira "Conectado ao OBS, N cenas" ou a causa em português', async (t) => {
  const { porta } = await obsFalso(t)
  const vazia = await portaVazia(t)
  const com = (config) => createObsMcp({ registry: null, ler: () => config })
  const acesso = (numero, senha = SENHA, permitido = true) => ({ segredos: { OBS_PASSWORD: senha }, ambiente: { OBS_PORT: String(numero) }, permitido })
  const ligado = { estado: 'lido', ligado: true }
  const passou = { ok: true, message: 'A ferramenta get_version respondeu.' }
  const falhou = { ok: false, message: 'Could not connect to OBS' }

  assert.deepEqual(await com(ligado).explicar('obs', passou, acesso(porta)), { ok: true, message: 'Conectado ao OBS 32.2.2, 6 cenas.' })
  assert.deepEqual(await com(ligado).explicar('obs', falhou, acesso(vazia)), { ok: false, message: MENSAGENS.fechado })
  assert.deepEqual(await com({ estado: 'lido', ligado: false }).explicar('obs', falhou, acesso(vazia)), { ok: false, message: MENSAGENS.desligado })
  assert.deepEqual(await com(ligado).explicar('obs', falhou, acesso(vazia, SENHA, false)), { ok: false, message: MENSAGENS.semResposta })
  assert.deepEqual(await com(ligado).explicar('obs', falhou, acesso(porta, 'velha')), { ok: false, message: MENSAGENS.senha })
  // O OBS responde e o MCP não: a falha do MCP continua na tela.
  assert.equal(await com(ligado).explicar('obs', falhou, acesso(porta)), falhou)
  const mcp2 = { ok: false, message: "o processo terminou: ModuleNotFoundError: No module named 'mcp.server.fastmcp'" }
  assert.deepEqual(await com(ligado).explicar('obs', mcp2, acesso(porta)), { ok: false, message: MENSAGENS.mcp2 })
  assert.equal(await com(ligado).explicar('zernio', falhou, acesso(vazia)), falhou)
})

test('a árvore travada do OBS fica no mcp 1.x', () => {
  const requisitos = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'resources', 'mcp-catalogo', 'obs.requisitos.txt'), 'utf8')
  assert.match(requisitos, /^mcp==1\./m)
})

test('instalado: testa com a senha do cofre e, se pedido, guarda a que o OBS tem agora', async (t) => {
  const { porta } = await obsFalso(t, { senha: 'nova', cenas: 1 })
  let salvo = { id: 'obs', origem: 'catalogo:obs', env: { OBS_HOST: '127.0.0.1', OBS_PORT: String(porta) } }
  let cofre = 'velha'
  const registry = {
    list: () => [salvo],
    resolve: () => [{ ...salvo, secretValues: { OBS_PASSWORD: cofre } }],
    save: async (server, segredos) => {
      salvo = server
      cofre = segredos.OBS_PASSWORD
    },
  }
  const obs = createObsMcp({ registry, ler: () => ({ estado: 'lido', ligado: true, exigeSenha: true, porta, senha: 'nova' }) })

  assert.deepEqual(await obs.conexao(false), { ok: false, message: MENSAGENS.senha })
  assert.equal(cofre, 'velha')
  assert.deepEqual(await obs.conexao(true), { ok: true, message: 'Conectado ao OBS 32.2.2, 1 cena.' })
  assert.equal(cofre, 'nova')

  // Cadastro feito à mão com o mesmo id não é do app: nada é lido nem gravado nele.
  salvo = { id: 'obs', origem: 'manual', env: {} }
  await assert.rejects(obs.conexao(true), /Instale o OBS Studio pelo catálogo/)
})
