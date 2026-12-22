import { describe, expect, it } from 'vitest'
import { configuredAgentModel, providerIdentity } from './provider-identity'

describe('provider identity', () => {
  it('derives a provider from the configured executable', () => {
    expect(providerIdentity('C:\\Tools\\claude.cmd')).toMatchObject({
      id: 'claude',
      asset: 'claude-color',
    })
    expect(providerIdentity('codex')).toMatchObject({ id: 'codex', asset: 'openai-color' })
    expect(providerIdentity('gemini.exe')).toMatchObject({ id: 'gemini', asset: 'gemini-color' })
    expect(providerIdentity('openia')).toMatchObject({ id: 'openia', asset: 'openrouter-color' })
    expect(providerIdentity('opencode.cmd')).toEqual({ id: 'opencode', label: 'OpenCode', asset: 'opencode-color' })
    expect(providerIdentity('hermes')).toEqual({ id: 'hermes', label: 'Hermes', asset: 'hermes-color' })
    // Sem SVG próprio: rótulo certo, ícone de terminal.
    expect(providerIdentity('agy.exe')).toEqual({ id: 'antigravity', label: 'Antigravity', asset: null })
  })

  it('shows only an explicitly configured model', () => {
    expect(configuredAgentModel('claude', ['--model', 'opus'])).toBe('opus')
    expect(configuredAgentModel('codex', ['--model=gpt-5.6-terra'])).toBe('gpt-5.6-terra')
    expect(configuredAgentModel('gemini', [])).toBeNull()
    expect(configuredAgentModel('agy', ['--model', 'claude-sonnet-4-6'])).toBe('claude-sonnet-4-6')
    expect(configuredAgentModel('python', ['--model', 'fake'])).toBeNull()
  })
})
