// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TERMINAL_RESTART_WAITING_CLI_VERSION } from '../services/terminal-resume-banner'
import type { TerminalNodeData } from '../types'

const estado = vi.hoisted(() => ({ store: { ensure: vi.fn(), copy: vi.fn() } }))

// Só o Reiniciar do cartão interessa: React Flow, sessão e selo de uso ficam de fora.
vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  NodeResizer: () => null,
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  useReactFlow: () => ({ deleteElements: vi.fn() }),
}))
vi.mock('../terminal/terminal-session-context', () => ({
  useTerminalSessions: () => estado.store,
  useSessionSnapshot: () => ({ activity: 'idle', generation: 1, previewLines: [] }),
  useSessionMetadata: () => undefined,
}))
vi.mock('./AgentUsageBadge', () => ({ AgentUsageBadge: () => null }))
vi.mock('../../shared/performance/performance-mode-context', () => ({ usePerformanceMode: () => ({ performanceMode: false }) }))

import { TerminalNode } from './TerminalNode'

function montar(data: Partial<TerminalNodeData>) {
  const onRestart = vi.fn()
  const props = { id: 'no-1', selected: false, data: { label: 'Agente', command: 'gemini', onRestart, ...data } }
  render(<TerminalNode {...(props as unknown as ComponentProps<typeof TerminalNode>)} />)
  return { onRestart, botao: screen.getByRole('button', { name: 'Reiniciar terminal' }) }
}

describe('TerminalNode: Reiniciar', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('com o processo de pé, pergunta e reinicia', () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { onRestart, botao } = montar({})

    fireEvent.click(botao)

    expect(botao.getAttribute('aria-disabled')).toBeNull()
    expect(confirmar).toHaveBeenCalledTimes(1)
    expect(onRestart).toHaveBeenCalledWith('no-1')
  })

  it('esperando a versão da CLI, fica indisponível com o motivo, sem perguntar nem reiniciar', () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { onRestart, botao } = montar({ resumeVersionPending: true })

    fireEvent.click(botao)

    expect(botao.getAttribute('aria-disabled')).toBe('true')
    expect(botao.getAttribute('title')).toBe(TERMINAL_RESTART_WAITING_CLI_VERSION())
    expect(botao.getAttribute('aria-description')).toBe(TERMINAL_RESTART_WAITING_CLI_VERSION())
    expect(confirmar).not.toHaveBeenCalled()
    expect(onRestart).not.toHaveBeenCalled()
  })
})
