import type { CanvasSendAgentRequest, CanvasWriteAgentRequest } from '../../types'
import { createPromptInsertion } from '../../../shared/types/prompt-insertion'
import { toSubmittedTerminalText } from '../../terminal/terminal-input'
import type { SendTextResult, SessionActivity, TerminalSessionStoreApi } from '../../terminal/terminal-session-api'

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
  const origem = request.origem ? ` a partir de ${request.origem}` : ''
  return `Um agente pediu para escrever na nota "${alvo}"${origem}. Nada foi escrito — depende de você.`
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
  const enter = request.semEnter ? ', sem apertar Enter' : ' e apertar Enter'
  return `O agente "${origem}" pediu para digitar no terminal "${destino}"${enter}. Nada foi digitado: depende de você.`
}

/** Por que o texto não pode ser digitado agora; `null` quando pode. */
export function sendBlocker(activity: SessionActivity | undefined): string | null {
  if (!activity || activity === 'exited' || activity === 'error') return 'O terminal de destino não está rodando.'
  if (activity === 'starting') return 'O terminal de destino ainda está subindo. Aceite em instantes.'
  if (activity === 'waiting_approval') {
    return 'O terminal de destino espera uma resposta sua. Responda lá antes, senão o texto vira a resposta.'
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
    name: `Enviado pelo agente ${remetente}`,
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

/** Hora do pedido no formato curto, para a pessoa saber se é de agora. */
export function formatWriteRequestTime(request: { pedidoEm: string }): string {
  const instante = new Date(request.pedidoEm)
  return Number.isNaN(instante.getTime())
    ? ''
    : instante.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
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
    return { error: result?.message ?? 'Falha ao responder o pedido do agente.', applied: false }
  }
  if (!aceito) {
    return { error: null, applied: false }
  }
  if (result.resultado?.ok !== true) {
    return { error: result.resultado?.message ?? 'Não foi possível escrever.', applied: false }
  }
  return { error: null, applied: true }
}
