// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AlwaysAllowButton } from './AlwaysAllowButton'
import type { AgentGrantNote } from '../types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const mostrar = (request: AgentGrantNote) => render(<AlwaysAllowButton request={request} acao="pagina-agir" disabled={false} className="" />)

it('libera a ação para o agente que pediu, uma vez, mesmo com duplo clique', async () => {
  const set = vi.fn(async () => ({ ok: true }))
  vi.stubGlobal('felixo', { agentPermissions: { set } })
  mostrar({ agente: 'claude', liberado: false })

  const botao = screen.getByRole('button', { name: 'Sempre permitir (Claude)' })
  expect(botao.title).toContain('Configurações, Agentes')
  fireEvent.click(botao, { detail: 1 })
  fireEvent.click(botao, { detail: 2 })
  await waitFor(() => expect(set.mock.calls).toEqual([[{ agente: 'claude', acoes: ['pagina-agir'], liberar: true }]]))
})

it('não aparece sem saber qual agente pediu nem no que já está liberado', () => {
  mostrar({})
  mostrar({ agente: 'claude', liberado: true })
  expect(screen.queryByRole('button')).toBeNull()
})
