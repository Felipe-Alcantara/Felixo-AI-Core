// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onCanvasToolRequest } from '../../canvas/services/open-tool-request'
import { SettingsDialogHost } from '../SettingsDialogHost'
import { onCloseSettingsRequest, openSettings } from '../settings-events'
import { Integracoes } from './Integracoes'

vi.mock('../../canvas/components/tools/McpServersSection', () => ({ McpServersSection: () => <h3>Servidores</h3> }))
vi.mock('../../canvas/components/tools/McpCatalogSection', () => ({ McpCatalogSection: () => <h3>Prontos</h3> }))

afterEach(cleanup)

const painel = (container: HTMLElement, id: string) => container.querySelector(`[data-settings-id="${id}"]`)!.closest<HTMLElement>('[role="tabpanel"]')!

describe('tópico Integrações', () => {
  it('Meus MCPs e Catálogo são abas; a escondida continua montada', () => {
    const { container } = render(<Integracoes />)
    expect(painel(container, 'mcp-servidores').hidden).toBe(false)
    expect(painel(container, 'mcp-catalogo').hidden).toBe(true)
    fireEvent.click(screen.getByRole('tab', { name: 'Catálogo' }))
    expect(painel(container, 'mcp-catalogo').hidden).toBe(false)
    expect(painel(container, 'mcp-servidores').hidden).toBe(true)
  })

  it('o atalho dos plugins fecha as Configurações e pede o painel do canvas', () => {
    const fechar = vi.fn()
    const abrir = vi.fn()
    const parar = [onCloseSettingsRequest(fechar), onCanvasToolRequest(abrir)]
    render(<Integracoes />)
    fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel de Plugins' }))
    parar.forEach((stop) => stop())
    expect(fechar).toHaveBeenCalledOnce()
    expect(abrir).toHaveBeenCalledWith('cliPlugins')
  })

  it('a busca do diálogo troca de aba para chegar à seção pedida', async () => {
    HTMLElement.prototype.scrollIntoView = vi.fn()
    render(<SettingsDialogHost />)
    act(() => openSettings('integracoes', 'mcp-catalogo'))
    await waitFor(
      () => {
        const secao = document.querySelector<HTMLElement>('[data-settings-id="mcp-catalogo"]')
        expect(secao?.closest<HTMLElement>('[role="tabpanel"]')?.hidden).toBe(false)
        expect(document.activeElement).toBe(secao)
      },
      { timeout: 10_000 },
    )
  })
})
