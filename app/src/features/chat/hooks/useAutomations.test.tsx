// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AutomationDefinition } from '../types'
import { useAutomations } from './useAutomations'

const MIGRADO = 'felixo-ai-core.automations.sqlite-migrated'
const LOCAL = 'felixo-ai-core.customAutomations'

function prompt(id: string, extra: Partial<AutomationDefinition> = {}): AutomationDefinition {
  return { id, name: id, description: '', prompt: `texto de ${id}`, scope: 'git', isDefault: false, ...extra }
}

/** Banco em memória com a regra do repositório: gravar substitui a linha inteira. */
function montarBanco(inicial: AutomationDefinition[]) {
  const linhas = new Map(inicial.map((item) => [item.id, item]))
  const automations = {
    list: vi.fn(async () => ({ ok: true, automations: [...linhas.values()] })),
    save: vi.fn(async (item: AutomationDefinition) => {
      linhas.set(item.id, item)
      return { ok: true, automation: item }
    }),
    delete: vi.fn(async (id: string) => ({ ok: true, deleted: linhas.delete(id) })),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { automations }
  return { linhas, automations }
}

/** O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom. */
function instalarLocalStorage() {
  const valores = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (chave: string) => valores.get(chave) ?? null,
    setItem: (chave: string, valor: string) => valores.set(chave, valor),
  })
}

describe('useAutomations', () => {
  beforeEach(instalarLocalStorage)
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('abrir o chat não apaga os campos do gerador nem regrava o que já está no banco', async () => {
    window.localStorage.setItem(MIGRADO, '1')
    const gerado = prompt('gerado', { generatorFields: { objetivo: 'Revisar o PR', contexto: 'contexto' } })
    const { linhas, automations } = montarBanco([gerado])

    const { result } = renderHook(() => useAutomations())
    await waitFor(() => expect(result.current.customAutomations).toHaveLength(1))
    await act(async () => {})

    expect(linhas.get('gerado')).toEqual(gerado)
    expect(automations.save).not.toHaveBeenCalled()
  })

  it('prompt apagado no canvas não volta ao banco quando o chat cria outro', async () => {
    window.localStorage.setItem(MIGRADO, '1')
    window.localStorage.setItem(LOCAL, JSON.stringify([prompt('apagado-no-canvas')]))
    const { linhas } = montarBanco([])

    const { result } = renderHook(() => useAutomations())
    await waitFor(() => expect(result.current.customAutomations).toEqual([]))
    await act(async () => result.current.addCustomAutomation(prompt('novo')))

    expect([...linhas.values()].map((item) => item.name)).toEqual(['novo'])
  })

  it('criar e apagar no chat chegam ao banco', async () => {
    const { linhas } = montarBanco([prompt('antigo')])
    const { result } = renderHook(() => useAutomations())
    await waitFor(() => expect(result.current.customAutomations).toHaveLength(1))

    await act(async () => result.current.addCustomAutomation(prompt('novo')))
    await act(async () => result.current.removeCustomAutomation('antigo'))

    expect([...linhas.values()].map((item) => item.name)).toEqual(['novo'])
    expect(result.current.customAutomations.map((item) => item.name)).toEqual(['novo'])
  })
})
