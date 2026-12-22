// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CanvasAgentReview } from '../types'
import { AgentReviewsPanel, CheckerReviewNotice } from './AgentReviewsPanel'

const escalada: CanvasAgentReview = {
  id: 'rev-1', nome: 'resultado.md', arquivo: '/time/resultado.md', papel: 'Produtor 1', estado: 'escalada', rodada: 3, motivo: 'sem fonte',
}

function montar(releaseReview = vi.fn(async () => ({ ok: true, reviews: [{ ...escalada, estado: 'reaberta' as const }] }))) {
  const canvas = { listReviews: vi.fn(async () => ({ ok: true, reviews: [escalada] })), releaseReview, onReviews: () => () => {} }
  ;(window as unknown as { felixo: unknown }).felixo = { canvas }
  return canvas
}

const abrir = async () => fireEvent.click(await screen.findByRole('button', { name: /1 revisão de agente/ }))

describe('AgentReviewsPanel', () => {
  afterEach(() => {
    cleanup()
    delete (window as unknown as { felixo?: unknown }).felixo
  })

  it('mostra o motivo, libera a escalada e devolve o foco à pílula', async () => {
    const canvas = montar()
    render(<AgentReviewsPanel />)
    await abrir()
    expect(screen.getByText('Motivo: sem fonte')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Liberar nova rodada' }))

    expect(await screen.findByText(/peça ao produtor para enviar de novo/)).toBeTruthy()
    expect(canvas.releaseReview).toHaveBeenCalledWith({ id: 'rev-1' })
    expect(screen.queryByRole('button', { name: 'Liberar nova rodada' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /1 revisão de agente/ }))
  })

  it('mantém o botão e diz o motivo quando o app recusa', async () => {
    montar(vi.fn(async () => ({ ok: false, message: 'Esta revisão não está mais parada esperando você.', reviews: [] })))
    render(<AgentReviewsPanel />)
    await abrir()

    fireEvent.click(screen.getByRole('button', { name: 'Liberar nova rodada' }))

    expect((await screen.findByRole('alert')).textContent).toContain('não está mais parada')
    expect(screen.getByRole('button', { name: 'Liberar nova rodada' })).toBeTruthy()
  })

  it('avisa no bloco do checador o que está parado', async () => {
    montar()
    render(<CheckerReviewNotice />)

    expect((await screen.findByRole('status')).textContent).toContain('1 revisão parada')
  })
})
