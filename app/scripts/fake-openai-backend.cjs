'use strict'

/**
 * Servidor falso da API Responses da OpenAI, para gravar a tela do Codex sem
 * conta e sem gastar uso (`record-terminal-fixture.cjs --provider codex
 * --synthetic`). A CLI de verdade roda com um provedor próprio apontado para
 * cá, e quem desenha a tela é ela; só a resposta do modelo é inventada, por
 * isso a fixture sai marcada como sintética.
 *
 * Resposta de acordo com o pedido (o último texto da pessoa):
 * - modelo `modelo-que-nao-existe`: 400 da API, que a CLI mostra como veio;
 * - pedido de "curiosidades": lista numerada longa, devagar, para dar tempo de cancelar;
 * - pedido com o título "Resumo": todos os blocos de Markdown que a Leitura reconhece;
 * - qualquer outro: um texto curto.
 */

const http = require('node:http')
const { LONG_ANSWER, MARKDOWN_ANSWER, MISSING_MODEL } = require('./fake-gemini-backend.cjs')

function replyFor(request) {
  if (request.model === MISSING_MODEL) return { error: `The '${MISSING_MODEL}' model is not supported.` }
  const user = (request.input ?? []).findLast((item) => item.role === 'user')
  const prompt = user?.content?.findLast?.((block) => block.type === 'input_text')?.text ?? ''
  if (/curiosidades/i.test(prompt)) return { text: LONG_ANSWER, slow: true }
  return { text: /"Resumo"/.test(prompt) ? MARKDOWN_ANSWER : 'Oi! Tudo certo por aqui.' }
}

/** Os eventos SSE de uma resposta: um `delta` por linha, que é como o modelo "digita". */
function sseEvents(text, id) {
  const item = { type: 'message', role: 'assistant', id: `msg_gravacao_${id}` }
  const usage = {
    input_tokens: 12, input_tokens_details: { cached_tokens: 0 },
    output_tokens: 40, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 52,
  }
  return [
    { type: 'response.created', response: { id: `resp_gravacao_${id}` } },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } },
    ...text.split(/(?<=\n)/).map((delta) => ({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta })),
    { type: 'response.output_item.done', output_index: 0, item: { ...item, content: [{ type: 'output_text', text }] } },
    { type: 'response.completed', response: { id: `resp_gravacao_${id}`, usage } },
  ].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
}

// `reply`: outro roteiro no lugar de `replyFor`; com `events`, a resposta sai pronta (chamada de ferramenta).
function startFakeOpenAI({ reply: answer = replyFor } = {}) {
  const requests = []
  let answered = 0
  const json = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (data) => chunks.push(data))
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url })
      if (req.method !== 'POST' || req.url.split('?')[0] !== '/v1/responses') return json(res, 404, {})
      let request
      try {
        request = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        return json(res, 400, { error: { type: 'invalid_request_error', message: 'JSON inválido.' } })
      }
      const reply = answer(request)
      if (reply.error) return json(res, 400, { type: 'error', status: 400, error: { type: 'invalid_request_error', message: reply.error } })
      const events = reply.events ?? sseEvents(reply.text, (answered += 1))
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      let index = 0
      const timer = setInterval(() => {
        res.write(events[index])
        index += 1
        if (index === events.length) {
          clearInterval(timer)
          res.end()
        }
      }, reply.slow ? 600 : 120)
      res.on('close', () => clearInterval(timer))
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      // Uma gravação que falha não deixa o processo preso por causa do servidor.
      server.unref()
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()) }),
      })
    })
  })
}

module.exports = { replyFor, sseEvents, startFakeOpenAI }
