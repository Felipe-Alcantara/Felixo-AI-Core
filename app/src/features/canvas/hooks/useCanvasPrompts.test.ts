// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCanvasPrompts } from './useCanvasPrompts'

describe('useCanvasPrompts: skills disponíveis', () => {
  afterEach(() => {
    cleanup()
    delete (window as { felixo?: unknown }).felixo
  })

  it('relê a lista a pedido e mantém a anterior quando a leitura falha', async () => {
    const listAvailableSkills = vi.fn().mockResolvedValue({ ok: true, skills: [{ id: 'a' }] })
    const getFileLinkPrompt = vi.fn().mockResolvedValue({ ok: false })
    ;(window as { felixo?: unknown }).felixo = { canvas: { listAvailableSkills, getFileLinkPrompt } }
    const { result } = renderHook(() => useCanvasPrompts([]))
    await waitFor(() => expect(result.current.availableSkillsRef.current).toEqual([{ id: 'a' }]))

    listAvailableSkills.mockResolvedValue({ ok: true, skills: [{ id: 'a', nativeInAccounts: [''] }] })
    await act(() => result.current.reloadAvailableSkills())
    expect(result.current.availableSkillsRef.current).toEqual([{ id: 'a', nativeInAccounts: [''] }])

    listAvailableSkills.mockRejectedValue(new Error('ponte caiu'))
    await act(() => result.current.reloadAvailableSkills())
    expect(result.current.availableSkillsRef.current).toEqual([{ id: 'a', nativeInAccounts: [''] }])
  })
})

describe('useCanvasPrompts: MCPs "em todo agente"', () => {
  afterEach(() => {
    cleanup()
    delete (window as { felixo?: unknown }).felixo
  })

  it('lê os marcados no registro e acompanha a mudança com o canvas aberto', async () => {
    const list = vi.fn().mockResolvedValue({ ok: true, servers: [{ id: 'n8n', emTodoAgente: true }, { id: 'obs', emTodoAgente: false }] })
    ;(window as { felixo?: unknown }).felixo = { mcp: { list } }
    const { result } = renderHook(() => useCanvasPrompts([]))

    await waitFor(() => expect(result.current.everyAgentMcpIdsRef.current).toEqual(['n8n']))

    list.mockResolvedValue({ ok: true, servers: [{ id: 'n8n', emTodoAgente: false }] })
    act(() => {
      window.dispatchEvent(new Event('felixo:mcp-servers-changed'))
    })
    await waitFor(() => expect(result.current.everyAgentMcpIdsRef.current).toEqual([]))
  })
})
