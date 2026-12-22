'use strict'

/**
 * @module canvas-agent-send
 * Regras de `felixo canvas enviar`: o que conta como texto e quando o app corta os envios entre dois
 * blocos. Puro: quem digita é o renderer, e só depois do clique da pessoa.
 */

const TEXTO_ENVIO_MAX = 20000
/** Envios (esperando ou aceitos) por par de blocos, somando os dois sentidos. */
const ENVIOS_POR_PAR = 10
const JANELA_DO_PAR_MS = 60 * 60 * 1000
/** Trocas seguidas de remetente (A para B, B para A, A para B...) aceitas antes de cortar o laço. */
const TROCAS_MAX = 5
const JANELA_DO_LACO_MS = 10 * 60 * 1000

/** `canvas:<nó>` (o FELIXO_TERMINAL_ID) vira o id do nó; `''` quando não é um terminal do canvas. */
function idDoNo(terminalId) {
  return typeof terminalId === 'string' && terminalId.startsWith('canvas:') ? terminalId.slice('canvas:'.length) : ''
}

/**
 * Só texto: a quebra de linha é o único controle aceito. Formatação invisível (sobreposição de direção,
 * largura zero, "tags" Unicode) também não passa: a pessoa confirmaria um texto e o agente leria outro.
 *
 * @param {unknown} valor
 * @returns {string}
 * @throws {Error} com a mensagem que o agente lê.
 */
function normalizarTextoDeEnvio(valor) {
  if (typeof valor !== 'string') throw new Error('Informe o texto a enviar.')
  const texto = valor.replace(/\r\n/g, '\n').replace(/\n+$/, '')
  if (!texto.trim()) throw new Error('Informe o texto a enviar.')
  if (texto.length > TEXTO_ENVIO_MAX) {
    throw new Error(`Texto muito grande (máximo ${TEXTO_ENVIO_MAX} caracteres). Grave num arquivo e mande só o caminho.`)
  }
  // O ZWJ, que junta emojis, é o único invisível que passa.
  const restante = texto.replaceAll('\n', '').replaceAll(String.fromCodePoint(0x200d), '')
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(restante)) {
    throw new Error('O texto tem caracteres de controle ou invisíveis (Esc, tabulação, marcas de direção). Só texto e quebra de linha são aceitos.')
  }
  return texto
}

/**
 * O envio pode aparecer para a pessoa? Olha só os pedidos anteriores a este, então reler dá o mesmo resultado.
 * O texto é conferido de novo aqui: um processo pode gravar o arquivo do pedido sem passar pela CLI.
 *
 * @param {{ pedido: object, anteriores: object[], nodes: Array<{ id: string, type: string }> }} options
 * @returns {{ ok: true } | { ok: false, message: string }}
 */
function avaliarEnvio({ pedido, anteriores, nodes }) {
  const recusa = (message) => ({ ok: false, message })
  const origem = idDoNo(pedido.origemTerminalId)
  const destino = pedido.idDoElemento

  try {
    if (normalizarTextoDeEnvio(pedido.texto) !== pedido.texto) return recusa('O texto do pedido não está no formato aceito.')
  } catch (error) {
    return recusa(error.message)
  }

  const alvo = nodes.find((node) => node.id === destino)
  if (!alvo) return recusa(`Nenhum elemento com id "${destino}" neste canvas.`)
  if (alvo.type !== 'terminal') return recusa('Só dá para enviar texto a um terminal.')
  if (!origem) return recusa('O envio precisa sair de um terminal do canvas.')
  if (origem === destino) return recusa('Um bloco não envia texto para si mesmo.')

  const instante = Date.parse(pedido.pedidoEm)
  const ordem = (item) => `${item.pedidoEm} ${item.id}`
  const par = [origem, destino]
  const doPar = anteriores
    .filter(
      (item) =>
        item.estado !== 'recusado' &&
        ordem(item) < ordem(pedido) &&
        instante - Date.parse(item.pedidoEm) < JANELA_DO_PAR_MS &&
        par.includes(idDoNo(item.origemTerminalId)) &&
        par.includes(item.idDoElemento),
    )
    .sort((a, b) => ordem(a).localeCompare(ordem(b)))

  if (doPar.length >= ENVIOS_POR_PAR) {
    return recusa(`Limite de ${ENVIOS_POR_PAR} envios por hora entre estes dois blocos. Entregue o resultado à pessoa.`)
  }

  const remetentes = [
    ...doPar.filter((item) => instante - Date.parse(item.pedidoEm) < JANELA_DO_LACO_MS).map((item) => idDoNo(item.origemTerminalId)),
    origem,
  ]
  let trocas = 0
  for (let i = remetentes.length - 1; i > 0 && remetentes[i] !== remetentes[i - 1]; i -= 1) trocas += 1
  if (trocas > TROCAS_MAX) {
    return recusa('Laço cortado: estes dois blocos estão respondendo um ao outro sem parar. Pare aqui e avise a pessoa.')
  }

  return { ok: true }
}

module.exports = {
  ENVIOS_POR_PAR,
  TEXTO_ENVIO_MAX,
  TROCAS_MAX,
  avaliarEnvio,
  idDoNo,
  normalizarTextoDeEnvio,
}
