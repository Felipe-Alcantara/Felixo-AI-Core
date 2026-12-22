// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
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
