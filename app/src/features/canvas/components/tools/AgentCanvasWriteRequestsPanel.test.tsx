// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentCanvasWriteRequestsPanel } from './AgentCanvasWriteRequestsPanel'
import { TerminalSessionContext } from '../../terminal/terminal-session-context'
import type { TerminalSessionStoreApi } from '../../terminal/terminal-session-api'

const pedido = {
  id: 'e1',
  acao: 'canvas-enviar' as const,
  idDoElemento: 'b',
  origemTerminalId: 'canvas:a',
  texto: `rode os testes\n${'linha longa '.repeat(30)}fim`,
  estado: 'pendente' as const,
  pedidoEm: '2026-09-14T12:00:00.000Z',
  origem: '/projeto',
}

function abrir(activity: string) {
  const resolveWriteRequest = vi.fn(async () => ({ ok: true, resultado: { ok: true }, remetente: 'Coordenador' }))
  const reportSendDelivery = vi.fn(async () => ({ ok: true }))
  const pasteText = vi.fn(async () => ({ delivered: true }))
  vi.stubGlobal('felixo', {
    canvas: {
      listWriteRequests: async () => ({ ok: true, requests: [pedido] }),
      onWriteRequests: () => () => {},
      resolveWriteRequest,
      reportSendDelivery,
    },
  })
  const store = {
    getSnapshot: () => ({ activity }),
    subscribe: () => () => {},
    pasteText,
  } as unknown as TerminalSessionStoreApi
  render(
    <TerminalSessionContext.Provider value={store}>
      <AgentCanvasWriteRequestsPanel nodes={[]} onClose={() => {}} />
    </TerminalSessionContext.Provider>,
  )
  return { resolveWriteRequest, reportSendDelivery, pasteText }
}

describe('Pedidos de escrita: envio a outro terminal', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('mostra o texto inteiro e só digita depois do clique, informando a entrega', async () => {
    const { pasteText, reportSendDelivery } = abrir('idle')

    expect((await screen.findByLabelText('Texto a enviar')).textContent).toBe(pedido.texto)
    expect(pasteText).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Aceitar e enviar' }))

    await waitFor(() => expect(reportSendDelivery).toHaveBeenCalledWith({ id: 'e1', entregue: true, message: undefined }))
    expect(pasteText).toHaveBeenCalledTimes(1)
    expect(pasteText).toHaveBeenCalledWith('b', pedido.texto, expect.objectContaining({ submit: true }))
  })

  it('recusar não digita nada', async () => {
    const { pasteText, resolveWriteRequest } = abrir('idle')

    fireEvent.click(await screen.findByRole('button', { name: 'Recusar' }))

    await waitFor(() => expect(resolveWriteRequest).toHaveBeenCalledWith({ id: 'e1', aceito: false }))
    expect(pasteText).not.toHaveBeenCalled()
  })

  it('não deixa aceitar enquanto o destino espera uma permissão', async () => {
    abrir('waiting_approval')

    const aceitar = await screen.findByRole('button', { name: 'Aceitar e enviar' })
    expect((aceitar as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/vira a resposta/)).toBeTruthy()
  })
})
