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
 * - modelo `modelo-que-nao-existe`: 404 da API;
 * - pedido de "curiosidades": lista numerada longa, devagar, para dar tempo de cancelar;
 * - pedido com o título "Resumo": todos os blocos de Markdown que a Leitura reconhece;
 * - resultado de ferramenta ou qualquer outro pedido: um texto curto.
 */

const http = require('node:http')
const { LONG_ANSWER, MARKDOWN_ANSWER, MISSING_MODEL } = require('./fake-gemini-backend.cjs')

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
  if (request.model === MISSING_MODEL) return { error: `model: ${MISSING_MODEL}`, status: 404, type: 'not_found_error' }
  // No modo automático (padrão da CLI) vem uma mensagem `system` depois do que a pessoa digitou.
  const content = request.messages?.findLast((message) => message.role === 'user')?.content
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content ?? []
  if (blocks.some((block) => block.type === 'tool_result')) return { text: 'Pronto.' }
  // Os lembretes que a CLI injeta vêm antes; o que a pessoa digitou é o último texto.
  const prompt = blocks.findLast((block) => block.type === 'text')?.text ?? ''
  // Os pedidos de apoio (título da conversa) não levam ferramentas.
  const tools = new Set((request.tools ?? []).map((tool) => tool.name))
  if (tools.size === 0) return { text: '{"title":"Gravação do estado"}' }
  if (/erro de propósito/i.test(prompt)) return { error: 'Erro de propósito da gravação.' }
  if (/curiosidades/i.test(prompt)) return { text: LONG_ANSWER, slow: true }
  if (/"Resumo"/.test(prompt)) return { text: MARKDOWN_ANSWER }
  const wanted = TOOL_REQUESTS.find((item) => item.match.test(prompt) && tools.has(item.tool))
  return wanted ? { tool: wanted.tool, input: wanted.input(cwd) } : { text: 'Oi! Tudo certo por aqui.' }
}

/** Os eventos SSE de uma resposta. */
function sseEvents(reply, model, id) {
  // A CLI só desenha um bloco de texto quando ele termina: a resposta devagar vai em dois, com o primeiro fechado no
  // quinto item, para haver resposta na tela na hora de cancelar.
  const texts = reply.slow ? reply.text.split(/(?=^6\. )/m) : [reply.text]
  // Um pedaço por linha, que é como o modelo "digita".
  const blocks = reply.tool
    ? [[{ type: 'tool_use', id: `toolu_gravacao_${id}`, name: reply.tool, input: {} }, [{ type: 'input_json_delta', partial_json: JSON.stringify(reply.input) }]]]
    : texts.map((text) => [{ type: 'text', text: '' }, text.split(/(?<=\n)/).map((line) => ({ type: 'text_delta', text: line }))])
  const message = {
    id: `msg_gravacao_${id}`, type: 'message', role: 'assistant', model, content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 },
  }
  return [
    { type: 'message_start', message },
    ...blocks.flatMap(([block, deltas], index) => [
      { type: 'content_block_start', index, content_block: block },
      ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })),
      { type: 'content_block_stop', index },
    ]),
    { type: 'message_delta', delta: { stop_reason: reply.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: reply.outputTokens ?? 20 } },
    { type: 'message_stop' },
  ].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
}

// `reply`: outro roteiro de respostas no lugar de `replyFor` (ferramenta, texto, `outputTokens` para o custo).
function startFakeAnthropic({ cwd, reply: answer = replyFor }) {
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
      const reply = answer(request, cwd)
      if (reply.error) return json(res, reply.status ?? 400, { type: 'error', error: { type: reply.type ?? 'invalid_request_error', message: reply.error } })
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
      let index = 1
      let timer = setTimeout(function send() {
        if (!reply.slow) return res.end(events.slice(index).join(''))
        res.write(events[index])
        index += 1
        if (index === events.length) return res.end()
        timer = setTimeout(send, 600)
      }, THINK_MS)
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
