'use strict'

/**
 * @module n8n-pull
 * Baixa uma imagem pela API do Docker (`POST /images/create`) para saber quantos bytes já vieram:
 * a CLI `docker pull` não imprime o progresso quando a saída não é um terminal.
 *
 * Só socket local (unix ou named pipe). Com TCP, SSH ou qualquer falha a resposta é `false`, e quem
 * chama usa o `docker pull` de sempre, que também leva o login do registro e traz a mensagem de erro.
 */

const http = require('node:http')

const PRAZO_MS = 30 * 60 * 1000

/** `unix:///var/run/docker.sock` ou `npipe:////./pipe/x` viram `socketPath`; o resto dá `null`. */
function socketDoEndpoint(endpoint) {
  const [, esquema, caminho] = /^(unix|npipe):\/\/(.+)$/.exec(String(endpoint ?? '').trim()) ?? []
  if (!esquema) return null
  return esquema === 'npipe' ? caminho.replaceAll('/', '\\') : caminho
}

/**
 * @param {object} deps
 * @param {(args: string[], options: { timeoutMs: number }) => Promise<{ code: number, stdout?: string }>} deps.runDocker
 * @param {typeof http.request} [deps.request] - injetável para teste.
 * @returns {(imagem: string, aoBaixar: (bytes: { baixado: number, total: number }) => void) => Promise<boolean>}
 *   `true` só quando o daemon confirmou a imagem baixada. `total` é o das camadas anunciadas até agora.
 */
function createN8nPull({ runDocker, request = http.request }) {
  return async function puxar(imagem, aoBaixar) {
    const contexto = await runDocker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { timeoutMs: 10000 })
    const socketPath = contexto.code === 0 ? socketDoEndpoint(contexto.stdout) : null
    if (!socketPath) return false

    const corte = imagem.lastIndexOf(':')
    const consulta = new URLSearchParams({ fromImage: imagem.slice(0, corte), tag: imagem.slice(corte + 1) })
    const resposta = await new Promise((resolve, reject) => {
      const pedido = request(
        // `agent: false`: conexão nova a cada pedido, sem herdar do anterior um socket que o daemon já fechou.
        { socketPath, agent: false, method: 'POST', path: `/images/create?${consulta}`, signal: AbortSignal.timeout(PRAZO_MS) },
        resolve,
      )
      pedido.on('error', reject)
      pedido.end()
    })
    if (resposta.statusCode !== 200) {
      resposta.resume()
      return false
    }

    const camadas = new Map()
    let resto = ''
    let confirmado = false
    resposta.setEncoding('utf8')
    for await (const pedaco of resposta) {
      const linhas = `${resto}${pedaco}`.split('\n')
      resto = linhas.pop()
      for (const linha of linhas.filter((l) => l.trim())) {
        const { id, status, error, progressDetail: detalhe } = JSON.parse(linha)
        if (error) return false
        // O daemon fecha o download bom com "Status: …"; conexão cortada no meio não tem essa linha.
        if (status?.startsWith('Status: ')) confirmado = true
        // Só "Downloading" conta bytes: "Extracting" usa o mesmo campo para outra coisa.
        if (status === 'Downloading' && detalhe?.total > 0) camadas.set(id, { atual: detalhe.current ?? 0, total: detalhe.total })
        else if (status === 'Download complete' && camadas.has(id)) camadas.get(id).atual = camadas.get(id).total
        else continue
        const todas = [...camadas.values()]
        aoBaixar({
          baixado: todas.reduce((soma, c) => soma + c.atual, 0),
          total: todas.reduce((soma, c) => soma + c.total, 0),
        })
      }
    }
    return confirmado
  }
}

module.exports = { createN8nPull, socketDoEndpoint }
