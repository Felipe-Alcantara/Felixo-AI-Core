'use strict'

/**
 * Servidor falso da API da Anthropic, para gravar o que o Claude Code anuncia
 * ao terminal (OSC 7501 e título) sem conta e sem gastar uso
 * (`record-terminal-fixture.cjs --provider claude --synthetic`). A CLI de
 * verdade roda com uma chave falsa apontada para cá, e quem escreve no terminal
 * é ela; só a resposta do modelo é inventada, por isso a fixture sai marcada
 * como sintética.
 *
 * Resposta de acordo com o pedido (o último texto da pessoa):
 * - "nota.txt": usa a ferramenta Write, e a CLI pede permissão;
 * - "qual cor": usa a AskUserQuestion, e a CLI faz a pergunta;
 * - "erro de propósito": 400 da API, que a CLI não repete;
 * - resultado de ferramenta ou qualquer outro pedido: um texto curto.
 */

const http = require('node:http')

/** Tempo "pensando" antes de responder, para o estado de trabalho durar na tela. */
const THINK_MS = 1500

const TOOL_REQUESTS = [
  {
    match: /nota\.txt/i,
    tool: 'Write',
    input: (cwd) => ({ file_path: `${cwd}/nota.txt`, content: 'oi\n' }),
  },
  {
    match: /qual cor/i,
    tool: 'AskUserQuestion',
    input: () => ({
      questions: [{
        question: 'Qual cor você prefere?',
        header: 'Cor',
        multiSelect: false,
        options: [{ label: 'Azul', description: 'A primeira opção' }, { label: 'Verde', description: 'A segunda opção' }],
      }],
    }),
  },
]

/** O que responder a um pedido de `/v1/messages`: erro, ferramenta ou texto. */
function replyFor(request, cwd) {
  const content = request.messages?.at(-1)?.content
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content ?? []
  if (blocks.some((block) => block.type === 'tool_result')) return { text: 'Pronto.' }
  // Os lembretes que a CLI injeta vêm antes; o que a pessoa digitou é o último texto.
  const prompt = blocks.findLast((block) => block.type === 'text')?.text ?? ''
  // Os pedidos de apoio (título da conversa) não levam ferramentas.
  const tools = new Set((request.tools ?? []).map((tool) => tool.name))
  if (tools.size === 0) return { text: '{"title":"Gravação do estado"}' }
  if (/erro de propósito/i.test(prompt)) return { error: 'Erro de propósito da gravação.' }
  const wanted = TOOL_REQUESTS.find((item) => item.match.test(prompt) && tools.has(item.tool))
  return wanted ? { tool: wanted.tool, input: wanted.input(cwd) } : { text: 'Oi! Tudo certo por aqui.' }
}

/** Os eventos SSE de uma resposta de um bloco só. */
function sseEvents(reply, model, id) {
  const block = reply.tool
    ? { type: 'tool_use', id: `toolu_gravacao_${id}`, name: reply.tool, input: {} }
    : { type: 'text', text: '' }
  const delta = reply.tool
    ? { type: 'input_json_delta', partial_json: JSON.stringify(reply.input) }
    : { type: 'text_delta', text: reply.text }
  const message = {
    id: `msg_gravacao_${id}`, type: 'message', role: 'assistant', model, content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 },
  }
  return [
    { type: 'message_start', message },
    { type: 'content_block_start', index: 0, content_block: block },
    { type: 'content_block_delta', index: 0, delta },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: reply.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } },
    { type: 'message_stop' },
  ].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
}

function startFakeAnthropic({ cwd }) {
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
      const route = req.url.split('?')[0]
      if (req.method === 'POST' && route === '/v1/messages/count_tokens') return json(res, 200, { input_tokens: 12 })
      if (req.method !== 'POST' || route !== '/v1/messages') return json(res, 404, {})
      let request
      try {
        request = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        return json(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'JSON inválido.' } })
      }
      const reply = replyFor(request, cwd)
      if (reply.error) return json(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: reply.error } })
      const events = sseEvents(reply, request.model, (answered += 1))
      if (!request.stream) {
        return json(res, 200, {
          id: `msg_gravacao_${answered}`, type: 'message', role: 'assistant', model: request.model,
          content: [reply.tool ? { type: 'tool_use', id: `toolu_gravacao_${answered}`, name: reply.tool, input: reply.input } : { type: 'text', text: reply.text }],
          stop_reason: reply.tool ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 12, output_tokens: 20 },
        })
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(events[0])
      const timer = setTimeout(() => res.end(events.slice(1).join('')), THINK_MS)
      res.on('close', () => clearTimeout(timer))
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

module.exports = { replyFor, sseEvents, startFakeAnthropic }
