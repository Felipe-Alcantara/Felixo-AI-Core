// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SettingsSection } from '../SettingsSection'
import { SettingRow, TopicSection } from './comum'

afterEach(cleanup)

describe('grupos de opções das Configurações', () => {
  it('TopicSection e SettingRow são cartões, com a âncora da busca e o selo "quando vale"', () => {
    render(
      <>
        <TopicSection id="mcp-catalogo">
          <p>Conteúdo do catálogo</p>
        </TopicSection>
        <SettingRow id="tema">
          <p>Conteúdo do tema</p>
        </SettingRow>
      </>,
    )
    for (const [id, texto, selo] of [
      ['mcp-catalogo', 'Conteúdo do catálogo', 'Vale em terminais novos'],
      ['tema', 'Conteúdo do tema', 'Vale agora'],
    ]) {
      const cartao = screen.getByText(texto).closest<HTMLElement>(`[data-settings-id="${id}"]`)
      expect(cartao?.classList.contains('felixo-settings-card'), id).toBe(true)
      expect(cartao?.tabIndex).toBe(-1)
      expect(cartao?.querySelector('[data-settings-when]')?.textContent, id).toBe(selo)
    }
  })

  it('SettingsSection solta (uma opção dentro de outro cartão) continua sem borda própria', () => {
    render(
      <SettingsSection id="workflow">
        <p>Subopção</p>
      </SettingsSection>,
    )
    const ancora = screen.getByText('Subopção').closest<HTMLElement>('[data-settings-id="workflow"]')
    expect(ancora?.classList.contains('felixo-settings-card')).toBe(false)
  })
})
