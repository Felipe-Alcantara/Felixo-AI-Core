// @vitest-environment jsdom
import { createRequire } from 'node:module'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CliType, OrchestratorSettings } from '../types/models'
import { AgentAccessBadge } from './AgentAccessBadge'
import { defaultOrchestratorSettings } from './orchestrator-settings-storage'

const require = createRequire(import.meta.url)
const main = require('../../../../electron/services/cli-request-policy.cjs') as {
  normalizeOrchestrationSettings: (value: unknown) => Partial<OrchestratorSettings>
}

afterEach(cleanup)

function selo(geral: boolean, claude: boolean, cliType?: CliType) {
  cleanup()
  const settings = {
    ...defaultOrchestratorSettings,
    requireConfirmationForSensitiveActions: geral,
    requireConfirmationForClaude: claude,
  }
  render(<AgentAccessBadge settings={settings} cliType={cliType} />)
  return screen.getByRole('status').textContent
}

describe('selo do modo de permissão dos agentes', () => {
  it('o padrão é acesso total, o mesmo na tela e no processo principal', () => {
    const doMain = main.normalizeOrchestrationSettings({})
    for (const chave of ['requireConfirmationForSensitiveActions', 'requireConfirmationForClaude'] as const) {
      expect(defaultOrchestratorSettings[chave]).toBe(false)
      expect(doMain[chave]).toBe(false)
    }
    render(<AgentAccessBadge settings={defaultOrchestratorSettings} />)
    expect(screen.getByRole('status').textContent).toBe('Acesso total')
  })

  it('mostra o modo que vale para cada CLI e o resumo de todas', () => {
    expect(selo(true, false)).toBe('Confirma, menos o Claude')
    expect(selo(true, true)).toBe('Pede confirmação')
    expect(selo(true, false, 'codex-app-server')).toBe('Pede confirmação')
    expect(selo(true, false, 'gemini-acp')).toBe('Pede confirmação')
    expect(selo(true, false, 'claude')).toBe('Acesso total')
    expect(selo(true, true, 'claude')).toBe('Pede confirmação')
    // Não conseguem perguntar: seguem com acesso total mesmo com a escolha.
    expect(selo(true, true, 'codex')).toBe('Acesso total')
    expect(selo(true, true, 'gemini')).toBe('Acesso total')
    expect(selo(false, true, 'claude')).toBe('Acesso total')
  })
})
