// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CliType, OrchestratorSettings } from '../types/models'
import { AgentAccessBadge } from './AgentAccessBadge'
import { defaultOrchestratorSettings } from './orchestrator-settings-storage'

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
  it('o padrão da tela pergunta no Codex App Server e no Gemini ACP; no Claude, só por escolha', () => {
    expect(defaultOrchestratorSettings.requireConfirmationForSensitiveActions).toBe(true)
    expect(defaultOrchestratorSettings.requireConfirmationForClaude).toBe(false)
    render(<AgentAccessBadge settings={defaultOrchestratorSettings} />)
    expect(screen.getByRole('status').textContent).toBe('Confirma, menos o Claude')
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
