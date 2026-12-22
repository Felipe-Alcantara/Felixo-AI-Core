// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { copiarTexto } from '../../shared/ipc/copy-text'
import type { CanvasSkill } from '../types'
import { useInsercaoNoTerminal } from './useInsercaoNoTerminal'

vi.mock('../../shared/ipc/copy-text', () => ({ copiarTexto: vi.fn(async () => ({ ok: true })) }))

const skill: CanvasSkill = { id: 's1', name: 'Revisar', description: 'Revisa o texto', path: '/skills/revisar/SKILL.md' }
const montar = (sendText: () => Promise<unknown>, terminal: string | null) =>
  renderHook(() => useInsercaoNoTerminal({ sendText } as never, terminal)).result.current

describe('useInsercaoNoTerminal', () => {
  beforeEach(() => vi.mocked(copiarTexto).mockClear())

  it('com terminal aberto, digita nele e não copia', async () => {
    const sendText = vi.fn(async () => ({ delivered: true }))
    const { activateSkill, insertPrompt } = montar(sendText, 't1')
    await activateSkill(skill)
    await insertPrompt('Resuma o projeto')
    expect(sendText.mock.calls.map((chamada: unknown[]) => [chamada[0], (chamada[2] as { kind: string }).kind])).toEqual([
      ['t1', 'skill-prompt'],
      ['t1', 'catalog-prompt'],
    ])
    expect(copiarTexto).not.toHaveBeenCalled()
  })

  it('sem terminal aberto, copia; e só diz que copiou se copiou', async () => {
    const sendText = vi.fn()
    const { activateSkill, insertPrompt } = montar(sendText, null)
    await expect(insertPrompt('Resuma o projeto')).resolves.toBe('copied')
    expect(vi.mocked(copiarTexto).mock.calls[0][0]).toContain('Resuma o projeto')
    vi.mocked(copiarTexto).mockResolvedValueOnce({ ok: false } as never)
    await expect(activateSkill(skill)).resolves.toBe('failed')
    expect(sendText).not.toHaveBeenCalled()
  })
})
