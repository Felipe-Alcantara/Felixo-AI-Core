import { describe, expect, it, vi } from 'vitest'
import {
  ENVIO_INLINE_MAX,
  applyWriteRequestResult,
  deliverAgentSend,
  describeSendRequest,
  describeWriteRequest,
  findTargetLabel,
  formatWriteRequestTime,
  pickPendingWriteRequest,
  previewWriteContent,
  sendBlocker,
} from './canvas-write-agent-requests'
import type { CanvasSendAgentRequest, CanvasWriteAgentRequest } from '../../types'

function envio(overrides: Partial<CanvasSendAgentRequest> = {}): CanvasSendAgentRequest {
  return {
    id: 'e1',
    acao: 'canvas-enviar',
    idDoElemento: 'b',
    origemTerminalId: 'canvas:a',
    texto: 'rode os testes',
    estado: 'pendente',
    pedidoEm: '2026-09-14T12:00:00.000Z',
    origem: '/projeto',
    ...overrides,
  }
}

describe('envio entre agentes', () => {
  const nodes = [
    { id: 'a', data: { label: 'Coordenador' } },
    { id: 'b', data: { label: 'Testes' } },
  ]

  it('diz quem pede, para qual terminal e se vai Enter', () => {
    expect(describeSendRequest(envio(), nodes)).toMatch(/"Coordenador".*"Testes" e apertar Enter\. Nada foi digitado/)
    expect(describeSendRequest(envio({ semEnter: true }), nodes)).toContain('sem apertar Enter')
  })

  it('não libera o clique com o destino parado ou esperando permissão', () => {
    expect(sendBlocker(undefined)).toMatch(/não está rodando/)
    expect(sendBlocker('exited')).toMatch(/não está rodando/)
    expect(sendBlocker('starting')).toMatch(/subindo/)
    expect(sendBlocker('waiting_approval')).toMatch(/vira a resposta/)
    expect(sendBlocker('working')).toBeNull()
    expect(sendBlocker('idle')).toBeNull()
  })

  it('cola o texto curto como está e manda o longo como artefato, sempre com quem enviou', async () => {
    const store = {
      pasteText: vi.fn(async () => ({ delivered: true as const })),
      sendText: vi.fn(async () => ({ delivered: true as const })),
    }
    await deliverAgentSend(store, envio(), 'Coordenador')
    expect(store.pasteText).toHaveBeenCalledWith('b', 'rode os testes', {
      submit: true,
      insertion: expect.objectContaining({ name: 'Enviado pelo agente Coordenador', source: 'collaboration' }),
    })

    const longo = 'x'.repeat(ENVIO_INLINE_MAX + 1)
    await deliverAgentSend(store, envio({ texto: longo }), 'Coordenador')
    expect(store.sendText).toHaveBeenCalledWith('b', `${longo}\r`, {
      kind: 'collaboration',
      insertion: expect.objectContaining({ name: 'Enviado pelo agente Coordenador' }),
    })
    expect(store.pasteText).toHaveBeenCalledTimes(1)
  })
})

function pedido(overrides: Partial<CanvasWriteAgentRequest> = {}): CanvasWriteAgentRequest {
  return {
    id: 'p1',
    acao: 'canvas-escrever',
    idDoElemento: 'n1',
    conteudo: 'texto do agente',
    estado: 'pendente',
    pedidoEm: '2026-09-14T12:00:00.000Z',
    origem: 'terminal-abc',
    ...overrides,
  }
}

describe('pickPendingWriteRequest', () => {
  it('ignora pedidos já resolvidos', () => {
    const aceito = pedido({ id: 'a', estado: 'aceito' })
    const pendente = pedido({ id: 'b' })
    expect(pickPendingWriteRequest([aceito, pendente])?.id).toBe('b')
  })

  it('atende o mais antigo primeiro', () => {
    const antigo = pedido({ id: 'antigo', pedidoEm: '2026-09-14T11:00:00.000Z' })
    const novo = pedido({ id: 'novo', pedidoEm: '2026-09-14T12:00:00.000Z' })
    expect(pickPendingWriteRequest([antigo, novo])?.id).toBe('antigo')
  })

  it('lista vazia ou ausente não inventa pedido', () => {
    expect(pickPendingWriteRequest([])).toBeNull()
    expect(pickPendingWriteRequest(null)).toBeNull()
  })
})

describe('findTargetLabel', () => {
  it('usa data.label quando existe', () => {
    const nodes = [{ id: 'n1', data: { label: 'Minha nota' } }]
    expect(findTargetLabel(pedido(), nodes)).toBe('Minha nota')
  })

  it('cai pra primeira linha do texto quando não há label', () => {
    const nodes = [{ id: 'n1', data: { text: 'Primeira linha\nresto' } }]
    expect(findTargetLabel(pedido(), nodes)).toBe('Primeira linha')
  })

  it('cai pro id quando o nó não existe mais ou não tem nada pra mostrar', () => {
    expect(findTargetLabel(pedido(), [])).toBe('n1')
  })
})

describe('describeWriteRequest', () => {
  it('diz explicitamente que nada foi escrito', () => {
    expect(describeWriteRequest(pedido(), [])).toContain('Nada foi escrito')
  })

  it('mostra o rótulo do alvo e a origem', () => {
    const nodes = [{ id: 'n1', data: { label: 'Ideias' } }]
    const texto = describeWriteRequest(pedido(), nodes)
    expect(texto).toContain('"Ideias"')
    expect(texto).toContain('terminal-abc')
  })
})

describe('previewWriteContent', () => {
  it('devolve o conteúdo inteiro quando é curto', () => {
    expect(previewWriteContent(pedido({ conteudo: 'curto' }))).toBe('curto')
  })

  it('trunca conteúdo grande, sem estourar a tela', () => {
    const grande = 'x'.repeat(500)
    const preview = previewWriteContent(pedido({ conteudo: grande }))
    expect(preview.length).toBeLessThan(300)
    expect(preview.endsWith('…')).toBe(true)
  })
})

describe('applyWriteRequestResult', () => {
  it('mostra erro quando o IPC falha', () => {
    expect(applyWriteRequestResult({ ok: false, message: 'deu ruim' }, true)).toEqual({
      error: 'deu ruim',
      applied: false,
    })
  })

  it('não aplica nada ao recusar', () => {
    expect(applyWriteRequestResult({ ok: true }, false)).toEqual({ error: null, applied: false })
  })

  it('mostra o motivo quando a escrita em si falhou (ex.: elemento sumiu)', () => {
    expect(
      applyWriteRequestResult({ ok: true, resultado: { ok: false, message: 'sumiu' } }, true),
    ).toEqual({ error: 'sumiu', applied: false })
  })

  it('marca como aplicado só quando aceito e bem-sucedido', () => {
    expect(applyWriteRequestResult({ ok: true, resultado: { ok: true } }, true)).toEqual({
      error: null,
      applied: true,
    })
  })
})

describe('formatWriteRequestTime', () => {
  it('data inválida vira string vazia', () => {
    expect(formatWriteRequestTime(pedido({ pedidoEm: 'nao-e-data' }))).toBe('')
  })

  it('formata a hora do pedido', () => {
    expect(formatWriteRequestTime(pedido())).toMatch(/^\d{2}:\d{2}$/)
  })
})
