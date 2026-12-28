import type { CanvasAgentInputRequest, CanvasSendAgentRequest, CanvasWriteAgentRequest } from '../../types'
import { createPromptInsertion } from '../../../shared/types/prompt-insertion'
import { toSubmittedTerminalText } from '../../terminal/terminal-input'
import type { SendTextResult, SessionActivity, TerminalSessionStoreApi } from '../../terminal/terminal-session-api'
import { getLocale } from '../../../i18n/i18n-store'
import { translate } from '../../../i18n/i18n-store'

/**
 * Como o pedido de ESCRITA de um agente é anunciado para a pessoa.
 *
 * Mesmo espírito de `fetch-all-agent-requests.ts`: a frase que autoriza uma
 * escrita mora em funções puras, fora do componente, para ter teste — não
 * revisão visual. É o ponto de atenção que a própria task nomeia como maior
 * risco de segurança do app.
 */

const PREVIEW_MAX = 240

/** Acima disto o texto enviado a um terminal vira artefato de contexto, como a passagem de responsabilidade. */
export const ENVIO_INLINE_MAX = 2000

/** O pedido mais antigo ainda pendente: a fila é atendida em ordem. */
export function pickPendingWriteRequest<T extends { estado: string }>(
  requests: T[] | null | undefined,
): T | null {
  const pendentes = (requests ?? []).filter((pedido) => pedido.estado === 'pendente')
  return pendentes.length > 0 ? pendentes[0] : null
}

/** Rótulo do bloco alvo, para a pessoa saber ONDE o agente quer escrever sem precisar decorar um id. */
export function findTargetLabel(
  request: { idDoElemento: string },
  nodes: Array<{ id: string; data?: { label?: unknown; text?: unknown } }>,
): string {
  const node = nodes.find((candidato) => candidato.id === request.idDoElemento)
  if (!node) return request.idDoElemento

  const label = typeof node.data?.label === 'string' ? node.data.label.trim() : ''
  if (label) return label

  const text = typeof node.data?.text === 'string' ? node.data.text.trim() : ''
  const firstLine = text.split('\n')[0]?.trim()
  return firstLine || request.idDoElemento
}

/**
 * Descreve o pedido em uma frase, dizendo o que ele NÃO fez — e mostra o
 * próprio conteúdo, truncado: a pessoa precisa ver o que vai ser escrito,
 * não só que "algo" foi pedido.
 */
export function describeWriteRequest(
  request: CanvasWriteAgentRequest,
  nodes: Array<{ id: string; data?: { label?: unknown; text?: unknown } }>,
): string {
  const alvo = findTargetLabel(request, nodes)
  const origem = request.origem ? translate('pedidos.aPartirDe', { origem: request.origem }) : ''
  return translate('pedidos.escreverNota', { alvo, origem })
}

/** O conteúdo do pedido, truncado para exibição — nunca o texto cru sem limite na tela. */
export function previewWriteContent(request: CanvasWriteAgentRequest): string {
  const conteudo = request.conteudo ?? ''
  if (conteudo.length <= PREVIEW_MAX) return conteudo
  return `${conteudo.slice(0, PREVIEW_MAX)}…`
}

/** A frase do envio: quem pede, para qual terminal e se vai Enter. */
export function describeSendRequest(
  request: CanvasSendAgentRequest,
  nodes: Array<{ id: string; data?: { label?: unknown; text?: unknown } }>,
): string {
  const destino = findTargetLabel(request, nodes)
  const origem = findTargetLabel({ idDoElemento: request.origemTerminalId.replace(/^canvas:/, '') }, nodes)
  const enter = request.semEnter ? translate('pedidos.semEnter') : translate('pedidos.comEnter')
  return translate('pedidos.digitar', { origem, destino, enter })
}

/** Por que o texto não pode ser digitado agora; `null` quando pode. */
export function sendBlocker(activity: SessionActivity | undefined): string | null {
  if (!activity || activity === 'exited' || activity === 'error') return translate('pedidos.naoRodando')
  if (activity === 'starting') return translate('pedidos.subindo')
  if (activity === 'waiting_approval') {
    return translate('pedidos.esperaResposta')
  }
  return null
}

/** Digita o texto que a pessoa confirmou e marca o destino com quem mandou. */
export function deliverAgentSend(
  store: Pick<TerminalSessionStoreApi, 'pasteText' | 'sendText'>,
  request: CanvasSendAgentRequest,
  remetente: string,
): Promise<SendTextResult> {
  const insertion = createPromptInsertion({
    id: `envio-${request.id}`,
    name: translate('pedidos.enviadoPor', { remetente }),
    source: 'collaboration',
    content: request.texto,
    autoSubmit: !request.semEnter,
  })
  if (request.texto.length <= ENVIO_INLINE_MAX) {
    return store.pasteText(request.idDoElemento, request.texto, { submit: !request.semEnter, insertion })
  }
  const texto = request.semEnter ? request.texto : toSubmittedTerminalText(request.texto)
  return store.sendText(request.idDoElemento, texto, { kind: 'collaboration', insertion })
}

/** Conta ao agente que a resposta do pedido dele chegou. O texto é todo do app: nada do pedido volta por aqui. */
export function deliverLateAnswer(
  store: Pick<TerminalSessionStoreApi, 'pasteText'>,
  { id, nodeId, aceito }: { id: string; nodeId: string; aceito: boolean },
): Promise<SendTextResult> {
  const texto = translate(aceito ? 'pedidos.respostaAceita' : 'pedidos.respostaRecusada', { id })
  const insertion = createPromptInsertion({
    id: `resposta-${id}`,
    name: translate('pedidos.respostaNome'),
    source: 'collaboration',
    content: texto,
    autoSubmit: true,
  })
  return store.pasteText(nodeId, texto, { submit: true, insertion })
}

/** Hora do pedido no formato curto, para a pessoa saber se é de agora. */
export function formatWriteRequestTime(request: { pedidoEm: string }): string {
  const instante = new Date(request.pedidoEm)
  return Number.isNaN(instante.getTime())
    ? ''
    : instante.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })
}

type WriteRequestResponse = {
  ok?: boolean
  message?: string
  resultado?: { ok?: boolean; message?: string }
}

export type WriteRequestUiUpdate = {
  error: string | null
  applied: boolean
}

/**
 * Projeta a resposta do IPC no estado que o painel pode alterar.
 *
 * O nó vivo em si NÃO é atualizado por aqui: chega separado, pelo evento
 * `canvas:agent-node-updated`, empurrado pelo processo principal só depois
 * de persistir — a mesma ordem que evita anunciar como aplicado algo que
 * não aconteceu.
 */
export function applyWriteRequestResult(
  result: WriteRequestResponse | null | undefined,
  aceito: boolean,
): WriteRequestUiUpdate {
  if (!result?.ok) {
    return { error: result?.message ?? translate('pedidos.falhaResponder'), applied: false }
  }
  if (!aceito) {
    return { error: null, applied: false }
  }
  if (result.resultado?.ok !== true) {
    return { error: result.resultado?.message ?? translate('pedidos.falhaEscrever'), applied: false }
  }
  return { error: null, applied: true }
}

/**
 * Responde um pedido de escrita ou de envio, pelo painel "Pedidos de escrita", pelo painel de aprovações ou
 * sozinho (`automatico`, o que a pessoa já liberou). No envio aceito, digita e conta ao main se chegou.
 */
export async function answerInputRequest(
  store: Pick<TerminalSessionStoreApi, 'pasteText' | 'sendText'>,
  request: CanvasAgentInputRequest,
  aceito: boolean,
  automatico = false,
): Promise<WriteRequestUiUpdate> {
  const result = await window.felixo?.canvas?.resolveWriteRequest({ id: request.id, aceito, ...(automatico ? { automatico } : {}) })
  if (request.acao !== 'canvas-enviar' || !aceito || !result?.ok || !result.resultado?.ok) {
    return applyWriteRequestResult(result, aceito)
  }
  // O main libera o envio uma vez só; o que se digita é o texto que a pessoa leu no cartão.
  const entrega = await deliverAgentSend(store, request, result.remetente ?? translate('escrita.doCanvas'))
  const message = entrega.delivered ? undefined : (entrega.message ?? translate('escrita.naoChegou'))
  await window.felixo?.canvas?.reportSendDelivery({ id: request.id, entregue: entrega.delivered, message })
  return { error: message ?? null, applied: entrega.delivered }
}
