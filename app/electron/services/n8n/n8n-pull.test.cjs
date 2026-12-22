'use strict'
require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { createN8nPull, socketDoEndpoint } = require('./n8n-pull.cjs')

const IMAGEM = 'docker.io/n8nio/n8n:2.49.9'
const linha = (objeto) => `${JSON.stringify(objeto)}\r\n`
const baixando = (id, current, total) => linha({ status: 'Downloading', id, progressDetail: { current, total } })

let daemons = 0

/** Daemon falso num socket local de verdade (named pipe no Windows, socket unix nos outros). */
async function daemonFalso(t, pedacos, status = 200) {
  const windows = process.platform === 'win32'
  // Em `/tmp`, e não no temporário isolado: o macOS só aceita soquete com até 104 caracteres de caminho.
  const pasta = windows ? null : fs.mkdtempSync('/tmp/n8n-')
  const socket = windows ? `\\\\.\\pipe\\felixo-n8n-teste-${process.pid}-${++daemons}` : path.join(pasta, 'd.sock')
  const pedidos = []
  const server = http.createServer((req, res) => {
    pedidos.push(`${req.method} ${req.url}`)
    res.writeHead(status)
    for (const pedaco of pedacos) res.write(pedaco)
    res.end()
  })
  await new Promise((resolve) => server.listen(socket, resolve))
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    if (pasta) fs.rmdirSync(pasta)
  })
  const endpoint = windows ? `npipe://${socket.replaceAll('\\', '/')}` : `unix://${socket}`
  return { pedidos, puxar: createN8nPull({ runDocker: async () => ({ code: 0, stdout: `${endpoint}\n` }) }) }
}

test('soma os bytes das camadas do download, mesmo com a linha partida no meio, e ignora a extração', async (t) => {
  const tudo = [
    linha({ status: 'Pulling from n8nio/n8n', id: '2.49.9' }),
    linha({ status: 'Pulling fs layer', id: 'a', progressDetail: {} }),
    baixando('a', 10, 100),
    baixando('b', 5, 50),
    linha({ status: 'Download complete', id: 'a', progressDetail: {} }),
    linha({ status: 'Extracting', id: 'a', progressDetail: { current: 1, total: 100 } }),
    linha({ status: 'Status: Downloaded newer image for n8nio/n8n:2.49.9' }),
  ].join('')
  const { pedidos, puxar } = await daemonFalso(t, [tudo.slice(0, 90), tudo.slice(90)])
  const vistos = []
  assert.equal(await puxar(IMAGEM, (p) => vistos.push([p.baixado, p.total])), true)
  assert.deepEqual(vistos, [[10, 100], [15, 150], [105, 150]])
  assert.deepEqual(pedidos, ['POST /images/create?fromImage=docker.io%2Fn8nio%2Fn8n&tag=2.49.9'])
})

test('erro no meio, resposta cortada sem "Status:" ou HTTP de erro não contam como baixado', async (t) => {
  for (const [pedacos, status] of [
    [[linha({ error: 'no space left on device' }), linha({ status: 'Status: qualquer' })], 200],
    [[baixando('a', 1, 2)], 200],
    [[linha({ message: 'nada' })], 404],
  ]) {
    await t.test(`HTTP ${status} ${pedacos[0].trim()}`, async (caso) => {
      const { puxar } = await daemonFalso(caso, pedacos, status)
      assert.equal(await puxar(IMAGEM, () => {}), false)
    })
  }
})

test('só socket local: daemon por TCP ou SSH fica com o `docker pull`', async () => {
  assert.equal(socketDoEndpoint('unix:///var/run/docker.sock\n'), '/var/run/docker.sock')
  assert.equal(socketDoEndpoint('npipe:////./pipe/dockerDesktopLinuxEngine'), '\\\\.\\pipe\\dockerDesktopLinuxEngine')
  for (const endpoint of ['tcp://10.0.0.2:2376', 'ssh://servidor', '', undefined]) assert.equal(socketDoEndpoint(endpoint), null)

  const puxar = createN8nPull({
    runDocker: async () => ({ code: 0, stdout: 'tcp://10.0.0.2:2376\n' }),
    request: () => assert.fail('não era para abrir conexão'),
  })
  assert.equal(await puxar(IMAGEM, () => {}), false)
})
