// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CliPluginsPanel } from './CliPluginsPanel'

// O jsdom não tem scrollIntoView, que o seletor usa ao abrir.
Element.prototype.scrollIntoView ??= () => {}
/** O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom. */
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

const ORIGEM = 'https://github.com/dono/extensao'
const GEMINI = { available: false, marketplaces: false, toggle: true, update: true, installBySource: true }

describe('CliPluginsPanel com o Gemini', () => {
  afterEach(cleanup)

  it('instala por endereço, desliga, atualiza e remove, sempre depois de confirmar', async () => {
    let ligada = true
    const feito = () => vi.fn(async () => ({ ok: true, message: 'Comando concluido.' }))
    const cliPlugins = {
      list: vi.fn(async () => ({
        ok: true,
        capabilities: GEMINI,
        available: [],
        marketplaces: [],
        installed: [
          { id: 'prova', name: 'prova', version: '1.0.0', description: '', marketplace: '', origin: ORIGEM, installed: true, enabled: ligada, scope: null },
        ],
      })),
      install: feito(),
      remove: feito(),
      update: feito(),
      setEnabled: feito(),
    }
    ;(window as unknown as { felixo: unknown }).felixo = { cliPlugins }
    render(<CliPluginsPanel onClose={() => {}} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Agente dos plugins' }))
    fireEvent.click(screen.getByRole('option', { name: /Gemini CLI/ }))

    /** Clica na ação, responde o cartão de confirmação e espera o resultado. */
    const confirmar = async (acao: HTMLElement, rotulo: string) => {
      fireEvent.click(acao)
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: rotulo }))
      await screen.findByRole('status')
      expect(screen.queryByRole('alertdialog')).toBeNull()
    }
    const botao = async (name: string) => {
      const achado = await screen.findByRole('button', { name })
      await vi.waitFor(() => expect((achado as HTMLButtonElement).disabled).toBe(false))
      return achado
    }
    const conta = { providerId: 'gemini', accountId: undefined, confirmed: true }

    fireEvent.change(await screen.findByLabelText('Endereço https da extensão'), { target: { value: ORIGEM } })
    await confirmar(await botao('Instalar por endereço'), 'Instalar')
    expect(cliPlugins.install).toHaveBeenCalledWith(expect.objectContaining({ ...conta, source: ORIGEM }))

    await confirmar(await botao('Desligar'), 'Desligar')
    expect(cliPlugins.setEnabled).toHaveBeenLastCalledWith(expect.objectContaining({ ...conta, pluginId: 'prova', enabled: false }))

    ligada = false
    // O botão fica desabilitado enquanto a lista da ação anterior recarrega: sem esperar, o clique se perde.
    fireEvent.click(await botao('Atualizar a lista de plugins'))
    await confirmar(await botao('Ligar'), 'Ligar')
    expect(cliPlugins.setEnabled).toHaveBeenLastCalledWith(expect.objectContaining({ ...conta, pluginId: 'prova', enabled: true }))

    fireEvent.click(await botao('Atualizar'))
    expect(screen.getByRole('alertdialog').textContent).toContain('servidores MCP')
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Atualizar' }))
    await screen.findByRole('status')
    expect(cliPlugins.update).toHaveBeenCalledWith(expect.objectContaining({ ...conta, pluginId: 'prova' }))

    await confirmar(await botao('Remover'), 'Remover')
    expect(cliPlugins.remove).toHaveBeenCalledWith(expect.objectContaining({ ...conta, pluginId: 'prova' }))
  })
})
