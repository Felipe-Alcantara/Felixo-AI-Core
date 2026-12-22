// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Palette } from 'lucide-react'
import { SettingsHeader, SettingsSection, ShortcutKeys } from '../SettingsSection'
import { TopicSection } from './comum'

afterEach(cleanup)

describe('grupos de opções das Configurações', () => {
  it('TopicSection é um cartão, com a âncora da busca e um só selo "quando vale", no cabeçalho', () => {
    render(
      <>
        <TopicSection id="mcp-catalogo">
          <SettingsHeader icon={Palette} title="Catálogo">
            Conteúdo do catálogo
          </SettingsHeader>
        </TopicSection>
        <TopicSection id="tema">
          <SettingsHeader icon={Palette} title="Tema">
            Conteúdo do tema
          </SettingsHeader>
        </TopicSection>
      </>,
    )
    for (const [id, texto, selo] of [
      ['mcp-catalogo', 'Conteúdo do catálogo', 'Vale em terminais novos'],
      ['tema', 'Conteúdo do tema', 'Vale agora'],
    ]) {
      const cartao = screen.getByText(texto).closest<HTMLElement>(`[data-settings-id="${id}"]`)
      expect(cartao?.classList.contains('felixo-settings-card'), id).toBe(true)
      expect(cartao?.tabIndex).toBe(-1)
      expect([...(cartao?.querySelectorAll('[data-settings-when]') ?? [])].map((item) => item.textContent), id).toEqual([selo])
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

  it('fora de um cartão, o cabeçalho não inventa selo', () => {
    const { container } = render(<SettingsHeader icon={Palette} title="Solto" />)
    expect(container.querySelector('[data-settings-when]')).toBeNull()
  })

  it.each([
    ['Ctrl+Shift+M', ['Ctrl', 'Shift', 'M']],
    ['Ctrl++', ['Ctrl', '+']],
    ['⌘⇧M', ['⌘⇧M']],
  ])('o atalho %s sai tecla por tecla e com o mesmo texto', (atalho, teclas) => {
    const { container } = render(<ShortcutKeys shortcut={atalho} />)
    expect([...container.querySelectorAll('kbd')].map((tecla) => tecla.textContent)).toEqual(teclas)
    expect(container.textContent).toBe(atalho)
  })
})
