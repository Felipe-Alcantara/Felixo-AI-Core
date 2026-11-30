// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { McpCatalogSection } from './McpCatalogSection'
import type { McpCatalogEntry, McpCatalogItem } from '../../services/mcp-catalog'

// As entradas de verdade que acompanham o app, para a tela ser testada com o que a pessoa vê.
const require = createRequire(import.meta.url)
const OBS = require('../../../../../resources/mcp-catalogo/obs.json') as McpCatalogEntry
const ZERNIO = require('../../../../../resources/mcp-catalogo/zernio.json') as McpCatalogEntry

function montar(overrides: Partial<NonNullable<NonNullable<typeof window.felixo>['mcpCatalog']>> = {}, instalados: string[] = []) {
  const items = (): McpCatalogItem[] =>
    [OBS, ZERNIO].map((entrada) => ({ entrada, instalado: instalados.includes(entrada.felixo.id), compativel: true }))
  const api = {
    list: vi.fn(async () => ({ ok: true, items: items() })),
    prepare: vi.fn(async () => ({ ok: true })),
    test: vi.fn(async () => ({ ok: true, health: { ok: true, message: 'A ferramenta get_version respondeu.' } })),
    finish: vi.fn(async () => ({ ok: true })),
    discard: vi.fn(async () => ({ ok: true })),
    uninstall: vi.fn(async () => ({ ok: true, foraDoApp: ['Trocar a senha no OBS.'] })),
    onLog: vi.fn(() => () => {}),
    ...overrides,
  }
  window.felixo = { mcpCatalog: api } as unknown as typeof window.felixo
  const view = render(<McpCatalogSection />)
  return { api, ...view }
}

const clicar = async (nome: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: nome }))
  })
}

describe('catálogo de MCPs (tela)', () => {
  beforeEach(() => vi.spyOn(window, 'confirm').mockReturnValue(true))
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    delete window.felixo
  })

  it('mostra por área, com origem, e só instala depois de a pessoa aceitar os riscos', async () => {
    const { api } = montar()
    await act(async () => {})
    expect(screen.getByRole('list', { name: 'Catálogo: Criação' }).textContent).toContain('OBS Studio · comunidade')
    expect(screen.getByRole('list', { name: 'Catálogo: Redes sociais' }).textContent).toContain('Zernio · oficial')

    await clicar('Ver e instalar OBS Studio')
    const tela = screen.getByRole('group', { name: 'Instalação de OBS Studio' }).textContent ?? ''
    for (const trecho of ['De onde vem', 'xDarkzx', 'Riscos', 'transmissão ao vivo', 'agem fora', 'modo yolo', 'OBS Studio 28']) {
      expect(tela).toContain(trecho)
    }
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Instalar' }).disabled).toBe(true)
    expect(api.prepare).not.toHaveBeenCalled()
  })

  it('instala, pede o segredo com a dica, testa e conclui', async () => {
    const { api } = montar()
    await act(async () => {})
    await clicar('Ver e instalar OBS Studio')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(api.prepare).toHaveBeenCalledWith('obs')
    expect(screen.getByText(/Mostrar informações de conexão/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Senha do WebSocket do OBS'), { target: { value: 's3nha' } })
    expect(screen.queryByRole('button', { name: 'Concluir' })).toBeNull()
    await clicar('Testar')
    expect(api.test).toHaveBeenCalledWith('obs', { OBS_PASSWORD: 's3nha' })
    fireEvent.click(screen.getByRole('checkbox', { name: /todo agente/ }))
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('obs', { OBS_PASSWORD: 's3nha' }, true)
    await clicar('Voltar ao catálogo')
    expect(api.discard).not.toHaveBeenCalled()
  })

  it('cancelar ou fechar no meio descarta o que foi preparado', async () => {
    const { api, unmount } = montar()
    await act(async () => {})
    await clicar('Ver e instalar OBS Studio')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    await clicar('Cancelar')
    expect(api.discard).toHaveBeenCalledWith('obs')

    await clicar('Ver e instalar Zernio')
    unmount()
    expect(api.discard).toHaveBeenLastCalledWith('zernio')
  })

  it('teste que falha não finge sucesso; instalação recusada volta com o motivo', async () => {
    montar({
      test: vi.fn(async () => ({ ok: true, health: { ok: false, message: 'O OBS está fechado.' } })),
    })
    await act(async () => {})
    await clicar('Ver e instalar OBS Studio')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    await clicar('Testar')
    expect(screen.getByText(/O teste falhou: O OBS está fechado/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cadastrar mesmo com a falha' })).toBeTruthy()
    cleanup()

    montar({ prepare: vi.fn(async () => ({ ok: false, message: 'Sem internet.' })) })
    await act(async () => {})
    await clicar('Ver e instalar OBS Studio')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByRole('alert').textContent).toBe('Sem internet.')
    expect(screen.queryByRole('button', { name: 'Testar' })).toBeNull()
  })

  it('remoto com login ensina o caminho e permite concluir sem token', async () => {
    const { api } = montar({
      test: vi.fn(async () => ({ ok: true, health: { ok: false, precisaLogin: true, message: 'O servidor pede login.' } })),
    })
    await act(async () => {})
    await clicar('Ver e instalar Zernio')
    expect(screen.getByRole('group', { name: 'Instalação de Zernio' }).textContent).toContain('money:write')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByText(/digite \/mcp no terminal/)).toBeTruthy()
    expect(document.querySelector('input[type="password"]')).toBeNull()
    await clicar('Testar')
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('zernio', {}, false)
  })

  it('desinstalar confirma e diz o que fazer fora do app', async () => {
    const { api } = montar({}, ['obs'])
    await act(async () => {})
    await clicar('Desinstalar OBS Studio')
    expect(window.confirm).toHaveBeenCalled()
    expect(api.uninstall).toHaveBeenCalledWith('obs')
    expect(screen.getByRole('status').textContent).toContain('Faça também, fora do app: Trocar a senha no OBS.')
  })
})
