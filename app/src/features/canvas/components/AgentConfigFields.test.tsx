import { useEffect } from 'react'
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentConfigFields } from './AgentConfigFields'
import { useAgentConfig, type AgentConfigProject } from '../hooks/useAgentConfig'
import { AgentsFullAccessSection } from './tools/AgentsFullAccessSection'
import { normalizePreset } from '../services/agent-preset'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { instalarShimsDeLayout } from '../../shared/test-support/jsdom-shims'

instalarShimsDeLayout()

const PROJETOS: AgentConfigProject[] = [{ id: 'p1', name: 'loja', path: '/tmp/loja' }]

type ContaFalsa = { id: string; providerId: string; label: string; authKind?: string; secretConfigured?: boolean }

let ultimaConfig: ReturnType<typeof useAgentConfig> | undefined

function Formulario({ onAddFolder, allowCloud }: { onAddFolder: () => Promise<string[]>; allowCloud?: boolean }) {
  const config = useAgentConfig(PROJETOS, { persistPreferences: false })
  useEffect(() => {
    ultimaConfig = config
  })
  return <AgentConfigFields config={config} projects={PROJETOS} onAddFolder={onAddFolder} allowCloud={allowCloud} />
}

/** Ponte de contas falsa: lista o que `contas` guarda, e cria/remove de verdade nessa lista. */
function pontes(inicial: ContaFalsa[], extras: Record<string, unknown> = {}) {
  const contas = [...inicial]
  const cliAccounts = {
    list: vi.fn(async () => ({ ok: true, accounts: [...contas] })),
    create: vi.fn(async ({ providerId, label }: { providerId: string; label: string }) => {
      const conta = { id: `nova-${contas.length + 1}`, providerId, label }
      contas.push(conta)
      return { ok: true, account: conta }
    }),
    setSecret: vi.fn(async () => ({ ok: true })),
    remove: vi.fn(async (id: string, options?: { confirmed?: boolean }) => {
      if (!options?.confirmed) return { ok: true, requiresConfirmation: true, sessions: [] }
      const indice = contas.findIndex((c) => c.id === id)
      if (indice >= 0) contas.splice(indice, 1)
      return { ok: true, removed: true }
    }),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { cliAccounts, ...extras }
  return { cliAccounts, contas }
}

async function montar(onAddFolder: () => Promise<string[]> = async () => [], allowCloud?: boolean) {
  render(<Formulario onAddFolder={onAddFolder} allowCloud={allowCloud} />)
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function clicar(elemento: HTMLElement) {
  await act(async () => {
    fireEvent.click(elemento)
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function escolher(seletor: string, opcao: string | RegExp) {
  await clicar(screen.getByRole('combobox', { name: seletor }))
  await clicar(screen.getByRole('option', { name: opcao }))
}

describe('AgentConfigFields (conta)', () => {
  beforeEach(() => instalarLocalStorageEmMemoria())
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('lista as contas do agente, e escolher uma habilita o Remover dela', async () => {
    pontes([{ id: 'a1', providerId: 'claude', label: 'Trabalho' }])
    await montar()
    expect(screen.queryByRole('button', { name: /^Remover a conta/ })).toBeNull()

    await escolher('Conta', /Trabalho/)

    expect(screen.getByRole('button', { name: 'Remover a conta "Trabalho"' })).toBeTruthy()
  })

  it('esconde o Remote Control da conta que o main diz não servir', async () => {
    const { cliAccounts } = pontes([{ id: 'a1', providerId: 'claude', label: 'Trabalho' }])
    const claudeRemoteControl = vi.fn(async (id: string) => ({ ok: true, available: id !== 'a1' }))
    Object.assign(cliAccounts, { claudeRemoteControl })
    await montar()
    const caixa = () => screen.queryByRole('checkbox', { name: /Acompanhar pelo celular/ })
    await clicar(caixa()!)
    expect(ultimaConfig?.buildOptions().args).toContain('--remote-control')

    await escolher('Conta', /Trabalho/)

    expect(claudeRemoteControl).toHaveBeenLastCalledWith('a1')
    expect(caixa()).toBeNull()
    expect(ultimaConfig?.buildOptions().args ?? []).not.toContain('--remote-control')
  })

  it('escolher de novo o agente atual não troca nada: a conta escolhida e a lista continuam', async () => {
    pontes([{ id: 'a1', providerId: 'claude', label: 'Trabalho' }])
    await montar()
    await escolher('Conta', /Trabalho/)

    await escolher('Agente', /^ClaudeAnthropic/)

    expect(screen.getByRole('button', { name: 'Remover a conta "Trabalho"' })).toBeTruthy()
    await clicar(screen.getByRole('combobox', { name: 'Conta' }))
    expect(screen.getByRole('option', { name: /Trabalho/ })).toBeTruthy()
  })

  it('de Claude para "Agente na nuvem", do mesmo provedor, a lista e a conta continuam', async () => {
    pontes([{ id: 'a1', providerId: 'claude', label: 'Trabalho' }])
    await montar(async () => [], true)
    await escolher('Conta', /Trabalho/)

    await escolher('Agente', /^Agente na nuvem/)

    expect(ultimaConfig?.buildCloudOptions().accountId).toBe('a1')
    await clicar(screen.getByRole('combobox', { name: 'Conta' }))
    expect(screen.getByRole('option', { name: /Trabalho/ })).toBeTruthy()
  })

  it('conta do Claude por chave de API não vai para a nuvem, onde seria cobrada na chave', async () => {
    pontes([{ id: 'k1', providerId: 'claude', label: 'Por chave', authKind: 'api-key', secretConfigured: true }])
    await montar(async () => [], true)
    await escolher('Conta', /Por chave/)

    await escolher('Agente', /^Agente na nuvem/)

    expect(ultimaConfig?.buildCloudOptions().accountId).toBeUndefined()
  })

  describe('Criar conta', () => {
    it('"Nova conta…" abre o cadastro; sem nome o botão fica parado, e com nome cria e escolhe a conta nova', async () => {
      const { cliAccounts } = pontes([])
      await montar()

      await escolher('Conta', /Nova conta…/)
      const criar = screen.getByRole('button', { name: 'Criar conta' }) as HTMLButtonElement
      expect(criar.disabled).toBe(true)

      fireEvent.change(screen.getByPlaceholderText(/Nome da conta/), { target: { value: 'Pessoal' } })
      await clicar(criar)

      expect(cliAccounts.create).toHaveBeenCalledWith(expect.objectContaining({ label: 'Pessoal' }))
      // O cadastro fechou e a conta nova ficou escolhida (o Remover dela apareceu).
      expect(screen.queryByRole('button', { name: 'Criar conta' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Remover a conta "Pessoal"' })).toBeTruthy()
    })

    it('no Gemini há conta por chave do Vertex AI: sem a chave não cria, e com ela manda o tipo e a chave', async () => {
      const { cliAccounts } = pontes([])
      await montar()
      await escolher('Agente', /Gemini/)
      await escolher('Conta', /Nova conta por chave do Vertex AI…/)
      fireEvent.change(screen.getByPlaceholderText(/Nome da conta/), { target: { value: 'Nuvem' } })
      const criar = screen.getByRole('button', { name: 'Criar conta' }) as HTMLButtonElement
      expect(criar.disabled).toBe(true)

      fireEvent.change(screen.getByLabelText('Chave de API do Google Cloud'), { target: { value: 'chave-falsa' } })
      await clicar(criar)

      expect(cliAccounts.create).toHaveBeenCalledWith({ providerId: 'gemini', label: 'Nuvem', authKind: 'vertex-ai' })
      expect(cliAccounts.setSecret).toHaveBeenCalledWith({ accountId: 'nova-1', secret: 'chave-falsa' })
    })

    it('quando o main recusa, o motivo aparece e o cadastro continua aberto', async () => {
      const { cliAccounts } = pontes([])
      cliAccounts.create.mockResolvedValue({ ok: false, message: 'Já existe uma conta com esse nome.' } as never)
      await montar()

      await escolher('Conta', /Nova conta…/)
      fireEvent.change(screen.getByPlaceholderText(/Nome da conta/), { target: { value: 'Pessoal' } })
      await clicar(screen.getByRole('button', { name: 'Criar conta' }))

      expect(screen.getByText('Já existe uma conta com esse nome.')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Criar conta' })).toBeTruthy()
    })

    it('Cancelar fecha o cadastro sem criar nada', async () => {
      const { cliAccounts } = pontes([])
      await montar()

      await escolher('Conta', /Nova conta…/)
      await clicar(screen.getByRole('button', { name: 'Cancelar' }))

      expect(screen.queryByRole('button', { name: 'Criar conta' })).toBeNull()
      expect(cliAccounts.create).not.toHaveBeenCalled()
    })
  })

  describe('Remover a conta', () => {
    it('depois da confirmação, apaga a conta e ela some da lista', async () => {
      const { cliAccounts } = pontes([{ id: 'a1', providerId: 'claude', label: 'Trabalho' }])
      const confirmar = vi.fn((mensagem: string) => mensagem.length > 0)
      vi.stubGlobal('confirm', confirmar)
      await montar()
      await escolher('Conta', /Trabalho/)

      await clicar(screen.getByRole('button', { name: 'Remover a conta "Trabalho"' }))

      expect(confirmar).toHaveBeenCalledTimes(1)
      expect(String(confirmar.mock.calls[0][0])).toContain('Remover a conta "Trabalho"')
      expect(cliAccounts.remove).toHaveBeenLastCalledWith('a1', expect.objectContaining({ confirmed: true }))
    })

    it('se a pessoa recusa a confirmação, nada é apagado', async () => {
      const { cliAccounts } = pontes([{ id: 'a1', providerId: 'claude', label: 'Trabalho' }])
      vi.stubGlobal('confirm', vi.fn(() => false))
      await montar()
      await escolher('Conta', /Trabalho/)

      await clicar(screen.getByRole('button', { name: 'Remover a conta "Trabalho"' }))

      expect(cliAccounts.remove).toHaveBeenCalledTimes(1)
      expect(cliAccounts.remove).not.toHaveBeenCalledWith('a1', expect.objectContaining({ confirmed: true }))
    })
  })

  describe('lista de contas ilegível', () => {
    it('mostra o aviso com "Tentar de novo", que pede a lista outra vez e limpa o aviso quando ela volta', async () => {
      const { cliAccounts } = pontes([{ id: 'a1', providerId: 'claude', label: 'Trabalho' }])
      cliAccounts.list.mockResolvedValueOnce({ ok: false, message: 'O arquivo de contas está corrompido.' } as never)
      await montar()
      expect(screen.getByRole('alert').textContent).toContain('O arquivo de contas está corrompido.')
      const chamadasAntes = cliAccounts.list.mock.calls.length

      await clicar(screen.getByRole('button', { name: 'Tentar de novo' }))

      expect(cliAccounts.list.mock.calls.length).toBe(chamadasAntes + 1)
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
    })
  })
})

describe('AgentConfigFields (projeto, modelo, esforço e planejamento)', () => {
  beforeEach(() => instalarLocalStorageEmMemoria())
  afterEach(() => cleanup())

  it('preset leva as pastas: aplicar preenche e abre com elas, salvar guarda, "Nenhum" tira', async () => {
    const save = vi.fn(async (preset: object) => ({ ok: true, preset }))
    pontes([], { agentPresets: { list: vi.fn(async () => ({ ok: true, presets: [] })), save, delete: vi.fn() } })
    await montar()
    const pastas = [{ path: '/srv/fotos', mode: 'escrita' as const }]
    const preset = normalizePreset({ id: 'p', name: 'Fotos', agentId: 'claude', pastas })

    await act(async () => ultimaConfig!.applyPreset(preset))
    expect(screen.getByRole('combobox', { name: 'Acesso à pasta /srv/fotos' })).toBeTruthy()
    expect(ultimaConfig!.buildOptions().folders).toEqual(pastas)

    await act(async () => {
      await ultimaConfig!.saveAsPreset('Cópia')
    })
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Cópia', pastas }))

    await act(async () => ultimaConfig!.applyPreset(null))
    expect(ultimaConfig!.folders).toEqual([])
  })

  it('acesso total mudado nas Configurações vale no formulário já montado, sem passar por cima do preset', async () => {
    pontes([])
    render(<AgentsFullAccessSection />)
    await montar()
    const interruptor = screen.getByRole('switch', { name: 'Agentes nascem com acesso total' })
    expect(ultimaConfig!.yolo).toBe(false)

    await clicar(interruptor)
    expect(ultimaConfig!.yolo).toBe(true)

    // Com preset aplicado, quem manda é o preset: o padrão global não mexe.
    await act(async () => ultimaConfig!.applyPreset(normalizePreset({ id: 'p', name: 'Revisor', agentId: 'claude', yolo: false })))
    await clicar(interruptor)
    await clicar(interruptor)
    expect(ultimaConfig!.yolo).toBe(false)
  })

  it('VS Code: desligado por padrão; marcado abre o Claude com --ide, salvar guarda e o preset religa', async () => {
    const save = vi.fn(async (preset: object) => ({ ok: true, preset }))
    pontes([], { agentPresets: { list: vi.fn(async () => ({ ok: true, presets: [] })), save, delete: vi.fn() } })
    await montar()
    const caixa = () => screen.getByRole('checkbox', { name: /Usar o VS Code aberto nesta pasta/ }) as HTMLInputElement

    expect(caixa().checked).toBe(false)
    expect(ultimaConfig!.buildOptions().args).not.toContain('--ide')
    await clicar(caixa())
    expect(ultimaConfig!.buildOptions().args).toContain('--ide')

    await act(async () => {
      await ultimaConfig!.saveAsPreset('Com VS Code')
    })
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ execution: { vsCodeBridge: true } }))

    await act(async () => ultimaConfig!.applyPreset(null))
    expect(caixa().checked).toBe(false)
    await act(async () => ultimaConfig!.applyPreset(normalizePreset({ id: 'p', name: 'Par', agentId: 'claude', execution: { vsCodeBridge: true } })))
    expect(caixa().checked).toBe(true)
  })

  it('Projeto: escolher um projeto da lista o seleciona', async () => {
    pontes([])
    await montar()

    await escolher('Projeto', /loja/)

    expect(screen.getByRole('combobox', { name: 'Projeto' }).textContent).toContain('loja')
  })

  it('Projeto: "Adicionar pasta…" abre o seletor e escolhe a pasta nova; sem pasta volta a "Local"', async () => {
    pontes([])
    const onAddFolder = vi.fn(async () => ['p1'])
    await montar(onAddFolder)

    await escolher('Projeto', /Adicionar pasta/)

    expect(onAddFolder).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('combobox', { name: 'Projeto' }).textContent).toContain('loja')
  })

  it('Modelo: "Atualizar lista de modelos" pede às CLIs de novo', async () => {
    const refresh = vi.fn(async () => ({ ok: true }))
    pontes([], { agentModels: { get: vi.fn(async () => ({ catalog: undefined })), refresh } })
    await montar()
    const chamadasAntes = refresh.mock.calls.length

    await clicar(screen.getByRole('button', { name: 'Atualizar lista de modelos' }))

    expect(refresh.mock.calls.length).toBe(chamadasAntes + 1)
  })

  it('OpenCode e Hermes: sem seletor de modelo nem de esforço; a nota diz o que muda', async () => {
    pontes([])
    await montar()

    await escolher('Agente', /OpenCode/)
    expect(screen.queryByRole('combobox', { name: 'Modelo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Atualizar lista de modelos' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Esforço de raciocínio' })).toBeNull()
    expect(screen.getByText(/Modelo e login são os do próprio OpenCode/)).toBeTruthy()

    await escolher('Agente', /Hermes/)
    expect(screen.getByText(/fechar o bloco não interrompe a tarefa/)).toBeTruthy()
  })

  it('Esforço: a lista oferece os níveis do agente e escolher um grava o esforço', async () => {
    pontes([])
    await montar()

    await clicar(screen.getByRole('combobox', { name: 'Esforço de raciocínio' }))
    const niveis = screen.getAllByRole('option').map((o) => o.textContent ?? '')
    expect(niveis.length).toBeGreaterThan(1)
    expect(screen.getByRole('combobox', { name: 'Esforço de raciocínio' }).textContent).toContain('Padrão')
    await clicar(screen.getAllByRole('option')[1])

    expect(screen.getByRole('combobox', { name: 'Esforço de raciocínio' }).textContent).not.toContain('Padrão')
  })

  it('Arquivo de planejamento: digitar o caminho o grava, e o botão abre o seletor de arquivo', async () => {
    pontes([])
    await montar()
    const campo = screen.getByPlaceholderText(/Caminho para um arquivo/) as HTMLInputElement

    fireEvent.change(campo, { target: { value: '/tmp/plano.md' } })
    expect(campo.value).toBe('/tmp/plano.md')

    const seletor = document.querySelector('input[type="file"]') as HTMLInputElement
    const abrir = vi.spyOn(seletor, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar arquivo de planejamento' }))
    expect(abrir).toHaveBeenCalledTimes(1)
  })

  it('Arquivo de planejamento: o arquivo escolhido no seletor preenche o caminho', async () => {
    const getFilePath = vi.fn(() => '/home/ana/plano-real.md')
    pontes([], { getFilePath })
    await montar()
    const seletor = document.querySelector('input[type="file"]') as HTMLInputElement
    const arquivo = new File(['x'], 'plano.md')

    await act(async () => {
      fireEvent.change(seletor, { target: { files: [arquivo] } })
    })

    expect((screen.getByPlaceholderText(/Caminho para um arquivo/) as HTMLInputElement).value).toBe('/home/ana/plano-real.md')
  })
})

describe('AgentConfigFields (Openia)', () => {
  beforeEach(() => instalarLocalStorageEmMemoria())
  afterEach(() => cleanup())

  function ponteOpenia() {
    const openia = {
      listInterfaces: vi.fn(async () => ({
        ok: true,
        interfaces: [{ key: 'chat', name: 'Chat', description: '', ecosystem: 'openia', command: 'openia', homepage: '', modelPrefix: '', supportsModelSelection: true }],
      })),
      listModels: vi.fn(async () => ({
        ok: true,
        models: [
          { id: 'openai/gpt-x', vendor: 'openai', name: 'GPT X', completionPrice: 1 },
          { id: 'anthropic/claude-y', vendor: 'anthropic', name: 'Claude Y', completionPrice: 2 },
        ],
      })),
      setKey: vi.fn(async () => ({ ok: true })),
    }
    pontes([], { openia })
    return openia
  }

  async function abrirOpenia() {
    await montar()
    await escolher('Agente', /Openia/i)
  }

  it('escolher o agente Openia carrega as interfaces e os modelos', async () => {
    const openia = ponteOpenia()
    await abrirOpenia()

    expect(openia.listInterfaces).toHaveBeenCalled()
    expect(openia.listModels).toHaveBeenCalled()
    expect(screen.getByRole('combobox', { name: 'Interface Openia' }).textContent).toContain('Chat')
  })

  it('"Atualizar configuração do Openia" pede de novo as interfaces e os modelos, forçando a atualização da lista', async () => {
    const openia = ponteOpenia()
    await abrirOpenia()
    openia.listModels.mockClear()

    await clicar(screen.getByRole('button', { name: 'Atualizar configuração do Openia' }))

    expect(openia.listModels).toHaveBeenCalledWith({ refresh: true })
  })

  const nomesDosModelos = async () => {
    await clicar(screen.getByRole('combobox', { name: 'Modelo Openia' }))
    return screen.getAllByRole('option').slice(1).map((o) => o.querySelector('.felixo-select-option-label')?.textContent)
  }

  it('lista os modelos do mais novo ao mais antigo e avisa o dia em que um sai', async () => {
    const openia = ponteOpenia()
    openia.listModels.mockImplementation(async () => ({
      ok: true,
      models: [
        { id: 'openai/velho', vendor: 'openai', name: 'Velho', completionPrice: 0, created: 100, expirationDate: '2027-02-09' },
        { id: 'google/novo', vendor: 'google', name: 'Novo', completionPrice: 0, created: 300 },
        { id: 'openai/meio', vendor: 'openai', name: 'Meio', completionPrice: 0, created: 200 },
      ],
    }))
    await abrirOpenia()

    expect(await nomesDosModelos()).toEqual(['Novo', 'Meio', 'Velho'])
    expect(screen.getByRole('option', { name: /Velho/ }).textContent).toContain('openai · free · sai em 09/02')
    expect(screen.getByRole('option', { name: /Novo/ }).textContent).not.toContain('sai em')

    await clicar(screen.getByRole('option', { name: /Velho/ }))
    expect(screen.getByText('Velho sai em 09/02.')).toBeTruthy()
  })

  it('com um Openia sem datas, a lista segue agrupada por empresa', async () => {
    const openia = ponteOpenia()
    openia.listModels.mockImplementation(async () => ({
      ok: true,
      models: [
        { id: 'openai/a', vendor: 'openai', name: 'A', completionPrice: 0 },
        { id: 'google/b', vendor: 'google', name: 'B', completionPrice: 0 },
        { id: 'openai/c', vendor: 'openai', name: 'C', completionPrice: 0 },
      ],
    }))
    await abrirOpenia()

    expect(await nomesDosModelos()).toEqual(['A', 'C', 'B'])
  })

  it('o modelo do Openia escolhido na lista fica selecionado', async () => {
    ponteOpenia()
    await abrirOpenia()

    await escolher('Modelo Openia', /Claude Y/)

    expect(screen.getByRole('combobox', { name: 'Modelo Openia' }).textContent).toContain('Claude Y')
  })

  it('Salvar guarda a chave do OpenRouter e limpa o campo', async () => {
    const openia = ponteOpenia()
    await abrirOpenia()
    const salvar = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement
    expect(salvar.disabled).toBe(true)

    fireEvent.change(screen.getByPlaceholderText('sk-or-…'), { target: { value: 'sk-or-teste' } })
    await clicar(salvar)

    expect(openia.setKey).toHaveBeenCalledWith({ name: 'felixo', key: 'sk-or-teste' })
    // Com a chave guardada o campo esvazia e o texto passa a dizer que ela já está configurada.
    expect(screen.getByText(/Chave do login do sistema configurada/)).toBeTruthy()
  })

  it('perfil novo: modelos vazios antes da chave são recarregados ao salvar a chave e a ausência é explicada', async () => {
    const openia = ponteOpenia()
    openia.listModels.mockResolvedValueOnce({ ok: true, models: [] })
    await abrirOpenia()
    expect(screen.getByText(/lista de modelos do OpenRouter não carregou/)).toBeTruthy()
    openia.listModels.mockClear()

    fireEvent.change(screen.getByPlaceholderText('sk-or-…'), { target: { value: 'sk-or-teste' } })
    await clicar(screen.getByRole('button', { name: 'Salvar' }))

    expect(openia.listModels).toHaveBeenCalledWith({ refresh: true })
    await escolher('Modelo Openia', /Claude Y/)
    expect(screen.getByRole('combobox', { name: 'Modelo Openia' }).textContent).toContain('Claude Y')
    expect(screen.queryByText(/lista de modelos do OpenRouter não carregou/)).toBeNull()
  })
})

describe('AgentConfigFields (sessão do GitHub)', () => {
  const sessao = (id: string, login: string, loggedIn = true) => ({
    id, login, name: null, avatarUrl: null, commitName: null, commitEmail: null, loggedIn, isGlobal: id === 'a',
  })
  const githubSessions = {
    list: vi.fn(async () => ({
      ok: true,
      sessions: [sessao('a', 'ana'), sessao('b', 'beto', false)],
      globalSessionId: 'a',
      gh: { installed: true },
    })),
  }

  beforeEach(() => instalarLocalStorageEmMemoria())
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('o padrão mostra a global, a escolha vai nas opções e quem saiu fica desabilitado', async () => {
    pontes([], { githubSessions })
    await montar()

    expect(screen.getByRole('combobox', { name: 'Conta do GitHub' }).textContent).toContain('conta: ana')
    expect(ultimaConfig?.buildOptions()).toMatchObject({ githubSessionChoice: 'default', githubSessionLogin: 'ana' })

    await clicar(screen.getByRole('combobox', { name: 'Conta do GitHub' }))
    expect(screen.getByRole('option', { name: /beto/ }).getAttribute('aria-disabled')).toBe('true')
    await clicar(screen.getByRole('option', { name: /Login do sistema/ }))

    expect(ultimaConfig?.buildOptions().githubSessionChoice).toBe('system')
    expect(ultimaConfig?.buildOptions()).not.toHaveProperty('githubSessionLogin')
  })

  it('sessão escolhida que sumiu bloqueia a abertura com motivo', async () => {
    pontes([], { githubSessions })
    await montar()
    await act(async () => ultimaConfig?.setGithubSessionChoice('zzz'))

    expect(ultimaConfig?.accountSelectionIssue?.message).toContain('não existe mais')
    expect(screen.getByRole('alert').textContent).toContain('não existe mais')
  })

  it('contas mudadas nas Configurações aparecem sem remontar o formulário', async () => {
    const ouvintes = new Set<() => void>()
    const onChanged = (callback: () => void) => {
      ouvintes.add(callback)
      return () => ouvintes.delete(callback)
    }
    const sessoes = [sessao('a', 'ana')]
    const contas: ContaFalsa[] = [{ id: 'c1', providerId: 'claude', label: 'Trabalho' }]
    const { cliAccounts } = pontes([], {
      githubSessions: {
        onChanged,
        list: async () => ({ ok: true, sessions: [...sessoes], globalSessionId: 'a', gh: { installed: true } }),
      },
    })
    Object.assign(cliAccounts, { onChanged, list: async () => ({ ok: true, accounts: [...contas] }) })
    await montar()

    sessoes.push(sessao('n', 'nina'))
    contas[0] = { ...contas[0], label: 'Pessoal' }
    await act(async () => ouvintes.forEach((avisar) => avisar()))

    await clicar(screen.getByRole('combobox', { name: 'Conta do GitHub' }))
    expect(screen.getByRole('option', { name: /nina/ })).toBeTruthy()
    await clicar(screen.getByRole('option', { name: /nina/ }))
    await clicar(screen.getByRole('combobox', { name: 'Conta' }))
    expect(screen.getByRole('option', { name: /Pessoal/ })).toBeTruthy()
  })
})
