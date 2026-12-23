// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { McpServersSection } from './McpServersSection'
import { describeCliStatus, type McpServer } from '../../services/mcp-servers'

const ZAP: McpServer = {
  id: 'zap',
  nome: 'WhatsApp',
  origem: 'manual',
  transporte: 'http',
  url: 'http://127.0.0.1:8000/mcp',
  segredos: [],
  segredosConfigurados: [],
  execucao: 'remoto',
  ferramentasQueAgemFora: [],
  versao: '',
  emTodoAgente: false, gravarNasClis: false,
}

const SAUDE = {
  id: 'zap',
  nome: 'WhatsApp',
  emTodoAgente: false,
  supervisionado: true,
  estado: 'falhou',
  motivo: 'O servidor não responde em 127.0.0.1:8000.',
}

const ACHADO = {
  chave: 'abc',
  id: 'obs-studio',
  nome: 'OBS_Studio',
  transporte: 'stdio' as const,
  destino: 'obs-mcp.exe',
  locais: ['Claude (login do sistema)', 'Codex (conta Trabalho)'],
  variantes: 2,
  segredos: ['OBS_PASSWORD'],
  semValor: [],
  jaCadastrado: false,
  impedimento: null,
}

function montar() {
  let avisarUrl: (entry: { id: string; url: string }) => void = () => {}
  let terminar: (result: { ok: boolean; message: string }) => void = () => {}
  const api = {
    list: vi.fn(async () => ({ ok: true, servers: [ZAP], nasClis: { zap: { claude: 'gravado', codex: 'gravado', gemini: 'da-pessoa' } } })),
    save: vi.fn(async () => ({ ok: true })),
    remove: vi.fn(async () => ({ ok: true })),
    scanExisting: vi.fn(async () => ({
      ok: true,
      lidos: 2,
      falhas: ['Gemini (login do sistema)'],
      candidatos: [ACHADO, { ...ACHADO, chave: 'def', id: 'antigo', nome: 'antigo', impedimento: 'Usa o transporte SSE, que o app ainda não entrega.' }],
    })),
    importExisting: vi.fn(async () => ({ ok: true })),
    codexLogin: vi.fn(() => new Promise<{ ok: boolean; message: string }>((ok) => (terminar = ok))),
    cancelCodexLogin: vi.fn(async () => ({ ok: true })),
    onCodexLoginUrl: vi.fn((callback: typeof avisarUrl) => {
      avisarUrl = callback
      return () => {}
    }),
    health: vi.fn(async () => ({ ok: true, servidores: [SAUDE] })),
    onHealthChanged: vi.fn(() => () => {}),
    checkHealth: vi.fn(async () => ({ ok: true, servidores: [{ ...SAUDE, estado: 'pronto', motivo: '' }] })),
    restartServer: vi.fn(async () => ({ ok: true, servidores: [SAUDE] })),
    serverLog: vi.fn(async () => ({ ok: true, log: 'porta ocupada' })),
    accountHealth: vi.fn(async () => ({
      ok: true,
      contas: [
        { providerId: 'claude', accountId: null, conta: 'Login do sistema', servidores: { zap: { estado: 'pronto', motivo: '' } } },
        { providerId: 'codex', accountId: 'c1', conta: 'Trabalho', servidores: { zap: { estado: 'precisa-login', motivo: '' } } },
      ],
    })),
  }
  window.felixo = {
    mcp: api,
    cliAccounts: { list: vi.fn(async () => ({ ok: true, accounts: [{ id: 'c1', providerId: 'codex', label: 'Trabalho' }] })) },
  } as unknown as typeof window.felixo
  render(<McpServersSection />)
  return { api, url: (valor: string) => act(async () => avisarUrl({ id: 'zap', url: valor })), fim: (message: string) => act(async () => terminar({ ok: true, message })) }
}

const clicar = async (nome: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: nome }))
  })
}

describe('cadastro de MCPs (tela)', () => {
  afterEach(() => {
    cleanup()
    delete window.felixo
  })

  it('avisa que grava nas CLIs com a senha em texto e mostra o que houve em cada uma', async () => {
    montar()
    await act(async () => {})
    const tela = document.body.textContent ?? ''
    expect(tela).toContain('senhas ficam em texto')
    // Gravar nas CLIs é escolha por MCP: o aviso não pode dizer que todos vão.
    expect(tela).toContain('Só os marcados em “Também gravar nas CLIs do sistema”')
    expect(tela).not.toContain('grava cada MCP')
    expect(tela).toContain('Nas CLIs: Claude e Codex')
    expect(tela).toContain('Gemini: há um seu com o mesmo nome')
  })

  it('mostra por que o MCP não está pronto, deixa testar, reiniciar, ler o log e ver cada conta', async () => {
    const { api } = montar()
    await act(async () => {})
    expect(document.body.textContent).toContain('Estado: com falha. O servidor não responde em 127.0.0.1:8000.')
    await clicar('Reiniciar o MCP WhatsApp')
    expect(api.restartServer).toHaveBeenCalledWith('zap')
    await clicar('Log do MCP WhatsApp')
    expect(document.body.textContent).toContain('porta ocupada')
    await clicar('Ver o estado em cada conta (Claude e Codex)')
    expect(document.body.textContent).toContain('No Claude: Login do sistema: pronto')
    expect(document.body.textContent).toContain('No Codex: Trabalho: precisa de login')
    await clicar('Testar o MCP WhatsApp')
    expect(api.checkHealth).toHaveBeenCalledWith('zap')
    expect(document.body.textContent).toContain('Estado: pronto')
  })

  it('procura os já instalados, mostra onde estão e traz um', async () => {
    const { api } = montar()
    await act(async () => {})
    await clicar('Procurar MCPs já instalados')
    const lista = screen.getByRole('list', { name: 'MCPs encontrados nas CLIs' }).textContent ?? ''
    expect(lista).toContain('em 2 lugares')
    expect(lista).toContain('Codex (conta Trabalho)')
    expect(lista).toContain('há versões diferentes')
    expect(lista).toContain('Usa o transporte SSE')
    expect(document.body.textContent).toContain('Não deu para ler: Gemini (login do sistema)')
    expect(screen.queryByRole('button', { name: 'Trazer antigo' })).toBeNull()
    await clicar('Trazer OBS_Studio')
    expect(api.importExisting).toHaveBeenCalledWith('abc')
    expect(api.scanExisting).toHaveBeenCalledTimes(2)
  })

  it('faz o login do Codex, mostra o endereço enquanto espera e permite cancelar', async () => {
    const { api, url, fim } = montar()
    await act(async () => {})
    await clicar('Entrar pelo Codex em WhatsApp')
    expect(api.codexLogin).toHaveBeenCalledWith('zap', null)
    await url('https://exemplo.test/authorize')
    expect(screen.getByRole('link', { name: /abra este endereço/ }).getAttribute('href')).toBe('https://exemplo.test/authorize')
    await clicar('Cancelar o login')
    expect(api.cancelCodexLogin).toHaveBeenCalledWith('zap')
    await fim('Login feito.')
    expect(document.body.textContent).toContain('Login feito.')
  })

  it('resume o estado por CLI em uma frase', () => {
    expect(describeCliStatus(undefined)).toBeNull()
    expect(describeCliStatus({ claude: 'sem-cli', codex: 'sem-cli', gemini: 'sem-cli' })).toBeNull()
    expect(describeCliStatus({ claude: 'gravado', codex: 'falta-segredo', gemini: 'tem-comentarios' })).toBe(
      'Nas CLIs: Claude · Codex: falta uma senha · Gemini: o settings.json tem comentários',
    )
  })
})
