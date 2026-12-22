// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentPresetsPanel } from './AgentPresetsPanel'

afterEach(cleanup)

describe('importar preset (tela)', () => {
  it('um arquivo que pede Yolo é salvo com ele desligado, e a tela avisa', async () => {
    const save = vi.fn(async (preset: object) => ({ ok: true, preset }))
    window.felixo = {
      agentPresets: { list: vi.fn(async () => ({ ok: true, presets: [] })), save, delete: vi.fn() },
    } as unknown as typeof window.felixo
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} />)

    const conteudo = JSON.stringify({
      format: 'felixo-agent-preset',
      version: 2,
      preset: { name: 'De fora', agentId: 'claude', yolo: true },
    })
    // O File do jsdom não tem text(); o painel só usa size e text().
    const arquivo = { size: conteudo.length, text: async () => conteudo }
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Importar preset de agente'), { target: { files: [arquivo] } })
    })

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: 'De fora', yolo: false }))
    expect(screen.getByText(/importado\. O arquivo pedia Yolo \(acesso total\); ele veio desligado/)).toBeTruthy()
    expect(screen.queryByText(/· Yolo/)).toBeNull()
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
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} />)
    const conteudo = JSON.stringify({
      format: 'felixo-agent-preset',
      version: 2,
      preset: { name: 'Com pastas', agentId: 'claude', pedePastas: ['leitura', 'escrita'] },
    })
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Importar preset de agente'), { target: { files: [{ size: conteudo.length, text: async () => conteudo }] } })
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
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} />)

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
    render(<AgentPresetsPanel onClose={() => {}} onOpenPreset={() => {}} />)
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
      fireEvent.change(screen.getByLabelText('Importar preset de agente'), { target: { files: [arquivo] } })
    })

    expect(screen.getByRole('status').textContent).toBe(
      'Preset "De fora" importado, mas falta 1 prompt. Peça o arquivo .md a quem mandou e use "Importar .md" em Prompts. O arquivo pedia Yolo (acesso total); ele veio desligado. Para ligar, use Editar.',
    )
    expect(screen.getByText(/Prompt que falta neste computador \(o agente abre sem ele\): automation-1/)).toBeTruthy()
  })
})
