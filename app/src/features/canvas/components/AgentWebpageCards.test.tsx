// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { notifyWebpageGuests, registerWebpageGuest } from '../services/webpage-guest-registry'
import { AgentWebpageActCard } from './AgentWebpageActCard'
import { AgentWebpageInspectCard } from './AgentWebpageInspectCard'

const PEDIDO = { id: 'p1', idDoElemento: 'w1', origem: '', pedidoEm: '2026-12-22T12:00:00.000Z' }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe.each([
  { nome: 'olhar', Cartao: AgentWebpageInspectCard, tipo: 'captura', listar: 'listWebpageInspectRequests' },
  { nome: 'agir', Cartao: AgentWebpageActCard, tipo: 'clicar', listar: 'listWebpageActRequests' },
])('cartão de $nome a Página Web', ({ Cartao, tipo, listar }) => {
  it('acompanha o bloco que abre, a página que navega e o bloco que fecha com o cartão na tela', async () => {
    vi.stubGlobal('felixo', { canvas: { [listar]: async () => ({ ok: true, requests: [{ ...PEDIDO, tipo, x: 1, y: 1 }] }) } })
    render(<Cartao />)
    await screen.findByText(/não está aberto/)

    let url = 'https://a.test/entrada'
    let soltar = () => {}
    act(() => {
      soltar = registerWebpageGuest('w1', { guestId: 5, getUrl: () => url, profileName: 'Padrão' })
    })
    expect(screen.getByText('https://a.test/entrada')).toBeTruthy()

    url = 'https://a.test/conta'
    act(() => notifyWebpageGuests())
    expect(screen.getByText('https://a.test/conta')).toBeTruthy()

    act(() => soltar())
    expect(screen.getByText(/não está aberto/)).toBeTruthy()
  })
})
