// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SETTINGS_REGISTRY, listSettingsTopics } from '../settings-registry'
import { ContasELimites } from './ContasELimites'

vi.mock('../../canvas/components/tools/CliAccountsSection', () => ({ CliAccountsSection: () => <h3>Contas das CLIs</h3> }))
vi.mock('../../canvas/components/tools/AccountChainSection', () => ({ AccountChainSection: () => <p>cadeia</p> }))
vi.mock('../../canvas/components/tools/ClaudeUsageCollectionSection', () => ({ ClaudeUsageCollectionSection: () => <h3>Coleta</h3> }))

afterEach(cleanup)

const ids = (container: Element) => Array.from(container.querySelectorAll('[data-settings-id]')).map((node) => node.getAttribute('data-settings-id'))

describe('tópico Contas e limites', () => {
  it('mostra contas e cadeia, com a coleta atrás das opções avançadas', () => {
    const { container } = render(<ContasELimites />)
    expect(ids(container)).toEqual(['contas-das-clis', 'cadeia-de-contas', 'coleta-de-limites'])
    const advanced = container.querySelector<HTMLElement>('[data-settings-advanced]')!
    expect(advanced.hidden).toBe(true)
    expect(ids(advanced)).toEqual(['coleta-de-limites'])
    SETTINGS_REGISTRY.filter((item) => item.topico === 'contas-e-limites').forEach((item) => {
      expect(ids(container)).toContain(item.id)
      expect(advanced.querySelector(`[data-settings-id="${item.id}"]`) !== null).toBe(item.avancada)
    })
  })

  it('aparece na lateral', () => {
    expect(listSettingsTopics()).toContain('contas-e-limites')
  })
})
