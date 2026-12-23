// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../../i18n/i18n-store'
import { AgentPresetsPanel } from './AgentPresetsPanel'
import { CATALOG_KEYS, signModuleFile } from '../../services/agent-module-signature'

afterEach(() => {
  cleanup()
  setLocale('pt-BR', null)
})

describe('importar preset (tela)', () => {
  it('um arquivo que pede Yolo é salvo com ele desligado, e a tela avisa', async () => {
    const save = vi.fn(async (preset: object) => ({ ok: true, preset }))
    window.felixo = {
      agentPresets: { list: vi.fn(async () => ({ ok: true, presets: [] })), save, delete: vi.fn() },
    } as unknown as typeof window.felixo
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} onOpenTeam={() => null} />)

    const conteudo = JSON.stringify({
      format: 'felixo-agent-preset',
      version: 2,
      preset: { name: 'De fora', agentId: 'claude', yolo: true },
    })
    // O File do jsdom não tem text(); o painel só usa size e text().
    const arquivo = { size: conteudo.length, text: async () => conteudo }
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Importar preset ou módulo'), { target: { files: [arquivo] } })
    })

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: 'De fora', yolo: false }))
    expect(screen.getByText(/importado\. O arquivo pedia Yolo \(acesso total\); ele veio desligado/)).toBeTruthy()
    expect(screen.queryByText(/· Yolo/)).toBeNull()
  })
})

describe('importar módulo (tela)', () => {
  const preset = (name: string) => ({ role: 'agente', name, agentId: 'claude', yolo: false, skillIds: ['builtin-notion-operacoes'] })
  const arquivoDe = (extra: object = {}) => {
    const conteudo = JSON.stringify({
      format: 'felixo-module', version: 1, id: 'meu-modulo', name: 'Meu módulo', description: 'Faz uma coisa.',
      areas: ['produtividade'], moduleVersion: '1.0.0', minAppVersion: '0.1.0', author: 'Alguém', license: 'MIT',
      presets: [preset('Um'), preset('Dois')],
      requirements: { clis: ['claude'] }, cost: { text: 'Usa a sua cota.' }, permissions: { writesTo: ['canvas'], folders: [], yolo: false },
      ...extra,
    })
    return { size: conteudo.length, text: async () => conteudo }
  }
  const ponte = (save: (preset: { name: string }) => Promise<object>) => {
    const spies = { save: vi.fn(save), delete: vi.fn(async () => ({ ok: true })), saveTextFile: vi.fn(async () => ({ ok: true })) }
    window.felixo = {
      agentPresets: { list: vi.fn(async () => ({ ok: true, presets: [] })), save: spies.save, delete: spies.delete },
      canvas: { listAvailableSkills: vi.fn(async () => ({ ok: true, skills: [{ id: 'builtin-notion-operacoes', name: 'Notion', description: '', path: '/s', source: 'builtin' }] })) },
      files: { saveTextFile: spies.saveTextFile },
    } as unknown as typeof window.felixo
    return spies
  }
  const importar = async (arquivo: object, onOpenTeam: (module: { id: string }) => string | null = () => null) => {
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} onOpenTeam={onOpenTeam} />)
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Importar preset ou módulo'), { target: { files: [arquivo] } })
    })
  }
  // O localStorage global do Node 25 tapa o do jsdom e não funciona sem arquivo.
  const guardado = new Map<string, string>()
  beforeEach(() => {
    vi.stubGlobal('localStorage', {
      getItem: (chave: string) => guardado.get(chave) ?? null,
      setItem: (chave: string, valor: string) => guardado.set(chave, valor),
    })
  })
  afterEach(() => {
    guardado.clear()
    vi.unstubAllGlobals()
  })

  it('mostra o que o módulo pede, só grava depois da confirmação e exporta o mesmo arquivo', async () => {
    const spies = ponte(async (saved) => ({ ok: true, preset: saved }))
    await importar(arquivoDe())

    const confirmacao = screen.getByRole('region', { name: 'Instalar módulo Meu módulo' })
    for (const pedido of ['Usa a sua cota.', 'CLI: claude', 'Yolo (acesso total): desligado', 'Notion']) {
      expect(within(confirmacao).getByText(pedido)).toBeTruthy()
    }
    expect(spies.save).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Instalar módulo' }))
    })
    expect(spies.save.mock.calls.map(([saved]) => saved.name)).toEqual(['Um', 'Dois'])
    expect(screen.getByRole('status').textContent).toBe('Módulo "Meu módulo" instalado: 2 preset(s).')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Exportar módulo' }))
    })
    expect(spies.saveTextFile).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: 'meu-modulo.fxmodule' }))
    const [{ content }] = spies.saveTextFile.mock.calls[0] as unknown as [{ content: string }]
    expect(JSON.parse(content)).toMatchObject({ id: 'meu-modulo', presets: [{ name: 'Um' }, { name: 'Dois' }] })
  })

  it('a conferência do módulo diz o papel de cada preset no idioma do app', async () => {
    ponte(async (saved) => ({ ok: true, preset: saved }))
    await importar(arquivoDe())
    expect(screen.getByText(/^Um · agente · /)).toBeTruthy()

    act(() => void setLocale('en', null))
    expect(screen.getByText(/^Um · agent · /)).toBeTruthy()
  })

  it('módulo com time ganha "Abrir time", e a recusa aparece na faixa', async () => {
    const onOpenTeam = vi.fn((module: { id: string }) => (module.id ? 'Escolha uma conta fixa.' : null))
    ponte(async (saved) => ({ ok: true, preset: saved }))
    await importar(arquivoDe({ team: { links: [[0, 1]] } }), onOpenTeam)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Instalar módulo' }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Abrir time' }))
    })

    expect(onOpenTeam).toHaveBeenCalledWith(expect.objectContaining({ id: 'meu-modulo', team: { links: [[0, 1]] } }))
    expect(screen.getByRole('status').textContent).toBe('Escolha uma conta fixa.')
  })

  it('módulo assinado: o alterado é recusado; o íntegro instala e é exportado como veio', async () => {
    const { publicKey, privateKey } = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
    const semAssinar = await arquivoDe({ publisher: 'Alguém' }).text()
    const catalogo = { skillIds: new Set(['builtin-notion-operacoes']), promptIds: new Set<string>() }
    const assinado = await signModuleFile(semAssinar, catalogo, 'teste', privateKey)
    const arquivo = (conteudo: string) => ({ size: conteudo.length, text: async () => conteudo })
    CATALOG_KEYS.push({ id: 'teste', publicKey: (await crypto.subtle.exportKey('jwk', publicKey)).x! })
    try {
      const spies = ponte(async (saved) => ({ ok: true, preset: saved }))
      await importar(arquivo(assinado.replace('Faz uma coisa.', 'Faz outra coisa.')))
      await waitFor(() => expect(screen.getByRole('status').textContent).toContain('mudou depois de publicado'))
      expect(screen.queryByRole('button', { name: 'Instalar módulo' })).toBeNull()
      expect(spies.save).not.toHaveBeenCalled()

      await act(async () => {
        fireEvent.change(screen.getByLabelText('Importar preset ou módulo'), { target: { files: [arquivo(assinado)] } })
      })
      const instalar = await screen.findByRole('button', { name: 'Instalar módulo' })
      expect(screen.getByText(/Assinatura do catálogo conferida/).textContent).toContain('Alguém')
      await act(async () => {
        fireEvent.click(instalar)
      })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Exportar módulo' }))
      })
      expect(spies.saveTextFile).toHaveBeenCalledWith(expect.objectContaining({ content: assinado }))
    } finally {
      CATALOG_KEYS.length = 0
    }
  })

  it('módulo recusado mostra o motivo, sem confirmação e sem gravar', async () => {
    const spies = ponte(async (saved) => ({ ok: true, preset: saved }))
    await importar(arquivoDe({ version: 2 }))

    expect(screen.getByRole('status').textContent).toContain('entende até v1')
    expect(screen.queryByRole('button', { name: 'Instalar módulo' })).toBeNull()
    expect(spies.save).not.toHaveBeenCalled()
  })

  it('se um preset não salvar, desfaz os já criados e não registra o módulo', async () => {
    const spies = ponte(async (saved) => (saved.name === 'Dois' ? { ok: false } : { ok: true, preset: saved }))
    await importar(arquivoDe())
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Instalar módulo' }))
    })

    expect(spies.delete).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toContain('nenhum preset dele ficou')
    expect(localStorage.getItem('felixo.agent-modules')).toBeNull()
  })
})

describe('pastas do preset (tela)', () => {
  it('ao importar um preset que usa pastas, abre a edição e pede as pastas', async () => {
    const presets = new Map<string, object>()
    window.felixo = {
      agentPresets: {
        list: vi.fn(async () => ({ ok: true, presets: [...presets.values()] })),
        save: vi.fn(async (preset: { id: string }) => (presets.set(preset.id, preset), { ok: true, preset })),
        delete: vi.fn(),
      },
      fetchAll: { pickRoots: vi.fn(async () => ({ ok: true, paths: ['/srv/fotos'] })) },
    } as unknown as typeof window.felixo
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} onOpenTeam={() => null} />)
    const conteudo = JSON.stringify({
      format: 'felixo-agent-preset',
      version: 2,
      preset: { name: 'Com pastas', agentId: 'claude', pedePastas: ['leitura', 'escrita'] },
    })
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Importar preset ou módulo'), { target: { files: [{ size: conteudo.length, text: async () => conteudo }] } })
    })

    expect(screen.getByRole('status').textContent).toContain('Ele usa 2 pastas (1 só para ler, 1 para ler e alterar)')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar pasta' }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    })

    expect([...presets.values()]).toMatchObject([{ name: 'Com pastas', pastas: [{ path: '/srv/fotos', mode: 'leitura' }] }])
    expect(screen.getByText(/1 pasta\(s\)/)).toBeTruthy()
  })

  it('preset com pastas e Yolo avisa que a lista não protege, antes do Abrir agente', async () => {
    const preset = { id: 'preset-1', name: 'Solto', agentId: 'claude', yolo: true, pastas: [{ path: '/srv/fotos', mode: 'leitura' }] }
    window.felixo = {
      agentPresets: { list: vi.fn(async () => ({ ok: true, presets: [preset] })), save: vi.fn(), delete: vi.fn() },
    } as unknown as typeof window.felixo
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} onOpenTeam={() => null} />)

    const linha = (await screen.findByText('Solto')).closest('li') as HTMLElement
    expect(within(linha).getByText('Com Yolo, a lista de pastas não protege nada.')).toBeTruthy()
  })
})

describe('prompts que o arquivo do preset não leva (tela)', () => {
  const PROPRIO = { id: 'automation-1', name: 'Meu roteiro', description: '', prompt: 'texto', scope: 'chat' }

  function ponte(automations: object[], presets: object[] = []) {
    window.felixo = {
      // O painel relê a lista depois de salvar, então o salvo precisa aparecer nela.
      agentPresets: { list: vi.fn(async () => ({ ok: true, presets: [...presets] })), save: vi.fn(async (preset: object) => (presets.push(preset), { ok: true, preset })), delete: vi.fn() },
      automations: { list: vi.fn(async () => ({ ok: true, automations })) },
      files: { saveTextFile: vi.fn(async () => ({ ok: true })) },
    } as unknown as typeof window.felixo
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} onOpenTeam={() => null} />)
  }

  it('ao exportar, diz quais prompts mandar junto', async () => {
    ponte([PROPRIO], [{ id: 'preset-1', name: 'Meu preset', agentId: 'claude', promptIds: ['automation-1'] }])
    const linha = (await screen.findByText('Meu preset')).closest('li') as HTMLElement
    await act(async () => {
      fireEvent.click(within(linha).getByRole('button', { name: 'Exportar' }))
    })

    expect(screen.getByRole('status').textContent).toBe(
      'Preset "Meu preset" exportado. Estes prompts não vão no arquivo: "Meu roteiro". Exporte-os em Prompts e mande junto.',
    )
  })

  it('ao importar, avisa que falta o prompt, sem perder o aviso do Yolo', async () => {
    ponte([])
    const conteudo = JSON.stringify({
      format: 'felixo-agent-preset',
      version: 2,
      preset: { name: 'De fora', agentId: 'claude', yolo: true, promptIds: ['automation-1'] },
    })
    const arquivo = { size: conteudo.length, text: async () => conteudo }
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Importar preset ou módulo'), { target: { files: [arquivo] } })
    })

    expect(screen.getByRole('status').textContent).toBe(
      'Preset "De fora" importado, mas falta 1 prompt. Peça o arquivo .md a quem mandou e use "Importar .md" em Prompts. O arquivo pedia Yolo (acesso total); ele veio desligado. Para ligar, use Editar.',
    )
    expect(screen.getByText(/Prompt que falta neste computador \(o agente abre sem ele\): automation-1/)).toBeTruthy()
  })
})
