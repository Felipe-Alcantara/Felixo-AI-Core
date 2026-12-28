// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { notifyWebpageGuests, registerWebpageGuest } from '../services/webpage-guest-registry'
import { AgentWebpageActCard } from './AgentWebpageActCard'
import { AgentWebpageInspectCard } from './AgentWebpageInspectCard'

const PEDIDO = { id: 'p1', idDoElemento: 'w1', origem: '', pedidoEm: '2026-12-22T12:00:00.000Z' }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('captura da Página Web', () => {
  it.each([
    { tipo: 'captura', ordem: ['preparar', 'decidir', 'desfazer'] },
    { tipo: 'dom', ordem: ['decidir'] },
  ])('no pedido de $tipo, faz na ordem $ordem', async ({ tipo, ordem }) => {
    const feito: string[] = []
    vi.stubGlobal('felixo', {
      canvas: {
        listWebpageInspectRequests: async () => ({ ok: true, requests: [{ ...PEDIDO, tipo }] }),
        decideWebpageInspectRequest: async () => {
          feito.push('decidir')
          return { ok: true }
        },
      },
    })
    const soltar = registerWebpageGuest('w1', {
      guestId: 5,
      getUrl: () => 'https://a.test/',
      profileName: 'Padrão',
      prepareCapture: async () => {
        feito.push('preparar')
        return () => feito.push('desfazer')
      },
    })
    render(<AgentWebpageInspectCard />)
    const permitir = await screen.findByRole('button', { name: 'Permitir' })
    await waitFor(() => expect(permitir).toHaveProperty('disabled', false), { timeout: 3000 })
    fireEvent.click(permitir)
    await waitFor(() => expect(feito).toEqual(ordem))
    soltar()
  })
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
    // A assinatura nasce num efeito: esperar, e não ler na hora.
    expect(await screen.findByText('https://a.test/entrada')).toBeTruthy()

    url = 'https://a.test/conta'
    act(() => notifyWebpageGuests())
    expect(await screen.findByText('https://a.test/conta')).toBeTruthy()

    act(() => soltar())
    expect(await screen.findByText(/não está aberto/)).toBeTruthy()
  })

  it('trava o Permitir de novo quando a página muda de endereço, e manda o endereço que a pessoa viu', async () => {
    const decidir = vi.fn(async () => ({ ok: true }))
    vi.stubGlobal('felixo', {
      canvas: { [listar]: async () => ({ ok: true, requests: [{ ...PEDIDO, tipo, x: 1, y: 1 }] }), [listar.replace('list', 'decide').replace('Requests', 'Request')]: decidir },
    })
    let url = 'https://a.test/'
    const soltar = registerWebpageGuest('w1', { guestId: 5, getUrl: () => url, profileName: 'Padrão' })
    render(<Cartao />)
    const permitir = await screen.findByRole('button', { name: /^Permitir/ })
    await waitFor(() => expect(permitir).toHaveProperty('disabled', false), { timeout: 3000 })

    url = 'https://banco.test/'
    act(() => notifyWebpageGuests())
    expect(permitir).toHaveProperty('disabled', true)

    await waitFor(() => expect(permitir).toHaveProperty('disabled', false), { timeout: 3000 })
    fireEvent.click(permitir)
    await waitFor(() => expect(decidir).toHaveBeenCalledWith(expect.objectContaining({ aprovar: true, endereco: 'https://banco.test/' })))
    soltar()
  })
})

describe('agente que a pessoa já liberou', () => {
  it('é atendido sem cartão, com a página que está aberta', async () => {
    const decidir = vi.fn(async () => ({ ok: true }))
    vi.stubGlobal('felixo', {
      canvas: {
        listWebpageActRequests: async () => ({ ok: true, requests: [{ ...PEDIDO, tipo: 'clicar', x: 1, y: 2, agente: 'claude', liberado: true }] }),
        decideWebpageActRequest: decidir,
      },
    })
    const soltar = registerWebpageGuest('w1', { guestId: 5, getUrl: () => 'https://a.test/', profileName: 'Padrão' })
    render(<AgentWebpageActCard />)

    await waitFor(() => expect(decidir).toHaveBeenCalledTimes(1))
    expect(decidir).toHaveBeenCalledWith({ id: 'p1', aprovar: true, idDoElemento: 'w1', tipo: 'clicar', webContentsId: 5, endereco: 'https://a.test/', automatico: true })
    expect(screen.queryByRole('button', { name: 'Permitir por 5 min' })).toBeNull()
    soltar()
  })
})
