// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { McpCatalogSection } from './McpCatalogSection'
import type { McpCatalogEntry, McpCatalogItem, McpLoginCode } from '../../services/mcp-catalog'

// As entradas de verdade que acompanham o app, para a tela ser testada com o que a pessoa vê.
const require = createRequire(import.meta.url)
const FETCH = require('../../../../../resources/mcp-catalogo/fetch.json') as McpCatalogEntry
const FILESYSTEM = require('../../../../../resources/mcp-catalogo/filesystem.json') as McpCatalogEntry
const OBS = require('../../../../../resources/mcp-catalogo/obs.json') as McpCatalogEntry
const EXCEL = require('../../../../../resources/mcp-catalogo/excel.json') as McpCatalogEntry
const MICROSOFT = require('../../../../../resources/mcp-catalogo/microsoft-365.json') as McpCatalogEntry
const ZERNIO = require('../../../../../resources/mcp-catalogo/zernio.json') as McpCatalogEntry
const STRIPE = require('../../../../../resources/mcp-catalogo/stripe.json') as McpCatalogEntry
const CONTEXT7 = require('../../../../../resources/mcp-catalogo/context7.json') as McpCatalogEntry
const SHOPIFY = require('../../../../../resources/mcp-catalogo/shopify-loja.json') as McpCatalogEntry
const ZAPIER = require('../../../../../resources/mcp-catalogo/zapier.json') as McpCatalogEntry
const SLACK = require('../../../../../resources/mcp-catalogo/slack.json') as McpCatalogEntry
const GITHUB = require('../../../../../resources/mcp-catalogo/github.json') as McpCatalogEntry
const YOUTUBE = require('../../../../../resources/mcp-catalogo/youtube.json') as McpCatalogEntry
const BLENDER_OFICIAL = require('../../../../../resources/mcp-catalogo/blender-oficial.json') as McpCatalogEntry
const GOOGLE_FLOW = require('../../../../../resources/mcp-catalogo/google-flow.json') as McpCatalogEntry
const HUBSPOT = require('../../../../../resources/mcp-catalogo/hubspot.json') as McpCatalogEntry
const ELEVENLABS = require('../../../../../resources/mcp-catalogo/elevenlabs.json') as McpCatalogEntry
const PLAYWRIGHT = require('../../../../../resources/mcp-catalogo/playwright.json') as McpCatalogEntry
const DESCRIPT = require('../../../../../resources/mcp-catalogo/descript.json') as McpCatalogEntry
const PORKBUN = require('../../../../../resources/mcp-catalogo/porkbun.json') as McpCatalogEntry
const CANVA = require('../../../../../resources/mcp-catalogo/canva.json') as McpCatalogEntry
const FIGMA = require('../../../../../resources/mcp-catalogo/figma.json') as McpCatalogEntry
const HIGGSFIELD = require('../../../../../resources/mcp-catalogo/higgsfield.json') as McpCatalogEntry
const REA = require('../../../../../resources/mcp-catalogo/rea.json') as McpCatalogEntry

const REGISTRO_BR = require('../../../../../resources/mcp-catalogo/registro-br.json') as McpCatalogEntry
const RAILWAY = require('../../../../../resources/mcp-catalogo/railway.json') as McpCatalogEntry
const VERCEL = require('../../../../../resources/mcp-catalogo/vercel.json') as McpCatalogEntry
const GMAIL = require('../../../../../resources/mcp-catalogo/gmail.json') as McpCatalogEntry
const DRIVE = require('../../../../../resources/mcp-catalogo/google-drive.json') as McpCatalogEntry
const AGENDA = require('../../../../../resources/mcp-catalogo/google-agenda.json') as McpCatalogEntry
const CHROME_DEVTOOLS = require('../../../../../resources/mcp-catalogo/chrome-devtools.json') as McpCatalogEntry
const FIRECRAWL = require('../../../../../resources/mcp-catalogo/firecrawl.json') as McpCatalogEntry
const SUPABASE = require('../../../../../resources/mcp-catalogo/supabase.json') as McpCatalogEntry
const CONTROLE_DA_TELA = require('../../../../../resources/mcp-catalogo/controle-da-tela.json') as McpCatalogEntry
const NOTION = require('../../../../../resources/mcp-catalogo/notion.json') as McpCatalogEntry
const FELIXO_NOTION = require('../../../../../resources/mcp-catalogo/felixo-notion.json') as McpCatalogEntry

function montar(overrides: Partial<NonNullable<NonNullable<typeof window.felixo>['mcpCatalog']>> = {}, instalados: string[] = [], githubMcp?: NonNullable<typeof window.felixo>['githubMcp'], extras: McpCatalogEntry[] = []) {
  const items = (): McpCatalogItem[] =>
    [OBS, ZERNIO, GITHUB, STRIPE, SHOPIFY, ZAPIER, SLACK, ...extras].map((entrada) => ({ entrada, instalado: instalados.includes(entrada.felixo.id), compativel: true }))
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
  window.felixo = { mcpCatalog: api, githubMcp } as unknown as typeof window.felixo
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
    for (const trecho of ['De onde vem', 'xDarkzx', 'Riscos', 'transmissão ao vivo', 'agem fora', 'modo yolo', 'OBS Studio 28', 'get_stream_service_settings, que revela um segredo', 'Senha ou chave fica no cofre do app']) {
      expect(tela).toContain(trecho)
    }
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Instalar' }).disabled).toBe(true)
    expect(api.prepare).not.toHaveBeenCalled()
  })

  it('Firecrawl: começa sem conta, e a escolha com chave muda o acesso, o que é instalado e o que se pede', async () => {
    const { api } = montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: FIRECRAWL, instalado: false, compativel: true }] })) })
    await act(async () => {})
    await clicar(/^Ver e instalar Firecrawl/)
    const tela = () => screen.getByRole('group', { name: /^Instalação de Firecrawl/ }).textContent ?? ''
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Sem conta/ }).checked).toBe(true)
    expect(tela()).toContain('Não pede login.')
    expect(tela()).toContain('até 2.880 créditos por mês')

    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /^Com uma chave de API/ }))
    })
    expect(tela()).toContain('Usa uma senha ou chave, guardada no cofre do sistema.')
    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    })
    await clicar('Instalar')
    expect(api.prepare).toHaveBeenCalledWith('firecrawl', { variante: 'chave' })
    expect(screen.getByLabelText<HTMLInputElement>('Chave de API da Firecrawl').type).toBe('password')
  })

  it('navegador: diz qual vai usar ou que vai baixar um, e qual ferramenta o agente não recebe', async () => {
    for (const [navegador, frase] of [['msedge', 'Usa o Microsoft Edge deste computador'], [null, 'o app baixa o Chromium']] as const) {
      montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: PLAYWRIGHT, instalado: false, compativel: true, navegador }] })) })
      await act(async () => {})
      await clicar('Ver e instalar Navegador (Playwright)')
      const tela = screen.getByRole('group', { name: 'Instalação de Navegador (Playwright)' }).textContent ?? ''
      expect(tela).toContain(frase)
      expect(tela).toContain('O app não entrega ao agente, nem no modo yolo: browser_run_code_unsafe')
      expect(tela).not.toContain('com a senha em texto')
      cleanup()
    }
  })

  it('Chrome DevTools: sem o Chrome não instala; com ele, o teste mostra a captura', async () => {
    const item = (navegador: 'chrome' | null) => ({ entrada: CHROME_DEVTOOLS, instalado: false, compativel: true, navegador })
    montar({ list: vi.fn(async () => ({ ok: true, items: [item(null)] })) })
    await act(async () => {})
    await clicar('Ver e instalar Chrome DevTools (depurar e medir sites)')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    expect(screen.getByText(/Instale o Chrome e volte aqui/)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Instalar' }).disabled).toBe(true)
    cleanup()

    const imagem = 'data:image/png;base64,iVBORw0KGgo='
    montar({
      list: vi.fn(async () => ({ ok: true, items: [item('chrome')] })),
      test: vi.fn(async () => ({ ok: true, health: { ok: true, message: 'Captura tirada.', imagem } })),
    })
    await act(async () => {})
    await clicar('Ver e instalar Chrome DevTools (depurar e medir sites)')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    await clicar('Testar')
    expect(screen.getByRole<HTMLImageElement>('img', { name: /Captura da página de teste/ }).src).toBe(imagem)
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
    expect(api.test).toHaveBeenCalledWith('obs', { OBS_PASSWORD: 's3nha' }, { usarSenhaDoObs: false, somenteLeitura: false })
    fireEvent.click(screen.getByRole('checkbox', { name: /todo agente/ }))
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('obs', { OBS_PASSWORD: 's3nha' }, { usarSenhaDoObs: false, somenteLeitura: false, emTodoAgente: true })
    await clicar('Voltar ao catálogo')
    expect(api.discard).not.toHaveBeenCalled()
  })

  it('OBS: com a permissão, não pede senha e manda ler do OBS; instalado, testa e lê a senha de novo', async () => {
    const { api } = montar({}, ['obs'])
    const check = vi.fn(async (lerSenha: boolean) => ({
      ok: true,
      health: lerSenha
        ? { ok: true, message: 'Conectado ao OBS 32.2.2, 6 cenas.' }
        : { ok: false, message: 'O OBS está fechado. Abra o OBS e teste de novo.' },
    }))
    window.felixo!.obsMcp = { check }
    await act(async () => {})

    await clicar('Testar conexão')
    expect(screen.getByRole('status').textContent).toContain('O OBS está fechado')
    await clicar('Ler a senha do OBS de novo')
    expect(check.mock.calls).toEqual([[false], [true]])
    expect(screen.getByRole('status').textContent).toContain('6 cenas')

    await clicar('Ver e instalar OBS Studio')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    fireEvent.click(screen.getByRole('checkbox', { name: /Usar a senha que o OBS criou/ }))
    expect(screen.queryByLabelText('Senha do WebSocket do OBS')).toBeNull()
    await clicar('Testar')
    expect(api.test).toHaveBeenCalledWith('obs', {}, { usarSenhaDoObs: true, somenteLeitura: false })
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('obs', {}, { usarSenhaDoObs: true, somenteLeitura: false, emTodoAgente: false })
  })

  it('Excel: sem pasta não testa; escolhe no seletor, marca só analisar e conclui', async () => {
    const pickFolder = vi.fn(async () => ({ ok: true, pasta: 'C:\\Planilhas do João' }))
    const { api } = montar({
      list: vi.fn(async () => ({ ok: true, items: [{ entrada: EXCEL, instalado: false, compativel: true }] })),
      pickFolder,
    })
    await act(async () => {})
    expect(screen.getByRole('list', { name: 'Catálogo: Escritório' })).toBeTruthy()
    await clicar('Ver e instalar Excel')
    expect(screen.getByRole('group', { name: 'Instalação de Excel' }).textContent).toContain('só abre arquivos da pasta que você escolher')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Testar' }).disabled).toBe(true)

    await clicar('Escolher pasta')
    expect(pickFolder).toHaveBeenCalledWith('excel')
    expect(screen.getByText('C:\\Planilhas do João')).toBeTruthy()
    await clicar('Testar')
    expect(api.test).toHaveBeenLastCalledWith('excel', {}, { usarSenhaDoObs: false, somenteLeitura: false })
    // Mudar a trava depois do teste pede um teste novo antes de concluir.
    fireEvent.click(screen.getByRole('checkbox', { name: /Só analisar/ }))
    expect(screen.queryByRole('button', { name: 'Concluir' })).toBeNull()
    await clicar('Testar')
    await clicar('Concluir')
    expect(api.test).toHaveBeenLastCalledWith('excel', {}, { usarSenhaDoObs: false, somenteLeitura: true })
    expect(api.finish).toHaveBeenCalledWith('excel', {}, { usarSenhaDoObs: false, somenteLeitura: true, emTodoAgente: false })
  })

  it('Blender: diz o que o agente não recebe; instalado, põe o add-on no Blender e testa a conexão', async () => {
    montar({}, ['blender-oficial'], undefined, [BLENDER_OFICIAL])
    const installAddon = vi.fn(async () => ({ ok: true, aviso: 'Add-on instalado no Blender 5.1.' }))
    const check = vi.fn(async () => ({ ok: true, health: { ok: true, message: 'Conectado ao Blender 5.1.0.' } }))
    window.felixo!.blenderMcp = { installAddon, check }
    await act(async () => {})

    await clicar('Instalar o add-on no Blender')
    expect(installAddon).toHaveBeenCalledWith('blender-oficial')
    expect(screen.getByRole('status').textContent).toContain('Add-on instalado no Blender 5.1.')
    await clicar('Testar conexão')
    expect(check).toHaveBeenCalledWith('blender-oficial')
    expect(screen.getByRole('status').textContent).toContain('Conectado ao Blender 5.1.0.')

    await clicar('Ver e instalar Blender (oficial, só consulta)')
    expect(screen.getByText(/O app não entrega ao agente, nem no modo yolo: execute_blender_code, execute_blender_code_for_cli\./)).toBeTruthy()
  })

  it('YouTube: não pede segredo na tela, avisa o que o yolo perde e, instalado, entra pelo Google', async () => {
    const { api } = montar({}, [], undefined, [YOUTUBE])
    const login = vi.fn(async () => ({ ok: true, health: { ok: true, message: 'Conectado ao canal FelixoVerse.' } }))
    window.felixo!.youtubeMcp = { login, check: vi.fn(), cancel: vi.fn() }
    await act(async () => {})
    // Pede um projeto no Google Cloud: fica entre os avançados.
    await act(async () => void fireEvent.click(screen.getByLabelText(/Mostrar itens avançados/)))

    await clicar('Ver e instalar YouTube (seu canal)')
    const tela = screen.getByRole('group', { name: 'Instalação de YouTube (seu canal)' }).textContent ?? ''
    expect(tela).toContain('No modo yolo as ferramentas que agem fora ficam de fora do agente')
    expect(tela).toContain('O acesso fica no cofre do app')
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Li os riscos e conferi o que é preciso.'))
    })
    await clicar('Instalar')
    expect(screen.queryByLabelText(/Login do Google/)).toBeNull()
    await clicar('Testar')
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('youtube', {}, { usarSenhaDoObs: false, somenteLeitura: false, emTodoAgente: false })

    await clicar('Entrar com o Google')
    expect(login).toHaveBeenCalledWith(false)
    expect(screen.getByText('Conectado ao canal FelixoVerse.')).toBeTruthy()
  })

  it('Microsoft 365: mostra o código, só testa com a conta conectada e permite cancelar o login', async () => {
    let avisar: (entry: McpLoginCode) => void = () => {}
    let terminar: (result: { ok: boolean; message: string; conta?: string }) => void = () => {}
    const login = vi.fn(() => new Promise<{ ok: boolean; message: string; conta?: string }>((resolve) => (terminar = resolve)))
    const cancelLogin = vi.fn(async () => ({ ok: true }))
    const { api } = montar({
      list: vi.fn(async () => ({ ok: true, items: [{ entrada: MICROSOFT, instalado: false, compativel: true }] })),
      login,
      cancelLogin,
      onCode: vi.fn((callback: (entry: McpLoginCode) => void) => {
        avisar = callback
        return () => {}
      }),
    })
    await act(async () => {})
    await clicar('Ver e instalar Microsoft 365 (Outlook, OneDrive e Agenda)')
    expect(screen.getByRole('group', { name: /Instalação de Microsoft 365/ }).textContent).toContain('Mail.Read')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    const testar = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Testar' })
    expect(testar().disabled).toBe(true)

    await clicar('Entrar na conta')
    expect(login).toHaveBeenLastCalledWith('microsoft-365', 'pessoal')
    await act(async () => avisar({ id: 'microsoft-365', url: 'https://www.microsoft.com/link', codigo: 'ABCD1234', mensagem: 'm' }))
    expect(screen.getByRole('link', { name: 'https://www.microsoft.com/link' })).toBeTruthy()
    expect(screen.getByText('ABCD1234')).toBeTruthy()
    await clicar('Cancelar login')
    expect(cancelLogin).toHaveBeenCalledWith('microsoft-365')
    await act(async () => terminar({ ok: false, message: 'Login cancelado.' }))
    expect(screen.getByRole('alert').textContent).toBe('Login cancelado.')
    expect(testar().disabled).toBe(true)

    fireEvent.click(screen.getByRole('radio', { name: /Trabalho ou escola/ }))
    await clicar('Entrar na conta')
    expect(login).toHaveBeenLastCalledWith('microsoft-365', 'trabalho')
    await act(async () => terminar({ ok: true, message: 'ok', conta: 'pessoa@example.com' }))
    expect(screen.getByText('Conectado como pessoa@example.com.')).toBeTruthy()
    await clicar('Testar')
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('microsoft-365', {}, { usarSenhaDoObs: false, somenteLeitura: false, emTodoAgente: false })
  })

  it('Notion: usa a conexão que já existe, sem campo de chave, e só depois de permitir a escrita', async () => {
    const { api } = montar({
      list: vi.fn(async () => ({ ok: true, items: [{ entrada: NOTION, instalado: false, compativel: true, peloConector: true }] })),
    })
    const listConnections = vi.fn(async () => ({ ok: true, connections: [{ id: 'c1', label: 'Oficina', hasToken: true }] }))
    window.felixo!.notion = { listConnections } as unknown as NonNullable<typeof window.felixo>['notion']
    await act(async () => {})
    expect(screen.getByText(/Já conectado pelo claude\.ai/)).toBeTruthy()
    await clicar('Ver e instalar Notion (chave de integração)')
    expect(screen.getByRole('group', { name: /Instalação de Notion/ }).textContent).toContain('No modo yolo o agente só lê o Notion')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')

    expect(screen.queryByLabelText('Chave de integração do Notion')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Testar' }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: /podem escrever no Notion/ }))
    await clicar('Testar')
    expect(api.test).toHaveBeenLastCalledWith('notion', {}, { usarSenhaDoObs: false, somenteLeitura: false, conexaoNotion: 'c1', podeEscrever: true })

    // Colar outra chave volta o campo e não manda conexão nenhuma.
    fireEvent.change(screen.getByLabelText('Chave que os agentes vão usar'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Chave de integração do Notion'), { target: { value: 'ntn_so_leitura' } })
    await clicar('Testar')
    expect(api.test).toHaveBeenLastCalledWith('notion', { NOTION_MCP_TOKEN: 'ntn_so_leitura' }, { usarSenhaDoObs: false, somenteLeitura: false })
  })

  it('Felixo Notion: usa a conexão que já existe, leva o link do database e diz como pedir o conjunto completo', async () => {
    const { api } = montar({
      list: vi.fn(async () => ({ ok: true, items: [{ entrada: FELIXO_NOTION, instalado: false, compativel: true }] })),
    })
    const listConnections = vi.fn(async () => ({ ok: true, connections: [{ id: 'c1', label: 'Oficina', hasToken: true }] }))
    window.felixo!.notion = { listConnections } as unknown as NonNullable<typeof window.felixo>['notion']
    await act(async () => {})
    await clicar('Ver e instalar Felixo Notion MCP (chave de integração)')
    const tela = screen.getByRole('group', { name: /Instalação de Felixo Notion/ })
    // Antes de baixar: o tamanho e o que acontece no yolo.
    expect(tela.textContent).toContain('cerca de 60 MB')
    expect(tela.textContent).toContain('nada é gravado nos arquivos das CLIs')
    expect(tela.textContent).toContain('No modo yolo as ferramentas que agem fora ficam de fora do agente')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')

    expect(screen.queryByLabelText('Chave de integração do Notion')).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: /podem escrever no Notion/ }))
    const bancoNotion = 'https://www.notion.so/Tarefas-1b2c3d4e5f6047189a2b3c4d5e6f7081'
    fireEvent.change(screen.getByLabelText('Link do database de tarefas (opcional)'), { target: { value: bancoNotion } })
    await clicar('Testar')
    await clicar('Concluir')
    const marcadas = { usarSenhaDoObs: false, somenteLeitura: false, conexaoNotion: 'c1', podeEscrever: true, bancoNotion }
    expect(api.test).toHaveBeenLastCalledWith('felixo-notion', {}, marcadas)
    expect(api.finish).toHaveBeenLastCalledWith('felixo-notion', {}, { ...marcadas, emTodoAgente: false })
    expect(screen.getByText(/troque essencial por completo nos argumentos/)).toBeTruthy()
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
    expect(api.finish).toHaveBeenCalledWith('zernio', {}, { usarSenhaDoObs: false, somenteLeitura: false, emTodoAgente: false })
  })

  it('ElevenLabs: avisa o custo e o que fica de fora, sem chave, e ensina o login no Claude e no Codex', async () => {
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: ELEVENLABS, instalado: false, compativel: true }] })) })
    await act(async () => {})
    await clicar('Ver e instalar ElevenLabs')
    const tela = screen.getByRole('group', { name: 'Instalação de ElevenLabs' }).textContent ?? ''
    for (const trecho of ['gasta créditos', 'não tem teto', 'nem no modo yolo: agents_delete', 'No Gemini', 'nada é gravado nos arquivos das CLIs']) {
      expect(tela).toContain(trecho)
    }
    expect(tela).not.toContain('com a senha em texto')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByText(/digite \/mcp no terminal/)).toBeTruthy()
    expect(screen.getByText(/Entrar pelo Codex/)).toBeTruthy()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('Stripe: diz o que não chega ao agente, não pede chave e ensina o login dos três', async () => {
    montar()
    await act(async () => {})
    await clicar('Ver e instalar Stripe')
    const antes = screen.getByRole('group', { name: 'Instalação de Stripe' }).textContent ?? ''
    expect(antes).toContain('O app não entrega ao agente, nem no modo yolo: stripe_api_write')
    expect(antes).toContain('nada é gravado nos arquivos das CLIs')
    expect(antes).not.toContain('com a senha em texto')
    expect(antes).not.toContain('ferramentas agem fora do app')

    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(document.querySelector('input[type="password"]')).toBeNull()
    const depois = screen.getByRole('group', { name: 'Instalação de Stripe' }).textContent ?? ''
    for (const trecho of ['marque só uma área restrita', '/mcp auth stripe', 'escolha “stripe” e Authenticate', 'Entrar pelo Codex']) {
      expect(depois).toContain(trecho)
    }
  })

  it('Railway: avisa que só consulta, sem chave, e que nada vai para os arquivos das CLIs', async () => {
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: RAILWAY, instalado: false, compativel: true }] })) })
    await act(async () => {})
    await clicar('Ver e instalar Railway')
    const antes = screen.getByRole('group', { name: 'Instalação de Railway' }).textContent ?? ''
    for (const trecho of ['Só consulta: o agente recebe 48 ferramentas de leitura', 'o agente usa essas ferramentas sem perguntar', 'nada é gravado nos arquivos das CLIs']) {
      expect(antes).toContain(trecho)
    }
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(document.querySelector('input[type="password"]')).toBeNull()
    const depois = screen.getByRole('group', { name: 'Instalação de Railway' }).textContent ?? ''
    for (const trecho of ['só os projetos que o agente pode ver', '/mcp auth railway', 'escolha “railway” e Authenticate', 'Entrar pelo Codex']) {
      expect(depois).toContain(trecho)
    }
  })

  it('Vercel: diz o que pede o sim, o time a marcar e que o conector do claude.ai não é duplicado', async () => {
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: VERCEL, instalado: false, compativel: true, peloClaudeAi: true }] })) })
    await act(async () => {})
    expect(document.body.textContent).toContain('Já conectado pelo claude.ai: o Claude usa essa conexão')
    await clicar('Ver e instalar Vercel')
    const antes = screen.getByRole('group', { name: 'Instalação de Vercel' }).textContent ?? ''
    for (const trecho of ['cada uma só com o seu sim; Codex e Gemini só consultam', 'o agente lê sem perguntar; no Claude, o que muda algo continua pedindo o seu sim']) {
      expect(antes).toContain(trecho)
    }
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(document.querySelector('input[type="password"]')).toBeNull()
    expect(screen.getByRole('group', { name: 'Instalação de Vercel' }).textContent).toContain('marque o time onde ficam os seus projetos')
  })

  it('Supabase: sem o link não testa; alterar vem desligado, avisa o risco e marcar pede um teste novo', async () => {
    const { api } = montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: SUPABASE, instalado: false, compativel: true }] })) })
    await act(async () => {})
    await clicar('Ver e instalar Supabase')
    expect(screen.getByRole('group', { name: 'Instalação de Supabase' }).textContent).toContain('Como vem, só consulta')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Testar' }).disabled).toBe(true)
    expect(document.querySelector('input[type="password"]')).toBeNull()

    const link = 'https://supabase.com/dashboard/project/abcdefghijklmnopqrst'
    fireEvent.change(screen.getByLabelText('Cole o link do seu projeto no Supabase'), { target: { value: link } })
    await clicar('Testar')
    expect(api.test).toHaveBeenLastCalledWith('supabase', {}, { usarSenhaDoObs: false, somenteLeitura: false, projeto: link, alterar: false })
    const alterar = screen.getByRole<HTMLInputElement>('checkbox', { name: /Deixar o Claude alterar o banco/ })
    expect(alterar.checked).toBe(false)
    expect(document.getElementById(alterar.getAttribute('aria-describedby')!)?.textContent).toContain('apaga dados de verdade')
    fireEvent.click(alterar)
    expect(screen.queryByRole('button', { name: 'Concluir' })).toBeNull()
    await clicar('Testar')
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('supabase', {}, { usarSenhaDoObs: false, somenteLeitura: false, projeto: link, alterar: true, emTodoAgente: false })
  })

  it('Context7: liga sem conta, explica o login opcional e avisa quem já o tem por plugin', async () => {
    const list = vi.fn(async () => ({ ok: true, items: [{ entrada: CONTEXT7, instalado: false, compativel: true, peloPlugin: ['Claude', 'Gemini'] }] }))
    const { api } = montar({ list })
    await act(async () => {})
    expect(screen.getByText('Já instalado pelo plugin no Claude e no Gemini: ali o app não liga um segundo.')).toBeTruthy()

    await clicar('Ver e instalar Context7')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    expect(screen.getByRole('group', { name: 'Instalação de Context7' }).textContent).toContain('vai para os servidores da Upstash')
    await clicar('Instalar')
    expect(screen.getByText('Entrar na sua conta (opcional)')).toBeTruthy()
    expect(screen.getByLabelText('Chave do Context7 (opcional)')).toBeTruthy()
    await clicar('Testar')
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('context7', {}, { usarSenhaDoObs: false, somenteLeitura: false, emTodoAgente: false })
  })

  it('Shopify: avisa antes de instalar que o Gemini não entra, e só ela', async () => {
    montar()
    await act(async () => {})
    await clicar('Ver e instalar Stripe')
    expect(screen.getByRole('group', { name: 'Instalação de Stripe' }).textContent).not.toContain('não consegue entrar')
    await clicar('Cancelar')
    await clicar('Ver e instalar Shopify: minha loja')
    const tela = screen.getByRole('group', { name: 'Instalação de Shopify: minha loja' }).textContent ?? ''
    expect(tela).toContain('O Gemini ainda não consegue entrar neste conector e não o recebe.')
    expect(tela).toContain('nem no modo yolo: graphql_mutation')
  })

  it('Slack: avisa da aprovação do admin e de que só o Claude entra, sem prometer Codex nem Gemini', async () => {
    montar()
    await act(async () => {})
    await clicar('Ver e instalar Slack')
    const antes = screen.getByRole('group', { name: 'Instalação de Slack' }).textContent ?? ''
    expect(antes).toContain('O Codex e o Gemini ainda não conseguem entrar neste conector e não o recebem.')
    expect(antes).toContain('O administrador do seu Slack precisa permitir o app')
    expect(antes).toContain('antes de cada ferramenta, mesmo no modo yolo.')
    expect(antes).not.toContain('No Codex e no Gemini em yolo')

    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    const depois = screen.getByRole('group', { name: 'Instalação de Slack' }).textContent ?? ''
    for (const trecho of ['digite /mcp', 'mande ao administrador', 'confira o canal e o texto']) expect(depois).toContain(trecho)
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('Zapier: mostra o custo antes de instalar, avisa da confirmação e leva para conectar os apps', async () => {
    montar()
    await act(async () => {})
    await clicar('Ver e instalar Zapier')
    const antes = screen.getByRole('group', { name: 'Instalação de Zapier' }).textContent ?? ''
    expect(antes).toContain('cada ação que der certo gasta 1 tarefa')
    expect(antes).toContain('antes de cada ferramenta, mesmo no modo yolo')
    expect(antes).toContain('1 ferramenta age fora do app')
    expect(antes).not.toContain('usa as demais ferramentas sem perguntar')

    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(document.querySelector('input[type="password"]')).toBeNull()
    expect(screen.getByRole('link', { name: 'https://mcp.zapier.com' }).getAttribute('href')).toBe('https://mcp.zapier.com')
  })

  it('Porkbun: avisa que permissão dar no login e, instalado, guia a liberar o acesso de API dos domínios', async () => {
    montar({
      list: vi.fn(async () => ({ ok: true, items: [{ entrada: PORKBUN, instalado: false, compativel: true }] })),
      test: vi.fn(async () => ({ ok: true, health: { ok: false, precisaLogin: true, message: 'O servidor pede login.' } })),
    })
    await act(async () => {})
    await clicar(`Ver e instalar ${PORKBUN.felixo.nome}`)
    const antes = screen.getByRole('group', { name: `Instalação de ${PORKBUN.felixo.nome}` }).textContent ?? ''
    expect(antes).toContain('O app não entrega ao agente, nem no modo yolo: register_domain')
    expect(screen.queryByRole('link', { name: 'Abrir o acesso de API no Porkbun' })).toBeNull()

    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByText(/Manage, but no purchases/)).toBeTruthy()
    expect(document.querySelector('input[type="password"]')).toBeNull()
    await clicar('Testar')
    await clicar('Concluir')
    expect(screen.getByRole('link', { name: 'Abrir o acesso de API no Porkbun' }).getAttribute('href')).toBe('https://porkbun.com/account/api')
  })

  it('Canva: antes de conectar diz o que o plano grátis não faz, o que pede o sim e a quem pedir o acesso negado', async () => {
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: CANVA, instalado: false, compativel: true }] })) })
    await act(async () => {})
    await clicar('Ver e instalar Canva')
    const tela = screen.getByRole('group', { name: 'Instalação de Canva' }).textContent ?? ''
    for (const trecho of ['Funciona com o Canva', 'No plano grátis', 'pedem plano pago', 'créditos de IA', 'sempre pedem a sua confirmação no Claude', 'não são entregues ao Codex nem ao Gemini']) {
      expect(tela).toContain(trecho)
    }
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByText(/acesso negado.*administrador/)).toBeTruthy()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('Figma: antes de conectar avisa o limite de leituras e o crédito, sem despejar a lista do que pede o sim', async () => {
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: FIGMA, instalado: false, compativel: true }] })) })
    await act(async () => {})
    await clicar('Ver e instalar Figma')
    const tela = screen.getByRole('group', { name: 'Instalação de Figma' }).textContent ?? ''
    for (const trecho of ['View ou Collab', 'a página de limites do Figma diz 20', 'ainda diz 6', 'o app não conta', 'créditos de IA', 'vai passar a cobrar', '25 das ferramentas que agem fora sempre pedem a sua confirmação no Claude']) {
      expect(tela).toContain(trecho)
    }
    // Tudo o que pede o sim tem o nome na lista recolhida das que agem fora.
    expect(FIGMA.felixo.ferramentasQueAgemFora).toEqual(expect.arrayContaining(FIGMA.felixo.confirmacao!.ferramentas))
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByText(/mcp auth figma/)).toBeTruthy()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('Higgsfield: antes de conectar avisa que gasta crédito e que só as consultas rodam sem perguntar', async () => {
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: HIGGSFIELD, instalado: false, compativel: true }] })) })
    await act(async () => {})
    await clicar('Ver e instalar Higgsfield')
    const tela = screen.getByRole('group', { name: 'Instalação de Higgsfield' }).textContent ?? ''
    for (const trecho of ['assinatura paga', 'não tem teto de gasto', 'sempre pedem a sua confirmação no Claude', 'ferramentas de consulta rodam sem perguntar', 'as que o app não conferiu não rodam']) {
      expect(tela).toContain(trecho)
    }
    expect(tela).not.toContain('usa as outras ferramentas sem perguntar')
  })

  it('Descript: avisa o custo, que publicar sempre pede o sim, e ensina a escolher a Drive no login', async () => {
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: DESCRIPT, instalado: false, compativel: true }] })) })
    await act(async () => {})
    await clicar('Ver e instalar Descript')
    const tela = screen.getByRole('group', { name: 'Instalação de Descript' }).textContent ?? ''
    for (const trecho of ['gasta minutos', 'gasta créditos', 'publish_project sempre pede a sua confirmação no Claude', 'não é entregue ao Codex nem ao Gemini', 'não é gravado nos arquivos das CLIs', 'não gera imagem nem vídeo']) {
      expect(tela).toContain(trecho)
    }
    expect(tela).not.toContain('usa todas as ferramentas sem perguntar')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(screen.getByText(/escolher a Drive/)).toBeTruthy()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('avisa a versão nova com o link do que mudou, sem atualizar nada', async () => {
    const { api } = montar(
      { updates: vi.fn(async () => ({ ok: true, updates: [{ id: 'obs', atual: '0.2.0', nova: '0.3.0', link: 'https://pypi.org/project/obs-mcp/#history' }] })) },
      ['obs'],
    )
    await act(async () => {})
    expect(screen.getByText(/Há a versão 0.3.0 \(instalada: 0.2.0\)/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver o que mudou' }).getAttribute('href')).toContain('pypi.org')
    expect(api.prepare).not.toHaveBeenCalled()
  })

  it('resultado do registro aparece como não curado e só instala com as duas confirmações', async () => {
    const rascunho: McpCatalogEntry = {
      ...ZERNIO,
      name: 'ai.exemplo/obsidian',
      repository: { url: 'javascript:alert(1)' },
      websiteUrl: undefined,
      felixo: { ...ZERNIO.felixo, id: 'reg-obsidian-abc12', nome: 'Obsidian', naoCurado: true, riscos: ['Ninguém da equipe do app conferiu este servidor.'] },
    }
    const resultado = { description: 'x', version: '1.0.0', publicadoEm: '2026-05-25', obsoleto: false, recusa: null }
    const { api } = montar({
      search: vi.fn(async () => ({
        ok: true,
        resultados: [
          { ...resultado, name: 'ai.exemplo/obsidian', title: 'Obsidian', curadoComo: null },
          { ...resultado, name: 'com.zernio/zernio', title: 'Zernio no registro', curadoComo: 'zernio' },
        ],
        proximo: 'pagina-2',
      })),
      draft: vi.fn(async () => ({ ok: true, item: { entrada: rascunho, instalado: false, compativel: true } })),
    })
    await act(async () => {})
    expect(api.search).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Nome do servidor no registro oficial'), { target: { value: ' obsidian ' } })
    await clicar('Buscar')
    expect(api.search).toHaveBeenCalledWith('obsidian', undefined)
    await clicar('Mais resultados')
    expect(api.search).toHaveBeenLastCalledWith('obsidian', 'pagina-2')

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Ver ai.exemplo/obsidian (não curado)' })[0])
    })
    expect(api.draft).toHaveBeenCalledWith('ai.exemplo/obsidian')
    expect(screen.getByRole('note').textContent).toContain('Não curado')
    // Endereço que não é https não vira link.
    expect(screen.queryByRole('link', { name: 'Ver a origem' })).toBeNull()
    const instalar = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Instalar' })
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    expect(instalar().disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: /ninguém conferiu/ }))
    await clicar('Instalar')
    expect(api.prepare).toHaveBeenCalledWith('reg-obsidian-abc12')
  })

  it('serviço que o catálogo recusa aparece na busca com o motivo e sem botão de instalar', async () => {
    montar({
      search: vi.fn(async () => ({
        ok: true,
        resultados: [{ name: 'io.github.exemplo/soundcloud-mcp', title: 'SoundCloud', description: 'x', version: '1.0.0', publicadoEm: '', obsoleto: false, curadoComo: null, recusa: 'Os termos proíbem.' }],
        proximo: null,
      })),
    })
    await act(async () => {})
    fireEvent.change(screen.getByLabelText('Nome do servidor no registro oficial'), { target: { value: 'soundcloud' } })
    await clicar('Buscar')
    expect(screen.getByText('Por que não: Os termos proíbem.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /soundcloud-mcp/ })).toBeNull()
  })

  it('o resultado que já tem versão curada abre a curada', async () => {
    montar({
      search: vi.fn(async () => ({
        ok: true,
        resultados: [{ name: 'com.zernio/zernio', title: 'Zernio no registro', description: 'x', version: '1.0.0', publicadoEm: '', obsoleto: false, recusa: null, curadoComo: 'zernio' }],
        proximo: null,
      })),
    })
    await act(async () => {})
    fireEvent.change(screen.getByLabelText('Nome do servidor no registro oficial'), { target: { value: 'zernio' } })
    await clicar('Buscar')
    await clicar('Abrir a versão curada de Zernio no registro')
    expect(screen.getByRole('group', { name: 'Instalação de Zernio' })).toBeTruthy()
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('entrada recusada explica o motivo sem botão de instalar; termos bloqueiam a instalação até o aceite', async () => {
    const comTermos = { ...ZERNIO, felixo: { ...ZERNIO.felixo, avancado: true, aceiteDeTermos: { versao: 1, texto: 'Li as regras legais.', url: 'https://exemplo.org' } } }
    const items = [GOOGLE_FLOW, FETCH, comTermos].map((entrada) => ({ entrada, instalado: false, compativel: true }))
    montar({ list: vi.fn(async () => ({ ok: true, items })) })
    await act(async () => {})
    expect(screen.getByText(/Por que não: O Flow não tem API/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ver e instalar Google Flow (Veo)' })).toBeNull()
    expect(screen.getByText(/Por que não: O seu agente já lê páginas/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ver e instalar Fetch' })).toBeNull()

    fireEvent.click(screen.getByRole('checkbox', { name: /Mostrar itens avançados/ }))
    await clicar('Ver e instalar Zernio')
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    const instalar = screen.getByRole<HTMLButtonElement>('button', { name: 'Instalar' })
    expect(instalar.disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: /Li as regras legais/ }))
    expect(instalar.disabled).toBe(false)
  })

  it('controle da tela só aparece a quem pede itens avançados, e a tela diz que o yolo não recebe', async () => {
    const items = [OBS, CONTROLE_DA_TELA].map((entrada) => ({ entrada, instalado: false, compativel: true }))
    montar({ list: vi.fn(async () => ({ ok: true, items })) })
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Ver e instalar Controle da tela do Windows' })).toBeNull()
    expect(screen.queryByRole('list', { name: 'Catálogo: Sistema' })).toBeNull()

    fireEvent.click(screen.getByRole('checkbox', { name: /Mostrar itens avançados/ }))
    await clicar('Ver e instalar Controle da tela do Windows')
    const tela = screen.getByRole('group', { name: 'Instalação de Controle da tela do Windows' }).textContent ?? ''
    for (const trecho of ['senhas', 'não é uma barreira', 'modo yolo não recebe este MCP', 'PowerShell, FileSystem', 'nada é gravado nos arquivos das CLIs']) {
      expect(tela).toContain(trecho)
    }
  })

  it('HubSpot: ensina a conectar pelo claude.ai, avisa do admin e não oferece instalar', async () => {
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: HUBSPOT, instalado: false, compativel: true }] })) })
    await act(async () => {})
    expect(screen.getByText(/pelo claude\.ai/, { selector: 'span' })).toBeTruthy()
    expect(screen.getByText(/administrador do HubSpot, peça que ele conecte primeiro/)).toBeTruthy()
    expect(screen.getByText(/Não oferecidos:.*Codex e Gemini/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /HubSpot/ })).toBeNull()
  })

  it('REA: fica nas opções avançadas, mostra as regras e só instala com o aceite, sem "todo agente"', async () => {
    const { api } = montar({}, [], undefined, [REA])
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Ver e instalar REA (engenharia reversa)' })).toBeNull()

    fireEvent.click(screen.getByRole('checkbox', { name: /Mostrar itens avançados/ }))
    await clicar('Ver e instalar REA (engenharia reversa)')
    expect(screen.getByText(/Lei 9\.609\/1998, art\. 12/)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    const instalar = screen.getByRole<HTMLButtonElement>('button', { name: 'Instalar' })
    expect(instalar.disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: /Li as regras/ }))
    await clicar('Instalar')
    expect(api.prepare).toHaveBeenCalledWith('rea', { aceite: 1 })
    expect(screen.queryByRole('checkbox', { name: /todo agente/ })).toBeNull()
  })

  it('item nativo abre a função do app que indica, sem instalar nada', async () => {
    const nativo = { ...OBS, felixo: { ...OBS.felixo, id: 'projetos', nome: 'Pastas', tipo: 'nativo' as const, funcao: { abre: 'projects', descricao: 'Os projetos do app.' }, riscos: undefined as unknown as string[] } }
    const { api } = montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: nativo, instalado: false, compativel: true }] })) })
    const pedidos: unknown[] = []
    window.addEventListener('felixo:abrir-ferramenta', (event) => pedidos.push((event as CustomEvent).detail), { once: true })
    await act(async () => {})
    await clicar('Abrir Projetos')
    expect(pedidos).toEqual(['projects'])
    expect(api.prepare).not.toHaveBeenCalled()
  })

  it('"Filesystem", no catálogo ou na busca do registro, leva às pastas do agente sem instalar nada', async () => {
    const oficial = { name: FILESYSTEM.felixo.origem.registroOficial!, title: 'Filesystem', description: 'x', version: '2.5.0', publicadoEm: '', obsoleto: false, recusa: null, curadoComo: 'filesystem' }
    const { api } = montar({
      list: vi.fn(async () => ({ ok: true, items: [{ entrada: FILESYSTEM, instalado: false, compativel: true }] })),
      search: vi.fn(async () => ({ ok: true, resultados: [oficial], proximo: null })),
    })
    await act(async () => {})
    expect(screen.getByRole('list', { name: 'Catálogo: Sistema' }).textContent).toContain('Filesystem · função do app')
    expect(screen.getByRole('button', { name: 'Abrir Presets de agente' })).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Nome do servidor no registro oficial'), { target: { value: 'filesystem' } })
    await clicar('Buscar')
    await clicar('Abrir a versão curada de Filesystem')
    expect(screen.getByText(/Pastas que este agente pode usar/)).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Instalação de Filesystem' })).toBeNull()
    expect(api.prepare).not.toHaveBeenCalled()
    await clicar('Voltar ao catálogo')
    expect(screen.getByRole('list', { name: 'Catálogo: Sistema' })).toBeTruthy()
  })

  it('Registro.br é função do app: origem, limites e "Meus domínios", sem instalar nada', async () => {
    const salvo = { dominio: 'exemplo.com.br', situacao: 'registrado', zona: 'Registro.br', venceEm: '2027-04-12T02:54:57Z' }
    const dominios = {
      conferir: vi.fn(async () => ({ ok: true, dominios: [] })),
      adicionar: vi.fn(async (nome: string) => (nome === 'exemplo.com.br' ? { ok: true, dominios: [salvo] } : { ok: false, message: 'Informe o domínio completo.' })),
      remover: vi.fn(async () => ({ ok: true, dominios: [] })),
    }
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: REGISTRO_BR, instalado: false, compativel: true }] })) })
    window.felixo = { ...window.felixo, dominios } as unknown as typeof window.felixo
    await act(async () => {})

    const cartao = screen.getByRole('list', { name: 'Catálogo: Negócios' }).textContent ?? ''
    for (const trecho of ['função do app', 'Não precisa instalar', 'NIC.br', 'não diz preço', 'proíbe copiar e redistribuir']) {
      expect(cartao).toContain(trecho)
    }
    expect(screen.queryByRole('button', { name: /Ver e instalar/ })).toBeNull()

    const campo = screen.getByRole('textbox', { name: 'Domínio .br para acompanhar' })
    fireEvent.change(campo, { target: { value: 'exemplo' } })
    await clicar('Acompanhar')
    expect(screen.getByRole('alert').textContent).toBe('Informe o domínio completo.')

    fireEvent.change(campo, { target: { value: 'exemplo.com.br' } })
    await clicar('Acompanhar')
    const lista = screen.getByRole('list', { name: 'Meus domínios' })
    expect(lista.textContent).toContain('exemplo.com.br · vencimento em 12/04/2027 · DNS: Registro.br')
    expect((campo as HTMLInputElement).value).toBe('')

    await clicar('Parar de acompanhar exemplo.com.br')
    expect(dominios.remover).toHaveBeenCalledWith('exemplo.com.br')
    expect(lista.textContent).toBe('')
  })

  it('Gmail: leva ao conector do claude.ai, nasce sem envio e só liga quando a pessoa pede', async () => {
    const gmail = {
      getComEnvio: vi.fn(async () => ({ ok: true, comEnvio: false })),
      setComEnvio: vi.fn(async (comEnvio: boolean) => ({ ok: true, comEnvio })),
    }
    montar({ list: vi.fn(async () => ({ ok: true, items: [{ entrada: GMAIL, instalado: false, compativel: true }] })) })
    window.felixo = { ...window.felixo, gmail } as unknown as typeof window.felixo
    await act(async () => {})

    expect(screen.queryByRole('button', { name: /Ver e instalar/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Conectar o Gmail no site do Claude' }).getAttribute('href')).toBe('https://claude.ai/settings/connectors')
    const envio = screen.getByRole('switch', { name: /enviem e-mail/ })
    expect(envio.getAttribute('aria-checked')).toBe('false')
    await act(async () => {
      fireEvent.click(envio)
    })
    expect(gmail.setComEnvio).toHaveBeenCalledWith(true)
    expect(envio.getAttribute('aria-checked')).toBe('true')
  })

  it('Drive e Agenda: dizem em que conta já estão conectados, sem instalar nada, e levam ao claude.ai', async () => {
    const google = { contasConectadas: vi.fn(async () => ({ ok: true, contas: { drive: ['Login do sistema', 'Trabalho'], agenda: [] } })) }
    montar({ list: vi.fn(async () => ({ ok: true, items: [DRIVE, AGENDA].map((entrada) => ({ entrada, instalado: false, compativel: true })) })) })
    window.felixo = { ...window.felixo, google } as unknown as typeof window.felixo
    await act(async () => {})

    expect(screen.queryByRole('button', { name: /Ver e instalar/ })).toBeNull()
    expect(screen.getByText('Drive já conectado no Claude: Login do sistema, Trabalho.')).toBeTruthy()
    expect(screen.getByText('A Agenda ainda não aparece conectada em nenhuma conta do Claude.')).toBeTruthy()
    for (const nome of ['Conectar o Drive no site do Claude', 'Conectar a Agenda no site do Claude']) {
      expect(screen.getByRole('link', { name: nome }).getAttribute('href')).toBe('https://claude.ai/settings/connectors')
    }
  })

  it('desinstalar confirma e diz o que fazer fora do app', async () => {
    const { api } = montar({}, ['obs'])
    await act(async () => {})
    await clicar('Desinstalar OBS Studio')
    expect(window.confirm).toHaveBeenCalled()
    expect(api.uninstall).toHaveBeenCalledWith('obs')
    expect(screen.getByRole('status').textContent).toContain('Faça também, fora do app: Trocar a senha no OBS.')
  })

  it('GitHub: usa a conta já conectada, sem campo para colar token, e depois oferece a escrita à parte', async () => {
    const setWrite = vi.fn(async (ligar: boolean) => ({ ok: true, conectado: true, escrita: ligar }))
    const githubMcp = { status: vi.fn(async () => ({ ok: true, conectado: true, escrita: false })), setWrite }
    const { api } = montar({}, [], githubMcp)
    await act(async () => {})
    await clicar('Ver e instalar GitHub')
    const antes = screen.getByRole('group', { name: 'Instalação de GitHub' }).textContent ?? ''
    for (const trecho of ['Feito pelo dono do serviço', 'Por padrão o agente só lê', 'nunca chegam ao agente', 'não é gravado nos arquivos das CLIs']) {
      expect(antes).toContain(trecho)
    }
    expect(antes).not.toContain('vai em texto para a configuração')

    fireEvent.click(screen.getByRole('checkbox', { name: /Li os riscos/ }))
    await clicar('Instalar')
    expect(api.prepare).toHaveBeenCalledWith('github')
    expect(screen.queryByLabelText(/Acesso à conta do GitHub/)).toBeNull()
    expect(document.querySelector('input[type="password"]')).toBeNull()
    expect(screen.getByText(/Nada para colar/)).toBeTruthy()

    await clicar('Testar')
    expect(api.test).toHaveBeenCalledWith('github', {}, { usarSenhaDoObs: false, somenteLeitura: false })
    await clicar('Concluir')
    expect(api.finish).toHaveBeenCalledWith('github', {}, { usarSenhaDoObs: false, somenteLeitura: false, emTodoAgente: false })

    const escrita = await screen.findByRole('switch', { name: /criem e comentem issues e pull requests/ })
    expect(escrita.getAttribute('aria-checked')).toBe('false')
    await act(async () => {
      fireEvent.click(escrita)
    })
    expect(setWrite).toHaveBeenCalledWith(true)
    expect(screen.getByText(/GitHub \(também criar issues e PRs\)/)).toBeTruthy()
  })

  it('GitHub: sem conexão a escrita nem aparece', async () => {
    const githubMcp = { status: vi.fn(async () => ({ ok: true, conectado: false, escrita: false })), setWrite: vi.fn() }
    montar({}, ['github'], githubMcp)
    await act(async () => {})
    await act(async () => {})
    expect(screen.queryByRole('group', { name: 'Escrita no GitHub' })).toBeNull()
  })
})
